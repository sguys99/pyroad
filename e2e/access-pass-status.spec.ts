// 이용권 상태 화면 (P14-16): /redeem 바로가기(코드 채우기만·로그인 너머 쿠키), 설정 > 이용권, HUD 체험 D-n, 만료 카드 한 번.
// 테스트 사용자는 auth.setup 이 준 1년 admin 이용권이 있어 테스트마다 이용권 행을 바꾸고 끝나면 되돌린다

import { test, expect } from './support/test';
import { adminClient, grantFullAccess } from './support/admin';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const DAY = 864e5;
const codes: string[] = [];

async function newCode(): Promise<{ id: string; code: string }> {
  const code = Array.from(
    { length: 8 },
    () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)],
  ).join('');
  const { data, error } = await adminClient()
    .from('access_codes')
    .insert({
      code,
      label: 'e2e P14-16',
      max_redemptions: 5,
      redeem_until: new Date(Date.now() + 7 * DAY).toISOString(),
    })
    .select('id')
    .single();
  if (error) throw error;
  codes.push(data.id);
  return { id: data.id, code };
}

/** 이 사용자의 이용권·체험 기록을 비움 (코드 FK 가 RESTRICT 라 이용권·기록을 먼저) */
async function clearPass(userId: string) {
  const db = adminClient();
  await db.from('entitlements').delete().eq('user_id', userId);
  await db.from('access_code_redemptions').delete().eq('user_id', userId);
}

test.afterEach(async ({ e2eUser }) => {
  await clearPass(e2eUser.id);
  if (codes.length)
    await adminClient().from('access_codes').delete().in('id', codes.splice(0));
  await grantFullAccess(e2eUser.id);
});

test('/redeem?code=: 코드를 채워 두기만 하고 버튼으로 확인 → 모험 지도로 가기', async ({
  page,
  e2eUser,
}) => {
  await clearPass(e2eUser.id);
  const { code } = await newCode();
  await page.goto(`/redeem?code=${code.toLowerCase()}`);
  const input = page.getByTestId('pass-code-input');
  await expect(input).toHaveValue(`${code.slice(0, 4)}-${code.slice(4)}`);
  // 자동 제출 없음
  const { count } = await adminClient()
    .from('entitlements')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', e2eUser.id);
  expect(count).toBe(0);
  await page.getByTestId('pass-code-submit').click();
  await expect(page.getByTestId('pass-code-message')).toContainText(
    '이용권이 생겼어요',
  );
  await expect(page.getByTestId('redeem-go-world')).toBeVisible();
  // 새로 받은 화면: 체험 중
  await expect(page.getByTestId('pass-status')).toHaveAttribute(
    'data-kind',
    'trial',
  );
  // 바로가기 쿠키는 화면이 지움
  expect(
    (await page.context().cookies()).find((c) => c.name === 'pyroad-redeem'),
  ).toBeUndefined();
});

test('/redeem 잘못된 코드는 빈 칸 + 안내', async ({ page }) => {
  await page.goto('/redeem?code=NOPE-0000');
  await expect(page.getByTestId('redeem-bad-link')).toBeVisible();
  await expect(page.getByTestId('pass-code-input')).toHaveValue('');
});

test('맡겨 둔 바로가기 코드: /world 에 오면 /redeem 으로 되돌림 (로그인·온보딩 너머)', async ({
  page,
  baseURL,
}) => {
  await page
    .context()
    .addCookies([
      { name: 'pyroad-redeem', value: 'ABCDEFGH', url: baseURL ?? '' },
    ]);
  await page.goto('/world');
  await expect(page).toHaveURL(/\/redeem\?code=ABCD-EFGH$/);
  await expect(page.getByTestId('pass-code-input')).toHaveValue('ABCD-EFGH');
  await expect
    .poll(async () =>
      (await page.context().cookies()).some((c) => c.name === 'pyroad-redeem'),
    )
    .toBe(false);
  await page.goto('/world');
  await expect(page).toHaveURL(/\/world$/);
});

test('비로그인 /redeem?code= 는 첫 화면으로, 코드는 쿠키에', async ({
  browser,
  baseURL,
}) => {
  const ctx = await browser.newContext({ storageState: undefined });
  const page = await ctx.newPage();
  await page.goto(`${baseURL}/redeem?code=abcd-efgh`);
  await expect(page).toHaveURL(new RegExp(`^${baseURL}/(\\?|$)`));
  const held = (await ctx.cookies()).find((c) => c.name === 'pyroad-redeem');
  expect(held?.value).toBe('ABCDEFGH');
  await ctx.close();
});

test('체험 끝이 가까우면 HUD D-n, 설정 > 이용권은 체험 D-n · 코드 칸 없음', async ({
  page,
  e2eUser,
}) => {
  await clearPass(e2eUser.id);
  const { id } = await newCode();
  const db = adminClient();
  await db.from('access_code_redemptions').insert({
    code_id: id,
    user_id: e2eUser.id,
  });
  await db.from('entitlements').insert({
    user_id: e2eUser.id,
    source: 'access_code',
    access_code_id: id,
    starts_at: new Date(Date.now() - 12 * DAY).toISOString(),
    // 끝까지 2일 남짓 → D-1 또는 D-2 (KST 날짜에 따라)
    ends_at: new Date(Date.now() + 2 * DAY).toISOString(),
  });
  await page.goto('/world');
  const chip = page.getByTestId('hud-trial');
  await expect(chip).toHaveText(/^D-[12]$/);
  await chip.click();
  await expect(page).toHaveURL(/\/settings#pass$/);
  const section = page.getByTestId('pass-settings');
  await expect(section).toContainText('체험하고 있어요');
  await expect(section.getByTestId('pass-status-badge')).toHaveText(/^D-[12]$/);
  await expect(section.getByTestId('pass-code-input')).toHaveCount(0);
  await expect(section.getByTestId('pass-guardian')).toBeVisible();
});

test('만료 첫 방문 카드: 한 번 보이고 다시 오면 없음', async ({
  page,
  e2eUser,
}) => {
  await clearPass(e2eUser.id);
  const { id } = await newCode();
  const db = adminClient();
  await db.from('access_code_redemptions').insert({
    code_id: id,
    user_id: e2eUser.id,
  });
  await db.from('entitlements').insert({
    user_id: e2eUser.id,
    source: 'access_code',
    access_code_id: id,
    starts_at: new Date(Date.now() - 15 * DAY).toISOString(),
    ends_at: new Date(Date.now() - DAY - Math.random() * 1000).toISOString(),
  });
  const seen = page.waitForResponse('**/api/access-pass/expired-seen');
  await page.goto('/world');
  const card = page.getByTestId('pass-expired');
  await expect(card).toContainText('체험이 끝났어요');
  // 지도가 지금 위치로 스크롤하므로 카드가 보여야 기록됨
  await card.scrollIntoViewIfNeeded();
  expect((await seen).status()).toBe(200);
  await expect(page.getByTestId('hud-trial')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('world-hud')).toBeVisible();
  await expect(page.getByTestId('pass-expired')).toHaveCount(0);
});
