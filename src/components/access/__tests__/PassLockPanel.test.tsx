// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { PassLockPanel } from '../PassLockPanel';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/components/providers/soundContext', () => ({
  useSfx: () => vi.fn(),
}));
vi.mock('@/lib/confetti', () => ({ fireConfetti: vi.fn() }));
const track = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics/track', () => ({ track }));
const copyText = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/lib/share-card/share', async (orig) => ({
  ...(await orig<typeof import('@/lib/share-card/share')>()),
  copyText,
}));

// 이용권 잠금 몸통 (P14-15): 자동 하이픈·형식 검사·결과 문구·성공 뒤 새로 받기, 보호자 QR·주소. 가격·결제는 없음

afterEach(() => {
  cleanup();
  refresh.mockReset();
  track.mockReset();
  copyText.mockClear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const input = () => screen.getByTestId('pass-code-input') as HTMLInputElement;

describe('PassLockPanel', () => {
  it('입력하면서 대문자 XXXX-XXXX, 형식이 틀리면 요청 없이 안내', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(<PassLockPanel />);
    fireEvent.change(input(), { target: { value: 'abcdefg' } });
    expect(input().value).toBe('ABCD-EFG');
    fireEvent.click(screen.getByTestId('pass-code-submit'));
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByTestId('pass-code-message')).toHaveTextContent(
      '코드를 다시 확인해 볼까요?',
    );
    expect(input()).toHaveAttribute('aria-invalid', 'true');
  });

  it('API 실패 문구를 그대로 보여 줌', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ ok: false, message: '이 코드는 다 쓰였어요' }),
      }),
    );
    render(<PassLockPanel />);
    fireEvent.change(input(), { target: { value: 'ABCD-EFGH' } });
    fireEvent.click(screen.getByTestId('pass-code-submit'));
    expect(await screen.findByText('이 코드는 다 쓰였어요')).toBeVisible();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('성공: 마지막 날 안내 → 잠시 뒤 onUnlocked + 화면 새로 받기', async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        result: 'ok',
        // 끝(제외) = 12월 15일 0시 KST → 마지막 날 12월 14일
        endsAt: '2026-12-14T15:00:00.000Z',
      }),
    });
    vi.stubGlobal('fetch', fetch);
    const onUnlocked = vi.fn();
    render(<PassLockPanel onUnlocked={onUnlocked} />);
    fireEvent.change(input(), { target: { value: 'abcd efgh' } });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(screen.getByTestId('pass-code-submit'));
    await waitFor(() =>
      expect(screen.getByTestId('pass-code-message')).toHaveTextContent(
        '12월 14일까지 모든 책을 펼칠 수 있어요',
      ),
    );
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      code: 'ABCD-EFGH',
    });
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(onUnlocked).toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });

  it('보호자님께: /pricing QR 그림과 주소 복사, 가격·결제 글자는 없음', () => {
    render(<PassLockPanel />);
    expect(screen.getByTestId('pass-qr')).toHaveAttribute(
      'src',
      '/pricing/qr.svg',
    );
    expect(screen.getByTestId('pass-share-copy')).toBeVisible();
    expect(document.body.textContent).not.toMatch(/원|결제|구매|가격/);
  });

  it('분석 (P14-19): 잠금 자리를 주면 그릴 때 pass_lock_view 한 번, 설정 몸통은 안 보냄', () => {
    render(<PassLockPanel view={{ world: 1, stage: 4 }} />);
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('pass_lock_view', {
      world: 1,
      stage: 4,
    });
    cleanup();
    track.mockReset();
    render(<PassLockPanel from="settings" />);
    expect(track).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, 'lock'],
    ['settings', 'settings'],
    ['expired', 'expired'],
  ] as const)(
    '보호자님께 주소에 출처 ?from= (from=%s → %s)',
    async (from, expected) => {
      render(<PassLockPanel from={from} />);
      fireEvent.click(screen.getByTestId('pass-share-copy'));
      await waitFor(() =>
        expect(copyText).toHaveBeenCalledWith(
          `${window.location.origin}/pricing?from=${expected}`,
        ),
      );
    },
  );
});
