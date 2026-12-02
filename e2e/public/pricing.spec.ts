// 이용 안내 `/pricing` (P14-07·P14-20, `public` 프로젝트). 이용권을 켠 B막: 비로그인으로 열리는 정적 공개 페이지(CSP 정적 정책),
// 색인 허용(sitemap·robots), 360·768·1280에서 가로 스크롤이 없고 결제 버튼이 없다. 보호자 안내에서 출처를 붙여 오고,
// 주소의 `?from=`은 읽은 뒤 지운다(P14-19). 끈 상태(되돌릴 때 404)는 단위 테스트(pricing.test.tsx)가 본다.

import { test, expect } from '@playwright/test';
import { watchCspViolations } from '../support/test';

let violations: string[] = [];
test.beforeEach(async ({ page }) => {
  violations = await watchCspViolations(page);
});
test.afterEach(() => {
  expect(violations, 'CSP 위반이 없어야 함 (B27)').toEqual([]);
});

for (const width of [360, 768, 1280]) {
  test(`${width}: 비로그인으로 열리고 값·체험·질문이 보이며 가로 스크롤·결제 버튼이 없다`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    const res = await page.goto('/pricing');
    expect(res?.status()).toBe(200);
    // 정적 HTML(요청마다 nonce 를 만들지 않는 정책)
    expect(res?.headers()['content-security-policy']).not.toContain("'nonce-");
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    const main = page.getByRole('main');
    await expect(main).toContainText('3개월 이용권');
    await expect(main).toContainText('29,000원');
    await expect(main).toContainText('79,000원');
    await expect(main).toContainText('14일 동안');
    await expect(main).toContainText('형제자매');
    await expect(main.locator('button, form')).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    for (const a of await page.locator('main a:visible').all()) {
      const box = await a.boundingBox();
      expect(box!.height, await a.innerText()).toBeGreaterThanOrEqual(44);
    }
    expect(errors).toEqual([]);
  });
}

test('보호자 안내 → 이용 안내(출처는 읽고 주소에서 지움), sitemap·robots 가 색인을 막지 않음', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/parents');
  await page
    .getByRole('link', { name: '이용권 값과 참여코드 안내 보기' })
    .click();
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(
    page.getByRole('heading', { level: 1, name: /이용권/ }),
  ).toBeVisible();

  expect(await (await request.get('/sitemap.xml')).text()).toContain(
    '/pricing</loc>',
  );
  expect(await (await request.get('/robots.txt')).text()).not.toMatch(
    /Disallow: \/pricing/,
  );
});
