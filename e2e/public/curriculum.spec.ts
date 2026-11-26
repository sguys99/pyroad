// 공개 커리큘럼 (P14-05, `public` 프로젝트). 비로그인으로 열리고, 정적 HTML(CSP 정적 정책)에서 스크립트가 막히지 않으며,
// 360px에서 가로 스크롤이 없다. 랜딩 바닥 글 → 목록 → 월드 → 스테이지로 갈 수 있다.

import { test, expect } from '@playwright/test';
import { CURRICULUM } from '../../src/lib/curriculum/curriculum.generated';
import { watchCspViolations } from '../support/test';

let violations: string[] = [];
test.beforeEach(async ({ page }) => {
  violations = await watchCspViolations(page);
});
test.afterEach(() => {
  expect(violations, 'CSP 위반이 없어야 함 (B27)').toEqual([]);
});

const PATHS = [
  '/curriculum',
  ...CURRICULUM.map((w) => `/curriculum/${w.slug}`),
];

for (const path of PATHS) {
  test(`${path}: 비로그인으로 열리고 360px에서 가로 스크롤이 없다`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    // 연출이 가장 많은 단계로 두고(full) 본다 — 낮은 단계면 아래 "늘 도는 움직임" 검사가 저절로 통과
    await page.addInitScript(() =>
      localStorage.setItem(
        'pyroad.motion.prefs.v1',
        JSON.stringify({ tier: 'full', reduced: 'off' }),
      ),
    );
    const res = await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'full');
    await expect(page.locator('html')).toHaveAttribute('data-reduced', 'false');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(360);
    // 늘 도는 움직임이 없다 (동작 줄이기와 상관없이)
    expect(
      await page.evaluate(
        () =>
          document
            .getAnimations()
            .filter((a) => a.effect?.getTiming().iterations === Infinity)
            .length,
      ),
    ).toBe(0);
  });
}

test('랜딩 바닥 글 → 목록 → 월드 지도 이름표 → 스테이지', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await page
    .getByRole('contentinfo')
    .getByRole('link', { name: '배우는 내용' })
    .click();
  await expect(page).toHaveURL(/\/curriculum$/);
  const world = CURRICULUM[0];
  await page
    .getByRole('link', { name: `${world.title}에서 배우는 내용` })
    .click();
  await expect(page).toHaveURL(new RegExp(`/curriculum/${world.slug}$`));
  await page
    .getByRole('link', { name: new RegExp(world.stages[2].title) })
    .first()
    .click();
  await expect(page).toHaveURL(/#stage-3$/);
  await expect(
    page.getByRole('heading', { level: 3, name: world.stages[2].title }),
  ).toBeInViewport();
});

test('768: 지도 이름표는 번호만 보여도 낭독 이름에 스테이지 이름이 있다', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  const world = CURRICULUM[0];
  await page.goto(`/curriculum/${world.slug}`);
  for (const s of world.stages) {
    const link = page.getByRole('link', { name: `${s.order} ${s.title}` });
    await expect(link).toBeVisible();
    await expect(link).toHaveAccessibleName(new RegExp(s.title));
  }
});

test('예시 화면은 대체 글이 있고 받아진다', async ({ page }) => {
  await page.goto(`/curriculum/${CURRICULUM[0].slug}`);
  for (const img of await page.locator('figure img').all()) {
    expect(await img.getAttribute('alt')).toBeTruthy();
    await img.scrollIntoViewIfNeeded();
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
  }
});

test('없는 월드는 404', async ({ page }) => {
  const res = await page.goto('/curriculum/no-such-world');
  expect(res?.status()).toBe(404);
});

test('공유 미리보기 그림은 페이지마다 자기 것 (og·twitter 같은 그림, PNG로 받아짐)', async ({
  request,
}) => {
  const seen = new Set<string>();
  for (const path of [...PATHS, '/parents']) {
    const html = await (await request.get(path)).text();
    const og = /property="og:image" content="([^"]+)"/.exec(html)?.[1];
    const tw = /name="twitter:image" content="([^"]+)"/.exec(html)?.[1];
    expect(og, path).toBeTruthy();
    expect(tw, path).toBe(og);
    const url = new URL(og!);
    expect(url.pathname, path).toMatch(new RegExp(`^${path}/opengraph-image`));
    seen.add(url.pathname);
    const img = await request.get(url.pathname + url.search);
    expect(img.status(), path).toBe(200);
    expect(img.headers()['content-type']).toBe('image/png');
  }
  expect(seen.size).toBe(PATHS.length + 1);
});
