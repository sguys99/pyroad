// 참여코드 관리 (P14-17): 관리자만 /admin/codes. 비로그인·학생은 404, 관리자는 발급 → 목록 → 안내 문구 → 끄기.
// 이 스펙이 만든 코드(라벨 앞머리 고정)는 끝나면 지운다. E2E_SHOTS=<폴더> 면 360·768·1280 전체 화면 스크린샷

import { randomBytes } from 'node:crypto';
import { type BrowserContext } from '@playwright/test';
import { createServerClient } from '@supabase/ssr';
import { test, expect, watchCspViolations } from './support/test';
import { adminClient } from './support/admin';
import { requireLocalStack } from './support/env';

const LABEL = `e2e P14-17 ${Date.now()}`;
const created: string[] = [];
const contexts: BrowserContext[] = [];

async function newAdmin(): Promise<{ name: string; value: string }[]> {
  const stack = requireLocalStack();
  const db = adminClient();
  const email = `e2e-codes-${Date.now()}-${randomBytes(3).toString('hex')}@e2e.pyroad.test`;
  const password = randomBytes(18).toString('base64url');
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role: 'admin' },
  });
  if (error || !data.user)
    throw new Error(`[e2e] 사용자 생성 실패: ${error?.message}`);
  created.push(data.user.id);
  const now = new Date().toISOString();
  await db
    .from('users')
    .update({
      nickname: '운영자',
      onboarded_at: now,
      age_band: '14plus',
      age_checked_at: now,
    })
    .eq('id', data.user.id);
  const jar = new Map<string, string>();
  const sb = createServerClient(stack.url, stack.anonKey, {
    cookies: {
      getAll: () => [...jar].map(([n, value]) => ({ name: n, value })),
      setAll: (cs) =>
        cs.forEach(({ name: n, value }) =>
          value ? jar.set(n, value) : jar.delete(n),
        ),
    },
  });
  const { error: signInError } = await sb.auth.signInWithPassword({
    email,
    password,
  });
  if (signInError) throw new Error(`[e2e] 로그인 실패: ${signInError.message}`);
  return [...jar].map(([n, value]) => ({ name: n, value }));
}

test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
});

test.afterAll(async () => {
  const db = adminClient();
  await db.from('access_codes').delete().like('label', 'e2e P14-17%');
  for (const id of created) await db.auth.admin.deleteUser(id);
});

test('비로그인·학생은 404, 학생의 API 쓰기는 403', async ({
  page,
  browser,
  baseURL,
}) => {
  const student = await page.goto('/admin/codes');
  expect(student?.status()).toBe(404);
  const res = await page.request.post('/api/admin/codes', {
    data: { label: LABEL, maxRedemptions: 1, redeemUntil: '2099-01-01' },
  });
  expect(res.status()).toBe(403);

  const anon = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    baseURL,
  });
  contexts.push(anon);
  const p = await anon.newPage();
  expect((await p.goto('/admin/codes'))?.status()).toBe(404);
});

test('관리자: 운영 지표 → 참여코드, 발급 → 목록·안내 문구 → 끄기', async ({
  browser,
  baseURL,
}) => {
  const cookies = await newAdmin();
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    locale: 'ko-KR',
    viewport: { width: 1280, height: 900 },
  });
  contexts.push(context);
  await context.addCookies(
    cookies.map((c) => ({ ...c, url: baseURL!, sameSite: 'Lax' as const })),
  );
  const page = await context.newPage();
  const csp = await watchCspViolations(page);

  await page.goto('/admin');
  await page.getByRole('link', { name: '참여코드' }).click();
  await expect(page).toHaveURL(/\/admin\/codes$/);
  await expect(
    page.getByRole('heading', { level: 1, name: '참여코드' }),
  ).toBeVisible();
  expect(
    await page.locator('meta[name="robots"]').getAttribute('content'),
  ).toContain('noindex');

  const form = page.getByTestId('code-issue-form');
  await form.getByLabel('라벨').fill(LABEL);
  await form.getByLabel('인원').fill('25');
  await page.getByTestId('code-issue-submit').click();
  const status = page.getByTestId('code-issue-status');
  await expect(status).toContainText('코드를 만들었어요');
  const shown = (await status.textContent())!.slice(0, 9);
  expect(shown).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);

  const { data: row } = await adminClient()
    .from('access_codes')
    .select('code, max_redemptions, duration_days, active')
    .eq('label', LABEL)
    .single();
  expect(row).toEqual({
    code: shown.replace('-', ''),
    max_redemptions: 25,
    duration_days: 14,
    active: true,
  });

  const item = page.getByTestId('code-row').filter({ hasText: LABEL });
  await expect(item).toContainText(shown);
  await expect(item).toContainText('사용 0/25명');
  await expect(item).toContainText('받는 중');
  await item.getByText('안내 문구 보기').click();
  await expect(item.getByTestId('code-notice')).toContainText(
    `/redeem?code=${shown}`,
  );

  if (process.env.E2E_SHOTS) {
    for (const width of [360, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);
      await page.screenshot({
        path: `${process.env.E2E_SHOTS}/p14-17-admin-codes-${width}.png`,
        fullPage: true,
      });
    }
  }

  await item.getByTestId('code-toggle').click();
  await expect(item).toContainText('꺼짐');
  await expect(item.getByTestId('code-toggle')).toHaveText('다시 켜기');
  expect(csp).toEqual([]);
});
