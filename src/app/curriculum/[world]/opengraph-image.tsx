import { ImageResponse } from 'next/og';
import { CURRICULUM } from '@/lib/curriculum/curriculum';
import { loadShareCardFonts } from '@/lib/share-card/fonts';
import { worldOg } from '@/lib/share-card/pageOg';
import { SiteOgCard } from '@/lib/share-card/site';
import { CARD } from '@/lib/share-card/tokens';

// `/curriculum/[world]` 공유 미리보기: 사이트 그림과 같은 틀에 그 월드 이름·개수. 월드마다 빌드 때 정적 생성
export const dynamic = 'force-static';
export const dynamicParams = false;
export const runtime = 'nodejs';

export function generateStaticParams() {
  return CURRICULUM.map((w) => ({ world: w.slug }));
}

// 대체 글은 월드마다 바꿀 수 없어(파일 하나에 값 하나) 그림 구성을 적는다
export const alt =
  '월드 이름과 스테이지·퀘스트 개수를 적은 커리큘럼 그림. 초록 언덕 지도 위에서 손을 흔드는 뱀 캐릭터 파이뱀';
export const size = { width: CARD.width, height: CARD.height };
export const contentType = 'image/png';

export default async function OpengraphImage({
  params,
}: {
  params: { world: string };
}) {
  return new ImageResponse(<SiteOgCard text={worldOg(params.world)} />, {
    ...size,
    fonts: await loadShareCardFonts(),
  });
}
