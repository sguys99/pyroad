// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { BetaSection } from '../BetaSection';
import { sampleBeta } from '@/lib/monitoring/sample';
import { betaDecision, BETA_CRITERIA } from '@/lib/monitoring/beta';

afterEach(cleanup);

describe('betaDecision — C막 판단 기준 (P14-19, §12-Q91)', () => {
  it('가정 수·지불 의향 “있음”(3m·12m·other) 비율, 둘 다 채워야 충족', () => {
    const s = sampleBeta(); // 14가정 · 있음 5/8
    expect(betaDecision(s)).toEqual({
      households: { value: 14, met: false },
      willing: { n: 5, d: 8, rate: 5 / 8, met: true },
      met: false,
    });
    s.trial.households = BETA_CRITERIA.households;
    expect(betaDecision(s).met).toBe(true);
    s.feedback.guardian = {
      ...s.feedback.guardian,
      none: 8,
      '3m': 1,
      '12m': 1,
      other: 0,
      respondents: 10,
    };
    expect(betaDecision(s).willing).toMatchObject({
      n: 2,
      rate: 0.2,
      met: false,
    });
  });

  it('보호자 응답이 없으면 비율 없음·미충족', () => {
    const s = sampleBeta();
    s.feedback.guardian = {
      respondents: 0,
      satisfaction_avg: null,
      none: 0,
      '3m': 0,
      '12m': 0,
      other: 0,
    };
    expect(betaDecision(s).willing).toEqual({
      n: 0,
      d: 0,
      rate: null,
      met: false,
    });
  });
});

describe('BetaSection (P14-19)', () => {
  it('판단 기준 표·체험 숫자·무료 다음 스테이지·설문 분포, 사람 단위 정보 없음', () => {
    render(<BetaSection data={sampleBeta()} />);
    const table = screen.getByRole('table', { name: 'C막 판단 기준' });
    expect(within(table).getByText('14곳')).toBeVisible();
    expect(within(table).getByText('62.5%')).toBeVisible();
    expect(screen.getByTestId('beta-decision')).toHaveTextContent('미충족');
    expect(screen.getByText('1권 4단계 진입')).toBeVisible();
    expect(screen.getByText('5일')).toBeVisible();
    const bars = screen.getByRole('list', { name: '보호자 지불 의향' });
    expect(within(bars).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByRole('link', { name: /코드별/ })).toHaveAttribute(
      'href',
      '/admin/codes',
    );
    expect(screen.getByRole('link', { name: /의견 글/ })).toHaveAttribute(
      'href',
      '/admin/feedback',
    );
  });

  it('비어 있는 DB: 중앙값·비율은 —, 무료 스테이지가 없으면 그 칸은 수집 안 함', () => {
    const s = sampleBeta();
    s.trial = {
      households: 0,
      window_done: 0,
      active_days_median: null,
      expired_cohort: 0,
      expired_back: 0,
    };
    s.paid_stage = null;
    render(<BetaSection data={s} />);
    expect(screen.getByText('무료 스테이지 없음')).toBeVisible();
    expect(screen.getByTestId('beta-decision')).toHaveTextContent('미충족');
  });

  it('집계를 못 읽으면 안내만', () => {
    render(<BetaSection data={null} />);
    expect(screen.getByRole('alert')).toHaveTextContent('00067');
  });
});
