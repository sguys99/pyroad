import { describe, expect, it } from 'vitest';

import {
  dDayLabel,
  lastDayLabel,
  passEndedTitle,
  passStatusCopy,
  trialHudDays,
} from '../copy';

// 2026-12-01 10:00 KST
const NOW = new Date('2026-12-01T01:00:00Z');

describe('이용권 상태 문구 (P14-16)', () => {
  it('D-n: 마지막 날까지 남은 날(오늘 빼고), 마지막 날은 "오늘까지"', () => {
    expect(dDayLabel(14)).toBe('D-13');
    expect(dDayLabel(4)).toBe('D-3');
    expect(dDayLabel(2)).toBe('D-1');
    expect(dDayLabel(1)).toBe('오늘까지');
  });

  it('HUD 는 체험이고 D-3 부터만', () => {
    expect(trialHudDays({ kind: 'trial', daysLeft: 5 })).toBeNull();
    expect(trialHudDays({ kind: 'trial', daysLeft: 4 })).toBe(4);
    expect(trialHudDays({ kind: 'trial', daysLeft: 1 })).toBe(1);
    expect(trialHudDays({ kind: 'pass', daysLeft: 2 })).toBeNull();
    expect(trialHudDays({ kind: 'free', daysLeft: null })).toBeNull();
    expect(trialHudDays(null)).toBeNull();
  });

  it('마지막 날: ends_at 1ms 앞(KST), 올해가 아니면 연도까지', () => {
    // 2026-12-15 00:00 KST 에 끝남 → 12월 14일
    expect(lastDayLabel('2026-12-14T15:00:00Z', NOW)).toBe('12월 14일');
    expect(lastDayLabel('2027-03-01T15:00:00Z', NOW)).toBe('2027년 3월 1일');
  });

  it('무료 / 체험 D-n / 이용권 ~날짜', () => {
    const free = { kind: 'free' as const, endsAt: null, daysLeft: null };
    expect(passStatusCopy({ ...free, usedTrial: false }, NOW)).toEqual({
      title: '무료로 모험하고 있어요',
      detail: '참여코드를 넣으면 모든 책을 펼칠 수 있어요.',
      badge: null,
    });
    expect(passStatusCopy({ ...free, usedTrial: true }, NOW).detail).toMatch(
      /체험은 한 번만/,
    );
    expect(
      passStatusCopy(
        {
          kind: 'trial',
          endsAt: '2026-12-14T15:00:00Z',
          daysLeft: 14,
          usedTrial: true,
        },
        NOW,
      ),
    ).toEqual({
      title: '체험하고 있어요',
      detail: '12월 14일까지 모든 책을 펼칠 수 있어요.',
      badge: 'D-13',
    });
    expect(
      passStatusCopy(
        {
          kind: 'pass',
          endsAt: '2026-12-31T15:00:00Z',
          daysLeft: 31,
          usedTrial: false,
        },
        NOW,
      ),
    ).toEqual({
      title: '이용권이 있어요',
      detail: '12월 31일까지 모든 책을 펼칠 수 있어요.',
      badge: null,
    });
  });

  it('만료 카드 제목', () => {
    expect(passEndedTitle('trial')).toBe('체험이 끝났어요');
    expect(passEndedTitle('pass')).toBe('이용권 기간이 끝났어요');
  });
});
