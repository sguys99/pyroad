// `/curriculum` 예시 화면 (P14-05). 실행: `npm run shots:curriculum` (로컬 Supabase 필요, 운영 DB 금지 — e2e/support/env.ts)
//
// 로컬 스택에 데모 학생을 만들어 풀기 전 화면의 한 부분만 오려 찍는다: 공책(처음 코드)·퀴즈 카드(고르지 않은 상태).
// 해 볼 일·힌트·출력 예시·닉네임은 오린 자리 밖. 무엇을 찍는지는 shots.ts — 보이는 코드가 **어느 퀘스트의** 정답도 아닌지
// `npm run test:content`(curriculumShots)가 확인한다(거북이 자유 코드는 모든 퀘스트의 진짜 채점에서 불합격).
// 찍은 뒤 눈으로 확인 → src/lib/curriculum/shots.json 의 version·height 를 고치고 `npm run assets:raster`.

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
} from '@playwright/test';
import { adminClient, completeQuests } from '../../e2e/support/admin';
import { allQuestIds, stages, type E2eStage } from '../../e2e/support/content';
import { REPO_ROOT } from '../../e2e/support/env';
import {
  outputPanel,
  runButton,
  runCode,
  waitForRunner,
} from '../../e2e/support/quest';
import {
  createSocialUser,
  deleteSocialUsers,
} from '../../e2e/support/socialUsers';
import { CODE_SHOTS, QUIZ_SHOTS } from './shots';
import { PHONE_QUIZ_NOTE_KEY, waitStreamSettled } from '../../e2e/support/test';

const OUT = join(REPO_ROOT, 'assets-src/raster');
const MOTION = { tier: 'full', reduced: 'on' } as const;
const WORLDS = ['python-island', 'code-sea', 'maker-city'];

test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);
test.beforeAll(() => {
  mkdirSync(OUT, { recursive: true });
});
test.afterAll(async () => {
  await deleteSocialUsers();
});

/** `stage` 앞까지 다 깨고 그 스테이지에서 `before` 순서 전 퀘스트까지 깬 학생 */
async function open(
  browser: Browser,
  baseURL: string,
  world: string,
  stage: E2eStage,
  before: number,
  phone: boolean,
): Promise<Page> {
  const u = await createSocialUser({ onboarded: true });
  await adminClient()
    .from('users')
    .update({ settings: { motion: MOTION } })
    .eq('id', u.id);
  // allQuestIds 는 스테이지·파일 순: 이 스테이지 첫 퀘스트 앞까지 자른다
  const here = allQuestIds(world);
  const done = [
    ...WORLDS.slice(0, WORLDS.indexOf(world)).flatMap((w) => allQuestIds(w)),
    ...here.slice(0, here.indexOf(stage.quests[0].id)),
  ].map((id) => ({ id, solution: '' }));
  done.push(...stage.quests.filter((q) => q.order < before));
  await completeQuests(u.id, done, { withBoss: false });
  const ctx = await browser.newContext({
    baseURL,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    reducedMotion: 'reduce',
    viewport: phone
      ? { width: 390, height: 1100 }
      : { width: 1280, height: 1400 },
    deviceScaleFactor: 2,
    ...(phone && { isMobile: true, hasTouch: true }),
  });
  await ctx.addCookies(
    (await u.signIn()).map((c) => ({
      ...c,
      url: baseURL,
      sameSite: 'Lax' as const,
    })),
  );
  await ctx.addInitScript(
    ([motion, noteKey]) => {
      try {
        localStorage.setItem('pyroad.motion.prefs.v1', JSON.stringify(motion));
        localStorage.setItem(noteKey, '1');
      } catch {}
    },
    [MOTION, PHONE_QUIZ_NOTE_KEY] as const,
  );
  return ctx.newPage();
}

/** `top`에서 `bottom`까지, `wide` 폭만큼 오려 찍는다 (둘레 여백 16px) */
async function shoot(
  page: Page,
  name: string,
  top: Locator,
  wide: Locator,
  bottom = wide,
) {
  await waitStreamSettled(page);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('html')).toHaveAttribute('data-reduced', 'true');
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  const a = (await top.boundingBox())!;
  const w = (await wide.boundingBox())!;
  const b = (await bottom.boundingBox())!;
  const x = Math.min(a.x, w.x) - 16;
  const y = a.y - 16;
  await page.screenshot({
    path: join(OUT, `${name}.png`),
    animations: 'disabled',
    caret: 'hide',
    clip: {
      x,
      y,
      width: Math.max(a.x + a.width, w.x + w.width) + 16 - x,
      height: b.y + b.height + 16 - y,
    },
  });
}

const byTitle = <T extends { title: string }>(list: T[], title: string): T => {
  const found = list.find((q) => q.title === title);
  if (!found) throw new Error(`퀘스트가 없어요: ${title}`);
  return found;
};

for (const { name, world, stage: order, title, code } of CODE_SHOTS)
  test(name, async ({ browser, baseURL }) => {
    const stage = stages(world)[order - 1];
    const quest = byTitle(stage.quests, title);
    const page = await open(
      browser,
      baseURL!,
      world,
      stage,
      quest.order,
      false,
    );
    await page.goto(`/quest/${quest.id}`);
    await waitForRunner(page);
    if (code) {
      await runCode(page, code);
      await expect(outputPanel(page)).toHaveAttribute(
        'data-state',
        /success|wrong/,
        { timeout: 30_000 },
      );
      await expect(runButton(page)).toContainText('코드 돌려보기');
    }
    await shoot(
      page,
      name,
      page
        .getByRole('heading', { name: '나의 주문 공책' })
        .filter({ visible: true }),
      outputPanel(page),
      code
        ? page.getByTestId('turtle-canvas').filter({ visible: true })
        : undefined,
    );
    await page.context().close();
  });

for (const { name, world, stage: order, title } of QUIZ_SHOTS)
  test(name, async ({ browser, baseURL }) => {
    const stage = stages(world)[order - 1];
    const quiz = byTitle(stage.quizzes, title);
    const page = await open(browser, baseURL!, world, stage, quiz.order, true);
    await page.goto(`/quest/${quiz.id}`);
    const card = page.getByTestId('quiz-card').filter({ visible: true });
    await card.scrollIntoViewIfNeeded();
    await shoot(page, name, card, card);
    await page.context().close();
  });
