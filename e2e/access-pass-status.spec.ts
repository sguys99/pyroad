// 이용권 상태 화면 (P14-16): /redeem 바로가기(코드 채우기만·로그인 너머 쿠키), 설정 > 이용권, HUD 체험 D-n, 만료 카드 한 번.
// 베타 설문 (P14-18): 만료 카드 학생 이모지, 보호자 리포트 이용권 상태·설문(하루 1회).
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
  await db.from('beta_feedback').delete().eq('user_id', userId);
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
  // 새로 받은 화면: 체험 중. 통과 1.6초 뒤 router.refresh()가 다시 그림 — 느린 CI 러너에서 refresh 응답(200)이 오고도
  // 상태 줄이 무료로 남은 일이 있어(7번 중 2번, 로컬 재현 안 됨) 안 바뀌면 새로 열어 서버 값을 확인 (P14-22)
  const status = page.getByTestId('pass-status');
  await expect(status)
    .toHaveAttribute('data-kind', 'trial', { timeout: 8_000 })
    .catch(async () => {
      await page.reload();
      await expect(status).toHaveAttribute('data-kind', 'trial');
    });
  // 바로가기 쿠키는 화면이 지움 (새로 열었으면 미들웨어가 다시 심은 것을 화면이 마운트에서 지움)
  await expect
    .poll(async () =>
      (await page.context().cookies()).some((c) => c.name === 'pyroad-redeem'),
    )
    .toBe(false);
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
  // 학생 의견 (P14-18): 이모지를 고르면 바로 보냄 → 감사 한 줄, 만족도만 저장
  const sent = page.waitForResponse('**/api/beta-feedback');
  await card.getByRole('button', { name: '재미있었어요', exact: true }).click();
  expect((await sent).status()).toBe(200);
  await expect(card.getByTestId('student-feedback')).toContainText('고마워요');
  const { data: fb } = await db
    .from('beta_feedback')
    .select('role, satisfaction, willingness, comment')
    .eq('user_id', e2eUser.id);
  expect(fb).toEqual([
    { role: 'student', satisfaction: 4, willingness: null, comment: null },
  ]);
  await page.reload();
  await expect(page.getByTestId('world-hud')).toBeVisible();
  await expect(page.getByTestId('pass-expired')).toHaveCount(0);
});

test('보호자 리포트: 이용권 상태 + 만료 뒤 베타 설문 → 감사 · 하루 1회', async ({
  e2eUser,
  browser,
  baseURL,
}, testInfo) => {
  await clearPass(e2eUser.id);
  const db = adminClient();
  // 유예 이용권이 끝남 → 만료 뒤라 설문을 받음
  await db.from('entitlements').insert({
    user_id: e2eUser.id,
    source: 'legacy',
    starts_at: new Date(Date.now() - 30 * DAY).toISOString(),
    ends_at: new Date(Date.now() - 2 * DAY).toISOString(),
  });
  const { data: link } = await db.rpc('guardian_report_link', {
    p_user_id: e2eUser.id,
    p_action: 'create',
  });
  const token = (link as { token: string }).token;
  const anon = await browser.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  try {
    const page = await anon.newPage();
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(`/guardian/${token}`);
    await expect(page.getByTestId('guardian-pass')).toContainText(
      '이용권 기간이 끝났습니다',
    );
    // 이용 안내는 보호자 화면에서만, 출처 report (P14-20)
    await expect(
      page
        .getByTestId('guardian-pass')
        .getByRole('link', { name: '이용권 값과 참여코드 안내 보기' }),
    ).toHaveAttribute('href', '/pricing?from=report');
    const survey = page.getByTestId('guardian-survey');
    await expect(survey).toContainText('개인정보는 적지 말아');
    // 금액은 상품 값에서
    await expect(survey).toContainText('29,000원');
    // 숫자 칸의 라디오는 화면에서 숨김(sr-only) → 사람처럼 칸(label)을 누름
    const pick = (name: RegExp) =>
      survey
        .locator('label')
        .filter({ has: page.getByRole('radio', { name }) })
        .click();
    await pick(/매우 만족/);
    await pick(/12개월/);
    await expect(
      survey.getByRole('radio', { name: /매우 만족/ }),
    ).toBeChecked();
    await survey.getByTestId('beta-survey-comment').fill('아이가 좋아해요');
    await expect(survey).toContainText('8/500');
    await survey.screenshot({ path: testInfo.outputPath('survey-360.png') });
    await survey.getByTestId('beta-survey-submit').click();
    await expect(survey.getByTestId('beta-survey-done')).toBeVisible();
    const { data: fb } = await db
      .from('beta_feedback')
      .select('role, satisfaction, willingness, comment')
      .eq('user_id', e2eUser.id);
    expect(fb).toEqual([
      {
        role: 'guardian',
        satisfaction: 5,
        willingness: '12m',
        comment: '아이가 좋아해요',
      },
    ]);
    // 다시 열면 감사 상태, API 로 또 보내면 409
    await page.reload();
    await expect(page.getByTestId('beta-survey-done')).toBeVisible();
    const again = await page.request.post('/api/beta-feedback', {
      data: { role: 'guardian', token, satisfaction: 1, willingness: 'none' },
    });
    expect(again.status()).toBe(409);
  } finally {
    // 링크를 먼저 끔: 남으면 guardian-report.spec 의 "만들기"가 없어 연달아 실패
    await db.rpc('guardian_report_link', {
      p_user_id: e2eUser.id,
      p_action: 'off',
    });
    await anon.close();
  }
});
