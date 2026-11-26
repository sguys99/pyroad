import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { PricingGuide } from '@/components/pricing/PricingGuide';
import { PRICING_META } from '@/components/pricing/copy';
import { PASS_ENABLED } from '@/lib/access/flags';
import { publicPageMetadata } from '@/lib/seo/metadata';

export const metadata: Metadata = PASS_ENABLED
  ? publicPageMetadata(PRICING_META)
  : {};

/**
 * 이용 안내 (P14-07). 이용권을 켜면 정적 페이지(`STATIC_PAGE_PATHS`), 꺼져 있으면 404(§12-Q102).
 * 404를 빌드 때 HTML로 굳히면 nonce가 없어 스크립트가 막히므로 꺼져 있을 때만 요청마다 렌더한다 (`[...missing]`과 같은 까닭)
 */
export default async function PricingPage() {
  if (!PASS_ENABLED) {
    await connection();
    notFound();
  }
  return <PricingGuide />;
}
