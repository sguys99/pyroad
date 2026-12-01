import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { BackLink } from '@/components/ui/back-link';
import { MonSection } from '@/components/monitoring/MonitoringParts';
import { CodeList, IssueCodeForm } from '@/components/access/AdminCodes';
import { isAdminUser } from '@/lib/admin';
import { codeNotice, ISSUE_LIMITS } from '@/lib/access/adminCodes';
import { reportServerError } from '@/lib/api/serverError';
import { createAdminClient } from '@/lib/supabase/admin';
import { getAuthUser } from '@/lib/supabase/auth';
import { addKstDays, kstToday } from '@/lib/time/kst';

export const metadata: Metadata = { title: '참여코드' };

/** 한 화면에 그리는 코드 수. 베타 규모에선 충분 — shortcut: 넘으면 오래된 코드가 안 보임, 그때 쪽 나누기 */
const LIST_LIMIT = 200;

/**
 * 참여코드 관리 (P14-17): 관리자(`app_metadata.role`)만, 비로그인·학생은 404 (`/admin`과 같음, noindex·동적 렌더는 layout).
 * 읽기는 service_role — 사용 수(`redeemed_count`)만 보고 누가 썼는지(`access_code_redemptions`)는 읽지 않는다
 */
export default async function AdminCodesPage() {
  const { user } = await getAuthUser();
  if (!isAdminUser(user)) notFound();

  const { data, error } = await createAdminClient()
    .from('access_codes')
    .select(
      'id, code, label, duration_days, max_redemptions, redeemed_count, redeem_until, active',
    )
    .order('created_at', { ascending: false })
    .limit(LIST_LIMIT);
  if (error) reportServerError(error, { area: 'access', op: 'list_codes' });

  const now = Date.now();
  const rows = (data ?? []).map((c) => ({
    ...c,
    expired: new Date(c.redeem_until).getTime() < now,
    notice: codeNotice(c),
  }));
  const today = kstToday(now);

  return (
    <div className="mx-auto grid max-w-lg content-start gap-4 px-4 py-4 sm:py-6 md:max-w-6xl">
      <div className="flex min-h-touch items-center">
        <BackLink href="/admin">운영 지표</BackLink>
      </div>
      <div className="grid gap-1">
        <h1 className="m-0 font-display text-h2">참여코드</h1>
        <p className="m-0 text-small text-muted-foreground">
          코드는 서버가 만들어요. 누가 썼는지는 보이지 않고 사용 수만 보여요.
          쓰인 코드는 지우지 않고 꺼요.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] md:items-start">
        <MonSection title="새 코드 만들기" id="codes-issue">
          <IssueCodeForm
            today={today}
            defaultUntil={addKstDays(today, 30)}
            maxUntil={addKstDays(today, ISSUE_LIMITS.untilMaxDays)}
          />
        </MonSection>
        <MonSection
          title={`발급한 코드 ${rows.length}개`}
          note={
            rows.length >= LIST_LIMIT ? `최근 ${LIST_LIMIT}개만` : undefined
          }
          id="codes-list"
        >
          {error ? (
            <p className="m-0 text-small text-muted-foreground" role="alert">
              목록을 읽지 못했어요. 00064가 적용됐는지 확인해 주세요.
            </p>
          ) : (
            <CodeList rows={rows} />
          )}
        </MonSection>
      </div>
    </div>
  );
}
