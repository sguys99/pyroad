import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { BackLink } from '@/components/ui/back-link';
import { MonSection } from '@/components/monitoring/MonitoringParts';
import { BetaFeedbackList } from '@/components/access/BetaFeedbackList';
import { isAdminUser } from '@/lib/admin';
import { WILLINGNESS_LABELS } from '@/lib/access/betaFeedbackServer';
import { reportServerError } from '@/lib/api/serverError';
import { createAdminClient } from '@/lib/supabase/admin';
import { getAuthUser } from '@/lib/supabase/auth';

export const metadata: Metadata = { title: '베타 의견' };

/** 한 화면에 그리는 의견 수. shortcut: 넘으면 오래된 의견이 안 보임, 베타 규모를 넘으면 쪽 나누기 */
const LIST_LIMIT = 200;

/**
 * 베타 의견 목록 (P14-18): 관리자(`app_metadata.role`)만, 나머지 404 (noindex·동적 렌더는 layout).
 * 읽기는 service_role — `user_id`는 고르지 않음(누가 썼는지 보이지 않게). 합계·분포는 P14-19 `/admin` 베타 절
 */
export default async function AdminFeedbackPage() {
  const { user } = await getAuthUser();
  if (!isAdminUser(user)) notFound();

  const { data, error } = await createAdminClient()
    .from('beta_feedback')
    .select('id, role, satisfaction, willingness, comment, created_at')
    .order('created_at', { ascending: false })
    .limit(LIST_LIMIT);
  if (error) reportServerError(error, { area: 'beta-feedback', op: 'list' });
  const rows = data ?? [];

  return (
    <div className="mx-auto grid max-w-lg content-start gap-4 px-4 py-4 sm:py-6 md:max-w-3xl">
      <div className="flex min-h-touch items-center">
        <BackLink href="/admin">운영 지표</BackLink>
      </div>
      <div className="grid gap-1">
        <h1 className="m-0 font-display text-h2">베타 의견</h1>
        <p className="m-0 text-small text-muted-foreground">
          보호자는 리포트에서, 학생은 만료 카드에서 보낸 의견이에요. 누가
          보냈는지는 보이지 않아요.
        </p>
      </div>
      <MonSection
        title={`최근 의견 ${rows.length}개`}
        note={rows.length >= LIST_LIMIT ? `최근 ${LIST_LIMIT}개만` : undefined}
        id="feedback-list"
      >
        {error ? (
          <p className="m-0 text-small text-muted-foreground" role="alert">
            목록을 읽지 못했어요. 00066이 적용됐는지 확인해 주세요.
          </p>
        ) : (
          <BetaFeedbackList rows={rows} labels={WILLINGNESS_LABELS} />
        )}
      </MonSection>
    </div>
  );
}
