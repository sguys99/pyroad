/**
 * 사이트 SEO 기본값 (P4-10). 루트 메타데이터(`src/app/layout.tsx`)·`robots.ts`·`sitemap.ts`·OG 이미지·구조화 데이터가 함께 쓴다.
 *
 * - 문구는 아이와 보호자가 모두 읽는 쉬운 한국어, **사실만**(무료로 시작·초등학생·웹 브라우저에서 진짜 파이썬 실행).
 *   이용권이 생긴 뒤(B막)에도 맞는 말이어야 해서 "모두 무료"라고 쓰지 않는다 (P14-04).
 *   운영자 실명·이메일은 넣지 않는다(공개 정보 원칙 §2.6, 운영자 정보는 약관·처리방침 화면에만 §12-Q37)
 * - 주소는 `NEXT_PUBLIC_SITE_URL`(선택). 없거나 잘못되면 운영 주소. 정적 페이지는 빌드 때 값이 들어간다
 */

import { PASS_ENABLED } from '@/lib/access/flags';
import { WORLDS } from '@/lib/world/worlds.generated';

/** 운영 주소 (env가 없을 때). 새 도메인 연결을 확인한 뒤 바꾼다 (§12-Q101, docs/release/v1.3-runbook.md 1-9) */
export const DEFAULT_SITE_URL = 'https://pyroad.vercel.app';

export const SITE_NAME = 'pyRoad';

/** 기본 제목 (랜딩·공유 미리보기) */
export const SITE_TITLE = 'pyRoad - 파이뱀과 떠나는 파이썬 모험';

/** 하위 페이지 제목 틀: "이용약관 - pyRoad" */
export const SITE_TITLE_TEMPLATE = '%s - pyRoad';

/** 검색 결과·공유 미리보기 설명 (약 80자 안쪽) */
export const SITE_DESCRIPTION =
  '무료로 시작하는 초등학생 파이썬 모험이에요. 파이뱀 선생님과 퀘스트를 깨며 웹 브라우저에서 진짜 파이썬 코드를 써 봐요.';

export const SITE_KEYWORDS = [
  '파이썬',
  '파이로드',
  '초등 코딩',
  '어린이 코딩',
  '초등학생 파이썬',
  '초등학교 파이썬',
  '어린이 파이썬',
  '코딩 교육',
  'Python',
  'pyRoad',
] as const;

/** OG 이미지 대체 글 */
export const OG_IMAGE_ALT =
  'pyRoad - 파이뱀과 떠나는 파이썬 모험. 초록 언덕 지도 위에서 손을 흔드는 뱀 캐릭터 파이뱀';

/**
 * 검색에 내보내는 공개 페이지 (sitemap). 모두 로그인 없이 볼 수 있다.
 * `/notice/[id]`는 목록에서 링크로 따라가게 두고 sitemap에는 넣지 않는다(DB 조회가 필요해 빌드 때 만들 수 없음)
 */
export const PUBLIC_PATHS: readonly string[] = [
  '/',
  // 커리큘럼 생성물(curriculum.generated.ts)이 아니라 월드 목록에서: 랜딩 글꼴 검사가 여기 import를 따라온다 (P14-05)
  '/curriculum',
  ...WORLDS.filter((w) => w.ready).map((w) => `/curriculum/${w.slug}`),
  '/parents',
  // 이용 안내 (P14-07): 이용권을 켜기 전에는 404 (§12-Q102)
  ...(PASS_ENABLED ? ['/pricing'] : []),
  '/notice',
  '/terms',
  '/privacy',
  '/licenses',
];

/**
 * 색인하지 않는 경로 (robots.txt Disallow). 로그인 화면은 미들웨어가 비로그인 요청을 `/`로 보내지만
 * 크롤러가 주소를 따라오지 않게 함께 막는다. 각 화면에도 `robots` 메타가 있다(보호 레이아웃·온보딩·/dev·/auth/error).
 * 공지 쓰기·고치기는 관리자 화면. `/world`는 접두사 일치라 `/worlds`도 막는다.
 */
export const NOINDEX_PATHS = [
  '/world',
  '/daily',
  '/quest',
  '/profile',
  '/board',
  '/settings',
  '/gallery',
  '/shop',
  '/onboarding',
  // 관리자 화면 (관리자가 아니면 404)
  '/admin',
  '/dev/',
  '/api/',
  '/auth/',
  '/notice/create',
  '/notice/*/edit',
] as const;

/**
 * 사이트 주소 (끝 `/` 없음). http(s) URL만 받고, 경로·쿼리는 버린다(출처만).
 * 잘못된 값은 운영 주소로 (빌드를 멈추지 않음).
 */
export function resolveSiteUrl(
  value: string | undefined = process.env.NEXT_PUBLIC_SITE_URL,
): string {
  const raw = value?.trim();
  if (!raw) return DEFAULT_SITE_URL;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return DEFAULT_SITE_URL;
    }
    return url.origin;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

/** 사이트 주소 + 경로 → 절대 주소. `/`는 끝 슬래시 없이 출처만 */
export function absoluteUrl(path: string, base: string = resolveSiteUrl()) {
  if (path === '/' || path === '') return base;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * 지원 언어 표 (P14-09, §12-Q98: 구조만, `[locale]` 라우팅 없음). `prefix`는 그 언어 페이지의 경로 앞머리('' = 접두어 없음).
 * 영어를 더하려면 여기 한 줄 + `/en` 페이지에 더해, 루트 메타데이터의 `languageAlternates('./')`를 페이지마다 절대 주소(`base`)로
 * 바꿔야 한다: './'에는 언어 접두어를 붙일 수 없어서 언어가 둘 이상이면 그 호출이 던진다(빌드가 멈춤).
 */
export const LOCALES = {
  ko: {
    hreflang: 'ko',
    htmlLang: 'ko',
    ogLocale: 'ko_KR',
    inLanguage: 'ko-KR',
    prefix: '',
  },
} as const;

export const DEFAULT_LOCALE = 'ko';

/**
 * hreflang 묶음 `{ ko: 주소, 'x-default': 주소 }`. `base`가 없으면 `path`('./' = 각 페이지 자기 주소, Next가 풀어 줌)를 그대로 쓴다:
 * 접두어를 붙일 수 없으니 언어가 하나일 때만 맞고, 둘 이상이면 던진다. 절대 주소가 필요하면 `base`를 준다.
 * 주소가 비밀인 noindex 화면(보호자 리포트·공유 카드)은 레이아웃에서 `alternates: null`로 루트 값을 끊는다. 그 밖의 noindex 화면은 루트 값을 물려받는다.
 */
export function languageAlternates(
  path: string,
  base?: string,
  locales: Readonly<
    Record<string, { hreflang: string; prefix: string }>
  > = LOCALES,
): Record<string, string> {
  const list = Object.values(locales);
  if (base === undefined && list.length > 1) {
    throw new Error(
      'languageAlternates: 언어가 둘 이상이면 base(절대 주소)를 주어야 해요',
    );
  }
  const url = (prefix: string) =>
    base === undefined ? path : absoluteUrl(`${prefix}${path}`, base);
  return {
    ...Object.fromEntries(list.map((l) => [l.hreflang, url(l.prefix)])),
    'x-default': url(LOCALES[DEFAULT_LOCALE].prefix),
  };
}
