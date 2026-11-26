import { ImageResponse } from 'next/og';
import { loadShareCardFonts } from '@/lib/share-card/fonts';
import { CURRICULUM_OG, pageOgAlt } from '@/lib/share-card/pageOg';
import { SiteOgCard } from '@/lib/share-card/site';
import { CARD } from '@/lib/share-card/tokens';

// `/curriculum` 공유 미리보기: 사이트 그림(`src/app/opengraph-image.tsx`)과 같은 틀에 이 페이지 글. 빌드 때 정적 생성
export const dynamic = 'force-static';
export const runtime = 'nodejs';

export const alt = pageOgAlt(CURRICULUM_OG);
export const size = { width: CARD.width, height: CARD.height };
export const contentType = 'image/png';

export default async function OpengraphImage() {
  return new ImageResponse(<SiteOgCard text={CURRICULUM_OG} />, {
    ...size,
    fonts: await loadShareCardFonts(),
  });
}
