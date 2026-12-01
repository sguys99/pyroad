// 이용권 잠금 안내·상태 문구 (P14-15·16). 서버·클라이언트 컴포넌트가 같이 읽어서 'use client' 파일 밖에 둔다

import type { PassStatus } from '@/lib/access/status';
import { formatKstDate, kstToday, toKstDateKey } from '@/lib/time/kst';

/** 파이뱀이 하는 말 (계획서 B막 "잠금 시트") */
export const PASS_LOCK_TITLE = '여기부터는 이용권이 있으면 갈 수 있어요';

/** 무료·만료 학생 모두에게 참인 말 (진도·보상은 그대로, 계획서 "만료되면") */
export const PASS_LOCK_KEEP =
  '지금까지 모은 별, 코인, 작품은 그대로 내 거예요.';

/** 월드맵 노드·책 표지의 짧은 표시 (색만으로 구분하지 않게 자물쇠와 함께) */
export const PASS_REQUIRED_LABEL = '이용권이 필요해요';

/**
 * 체험 D-n (P14-16, 설정·HUD): n = 마지막 날까지 남은 날(오늘 빼고) = `daysLeft`(오늘 포함, 마지막 날 1) − 1.
 * 마지막 날은 "D-0" 대신 "오늘까지"
 */
export function dDayLabel(daysLeft: number): string {
  const d = daysLeft - 1;
  return d <= 0 ? '오늘까지' : `D-${d}`;
}

/** HUD 는 체험 끝이 가까울 때(D-3부터)만 작게 — 매일 뜨는 압박 배너 금지(계획서 B막 "체험 중 HUD") */
export const TRIAL_HUD_FROM_D = 3;

/** HUD 에 보일 체험 남은 날(`daysLeft`), 안 보이면 null */
export function trialHudDays(
  s: Pick<PassStatus, 'kind' | 'daysLeft'> | null | undefined,
): number | null {
  return s?.kind === 'trial' &&
    s.daysLeft !== null &&
    s.daysLeft - 1 <= TRIAL_HUD_FROM_D
    ? s.daysLeft
    : null;
}

/** 쓸 수 있는 마지막 날 (ends_at 은 그 순간부터 잠김 → 1ms 앞). 올해가 아니면 연도까지 */
export function lastDayLabel(endsAt: string, now: Date = new Date()): string {
  const last = toKstDateKey(Date.parse(endsAt) - 1);
  const sameYear = last.slice(0, 4) === kstToday(now).slice(0, 4);
  return formatKstDate(last, sameYear ? 'monthDay' : 'long');
}

/** 설정 > 이용권의 상태 한 줄 (계획서 B막 "설정 > 이용권": 무료 / 체험 D-n / 이용권 ~날짜) */
export function passStatusCopy(
  s: Pick<PassStatus, 'kind' | 'endsAt' | 'daysLeft' | 'usedTrial'>,
  now: Date = new Date(),
): { title: string; detail: string; badge: string | null } {
  if (s.kind === 'free' || !s.endsAt) {
    return {
      title: '무료로 모험하고 있어요',
      detail: s.usedTrial
        ? '체험은 한 번만 할 수 있어서 벌써 썼어요. 더 모험하고 싶으면 보호자님께 보여 주세요.'
        : '참여코드를 넣으면 모든 책을 펼칠 수 있어요.',
      badge: null,
    };
  }
  const until = `${lastDayLabel(s.endsAt, now)}까지 모든 책을 펼칠 수 있어요.`;
  return s.kind === 'trial'
    ? {
        title: '체험하고 있어요',
        detail: until,
        badge: dDayLabel(s.daysLeft ?? 1),
      }
    : { title: '이용권이 있어요', detail: until, badge: null };
}

/** 만료 카드 제목 (P14-16): 체험이 끝났는지, 그 밖의 이용권(legacy 유예·구매)이 끝났는지 */
export function passEndedTitle(kind: 'trial' | 'pass'): string {
  return kind === 'trial' ? '체험이 끝났어요' : '이용권 기간이 끝났어요';
}
