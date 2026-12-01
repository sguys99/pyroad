'use client';

import { useEffect } from 'react';
import { PRICING_FROM, type PricingFrom } from '@/lib/analytics/events';
import { track } from '@/lib/analytics/track';

/** `?from=` 값 → 출처. 없거나 모르는 값은 direct (자유 문자열을 보내지 않음) */
export function pricingFromOf(search: string): PricingFrom {
  const raw = new URLSearchParams(search).get('from');
  return (PRICING_FROM as readonly string[]).includes(raw ?? '')
    ? (raw as PricingFrom)
    : 'direct';
}

/**
 * 이용 안내 `/pricing`을 본 것을 남긴다 (P14-19 `pricing_view`). 그리는 것은 없음.
 * 정적 페이지라 서버가 쿼리를 읽지 않고(읽으면 동적 렌더가 됨) 브라우저가 `?from=`을 읽는다.
 * 읽은 뒤 주소창에서 `from`을 지운다 — 보호자가 주소를 다시 퍼뜨려도 처음 출처로 세지 않게 (canonical 은 원래 `/pricing`)
 */
export function PricingViewTracker() {
  useEffect(() => {
    const url = new URL(window.location.href);
    track('pricing_view', { from: pricingFromOf(url.search) });
    if (!url.searchParams.has('from')) return;
    url.searchParams.delete('from');
    window.history.replaceState(window.history.state, '', url);
  }, []);
  return null;
}
