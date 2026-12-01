import { Ticket } from 'lucide-react';

import { PassStatusPanel } from '@/components/access/PassStatusPanel';
import { getPassStatus } from '@/lib/access/status';
import { getAuthUser } from '@/lib/supabase/auth';
import { createClient } from '@/lib/supabase/server';

import { SettingsClient } from './SettingsClient';

/**
 * 설정 (P14-16에서 서버 껍질로): 이용권 절만 서버에서 읽어(`getPassStatus`, 본인 행 RLS) 넘기고 나머지는 그대로 클라이언트.
 * 참여코드가 통과하면 `PassLockPanel`의 router.refresh()·API 의 revalidatePath('/settings')로 이 절이 새 상태로 다시 그려짐
 */
export default async function SettingsPage() {
  const { user } = await getAuthUser();
  const status = user
    ? await getPassStatus(await createClient(), user.id)
    : null;
  return (
    <SettingsClient
      pass={
        <section
          id="pass"
          aria-labelledby="pass-title"
          className="mb-6 scroll-mt-4 rounded-2xl bg-card p-4 shadow-card"
          data-surface="raised"
          data-testid="pass-settings"
        >
          <h2
            id="pass-title"
            className="mb-3 flex items-center gap-2 text-lg font-bold text-foreground"
          >
            <Ticket aria-hidden className="h-5 w-5 text-foreground" />
            이용권
          </h2>
          <PassStatusPanel status={status} />
        </section>
      }
    />
  );
}
