import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/types/database';
import { reportServerError } from '@/lib/api/serverError';
import { PASS_PRODUCTS, won } from '@/lib/access/products';
import { passStatusFrom, type PassStatus } from '@/lib/access/status';
import {
  kstDaysBetween,
  kstStartOfDay,
  kstToday,
  toKstDateKey,
} from '@/lib/time/kst';
import {
  SURVEY_FROM_TRIAL_DAY,
  type BetaRole,
  type Willingness,
} from './betaFeedback';

type Row = { source: string; starts_at: string; ends_at: string };

/**
 * 설문을 받는 때 (계획서 B막: 체험 10일째부터·만료 뒤). 화면(보호자 리포트)과 API 가 같은 함수로 판단.
 * - 체험 중(`trial`): 참여코드 이용권의 첫날(KST)을 1일째로 세어 10일째부터. 체험은 한 사람에 한 번이라 access_code 행은 하나
 * - 만료 뒤: 지금 무료이고 끝난 이용권(체험·유예·구매)이 있음
 * - 이용권(legacy·구매) 쓰는 중·이용권을 받은 적 없음: 받지 않음
 */
export function surveyOpen(
  status: PassStatus,
  rows: Row[],
  now: Date,
): boolean {
  if (status.kind === 'free') return status.ended !== null;
  if (status.kind !== 'trial') return false;
  const trial = rows.find((r) => r.source === 'access_code');
  if (!trial) return false;
  const day =
    kstDaysBetween(toKstDateKey(Date.parse(trial.starts_at)), kstToday(now)) +
    1;
  return day >= SURVEY_FROM_TRIAL_DAY;
}

export interface BetaSurveyState {
  status: PassStatus;
  open: boolean;
  /** 오늘(KST) 이 역할로 이미 보냄 */
  sentToday: boolean;
}

/**
 * 학생(`userId`, 서버가 확인한 id)의 이용권 상태 + 설문 받을 때인지 + 오늘 보냈는지. `admin`은 service_role(보호자는 로그인이 없음).
 * 못 읽으면 null(오류 기록) — 화면은 이용권 칸·설문을 숨기고 API 는 500
 */
export async function loadBetaSurvey(
  admin: SupabaseClient<Database>,
  userId: string,
  role: BetaRole,
  now: Date = new Date(),
): Promise<BetaSurveyState | null> {
  const [pass, sent] = await Promise.all([
    admin
      .from('entitlements')
      .select('source, starts_at, ends_at')
      .eq('user_id', userId),
    admin
      .from('beta_feedback')
      .select('id')
      .eq('user_id', userId)
      .eq('role', role)
      .gte('created_at', kstStartOfDay(kstToday(now)).toISOString())
      .limit(1),
  ]);
  const error = pass.error ?? sent.error;
  if (error) {
    reportServerError(error, { area: 'beta-feedback', op: 'load' });
    return null;
  }
  const rows = pass.data ?? [];
  const status = passStatusFrom(rows, now);
  return {
    status,
    open: surveyOpen(status, rows, now),
    sentToday: (sent.data ?? []).length > 0,
  };
}

/** 지불 의향 보기 글자. 금액은 `PASS_PRODUCTS`에서 (글자로 적지 않음) */
function productLabel(months: number): string {
  const p = PASS_PRODUCTS.find((x) => x.months === months);
  return p
    ? `${months}개월 이용권 ${won(p.price)}이면 쓰겠습니다`
    : `${months}개월 이용권이면 쓰겠습니다`;
}

export const WILLINGNESS_LABELS: Record<Willingness, string> = {
  none: '지금은 쓸 생각이 없습니다',
  '3m': productLabel(3),
  '12m': productLabel(12),
  other: '다른 값이라면 생각해 보겠습니다',
};
