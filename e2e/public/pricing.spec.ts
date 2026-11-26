// 이용 안내 `/pricing` (P14-07, `public` 프로젝트). 이용권을 켜기 전(§12-Q102)에는 진짜 404: 가격 글자·sitemap·링크가 없고
// nonce 정책의 404라 스크립트가 막히지 않는다. 이용권을 켜는 B막(P14-20)에서 켠 상태 스펙으로 바꾼다.

import { test, expect } from '@playwright/test';
import { watchCspViolations } from '../support/test';

test('이용권이 꺼져 있으면 404이고 어디에서도 가리키지 않는다', async ({
  page,
  request,
}) => {
  const violations = await watchCspViolations(page);
  const res = await page.goto('/pricing');
  expect(res?.status()).toBe(404);
  expect(res?.headers()['content-security-policy']).toContain("'nonce-");
  expect(await res?.text()).not.toMatch(/29,000|79,000|참여코드|이용권/);
  await expect(
    page.getByRole('heading', { level: 1, name: '길을 찾을 수 없어요' }),
  ).toBeVisible();
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    'content',
    /noindex/,
  );
  expect(violations).toEqual([]);

  for (const path of ['/sitemap.xml', '/', '/parents', '/curriculum'])
    expect(await (await request.get(path)).text(), path).not.toContain(
      'pricing',
    );
});
