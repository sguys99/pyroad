// 이용권 여정 (P14-22, Phase 14 완료 기준 (B) 첫 줄): 이용권 없는 **새 학생**이 무료 범위(1권 1~3단계)를 깬 뒤
// 4단계 잠금(노드 "이용권이 필요해요" → 잠금 시트) → 참여코드 입력 → 열림 → 만료(ends_at 을 과거로) → 다시 잠김·진도·XP 그대로 →
// 퀘스트 주소 직접 접근은 잠금 안내(404 아님) → 실력 확인 퀴즈(2권)도 잠금 안내.
// 진도는 서버 완료 RPC 로 심는다(화면 퀘스트는 다른 스펙 몫). 코드 입력 화면·HUD·만료 카드는 access-pass-status, 관리자 발급은 admin-codes

import { type BrowserContext, type Page } from '@playwright/test';
import { test, expect } from './support/test';
import { adminClient, completeQuests, totalXp } from './support/admin';
import { stage, stages } from './support/content';
import { createSocialUser, deleteSocialUsers } from './support/socialUsers';

const DAY = 864e5;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const FREE = stages().filter((s) => s.order <= 3);
const S4 = stage(4);
let codeId: string | undefined;

test.afterAll(async () => {
  // 코드 FK 가 RESTRICT 라 사용자(이용권·사용 기록 CASCADE)를 먼저 지운 뒤 코드
  await deleteSocialUsers();
  if (codeId)
    await adminClient().from('access_codes').delete().eq('id', codeId);
});

async function signInStudentWithoutPass(
  context: BrowserContext,
  baseURL: string,
) {
  const student = await createSocialUser({ onboarded: true });
  // createSocialUser 는 기존 스펙을 위해 1년 이용권을 준다 → 지워서 B막 새 가입자와 같게
  const { error } = await adminClient()
    .from('entitlements')
    .delete()
    .eq('user_id', student.id);
  if (error) throw error;
  await context.clearCookies();
  await context.addCookies(
    (await student.signIn()).map((c) => ({
      ...c,
      url: baseURL,
      sameSite: 'Lax' as const,
    })),
  );
  return student.id;
}

const node = (page: Page, stageId: string) =>
  page.locator(`[data-stage-id="${stageId}"]`).first();

async function expectFreeCleared(page: Page) {
  for (const s of FREE)
    await expect(node(page, s.id)).toHaveAttribute('data-state', 'clear');
}

test('새 학생: 무료 1~3단계 → 4단계 잠금 → 참여코드 → 열림 → 만료 → 다시 잠김·진도 그대로 → 주소·실력 확인도 잠금', async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const me = await signInStudentWithoutPass(context, baseURL!);
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. 무료 범위를 서버로 깸 (이용권 없이도 complete_quest 가 받아 줌 = is_stage_unlocked 의 is_free)
  await completeQuests(
    me,
    FREE.flatMap((s) => s.quests),
  );
  await page.goto('/world');
  await expectFreeCleared(page);

  // 2. 4단계: 진도로는 열렸지만 이용권이 없음 → 짙은 알약 "이용권이 필요해요"(글자로도), 누르면 잠금 시트
  const n4 = node(page, S4.id);
  await expect(n4).toHaveAttribute('data-state', 'pass');
  await expect(n4.getByTestId('stage-node-pass')).toHaveText(
    '이용권이 필요해요',
  );
  // aria-disabled(잠김 표시)라 Playwright 는 비활성으로 봄 → 사람처럼 누름 (quest-flow 잠긴 노드와 같음)
  await n4.locator('.wn-hit').click({ force: true });
  const sheet = page.getByTestId('pass-lock-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId('pass-lock-where')).toHaveText(
    `${S4.order}단계 ${S4.title}`,
  );
  // 아이 화면에는 값·결제가 없음 (§2.6)
  await expect(sheet).not.toContainText('원');
  await expect(sheet.getByTestId('pass-guardian')).toBeVisible();

  // 3. 참여코드 (운영자가 /admin/codes 에서 발급한 것과 같은 행을 service_role 로)
  const code = Array.from(
    { length: 8 },
    () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)],
  ).join('');
  const { data: row, error } = await adminClient()
    .from('access_codes')
    .insert({
      code,
      label: 'e2e P14-22',
      max_redemptions: 1,
      redeem_until: new Date(Date.now() + 7 * DAY).toISOString(),
    })
    .select('id')
    .single();
  if (error) throw error;
  codeId = row.id;
  await sheet
    .getByTestId('pass-code-input')
    .fill(`${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`);
  const redeemed = page.waitForResponse('**/api/access-pass/redeem');
  await sheet.getByTestId('pass-code-submit').click();
  expect((await redeemed).status()).toBe(200);
  await expect(page.getByTestId('pass-code-message')).toContainText(
    '이용권이 생겼어요',
  );

  // 4. 열림: 시트가 닫히고 지도가 새로 고쳐져 4단계가 보통 노드, 이용권은 코드 기간(기본 14일) 한 줄
  await expect(sheet).toBeHidden();
  await expect(n4).not.toHaveAttribute('data-state', /^(pass|locked)$/);
  const { data: passes } = await adminClient()
    .from('entitlements')
    .select('id, source, starts_at, ends_at')
    .eq('user_id', me);
  expect(passes).toHaveLength(1);
  expect(passes![0].source).toBe('access_code');
  const days =
    (Date.parse(passes![0].ends_at) - Date.parse(passes![0].starts_at)) / DAY;
  expect(days).toBeCloseTo(14, 3);
  // 이용권이 있는 동안 4단계 첫 퀘스트를 깸 (보상 RPC 도 같은 판단으로 받아 줌)
  const [q4] = S4.quests;
  await completeQuests(me, [q4], { withBoss: false });
  await page.goto(`/quest/${q4.id}`);
  await expect(page.getByTestId('pass-lock-screen')).toHaveCount(0);
  const xp = await totalXp(me);
  const { count: done } = await adminClient()
    .from('user_progress')
    .select('quest_id', { count: 'exact', head: true })
    .eq('user_id', me)
    .eq('status', 'completed');
  expect(xp).toBeGreaterThan(0);

  // 5. 만료 시뮬레이션: 기간을 어제에 끝난 것으로
  const { error: expireError } = await adminClient()
    .from('entitlements')
    .update({
      starts_at: new Date(Date.now() - 15 * DAY).toISOString(),
      ends_at: new Date(Date.now() - DAY).toISOString(),
    })
    .eq('id', passes![0].id);
  if (expireError) throw expireError;

  // 6. 다시 잠김 — 무료 1~3단계·4단계에서 깬 퀘스트·XP 는 그대로
  await page.goto('/world');
  await expectFreeCleared(page);
  await expect(n4).toHaveAttribute('data-state', 'pass');
  expect(await totalXp(me)).toBe(xp);
  const { count: still } = await adminClient()
    .from('user_progress')
    .select('quest_id', { count: 'exact', head: true })
    .eq('user_id', me)
    .eq('status', 'completed');
  expect(still).toBe(done);

  // 7. 아직 안 깬 퀘스트 주소로 바로 오면 잠금 안내(404·지도 돌려보내기 아님)
  const q4next = S4.quests[1];
  const res4 = await page.goto(`/quest/${q4next.id}`);
  expect(res4?.status()).toBe(200);
  const screen = page.getByTestId('pass-lock-screen');
  await expect(screen).toBeVisible();
  await expect(screen.getByTestId('pass-lock-where')).toHaveText(
    `${S4.order}단계 ${S4.title}`,
  );
  // 이용권이 있을 때 깬 퀘스트는 복습으로 열림 (완료한 것은 다시 볼 수 있게, B38 — 보상은 SQL 이 막음)
  await page.goto(`/quest/${q4.id}`);
  await expect(page.getByText('이미 완료한 퀘스트예요!')).toBeVisible();
  await expect(screen).toHaveCount(0);

  // 8. 실력 확인 퀴즈(2권 바로 가기)도 이용권 범위 → 잠금 안내
  const res = await page.goto('/world/code-sea/skill-check');
  expect(res?.status()).toBe(200);
  await expect(page.getByTestId('pass-lock-screen')).toBeVisible();
  await expect(page.getByTestId('skill-check-intro')).toHaveCount(0);
});
