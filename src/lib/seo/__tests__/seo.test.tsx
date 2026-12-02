import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { COLOR } from '@/lib/design/tokens';
import { LEGAL_OPERATOR } from '@/lib/legal/meta';
import { PWA_MANIFEST_ICONS } from '@/lib/pwa/manifest';
import { CURRICULUM } from '@/lib/curriculum/curriculum';
import { STATIC_PAGE_PATHS } from '@/lib/security/csp';
import { size as OG_SIZE } from '@/app/opengraph-image';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import { StructuredData } from '@/components/landing/StructuredData';
import { publicPageMetadata, rootMetadata, rootViewport } from '../metadata';
import { NOTICE_RSS_PATH } from '../rss';
import {
  DEFAULT_SITE_URL,
  LOCALES,
  NOINDEX_PATHS,
  OG_IMAGE_ALT,
  PUBLIC_PATHS,
  SITE_DESCRIPTION,
  SITE_TITLE,
  absoluteUrl,
  languageAlternates,
  resolveSiteUrl,
} from '../site';
import { buildStructuredData, serializeJsonLd } from '../structuredData';

/** 운영자 실명·이메일, 그리고 이메일 모양 글자가 없어야 한다 (§2.6, §12-Q37: 운영자 정보는 약관·처리방침 화면에만) */
function expectNoPersonalInfo(value: unknown) {
  const text = JSON.stringify(value);
  expect(text).not.toContain(LEGAL_OPERATOR.name);
  expect(text).not.toContain(LEGAL_OPERATOR.email);
  expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
}

afterEach(() => vi.unstubAllEnvs());

describe('사이트 주소 (NEXT_PUBLIC_SITE_URL)', () => {
  it('없거나 비면 운영 주소', () => {
    expect(resolveSiteUrl(undefined)).toBe(DEFAULT_SITE_URL);
    expect(resolveSiteUrl('  ')).toBe(DEFAULT_SITE_URL);
    expect(DEFAULT_SITE_URL).toBe(LEGAL_OPERATOR.serviceUrl);
  });

  it('출처만 쓴다 (끝 슬래시·경로·쿼리 버림)', () => {
    expect(resolveSiteUrl('https://example.com/')).toBe('https://example.com');
    expect(resolveSiteUrl(' https://example.com/a/b?x=1 ')).toBe(
      'https://example.com',
    );
    expect(resolveSiteUrl('http://localhost:3300')).toBe(
      'http://localhost:3300',
    );
  });

  it('잘못된 값·http(s)가 아닌 값은 운영 주소 (빌드를 멈추지 않음)', () => {
    expect(resolveSiteUrl('pyroad')).toBe(DEFAULT_SITE_URL);
    expect(resolveSiteUrl('javascript:alert(1)')).toBe(DEFAULT_SITE_URL);
    expect(resolveSiteUrl('ftp://example.com')).toBe(DEFAULT_SITE_URL);
  });

  it('env를 읽는다', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://preview.example.com');
    expect(resolveSiteUrl()).toBe('https://preview.example.com');
  });

  it('env 하나로 canonical·sitemap·robots·구조화 데이터·약관·처리방침 주소가 함께 바뀐다 (P14-01)', async () => {
    const site = 'https://pyroad.example';
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', site);
    // 정적 페이지처럼 모듈을 읽을 때 정해지는 값이 있어 빌드처럼 새로 읽는다
    vi.resetModules();
    const [{ LEGAL_OPERATOR: operator }, { TERMS }, { PRIVACY }] =
      await Promise.all([
        import('@/lib/legal/meta'),
        import('@/lib/legal/terms'),
        import('@/lib/legal/privacy'),
      ]);
    expect(operator.serviceUrl).toBe(site);
    expect(rootMetadata().metadataBase?.origin).toBe(site);
    expect(sitemap().every((e) => e.url.startsWith(site))).toBe(true);
    expect(robots().sitemap).toBe(`${site}/sitemap.xml`);
    const all = JSON.stringify([
      TERMS,
      PRIVACY,
      rootMetadata(),
      sitemap(),
      robots(),
      renderToStaticMarkup(<StructuredData />),
    ]);
    expect(all).toContain(`pyRoad(${site}, `);
    expect(all).not.toContain(new URL(DEFAULT_SITE_URL).host);
  });

  it('운영 주소 글자는 site.ts의 DEFAULT_SITE_URL 한 곳에만 (주석·테스트·/dev 카탈로그 제외, 도메인 전환 §12-Q101)', () => {
    const host = new URL(DEFAULT_SITE_URL).host;
    const found: string[] = [];
    const visit = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== '__tests__' && path !== join('src', 'app', 'dev'))
            visit(path);
        } else if (/\.(?:ts|tsx|mjs|js|json)$/.test(e.name)) {
          readFileSync(path, 'utf8')
            .split('\n')
            .forEach((line, i) => {
              if (!line.includes(host) || /^\s*(?:\/\/|\/?\*)/.test(line))
                return;
              found.push(`${relative('src', path)}:${i + 1}: ${line}`);
            });
        }
      }
    };
    visit('src');
    expect(found).toHaveLength(1);
    expect(found[0].replace(/:\d+:/, ':')).toBe(
      `lib/seo/site.ts: export const DEFAULT_SITE_URL = '${DEFAULT_SITE_URL}';`,
    );
  });

  it('절대 주소: 홈은 출처만, 나머지는 경로를 붙인다', () => {
    expect(absoluteUrl('/', 'https://a.com')).toBe('https://a.com');
    expect(absoluteUrl('/terms', 'https://a.com')).toBe('https://a.com/terms');
    expect(absoluteUrl('terms', 'https://a.com')).toBe('https://a.com/terms');
  });
});

describe('루트 메타데이터 (P4-10)', () => {
  const meta = rootMetadata('https://pyroad.vercel.app');

  it('제목 틀·설명·이름·키워드', () => {
    expect(meta.title).toEqual({
      default: SITE_TITLE,
      template: '%s - pyRoad',
    });
    expect(meta.description).toBe(SITE_DESCRIPTION);
    expect(meta.applicationName).toBe('pyRoad');
    expect(meta.keywords).toEqual(
      expect.arrayContaining([
        '파이썬',
        '파이로드',
        '초등학교 파이썬',
        '어린이 파이썬',
      ]),
    );
    expect(meta.metadataBase?.href).toBe('https://pyroad.vercel.app/');
  });

  it('설명은 쉬운 말 한두 문장, 검색 결과에 잘리지 않을 길이', () => {
    expect(SITE_DESCRIPTION.length).toBeLessThanOrEqual(90);
    expect(SITE_DESCRIPTION).toContain('초등학생');
    // 이용권이 생긴 뒤에도 맞는 말: "무료로 시작" (P14-04)
    expect(SITE_DESCRIPTION).toContain('무료로 시작');
    expect(SITE_DESCRIPTION).not.toContain('무료 파이썬 학습 사이트');
  });

  it('canonical·og:url은 페이지 자기 주소 (./)', () => {
    expect(meta.alternates?.canonical).toBe('./');
    expect(meta.openGraph).toMatchObject({
      type: 'website',
      locale: 'ko_KR',
      siteName: 'pyRoad',
      url: './',
    });
  });

  it('공지 RSS 링크 (P14-03). 공개 하위 페이지는 alternates를 적지 않아 루트 것을 물려받음', () => {
    expect(meta.alternates?.types).toEqual({
      'application/rss+xml': [
        { url: '/notice/rss.xml', title: 'pyRoad 공지사항' },
      ],
    });
    expect(
      publicPageMetadata({ title: '공지사항', description: '공지' }),
    ).not.toHaveProperty('alternates');
  });

  it('공유 그림은 파일 규칙(opengraph-image)에 맡긴다: images를 적지 않음 (옛 /og-image.png 참조 없음)', () => {
    expect(meta.openGraph).not.toHaveProperty('images');
    expect(meta.twitter).not.toHaveProperty('images');
    expect(meta.twitter).toMatchObject({ card: 'summary_large_image' });
    expect(JSON.stringify(meta)).not.toContain('og-image.png');
  });

  it('루트는 robots를 적지 않는다 (404의 noindex와 겹치지 않게)', () => {
    expect(meta).not.toHaveProperty('robots');
  });

  it('테마 색 = 단색 바탕 토큰', () => {
    expect(rootViewport.themeColor).toBe(COLOR.bg);
  });

  it('공개 하위 페이지: 제목은 틀로, 공유 제목·설명은 그 페이지 것', () => {
    const m = publicPageMetadata({ title: '이용약관', description: '약관' });
    expect(m.title).toBe('이용약관');
    expect(m.openGraph).toMatchObject({
      title: '이용약관 - pyRoad',
      description: '약관',
      url: './',
    });
    // openGraph를 적은 페이지는 루트 그림을 물려받지 못해 같은 그림을 적는다 (P14-04)
    expect(m.openGraph?.images).toEqual([
      {
        url: '/opengraph-image',
        width: OG_SIZE.width,
        height: OG_SIZE.height,
        alt: OG_IMAGE_ALT,
      },
    ]);
    expect(m.twitter).toMatchObject({ title: '이용약관 - pyRoad' });
    // 공지 제목처럼 사람이 쓴 글의 `$&`도 그대로
    expect(
      publicPageMetadata({ title: '코인 $& 이벤트', description: '공지' })
        .openGraph,
    ).toMatchObject({ title: '코인 $& 이벤트 - pyRoad' });
  });

  it('개인정보 없음', () => {
    expectNoPersonalInfo(meta);
    expectNoPersonalInfo(OG_IMAGE_ALT);
  });
});

describe('검색엔진 소유 확인 태그 (P14-02)', () => {
  afterEach(() => vi.unstubAllEnvs());
  const G = 'NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION';
  const N = 'NEXT_PUBLIC_NAVER_SITE_VERIFICATION';

  it('env가 없으면 verification 키가 없다', () => {
    vi.stubEnv(G, '');
    vi.stubEnv(N, '');
    expect('verification' in rootMetadata()).toBe(false);
  });

  it('구글만 있으면 google만 나온다', () => {
    vi.stubEnv(G, ' g-token ');
    vi.stubEnv(N, '');
    expect(rootMetadata().verification).toEqual({ google: 'g-token' });
  });

  it('둘 다 있으면 구글·네이버 태그가 나온다', () => {
    vi.stubEnv(G, 'g-token');
    vi.stubEnv(N, 'n-token');
    expect(rootMetadata().verification).toEqual({
      google: 'g-token',
      other: { 'naver-site-verification': 'n-token' },
    });
  });

  it('공백뿐인 값은 없는 것으로 본다', () => {
    vi.stubEnv(G, '   ');
    vi.stubEnv(N, '  ');
    expect('verification' in rootMetadata()).toBe(false);
  });
});

describe('robots.txt · sitemap.xml', () => {
  it('robots: 공개는 허용, 로그인 화면·API·개발 전용·인증·관리 화면은 막음', () => {
    const r = robots();
    const rule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(rule.userAgent).toBe('*');
    expect(rule.allow).toBe('/');
    const disallow = [rule.disallow].flat();
    for (const p of [
      '/world',
      '/daily',
      '/quest',
      '/profile',
      '/board',
      '/settings',
      '/gallery',
      '/shop',
      '/onboarding',
      '/admin',
      '/dev/',
      '/api/',
      '/auth/',
      '/notice/create',
    ]) {
      expect(disallow).toContain(p);
    }
    // 공개 페이지를 막는 규칙이 없다 (Disallow는 접두사 일치)
    for (const p of [...PUBLIC_PATHS, NOTICE_RSS_PATH]) {
      const blocked = disallow.some(
        (d) => d && !d.includes('*') && p.startsWith(d) && d !== '/',
      );
      expect(blocked, p).toBe(false);
    }
    expect(r.sitemap).toBe(`${DEFAULT_SITE_URL}/sitemap.xml`);
  });

  it('sitemap: 공개 페이지만 (커리큘럼은 월드마다), 절대 주소', () => {
    const urls = sitemap().map((e) => e.url);
    // 월드 목록이 비어도 통과하지 않게 새 공개 페이지를 글자로도 적는다 (P14-10)
    for (const p of [
      '/curriculum',
      '/curriculum/python-island',
      '/curriculum/code-sea',
      '/curriculum/maker-city',
      '/parents',
      '/pricing',
    ])
      expect(urls).toContain(`${DEFAULT_SITE_URL}${p}`);
    expect(urls).toEqual([
      DEFAULT_SITE_URL,
      `${DEFAULT_SITE_URL}/curriculum`,
      ...CURRICULUM.map((w) => `${DEFAULT_SITE_URL}/curriculum/${w.slug}`),
      `${DEFAULT_SITE_URL}/parents`,
      `${DEFAULT_SITE_URL}/pricing`,
      `${DEFAULT_SITE_URL}/notice`,
      `${DEFAULT_SITE_URL}/terms`,
      `${DEFAULT_SITE_URL}/privacy`,
      `${DEFAULT_SITE_URL}/licenses`,
    ]);
    for (const p of NOINDEX_PATHS) {
      const prefix = p.replace(/\*.*$/, '');
      expect(
        urls.some((u) => u.includes(prefix)),
        p,
      ).toBe(false);
    }
  });

  it('sitemap: 정적 공개 페이지(CSP 정적 목록)를 모두 담는다', () => {
    for (const p of STATIC_PAGE_PATHS) {
      expect(PUBLIC_PATHS).toContain(p);
    }
  });

  it('sitemap: 날짜는 시행일이 있는 약관·처리방침만 (빌드 시각을 쓰지 않음)', () => {
    const dated = sitemap().filter((e) => e.lastModified);
    expect(dated.map((e) => e.url)).toEqual([
      `${DEFAULT_SITE_URL}/terms`,
      `${DEFAULT_SITE_URL}/privacy`,
    ]);
  });

  it('env 주소를 따른다', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://pyroad.example');
    expect(sitemap()[0].url).toBe('https://pyroad.example');
    expect(robots().sitemap).toBe('https://pyroad.example/sitemap.xml');
  });
});

describe('구조화 데이터 (JSON-LD)', () => {
  const data = buildStructuredData('https://pyroad.vercel.app');
  const graph = data['@graph'] as Record<string, unknown>[];
  const byType = (t: string) => graph.find((n) => n['@type'] === t)!;

  it('WebSite + Organization + WebApplication (학교·사람 유형 없음)', () => {
    expect(data['@context']).toBe('https://schema.org');
    expect(graph.map((n) => n['@type'])).toEqual([
      'WebSite',
      'Organization',
      'WebApplication',
    ]);
    expect(JSON.stringify(data)).not.toMatch(/EducationalOrganization|Person/);
    expect(byType('WebSite')).toMatchObject({
      url: 'https://pyroad.vercel.app',
      name: 'pyRoad',
      alternateName: ['파이로드', '파이뱀'],
      inLanguage: 'ko-KR',
      publisher: { '@id': byType('Organization')['@id'] },
    });
    expect(byType('WebApplication').isPartOf).toEqual({
      '@id': byType('WebSite')['@id'],
    });
  });

  it('Organization: 이름·로고·주소만 (P14-04). 로고는 앱이 빌드하는 112px 이상 아이콘', () => {
    const { logo, ...rest } = byType('Organization');
    expect(rest).toEqual({
      '@type': 'Organization',
      '@id': 'https://pyroad.vercel.app/#organization',
      name: 'pyRoad',
      url: 'https://pyroad.vercel.app',
    });
    const file = String(logo).replace('https://pyroad.vercel.app/pwa/', '');
    expect(PWA_MANIFEST_ICONS[file]?.size).toBeGreaterThanOrEqual(112);
  });

  it('값(무료 범위 0원 + 이용권 2종, 판매 전이라 availability 없음)·대상(초등학생)·교육 앱', () => {
    const app = byType('WebApplication');
    // 일부만 무료라 참/거짓 하나로 말하지 않음 (P14-20)
    expect(app).not.toHaveProperty('isAccessibleForFree');
    const pricing = 'https://pyroad.vercel.app/pricing';
    expect(app.offers).toEqual([
      {
        '@type': 'Offer',
        name: '무료 범위',
        price: '0',
        priceCurrency: 'KRW',
        url: pricing,
      },
      {
        '@type': 'Offer',
        name: '3개월 이용권',
        price: '29000',
        priceCurrency: 'KRW',
        url: pricing,
      },
      {
        '@type': 'Offer',
        name: '12개월 이용권',
        price: '79000',
        priceCurrency: 'KRW',
        url: pricing,
      },
    ]);
    expect(app.applicationCategory).toBe('EducationalApplication');
    expect(app.audience).toMatchObject({
      '@type': 'EducationalAudience',
      audienceType: '초등학생',
    });
    expect(app.typicalAgeRange).toBe('7-12');
    expect(app.image).toMatchObject({
      url: 'https://pyroad.vercel.app/opengraph-image',
      width: 1200,
      height: 630,
    });
  });

  it('운영자 실명·이메일 없음', () => {
    expectNoPersonalInfo(data);
  });

  it('직렬화: <·>·&·줄 구분 문자를 이스케이프하고 그대로 되읽힌다', () => {
    const tricky = { a: '</script><b>&\u2028\u2029' };
    const s = serializeJsonLd(tricky);
    expect(s).not.toMatch(/[<>&\u2028\u2029]/);
    expect(JSON.parse(s)).toEqual(tricky);
    expect(JSON.parse(serializeJsonLd(data))).toEqual(data);
  });

  it('컴포넌트: 실행되지 않는 데이터 블록 하나 (nonce 없음 → 정적 랜딩·nonce 페이지 모두 CSP와 무관)', () => {
    const html = renderToStaticMarkup(<StructuredData />);
    expect(html).toMatch(/^<script type="application\/ld\+json">/);
    expect(html).not.toContain('nonce');
    expect(html).not.toContain(' src=');
    const json = html
      .replace(/^<script type="application\/ld\+json">/, '')
      .replace(/<\/script>$/, '');
    expect(JSON.parse(json)).toEqual(buildStructuredData(DEFAULT_SITE_URL));
  });
});

describe('다국어 대비 구조 (P14-09)', () => {
  it('지금 내보내는 언어는 ko 하나, hreflang은 ko와 x-default', () => {
    expect(Object.keys(LOCALES)).toEqual(['ko']);
    expect(LOCALES.ko).toEqual({
      hreflang: 'ko',
      htmlLang: 'ko',
      ogLocale: 'ko_KR',
      inLanguage: 'ko-KR',
      prefix: '',
    });
    expect(languageAlternates('./')).toEqual({ ko: './', 'x-default': './' });
    expect(languageAlternates('/terms', 'https://a.example')).toEqual({
      ko: 'https://a.example/terms',
      'x-default': 'https://a.example/terms',
    });
  });

  it("언어가 둘이 되면 './'(접두어 없는 자기 주소)로는 hreflang을 만들 수 없어 던진다, base가 있으면 접두어를 붙인다", () => {
    const two = {
      ko: { hreflang: 'ko', prefix: '' },
      en: { hreflang: 'en', prefix: '/en' },
    };
    expect(() => languageAlternates('./', undefined, two)).toThrow(/base/);
    expect(languageAlternates('/terms', 'https://a.example', two)).toEqual({
      ko: 'https://a.example/terms',
      en: 'https://a.example/en/terms',
      'x-default': 'https://a.example/terms',
    });
  });

  it('루트 메타데이터: canonical·RSS와 함께 languages (페이지 자기 주소)', () => {
    const alt = rootMetadata().alternates;
    expect(alt?.languages).toEqual({ ko: './', 'x-default': './' });
    expect(alt?.canonical).toBe('./');
    expect(alt?.types).toBeDefined();
  });

  it('OG locale은 표에서', () => {
    expect(rootMetadata().openGraph).toMatchObject({ locale: 'ko_KR' });
    expect(
      publicPageMetadata({ title: 't', description: 'd' }).openGraph,
    ).toMatchObject({ locale: 'ko_KR' });
  });

  it('sitemap: 모든 항목이 ko·x-default 절대 주소를 가진다', () => {
    const entries = sitemap();
    expect(entries.length).toBe(PUBLIC_PATHS.length);
    for (const [i, path] of PUBLIC_PATHS.entries()) {
      const url = absoluteUrl(path);
      expect(entries[i].alternates?.languages).toEqual({
        ko: url,
        'x-default': url,
      });
    }
  });

  it('<html lang>은 표에서', () => {
    expect(LOCALES.ko.htmlLang).toBe('ko');
  });
});
