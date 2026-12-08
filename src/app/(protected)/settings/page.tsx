import { Ticket } from 'lucide-react';

import { PassStatusPanel } from '@/components/access/PassStatusPanel';
import { AccountManagementSection } from '@/components/profile/AccountManagementSection';
import { getPassStatus } from '@/lib/access/status';
import { getAuthUser } from '@/lib/supabase/auth';
import { createClient } from '@/lib/supabase/server';
import { getStageStatuses } from '@/lib/world/getStageStatuses';

import { SettingsClient } from './SettingsClient';

/**
 * 설정 (P14-16에서 서버 껍질로): 이용권 절과 계정 관리(B151)의 스테이지 목록만 서버에서 읽어(본인 행 RLS) 넘기고 나머지는 그대로 클라이언트.
 * 참여코드가 통과하면 `PassLockPanel`의 router.refresh()·API 의 revalidatePath('/settings')로 이 절이 새 상태로 다시 그려짐
 */
export default async function SettingsPage() {
  const { user } = await getAuthUser();
  const supabase = await createClient();
  // 계정 관리(B151, 전에는 프로필)의 "진행 기록 지우기" 범위: 스테이지 순서 + 내가 푼 퀘스트가 있는지 (본인 행 RLS)
  const [status, stagesRes, progressRes] = user
    ? await Promise.all([
        getPassStatus(supabase, user.id),
        supabase
          .from('stages')
          .select(
            'id, world_id, order, title, theme_name, description, is_final, is_free, free_quests, created_at, world:worlds(order), quests(id, order, quest_type)',
          ),
        supabase
          .from('user_progress')
          .select('quest_id, status, best_stars')
          .eq('user_id', user.id),
      ])
    : [null, null, null];
  const progress = progressRes?.data ?? [];
  const completed = new Set(
    progress.filter((p) => p.status === 'completed').map((p) => p.quest_id),
  );
  const stages = getStageStatuses(stagesRes?.data ?? [], progress).map((s) => ({
    id: s.id,
    order: s.order,
    title: s.title,
    hasProgress: s.quests.some((q) => completed.has(q.id)),
  }));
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
      account={<AccountManagementSection stages={stages} />}
    />
  );
}
