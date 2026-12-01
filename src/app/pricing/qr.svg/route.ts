import { renderSVG } from 'uqr';

import { absoluteUrl } from '@/lib/seo/site';
import { pricingPath } from '@/lib/analytics/events';

/**
 * 보호자용 이용 안내(`/pricing`) QR (§12-Q104 ③, P14-15). 학생 잠금 시트의 "보호자님께 보여 주기"가 `<img>`로 싣는다 —
 * 아이 태블릿 화면을 보호자 휴대폰으로 찍어 바로 열게. 주소가 고정이라 빌드 때 한 번 만들고(force-static) 클라이언트 JS 는 늘지 않음.
 * 흰 바탕·검은 칸 그대로(어두운 화면에서도 스캔되게, 라이브러리 기본색). `/pricing`은 이용권을 켜기 전(PASS_ENABLED)엔 404 — 그림은 미리 둠.
 * 주소에 `?from=qr`(분석 `pricing_view` 출처, P14-19 — 페이지가 읽고 주소창에서 지움)
 */
export const dynamic = 'force-static';

export function GET() {
  const svg = renderSVG(absoluteUrl(pricingPath('qr')), {
    border: 2,
    pixelSize: 1,
    ecc: 'M',
  });
  return new Response(svg, {
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}
