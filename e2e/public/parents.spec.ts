// 공개 보호자 안내 `/parents` (P14-06, `public` 프로젝트). 비로그인으로 열리고, 정적 HTML(CSP 정적 정책)에서 스크립트가 막히지 않으며,
// 360·768·1280에서 가로 스크롤이 없다. 랜딩(보호자 섹션·바닥 글)·커리큘럼과 오갈 수 있다.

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

for (const width of [360, 768, 1280]) {
  test(`${width}: 비로그인으로 열리고 가로 스크롤·늘 도는 움직임이 없다`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() =>
      localStorage.setItem(
        'pyroad.motion.prefs.v1',
        JSON.stringify({ tier: 'full', reduced: 'off' }),
      ),
    );
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    const res = await page.goto('/parents');
    expect(res?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'full');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    expect(
      await page.evaluate(
        () =>
          document
            .getAnimations()
            .filter((a) => a.effect?.getTiming().iterations === Infinity)
            .length,
      ),
    ).toBe(0);
    // 누르는 자리 44px 이상
    for (const a of await page.locator('main a:visible').all()) {
      const box = await a.boundingBox();
      expect(box!.height, await a.innerText()).toBeGreaterThanOrEqual(44);
    }
    // 좁은 화면에서 쌓아도 표 의미가 남는다
    await expect(
      page.getByRole('rowheader', { name: 'AI 회사' }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('랜딩 보호자 섹션·바닥 글 → 보호자 안내 → 차례·월드·커리큘럼, 커리큘럼 → 보호자 안내', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(
    page
      .getByRole('contentinfo')
      .getByRole('link', { name: '보호자 안내 페이지' }),
  ).toHaveAttribute('href', '/parents');
  const more = page.getByRole('link', { name: '보호자 안내 자세히 보기' });
  await more.scrollIntoViewIfNeeded();
  await more.click();
  await expect(page).toHaveURL(/\/parents$/);

  await page
    .getByRole('navigation', { name: '이 쪽의 차례' })
    .getByRole('link', { name: /누가 무엇을/ })
    .click();
  await expect(page).toHaveURL(/#safe$/);
  await expect(
    page.getByRole('heading', { level: 2, name: '누가 무엇을 볼 수 있나요' }),
  ).toBeInViewport();

  const world = CURRICULUM[0];
  await page
    .getByRole('link', { name: `${world.order}권 ${world.title}` })
    .click();
  await expect(page).toHaveURL(new RegExp(`/curriculum/${world.slug}$`));
  await page
    .getByRole('main')
    .getByRole('link', { name: /^보호자 안내/ })
    .click();
  await expect(page).toHaveURL(/\/parents$/);
  await page.getByRole('link', { name: /배우는 개념까지/ }).click();
  await expect(page).toHaveURL(/\/curriculum$/);
});
