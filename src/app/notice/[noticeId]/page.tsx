import { cache } from 'react';
import type { Metadata } from 'next';
import { createClient } from '@/lib/supabase/server';
import { getAuthUser } from '@/lib/supabase/auth';
import { isAdminUser } from '@/lib/admin';
import { notFound } from 'next/navigation';
import { isUuid, reportServerError } from '@/lib/api/serverError';
import { BackLink } from '@/components/ui/back-link';
import { PageTransition } from '@/components/shared/PageTransition';
import { NoticeDetail } from '@/components/notice/NoticeDetail';
import { publicPageMetadata } from '@/lib/seo/metadata';
import { noticeSummary, publicLine } from '@/lib/seo/rss';
import { SITE_TITLE_TEMPLATE } from '@/lib/seo/site';
import type { Notice } from '@/lib/types/database';

// generateMetadata와 페이지가 같은 요청에서 한 번만 조회. 없음(id 모양이 아님 포함) → null → 404,
// 조회 실패는 던져서 500: RSS로 이 주소를 받은 수집기가 잠깐의 DB 오류를 "지워진 공지"로 알지 않게
const loadNotice = cache(async (noticeId: string) => {
  if (!isUuid(noticeId)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('notices')
    .select('*')
    .eq('id', noticeId)
    .maybeSingle();
  if (error) {
    reportServerError(error, { area: 'notice', op: '상세 조회' });
    throw new Error('notice unavailable');
  }
  return data;
});

/** 공지마다 제목·요약 (P14-04). 이메일·운영자 실명은 RSS와 같이 뺀다 (§2.6) */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ noticeId: string }>;
}): Promise<Metadata> {
  const { noticeId } = await params;
  const notice = await loadNotice(noticeId);
  if (!notice) return {};
  const title = publicLine(notice.title) || '공지사항';
  return {
    ...publicPageMetadata({
      title,
      description: noticeSummary(notice.content) || `pyRoad 공지: ${title}`,
    }),
    // 공지 레이아웃의 글자 제목이 루트 제목 틀을 끊어 " - pyRoad"를 직접 붙인다
    title: { absolute: SITE_TITLE_TEMPLATE.replace('%s', () => title) },
  };
}

export default async function NoticeDetailPage({
  params,
}: {
  params: Promise<{ noticeId: string }>;
}) {
  const { noticeId } = await params;

  const [{ user }, notice] = await Promise.all([
    getAuthUser(),
    loadNotice(noticeId),
  ]);

  if (!notice) notFound();

  const isAdmin = isAdminUser(user);

  return (
    <PageTransition className="mx-auto min-h-screen max-w-lg px-4 py-4 sm:py-6 md:max-w-2xl">
      <BackLink href="/notice" className="mb-3">
        공지사항
      </BackLink>

      <NoticeDetail notice={notice as Notice} isAdmin={isAdmin} />
    </PageTransition>
  );
}
