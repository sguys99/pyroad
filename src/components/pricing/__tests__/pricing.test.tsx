// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PASS_ENABLED } from '@/lib/access/flags';
import { ISSUE_LIMITS } from '@/lib/access/adminCodes';
import { PASS_PRODUCTS, TRIAL_DAYS, monthlyPrice } from '@/lib/access/products';
import { findLeaks, secretNeedles } from '@/lib/content/leakScan';
import { loadContent } from '@/lib/content/load';
import { CURRICULUM, countQuests } from '@/lib/curriculum/curriculum';
import { FAQ } from '@/components/landing/sections/faq/faq';
import { PROTECTED_PATHS } from '@/lib/supabase/middleware';
import { CONTENT_DIR } from '../../../../scripts/content/lib/paths';
import * as copy from '../copy';

const SRC = join(__dirname, '../../..');
const { connection, notFound } = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('next/server', async (original) => ({
  ...(await original<object>()),
  connection,
}));
vi.mock('next/navigation', async (original) => ({
  ...(await original<object>()),
  notFound,
}));

function withPass(pass: boolean) {
  vi.resetModules();
  vi.clearAllMocks();
  vi.doMock('@/lib/access/flags', async (original) => ({
    ...(await original<object>()),
    PASS_ENABLED: pass,
  }));
}
afterEach(() => {
  vi.doUnmock('@/lib/access/flags');
});

async function paths() {
  const { PUBLIC_PATHS } = await import('@/lib/seo/site');
  const { STATIC_PAGE_PATHS, isStaticPagePath } =
    await import('@/lib/security/csp');
  const { default: sitemap } = await import('@/app/sitemap');
  const { default: robots } = await import('@/app/robots');
  return {
    PUBLIC_PATHS,
    STATIC_PAGE_PATHS,
    isStatic: isStaticPagePath('/pricing'),
    sitemap: sitemap().map((e) => e.url),
    disallow: [robots().rules].flat().flatMap((r) => r.disallow ?? []),
  };
}

const textOf = (html: string) =>
  html
    .replace(/<script.*?<\/script>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

describe('이용 안내 /pricing 꺼짐 (§12-Q102, 되돌릴 때)', () => {
  it('지금은 켜져 있음 (P14-20). 참여코드 기본 날수 = 안내하는 체험 날수', () => {
    expect(PASS_ENABLED).toBe(true);
    expect(ISSUE_LIMITS.durationDays.default).toBe(TRIAL_DAYS);
  });

  it('404: 요청마다 렌더하고 제목·설명도 없음, sitemap·정적 CSP 목록에 없음', async () => {
    withPass(false);
    const page = await import('@/app/pricing/page');
    await expect(page.default()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(connection).toHaveBeenCalledOnce();
    expect(page.metadata).toEqual({});
    const p = await paths();
    expect(p.PUBLIC_PATHS).not.toContain('/pricing');
    expect(p.STATIC_PAGE_PATHS).not.toContain('/pricing');
    expect(p.isStatic).toBe(false);
    expect(p.sitemap.filter((u) => u.includes('pricing'))).toEqual([]);
    // 404라 robots로 막지 않는다 (막으면 켠 뒤 색인이 늦고, 주소만 드러남)
    expect(p.disallow.join()).not.toContain('pricing');
  });

  it('주소·값은 정해 둔 파일에만: 학생 화면(`(protected)`·로그인·온보딩)은 링크하지 않고 클라이언트 컴포넌트는 값을 읽지 않음', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.(ts|tsx|css)$/.test(f) && !f.includes('__tests__'))
      .map((f) => [f, readFileSync(join(SRC, f), 'utf8')] as const);
    const having = (re: RegExp) =>
      files
        .filter(([, body]) => re.test(body))
        .map(([f]) => f)
        .sort();
    expect(having(/['"`]\/pricing\b/)).toEqual([
      // 학생 잠금 시트의 "보호자님께 보여 주기"(P14-15, 계획서 B막): 주소 복사·공유와 QR 만 — 가격·상품 값은 읽지 않음(아래 readers)
      'app/pricing/qr.svg/route.ts',
      'components/access/PassLockPanel.tsx',
      'components/pricing/PricingGuide.tsx',
      'components/pricing/PricingViewTracker.tsx', // 주석 (P14-19 pricing_view)
      'components/pricing/copy.ts', // 주석
      'lib/access/products.ts', // 주석
      'lib/analytics/events.ts', // pricingPath(출처) — 주소만 (P14-19)
      'lib/legal/terms.ts', // 약관 제11조 무료 범위 안내 링크 (P14-21)
      'lib/security/csp.ts',
      'lib/seo/site.ts',
      'lib/seo/structuredData.ts', // 랜딩 WebApplication Offer 의 url (P14-20)
    ]);
    // pricingPath(출처 붙은 주소)를 쓰는 곳: 보호자 쪽 화면 + 학생 잠금 시트 + 랜딩 FAQ "무료인가요?"(P14-21, 이용권을 켠 때만)
    expect(having(/\bpricingPath\(/)).toEqual([
      'app/pricing/qr.svg/route.ts',
      'components/access/PassLockPanel.tsx',
      'components/guardian-report/GuardianReportView.tsx',
      'components/landing/sections/faq/faq.ts',
      'components/parents/ParentsGuide.tsx',
      'lib/analytics/events.ts',
    ]);
    // 학생 로그인·온보딩 화면은 이용 안내를 링크하지 않는다 (A막부터 그대로)
    expect(
      having(/pricing/).filter((f) =>
        /^(components\/auth|app\/auth|app\/onboarding|components\/onboarding)\//.test(
          f,
        ),
      ),
    ).toEqual([]);
    // 값·문구 모듈은 서버 파일만 import 한다
    const readers = having(/(access\/products|pricing\/copy|\.\/copy)'/).filter(
      (f) => f.includes('pricing'),
    );
    expect(readers).toEqual([
      'app/pricing/page.tsx',
      'components/pricing/PricingGuide.tsx',
      'components/pricing/copy.ts',
    ]);
    // + 보호자 베타 설문의 지불 의향 글자(P14-18, 보호자 리포트·관리자 목록만, server-only)
    // + 랜딩 WebApplication Offer(P14-20, 서버 컴포넌트 StructuredData 만)
    const priced = [
      ...readers,
      'lib/access/betaFeedbackServer.ts',
      'lib/seo/structuredData.ts',
    ].sort();
    expect(having(/access\/products'|components\/pricing\//)).toEqual(priced);
    expect(
      priced.filter((f) => having(/['"]use client['"]/).includes(f)),
    ).toEqual([]);
    expect(having(/access\/betaFeedbackServer'/)).toEqual([
      'app/admin/feedback/page.tsx',
      'app/api/beta-feedback/route.ts',
      'app/guardian/[token]/page.tsx',
    ]);
  });
});

describe('이용 안내 /pricing 켜짐 (B막)', () => {
  async function render() {
    withPass(true);
    const page = await import('@/app/pricing/page');
    const html = renderToStaticMarkup(await page.default());
    expect(connection).not.toHaveBeenCalled();
    expect(notFound).not.toHaveBeenCalled();
    return { html, text: textOf(html), metadata: page.metadata };
  }

  it('정적 공개 페이지: sitemap·CSP 정적 목록·제목·공유 그림, 로그인 경로 아님', async () => {
    const { metadata } = await render();
    const p = await paths();
    expect(p.PUBLIC_PATHS).toContain('/pricing');
    expect(p.isStatic).toBe(true);
    expect(p.sitemap.filter((u) => u.endsWith('/pricing'))).toHaveLength(1);
    // robots.txt가 켠 페이지를 막지 않는다 (Disallow는 접두사 일치)
    expect(p.disallow.filter((d) => '/pricing'.startsWith(d))).toEqual([]);
    expect(PROTECTED_PATHS.some((x) => '/pricing'.startsWith(x))).toBe(false);
    const parents = await import('@/app/parents/page');
    const index = await import('@/app/curriculum/page');
    for (const other of [parents.metadata, index.metadata]) {
      expect(metadata.title).not.toBe(other.title);
      expect(metadata.description).not.toBe(other.description);
    }
    expect(metadata.robots).toBeUndefined();
    expect(JSON.stringify(metadata.openGraph)).toContain('/opengraph-image');
  });

  it('값 (§12-Q95)과 나눈 한 달 값, 자동 갱신 없음, 체험 14일', async () => {
    const { html, text } = await render();
    expect(PASS_PRODUCTS.map((p) => [p.months, p.price])).toEqual([
      [3, 29_000],
      [12, 79_000],
    ]);
    for (const p of PASS_PRODUCTS)
      expect(monthlyPrice(p) * p.months).toBeGreaterThanOrEqual(p.price);
    expect(text).toContain('3개월 이용권 29,000원 한 달에 약 9,670원');
    expect(text).toContain('12개월 이용권 79,000원 한 달에 약 6,590원');
    expect(text).toContain('자동으로 이어서 결제되지 않아요');
    expect(TRIAL_DAYS).toBe(14);
    expect(text).toContain('지금은 베타');
    expect(text).toContain('14일 동안');
    expect(text).toContain('아직 팔지 않아요');
    expect(html.match(/<h1\b/g)).toHaveLength(1);
  });

  it('참여코드는 운영자가 나눠 줌 + 문의는 약관과 같은 메일 (P14-20)', async () => {
    const { html, text } = await render();
    expect(text).toContain('운영자가 코드를 나눠 드리고 있어요');
    const { LEGAL_OPERATOR } = await import('@/lib/legal/meta');
    expect(html).toContain(`href="mailto:${LEGAL_OPERATOR.email}"`);
  });

  it('무료 범위는 1권 1단계 퀘스트 3개 (§12-Q109), 나머지와 더하면 전체', async () => {
    const { text } = await render();
    expect(copy.FREE_QUESTS).toBe(3);
    expect(copy.FREE_QUESTS + copy.PASS_QUESTS).toBe(countQuests(CURRICULUM));
    expect(text).toContain('처음 퀘스트 3개는 로그인만 하면');
    for (const s of copy.FREE_BOOKS.flatMap((b) => b.stages))
      expect(text).toContain(s.title);
    expect(text).toContain('1단계 파이썬 마을 입구의 남은 퀘스트부터');
  });

  it('결제 버튼·할인·재촉·지어낸 환불 규칙이 없음', async () => {
    const { html, text } = await render();
    expect(text).not.toMatch(
      /할인|인기|추천|마감 임박|특가|오늘만|%|환불|무제한/,
    );
    expect(html).not.toMatch(/<button|<form|<del|<s>|line-through/);
  });

  it('구조화 데이터: 빵부스러기 + 보이는 질문만, Offer 없음, 랜딩 FAQ와 겹치지 않음', async () => {
    const { html, text } = await render();
    const raw = /<script type="application\/ld\+json">(.*?)<\/script>/.exec(
      html,
    )![1];
    const graph = JSON.parse(raw)['@graph'];
    expect(graph.map((n: { '@type': string }) => n['@type'])).toEqual([
      'BreadcrumbList',
      'FAQPage',
    ]);
    expect(raw).not.toMatch(/Offer|price/i);
    const asked = graph[1].mainEntity as {
      name: string;
      acceptedAnswer: { text: string };
    }[];
    expect(asked).toHaveLength(copy.PRICING_FAQ.length);
    for (const q of asked) {
      expect(text).toContain(`${q.name} ${q.acceptedAnswer.text}`);
      expect(FAQ.map((f) => f.q)).not.toContain(q.name);
    }
  });

  it('본문은 존댓말로 끝나고 정답·힌트가 없음', async () => {
    const { html } = await render();
    for (const s of [
      copy.HERO.beta,
      ...copy.PASS.facts,
      copy.RANGE.free,
      copy.RANGE.pass,
      copy.RANGE.order,
      copy.RANGE.always,
      copy.BETA.lead,
      copy.BETA.ask,
      ...copy.BETA.steps.map((x) => x.body),
      ...copy.PRICING_FAQ.map((f) => f.a),
      copy.CLOSING.body,
      copy.PRICING_META.description,
    ])
      expect(s).toMatch(/요\.$/);
    expect(findLeaks(html, secretNeedles(loadContent(CONTENT_DIR)))).toEqual(
      [],
    );
  });
});
