/**
 * 랜딩 구조화 데이터 (P4-10, schema.org JSON-LD). `src/components/landing/StructuredData.tsx`가 `<script type="application/ld+json">`로 싣는다.
 *
 * 사실만 적는다:
 * - `WebSite` + `WebApplication`(웹 브라우저에서 쓰는 학습 앱). 회사·학교가 아니므로 `EducationalOrganization`은 쓰지 않는다
 * - `Organization`: 검색엔진이 서비스 이름·로고·공식 주소를 알아보게 하는 브랜드 정보라 이름·로고·주소만 적는다 (P14-04)
 * - 값: 이용권을 켜면(B막, `PASS_ENABLED`) 무료 범위(0원) + 이용권 2종(`products.ts`) `Offer`. 아직 팔지 않아 `availability`는
 *   적지 않는다(C막에서). 일부만 무료라 `isAccessibleForFree`(참/거짓 하나)는 빼고 0원 Offer 로 말한다.
 *   꺼져 있으면 A막 그대로: 약관 제11조("서비스는 무료") → `isAccessibleForFree` + 가격 0 `Offer`
 * - 대상: 초등학생(온보딩 학년 1~6). 나이는 한국 초등학교 1~6학년 만 나이 대략 7~12세
 * - 운영자는 개인 개발자(§12-Q37)지만 **실명·이메일은 넣지 않는다**: 공개 정보 원칙(§2.6)과 검색 노출 범위를 줄이려고.
 *   운영자 정보는 약관·처리방침 화면에만 있다
 */
import { PASS_ENABLED } from '@/lib/access/flags';
import { PASS_PRODUCTS } from '@/lib/access/products';
import {
  DEFAULT_LOCALE,
  LOCALES,
  OG_IMAGE_ALT,
  SITE_DESCRIPTION,
  SITE_NAME,
  absoluteUrl,
} from './site';

export type JsonLd = Record<string, unknown>;

/** 서비스 브랜드 (랜딩·커리큘럼 공용) */
export function organization(siteUrl: string): JsonLd {
  const home = absoluteUrl('/', siteUrl);
  return {
    '@type': 'Organization',
    '@id': `${home}/#organization`,
    name: SITE_NAME,
    url: home,
    // 정적 PNG(`src/app/pwa/[file]`). manifest를 import하면 랜딩 글꼴 검사가 그 문구까지 모으므로 글자로 적고 테스트가 대조
    logo: absoluteUrl('/pwa/icon-512.v1.png', siteUrl),
  };
}

export function buildStructuredData(siteUrl: string): JsonLd {
  const home = absoluteUrl('/', siteUrl);
  const websiteId = `${home}/#website`;
  const organizationId = `${home}/#organization`;
  const appId = `${home}/#app`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': websiteId,
        url: home,
        name: SITE_NAME,
        alternateName: ['파이로드', '파이뱀'],
        description: SITE_DESCRIPTION,
        inLanguage: LOCALES[DEFAULT_LOCALE].inLanguage,
        publisher: { '@id': organizationId },
      },
      organization(siteUrl),
      {
        '@type': 'WebApplication',
        '@id': appId,
        url: home,
        name: SITE_NAME,
        description: SITE_DESCRIPTION,
        inLanguage: LOCALES[DEFAULT_LOCALE].inLanguage,
        isPartOf: { '@id': websiteId },
        applicationCategory: 'EducationalApplication',
        operatingSystem: '웹 브라우저',
        browserRequirements:
          'JavaScript와 WebAssembly를 지원하는 최신 웹 브라우저',
        image: {
          '@type': 'ImageObject',
          url: absoluteUrl('/opengraph-image', siteUrl),
          width: 1200,
          height: 630,
          caption: OG_IMAGE_ALT,
        },
        ...(PASS_ENABLED
          ? {
              offers: [
                { name: '무료 범위', price: 0 },
                ...PASS_PRODUCTS.map((p) => ({
                  name: `${p.months}개월 이용권`,
                  price: p.price,
                })),
              ].map(({ name, price }) => ({
                '@type': 'Offer',
                name,
                price: String(price),
                priceCurrency: 'KRW',
                url: absoluteUrl('/pricing', siteUrl),
              })),
            }
          : {
              isAccessibleForFree: true,
              offers: { '@type': 'Offer', price: '0', priceCurrency: 'KRW' },
            }),
        teaches: '파이썬 프로그래밍 기초',
        audience: {
          '@type': 'EducationalAudience',
          educationalRole: 'student',
          audienceType: '초등학생',
        },
        typicalAgeRange: '7-12',
      },
    ],
  };
}

/**
 * JSON-LD 문자열. `<script>` 안에 넣으므로 `<`·`>`·`&`와 줄 구분 문자(U+2028·2029)를 유니코드 이스케이프로 바꿔
 * `</script>`로 블록이 끝나거나 HTML로 해석될 틈을 없앤다(값은 지금 모두 코드 상수지만 나중을 위해).
 */
export function serializeJsonLd(data: JsonLd): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
