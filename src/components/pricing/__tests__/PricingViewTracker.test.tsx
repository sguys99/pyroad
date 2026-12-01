// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

const track = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics/track', () => ({ track }));

import { PricingViewTracker, pricingFromOf } from '../PricingViewTracker';

afterEach(() => {
  cleanup();
  track.mockReset();
  window.history.replaceState(null, '', '/');
});

describe('pricing_view (P14-19)', () => {
  it.each([
    ['?from=lock', 'lock'],
    ['?from=qr', 'qr'],
    ['?from=report&x=1', 'report'],
    ['', 'direct'],
    ['?from=kid@example.com', 'direct'],
    ['?from=LOCK', 'direct'],
  ])('%s → %s (모르는 값은 direct, 자유 문자열을 보내지 않음)', (q, from) => {
    expect(pricingFromOf(q)).toBe(from);
  });

  it('한 번 보내고 주소창에서 from 만 지움', () => {
    window.history.replaceState(null, '', '/pricing?from=lock#faq');
    render(<PricingViewTracker />);
    expect(track).toHaveBeenCalledWith('pricing_view', { from: 'lock' });
    expect(
      window.location.pathname + window.location.search + window.location.hash,
    ).toBe('/pricing#faq');
  });
});
