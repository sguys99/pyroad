// 약관·처리방침 시행일이 자리표시인 채로 운영에 나가지 않게 막는다 (P14-21). postbuild 에서 돈다.
// Vercel Production 빌드(VERCEL_ENV=production)에서만 실패하고, 로컬·CI·Preview 는 경고만 한다.
// 확정 방법: src/lib/legal/meta.ts 의 PASS_TERMS_DATE 를 실제 공지·배포일로, PASS_TERMS_DATE_CONFIRMED = true (v1.4 런북)
//
//   npx tsx scripts/release/check-legal-date.ts

import {
  PASS_TERMS_DATE,
  PASS_TERMS_DATE_CONFIRMED,
} from '../../src/lib/legal/meta';

if (!PASS_TERMS_DATE_CONFIRMED) {
  const msg = `약관·처리방침 시행일 ${PASS_TERMS_DATE}이 아직 자리표시입니다 (src/lib/legal/meta.ts PASS_TERMS_DATE_CONFIRMED).`;
  if (process.env.VERCEL_ENV === 'production') {
    console.error(`✖ ${msg} 실제 배포일로 확정한 뒤 다시 배포하세요.`);
    process.exit(1);
  }
  console.warn(`⚠ ${msg} 운영 배포 전에 확정해야 합니다.`);
}
