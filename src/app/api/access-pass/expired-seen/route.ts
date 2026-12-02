import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { reportServerError } from '@/lib/api/serverError';
import { getPassStatus } from '@/lib/access/status';
import { trackServerEvent } from '@/lib/analytics/server';

/**
 * 만료 카드 본 기록 (P14-16). 월드맵의 "체험이 끝났어요" 카드가 보인 순간 보낸다 — 본문 없음.
 *
 * - 사용자는 `auth.getUser()`로 확인한 id 만. 어떤 이용권을 봤는지는 서버가 다시 계산(`getPassStatus().ended.endsAt`) — 클라이언트 값을 받지 않음
 * - 쓰기는 service_role `patch_user_settings`(00065, 키 `pass`)만 → `users.settings.pass.expiredSeen`. 다음에 또 끝나면 ends_at 이 달라 다시 한 번
 * - 무효화하지 않음: 카드는 이 방문 동안 화면에 남고(첫 값을 붙잡음) 다음 방문은 새로 렌더. 실패해도 다음 방문에 한 번 더 보일 뿐
 * - 분석 이벤트 `pass_expired_view`(P14-19): 기록에 성공하면 kind 만, 끝난 이용권 하나에 한 번(dedupe = ends_at 초)
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const status = await getPassStatus(supabase, user.id);
  const ended = status?.ended;
  if (!ended) return NextResponse.json({ recorded: false });

  const { error } = await createAdminClient().rpc('patch_user_settings', {
    p_user_id: user.id,
    p_patch: { pass: { expiredSeen: ended.endsAt } },
  });
  if (error) {
    reportServerError(error, { area: 'access', op: 'record expired seen' });
    return NextResponse.json({ error: '기록하지 못했어요.' }, { status: 500 });
  }
  trackServerEvent({
    headers: request.headers,
    userId: user.id,
    name: 'pass_expired_view',
    props: { kind: ended.kind },
    path: '/world',
    dedupeKey: `pass_expired_view:${Math.floor(Date.parse(ended.endsAt) / 1000)}`,
  });
  return NextResponse.json({ recorded: true });
}
