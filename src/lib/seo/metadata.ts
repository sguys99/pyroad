/**
 * Next 메타데이터 묶음 (P4-10). 루트 기본값과 공개 하위 페이지용 조각.
 *
 * - 공유 미리보기 그림은 `src/app/opengraph-image.tsx`(빌드 때 정적 생성)를 Next가 `og:image`·`twitter:image`로 붙인다.
 *   루트에는 `images`를 적지 않는다(적으면 파일 규칙 이미지를 덮어씀). Next는 하위 페이지가 `openGraph`를 적으면 루트 그림을
 *   물려주지 않으므로 `publicPageMetadata`는 같은 그림을 직접 적는다 (P14-04, 빌드 HTML에서 빠져 있던 것을 확인)
 * - `canonical`·`og:url`은 `'./'` = 각 페이지 자기 주소(쿼리 제외). `metadataBase`가 절대 주소로 바꾼다
 * - 테마 색(`themeColor`)은 메타데이터가 아니라 `viewport` export (Next 14+)
 * - `robots`는 루트에 적지 않는다(기본이 색인 허용). 404는 Next가 `noindex`를 붙이는데 루트에 `index`가 있으면 둘 다 나간다.
 *   색인 제외는 화면별 `robots: { index: false }` + `src/app/robots.ts`
 */
import type { Metadata, Viewport } from 'next';
import { COLOR } from '@/lib/design/tokens';
import { NOTICE_RSS_PATH, NOTICE_RSS_TITLE } from './rss';
import {
  DEFAULT_LOCALE,
  LOCALES,
  OG_IMAGE_ALT,
  SITE_DESCRIPTION,
  SITE_KEYWORDS,
  SITE_NAME,
  SITE_TITLE,
  SITE_TITLE_TEMPLATE,
  languageAlternates,
  resolveSiteUrl,
} from './site';

/** 검색엔진 소유 확인 태그 (P14-02). env가 비었거나 공백뿐이면 태그를 아예 내지 않음 */
function verificationMetadata(): Metadata['verification'] {
  const google = process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION?.trim();
  const naver = process.env.NEXT_PUBLIC_NAVER_SITE_VERIFICATION?.trim();
  if (!google && !naver) return undefined;
  return {
    ...(google ? { google } : {}),
    ...(naver ? { other: { 'naver-site-verification': naver } } : {}),
  };
}

export function rootMetadata(siteUrl: string = resolveSiteUrl()): Metadata {
  const verification = verificationMetadata();
  return {
    ...(verification ? { verification } : {}),
    metadataBase: new URL(siteUrl),
    title: { default: SITE_TITLE, template: SITE_TITLE_TEMPLATE },
    description: SITE_DESCRIPTION,
    applicationName: SITE_NAME,
    keywords: [...SITE_KEYWORDS],
    // Next는 alternates를 합치지 않고 통째로 바꾼다: 하위 페이지가 따로 적으면 canonical·languages·RSS를 함께 적을 것
    alternates: {
      canonical: './',
      languages: languageAlternates('./'),
      types: {
        'application/rss+xml': [
          { url: NOTICE_RSS_PATH, title: NOTICE_RSS_TITLE },
        ],
      },
    },
    openGraph: {
      type: 'website',
      siteName: SITE_NAME,
      locale: LOCALES[DEFAULT_LOCALE].ogLocale,
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      url: './',
    },
    twitter: {
      card: 'summary_large_image',
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
    },
  };
}

/** 브라우저 주소창·작업 표시줄 색 = 단색 바탕 토큰 (랜딩·앱 바탕과 같음) */
export const rootViewport: Viewport = {
  themeColor: COLOR.bg,
};

/**
 * 공개 하위 페이지(약관·공지 등) 메타데이터. 제목은 루트 틀로 "이용약관 - pyRoad"가 되고,
 * 공유 미리보기(og·twitter) 제목·설명도 그 페이지 것으로 맞춘다(`twitter:image`는 Next가 og 그림으로 채움).
 * 그림은 사이트 공통 그림. `ownImage`면 `images`를 적지 않아 그 페이지 폴더의 `opengraph-image.tsx`가 붙는다
 * (적힌 `images`가 파일 규칙 그림을 이기므로) — `/curriculum`·`/curriculum/[world]`·`/parents`
 */
export function publicPageMetadata({
  title,
  description,
  ownImage = false,
}: {
  title: string;
  description: string;
  ownImage?: boolean;
}): Metadata {
  const full = SITE_TITLE_TEMPLATE.replace('%s', () => title);
  return {
    title,
    description,
    openGraph: {
      type: 'website',
      siteName: SITE_NAME,
      locale: LOCALES[DEFAULT_LOCALE].ogLocale,
      title: full,
      description,
      url: './',
      ...(ownImage
        ? {}
        : {
            images: [
              {
                url: '/opengraph-image',
                width: 1200,
                height: 630,
                alt: OG_IMAGE_ALT,
              },
            ],
          }),
    },
    twitter: { card: 'summary_large_image', title: full, description },
  };
}
