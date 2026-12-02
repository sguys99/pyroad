'use client';

import { useEffect } from 'react';

import { REDEEM_COOKIE } from '@/lib/access/codeFormat';

/** `/redeem` 화면이 열리면 바로가기 쿠키를 지움 (P14-16) — 미들웨어가 `/world`에서 또 되돌리지 않게. 서버 컴포넌트는 쿠키를 못 지움 */
export function ClearRedeemCookie() {
  useEffect(() => {
    document.cookie = `${REDEEM_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
  }, []);
  return null;
}
