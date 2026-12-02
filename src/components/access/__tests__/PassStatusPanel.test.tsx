// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { PassStatusPanel } from '../PassStatusPanel';
import { PassExpiredCard } from '../PassExpiredCard';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/components/providers/soundContext', () => ({
  useSfx: () => vi.fn(),
}));
vi.mock('@/lib/confetti', () => ({ fireConfetti: vi.fn() }));
vi.mock('@/components/profile/MyLook', () => ({ MyPybaemStatic: () => null }));

// 설정 > 이용권·/redeem (P14-16): 상태 줄 + 코드 칸(체험을 쓰면 없음) + 보호자님께(이용권이 넉넉하면 없음), 코드는 채우기만

afterEach(cleanup);

const NOW = new Date('2026-12-01T01:00:00Z');
const base = { endsAt: null, daysLeft: null, usedTrial: false, ended: null };

describe('PassStatusPanel', () => {
  it('무료 + 바로가기 코드: 입력칸에 채워 두고 제출하지 않음', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(
      <PassStatusPanel
        status={{ ...base, kind: 'free' }}
        initialCode="PY7K-M2QR"
        now={NOW}
      />,
    );
    expect(screen.getByTestId('pass-code-input')).toHaveValue('PY7K-M2QR');
    expect(screen.getByTestId('pass-guardian')).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('체험을 쓴 학생: 코드 칸 대신 안내, 보호자님께는 있음', () => {
    render(
      <PassStatusPanel
        status={{ ...base, kind: 'free', usedTrial: true }}
        now={NOW}
      />,
    );
    expect(screen.queryByTestId('pass-code-input')).toBeNull();
    expect(screen.getByText(/체험은 한 번만/)).toBeInTheDocument();
    expect(screen.getByTestId('pass-guardian')).toBeInTheDocument();
  });

  it('체험 중: D-n 알약', () => {
    render(
      <PassStatusPanel
        status={{
          ...base,
          kind: 'trial',
          usedTrial: true,
          endsAt: '2026-12-04T15:00:00Z',
          daysLeft: 4,
        }}
        now={NOW}
      />,
    );
    expect(screen.getByTestId('pass-status-badge')).toHaveTextContent('D-3');
  });

  it('이용권이 넉넉하고 체험을 썼으면 몸통 없음', () => {
    render(
      <PassStatusPanel
        status={{
          ...base,
          kind: 'pass',
          usedTrial: true,
          endsAt: '2027-03-01T15:00:00Z',
          daysLeft: 91,
        }}
        now={NOW}
      />,
    );
    expect(screen.getByText('이용권이 있어요')).toBeInTheDocument();
    expect(screen.queryByTestId('pass-guardian')).toBeNull();
    expect(screen.queryByTestId('pass-code-input')).toBeNull();
  });
});

describe('PassExpiredCard (P14-16)', () => {
  it('보이면 본 기록 한 번, 다시 그려 null 이 와도 남음', () => {
    const onSeen = vi.fn();
    const ended = { kind: 'trial' as const, endsAt: '2026-11-30T15:00:00Z' };
    const { rerender } = render(
      <PassExpiredCard ended={ended} usedTrial onSeen={onSeen} />,
    );
    expect(screen.getByText('체험이 끝났어요')).toBeInTheDocument();
    rerender(<PassExpiredCard ended={null} usedTrial onSeen={onSeen} />);
    expect(screen.getByTestId('pass-expired')).toBeInTheDocument();
    expect(onSeen).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('pass-expired-open')).toHaveTextContent(
      '보호자님께 보여 주기',
    );
  });

  it('없으면 그리지 않고 기록도 안 함', () => {
    const onSeen = vi.fn();
    render(<PassExpiredCard ended={null} usedTrial={false} onSeen={onSeen} />);
    expect(screen.queryByTestId('pass-expired')).toBeNull();
    expect(onSeen).not.toHaveBeenCalled();
  });
});
