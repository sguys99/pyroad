/**
 * 베타 지표 (P14-19) — `beta_summary`(00067, service_role 전용) 결과 모양과 C막 판단 기준. 브라우저 번들(카탈로그)에도 들어가므로 서버 의존성 없음.
 * 정의·분모·주의점은 docs/monitoring.md "베타"
 */
import { ratio } from './metrics';

export interface BetaSummary {
  generated_at: string;
  today: string;
  codes: {
    codes: number;
    receiving: number;
    redeemed: number;
    remaining: number;
  };
  trial: {
    households: number;
    window_done: number;
    /** 14일이 다 지난 체험자가 없으면 null */
    active_days_median: number | null;
    expired_cohort: number;
    expired_back: number;
  };
  /** 무료가 아닌 첫 스테이지 (00068: 맛보기 스테이지면 맛보기보다 많이 진행해야 들어섬). 모두 무료면 null */
  paid_stage: {
    world: number;
    stage: number;
    title: string;
    /** 그 스테이지 맛보기 퀘스트 수 (00068 전 DB 에는 없음) */
    free_quests?: number;
    entered: number;
  } | null;
  feedback: {
    guardian: {
      respondents: number;
      satisfaction_avg: number | null;
      none: number;
      '3m': number;
      '12m': number;
      other: number;
    };
    student: { respondents: number; satisfaction_avg: number | null };
  };
}

/**
 * C막(결제 연결) 진행 판단 기준 (§12-Q91). 숫자는 여기 한 곳 — 회고 때 바꾸면 화면·문서가 따라감.
 * households: 체험 가정(참여코드 사용 기록) 수, willingRate: 보호자 지불 의향 "있음"(3개월·12개월·다른 금액) 비율
 */
export const BETA_CRITERIA = { households: 20, willingRate: 0.3 } as const;

export interface BetaDecision {
  households: { value: number; met: boolean };
  willing: { n: number; d: number; rate: number | null; met: boolean };
  met: boolean;
}

/** 판단 기준 충족 여부. 지불 의향은 보호자마다 가장 최근 답 */
export function betaDecision(s: BetaSummary): BetaDecision {
  const g = s.feedback.guardian;
  const n = g['3m'] + g['12m'] + g.other;
  const rate = ratio(n, g.respondents);
  const households = {
    value: s.trial.households,
    met: s.trial.households >= BETA_CRITERIA.households,
  };
  const willing = {
    n,
    d: g.respondents,
    rate,
    met: rate !== null && rate >= BETA_CRITERIA.willingRate,
  };
  return { households, willing, met: households.met && willing.met };
}
