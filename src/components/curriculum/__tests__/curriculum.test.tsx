// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PASS_ENABLED } from '@/lib/access/flags';
import { findLeaks, secretNeedles } from '@/lib/content/leakScan';
import { loadContent, type ContentTree } from '@/lib/content/load';
import { SHOT_FILES, WORLD_COPY, worldCopy } from '@/lib/curriculum/copy';
import {
  CURRICULUM,
  countQuests,
  countStages,
  curriculumPath,
  questTypeSummary,
  tocConcepts,
} from '@/lib/curriculum/curriculum';
import { STATIC_PAGE_PATHS } from '@/lib/security/csp';
import { PUBLIC_PATHS } from '@/lib/seo/site';
import { PROTECTED_PATHS } from '@/lib/supabase/middleware';
import { CONTENT_DIR } from '../../../../scripts/content/lib/paths';

const ROOT = join(__dirname, '../../../..');
const PATHS = ['/curriculum', ...CURRICULUM.map((w) => curriculumPath(w.slug))];

/** 모든 페이지의 HTML (PASS_ENABLED 를 바꿔 새로 불러옴) */
async function renderAll(pass = PASS_ENABLED): Promise<string[]> {
  vi.resetModules();
  vi.doMock('@/lib/access/flags', async (original) => ({
    ...(await original<object>()),
    PASS_ENABLED: pass,
  }));
  const { CurriculumIndex } = await import('../CurriculumIndex');
  const { CurriculumWorldPage } = await import('../CurriculumWorldPage');
  return [
    renderToStaticMarkup(<CurriculumIndex />),
    ...CURRICULUM.map((w) =>
      renderToStaticMarkup(<CurriculumWorldPage world={w} />),
    ),
  ];
}

const textOf = (html: string) =>
  html.replace(/<script.*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');

function jsonLd(html: string): Record<string, unknown>[] {
  const raw = /<script type="application\/ld\+json">(.*?)<\/script>/.exec(html);
  return JSON.parse(raw![1])['@graph'];
}
const nodeOf = (html: string, type: string) =>
  jsonLd(html).find((n) => n['@type'] === type)!;

/** 이용권·가격·무료 범위 ("무료로 시작"은 괜찮음) */
const PRICE = /이용권|무료(?!로 시작)|\d\s*원(?![가-힣])|₩|결제|가격/;

/** 페이지마다의 검색 제목·설명 */
async function metadataTexts() {
  const index = await import('@/app/curriculum/page');
  const world = await import('@/app/curriculum/[world]/page');
  return Promise.all([
    index.metadata,
    ...CURRICULUM.map((w) =>
      world.generateMetadata({ params: Promise.resolve({ world: w.slug }) }),
    ),
  ]).then((all) =>
    all.map((m) => ({
      title: String(m.title),
      description: String(m.description),
    })),
  );
}

let tree: ContentTree;
let pages: string[];
beforeAll(async () => {
  tree = loadContent(CONTENT_DIR);
  pages = await renderAll();
});
afterEach(() => {
  vi.doUnmock('@/lib/access/flags');
});

describe('공개 커리큘럼 페이지 (P14-05)', () => {
  it('정답·힌트·풀이·출력 예시가 HTML 에 없음', () => {
    const needles = secretNeedles(tree);
    pages.forEach((html, i) =>
      expect(findLeaks(html, needles), PATHS[i]).toEqual([]),
    );
  });

  it('YAML 의 스테이지·개념·퀘스트 제목이 모두 보이고 개수는 세어 적음', () => {
    const total = tree.worlds.flatMap((w) => w.stages).flatMap((s) => s.quests);
    expect(countQuests(CURRICULUM)).toBe(total.length);
    expect(textOf(pages[0])).toContain(
      `스테이지 ${countStages(CURRICULUM)}곳과 퀘스트 ${total.length}개`,
    );
    CURRICULUM.forEach((w, i) => {
      const text = textOf(pages[i + 1])
        .replace(/&quot;/g, '"')
        .replace(/&gt;/g, '>')
        .replace(/&lt;/g, '<')
        .replace(/&#x27;/g, "'");
      for (const s of w.stages) {
        expect(text).toContain(s.title);
        expect(text).toContain(questTypeSummary(s));
        for (const c of s.concepts) expect(text).toContain(c);
        for (const q of s.quests) expect(text).toContain(q.title);
      }
    });
  });

  it('h1 하나, 제목·설명이 페이지마다 다르고 적은 개념이 문구와 생성물 양쪽에 있음', async () => {
    for (const html of pages) expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(Object.keys(WORLD_COPY)).toEqual(CURRICULUM.map((w) => w.slug));
    const metas = await metadataTexts();
    expect(new Set(metas.map((m) => m.title)).size).toBe(PATHS.length);
    expect(new Set(metas.map((m) => m.description)).size).toBe(PATHS.length);
    CURRICULUM.forEach((w) => {
      const { title, description, terms } = worldCopy(w.slug);
      const content = JSON.stringify(w);
      expect(terms.length).toBeGreaterThan(0);
      for (const t of terms) {
        expect(content, t).toContain(t);
        expect(`${title} ${description}`, t).toContain(t);
      }
    });
  });

  it('예시 화면: 파일이 있고 크기가 원본 비율과 같으며 대체 글·지연 로드', () => {
    const lock = JSON.parse(
      readFileSync(join(ROOT, 'scripts/assets/raster.lock.json'), 'utf8'),
    );
    CURRICULUM.forEach((w, i) => {
      for (const shot of worldCopy(w.slug).shots) {
        const { version, widths, height } = SHOT_FILES[shot.id];
        const [small, large] = widths;
        for (const width of [small, large])
          for (const format of ['avif', 'webp'])
            expect(
              existsSync(
                join(
                  ROOT,
                  `public/images/${shot.id}-${width}w.v${version}.${format}`,
                ),
              ),
            ).toBe(true);
        expect(
          lock[`${shot.id}.v${version}`].files[
            `${shot.id}-${large}w.v${version}.webp`
          ],
        ).toMatchObject({ width: large, height });
        expect(w.stages.some((s) => s.order === shot.stage)).toBe(true);
        // 설명에 적은 퀘스트 제목이 그 스테이지에 있음
        const named = /“(.+?)” (?:퀘스트|퀴즈)/.exec(shot.caption);
        if (named)
          expect(w.stages[shot.stage - 1].quests.map((q) => q.title)).toContain(
            named[1],
          );
      }
      const imgs = pages[i + 1].match(/<img[^>]*>/g) ?? [];
      expect(imgs).toHaveLength(worldCopy(w.slug).shots.length);
      for (const img of imgs)
        expect(img).toMatch(
          /(?=.*width=")(?=.*height=")(?=.*alt="[^"]+")(?=.*loading="lazy")/,
        );
    });
  });

  it('구조화 데이터: Course 의 만든 곳 = 랜딩 Organization, 빵부스러기 = 화면', () => {
    CURRICULUM.forEach((w, i) => {
      const html = pages[i + 1];
      expect(nodeOf(html, 'Course')).toMatchObject({
        description: worldCopy(w.slug).description,
        provider: { '@type': 'Organization', name: 'pyRoad' },
      });
      const crumbs = nodeOf(html, 'BreadcrumbList').itemListElement as {
        name: string;
      }[];
      const visible = /<nav aria-label="지금 위치">(.*?)<\/nav>/.exec(html)![1];
      expect(
        [...visible.matchAll(/<(?:a|span)[^>]*>([^<]+)</g)].map((m) => m[1]),
      ).toEqual(crumbs.map((c) => c.name));
    });
    expect(nodeOf(pages[0], 'ItemList').numberOfItems).toBe(CURRICULUM.length);
  });

  it('공개 경로: 정적 CSP·sitemap 에 있고 로그인 경로가 아님', () => {
    for (const p of PATHS) {
      expect(STATIC_PAGE_PATHS).toContain(p);
      expect(PUBLIC_PATHS).toContain(p);
      expect(PROTECTED_PATHS.some((x) => p.startsWith(x))).toBe(false);
    }
  });

  it('차례의 개념 한 줄은 겹치지 않고 괄호 안 쉼표에서 나누지 않음', () => {
    expect(
      tocConcepts({
        ...CURRICULUM[0].stages[0],
        concepts: ['if/else', 'if/else, 비교 (>=, <)', 'a, b', 'c'],
      }),
    ).toBe('if/else, 비교 (>=, <), a, b');
  });
});

describe('이용권 플래그 (B막)', () => {
  it('지금은 켜져 있음 (P14-20)', () => {
    expect(PASS_ENABLED).toBe(true);
  });

  it('끄면(되돌릴 때) 이용권·가격·무료 범위를 말하지 않고, 무료 강의 구조화 데이터 ("무료로 시작"만)', async () => {
    const off = await renderAll(false);
    expect(nodeOf(off[1], 'Course')).toMatchObject({
      isAccessibleForFree: true,
    });
    for (const html of off) {
      expect(textOf(html)).not.toMatch(PRICE);
      expect(html).toContain('무료로 시작하기');
    }
    for (const { title, description } of await metadataTexts())
      expect(`${title} ${description}`).not.toMatch(PRICE);
    // 검사 자체가 잡는지
    for (const bad of [
      '3개월 29,000원',
      '9900 원',
      '₩100',
      '이용권',
      '1권은 무료',
      '결제',
    ])
      expect(bad).toMatch(PRICE);
    expect('무료로 시작하기').not.toMatch(PRICE);
  });

  it('무료 범위는 1권 1단계 퀘스트 3개 (§12-Q109)', () => {
    const free = CURRICULUM.flatMap((w) =>
      w.stages
        .filter((s) => s.freeQuests > 0)
        .map((s) => `${w.order}-${s.order}:${s.free}:${s.freeQuests}`),
    );
    expect(free).toEqual(['1-1:false:3']);
  });

  it('켜면 스테이지마다 표시하고, 무료 강의라고 적은 구조화 데이터는 뺌', async () => {
    const on = await renderAll(true);
    expect(textOf(on[0])).toContain('이용권으로 이어져요');
    expect(on[1].match(/cu-access">퀘스트 3개 무료</g)).toHaveLength(1);
    expect(on[1].match(/cu-access">이용권</g)).toHaveLength(
      CURRICULUM[0].stages.length - 1,
    );
    expect(on[2]).not.toContain('cu-access">무료<');
    expect(nodeOf(on[1], 'Course')).not.toHaveProperty('offers');
    expect(nodeOf(on[1], 'Course')).not.toHaveProperty('isAccessibleForFree');
  });
});
