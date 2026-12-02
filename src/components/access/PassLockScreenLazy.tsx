'use client';

import dynamic from 'next/dynamic';

// 잠금 안내(참여코드·보호자 공유)는 드물게만 뜬다. 서버 페이지가 바로 import 하면 퀘스트 첫 로드 JS에 늘 실려
// 라우트 JS 예산(350KB, §2.10)을 넘었음(P14-22, B104와 같은 이유). ssr: false라 서버 HTML에 preload 스크립트도 없음(CSP nonce)
export const PassLockScreenLazy = dynamic(
  () => import('./PassLockScreen').then((m) => m.PassLockScreen),
  { ssr: false },
);
