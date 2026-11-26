import { createClient } from '@supabase/supabase-js';
import { reportServerError } from '@/lib/api/serverError';
import { API_CSP } from '@/lib/security/csp';
import { NOTICE_RSS_LIMIT, buildNoticeRss } from '@/lib/seo/rss';
import type { Database } from '@/lib/types/database';

/** 빌드 때 DB를 읽지 않고, 캐시는 아래 Cache-Control(CDN)로만 */
export const dynamic = 'force-dynamic';

/**
 * 공지 RSS (P14-03). 여럿이 나눠 받는 캐시 응답이라 쿠키를 읽지 않는 anon(RLS) 클라이언트를 쓰고,
 * 미들웨어(세션 쿠키 갱신·페이지 CSP)도 거치지 않는다(`src/middleware.ts` matcher)
 */
export async function GET() {
  const supabase = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data, error } = await supabase
    .from('notices')
    .select('id, title, content, created_at')
    .order('created_at', { ascending: false })
    .limit(NOTICE_RSS_LIMIT);

  // 빈 피드를 주면 수집기가 공지가 모두 사라진 줄 안다
  if (error) {
    reportServerError(error, { area: 'notice', op: 'RSS 조회' });
    return new Response('공지사항을 불러오지 못했어요.', {
      status: 503,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': API_CSP,
      },
    });
  }

  return new Response(buildNoticeRss(data), {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=600',
      'Content-Security-Policy': API_CSP,
    },
  });
}
