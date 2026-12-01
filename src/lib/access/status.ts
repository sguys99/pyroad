import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/types/database';
import { reportServerError } from '@/lib/api/serverError';
import { kstDaysBetween, kstToday, toKstDateKey } from '@/lib/time/kst';

export interface PassStatus {
  /** free: 지금 유효한 이용권 없음 · trial: 가장 늦게 끝나는 이용권이 참여코드 · pass: 그 밖(legacy·purchase·admin) */
  kind: 'free' | 'trial' | 'pass';
  /** 이어 붙인 이용권까지 포함한 끝 (ISO, 이 순간부터 잠김). free 면 null */
  endsAt: string | null;
  /** 남은 날 수, 오늘(KST) 포함 — 마지막 날이 1. free 면 null */
  daysLeft: number | null;
}

type Row = { source: string; starts_at: string; ends_at: string };

/**
 * DB 시계(starts_at = DB now())와 앱 서버 시계의 차이 허용. 방금 넣은 참여코드의 starts_at 이 앱 시계로는 몇 초 미래라
 * 화면이 아직 잠김으로 보이던 문제(로컬 docker DB 가 2초 앞섬, P14-15 e2e). 표시용이라 넉넉히 — 잠금 판단은 SQL 만
 */
export const CLOCK_SKEW_MS = 5 * 60_000;

/** 이용권 행 → 상태 (순수 함수). 유효 판단은 SQL `has_full_access`와 같게 starts_at <= now < ends_at (시작은 `CLOCK_SKEW_MS` 여유) */
export function passStatusFrom(
  rows: Row[],
  now: Date = new Date(),
): PassStatus {
  const t = now.getTime();
  const live = rows.filter((r) => Date.parse(r.ends_at) > t);
  if (!live.some((r) => Date.parse(r.starts_at) <= t + CLOCK_SKEW_MS)) {
    return { kind: 'free', endsAt: null, daysLeft: null };
  }
  // 이어 붙인 이용권(redeem_access_code)은 앞 기간 끝에서 시작하므로 가장 늦은 끝이 실제 끝
  const last = live.reduce((a, b) =>
    Date.parse(b.ends_at) > Date.parse(a.ends_at) ? b : a,
  );
  const end = Date.parse(last.ends_at);
  return {
    kind: last.source === 'access_code' ? 'trial' : 'pass',
    endsAt: new Date(end).toISOString(),
    // ends_at 은 끝을 포함하지 않으므로 1ms 앞이 마지막으로 쓸 수 있는 날
    daysLeft: kstDaysBetween(kstToday(now), toKstDateKey(end - 1)) + 1,
  };
}

/**
 * 학생 본인의 이용권 상태 (설정 > 이용권·HUD, P14-15·16). 표시용 — 잠금 판단은 SQL `is_stage_unlocked`만.
 * `supabase`는 로그인 사용자 클라이언트(본인 행 SELECT RLS), `userId`는 `auth.getUser()`로 확인한 값.
 * 읽지 못하면 null(화면이 판단, 오류는 기록)
 */
export async function getPassStatus(
  supabase: SupabaseClient<Database>,
  userId: string,
  now: Date = new Date(),
): Promise<PassStatus | null> {
  const { data, error } = await supabase
    .from('entitlements')
    .select('source, starts_at, ends_at')
    .eq('user_id', userId)
    .gt('ends_at', now.toISOString());
  if (error) {
    reportServerError(error, { area: 'access', op: 'pass status' });
    return null;
  }
  return passStatusFrom(data ?? [], now);
}
