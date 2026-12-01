// 컴포넌트 카탈로그 /dev/design + 연출 단계 대체 검사 (P2-12, docs/design/catalog.md). 비로그인 `public` 프로젝트 → CI e2e-smoke
//
// Phase 2 완료 기준 "reduced-motion과 연출 단계(lite·minimal)에서 모든 연출에 대체 동작이 있다"의 자동 검사:
// - 반복 연출: 단계마다 돌고 있는 무한 반복 애니메이션을 모아 minimal·동작 줄이기는 허용 목록(e2e/support/motion.ts) 밖 0개,
//   lite는 앰비언트·흐림 0개. 카탈로그 "연출 단계 견본"은 앱과 같은 클래스라 CSS 조건 자체를 검사한다
// - 마스코트 리그(JS rAF): minimal은 전환 뒤 DOM 쓰기 0, 동작 줄이기는 위치·크기(transform) 쓰기 0
// - 일회성 연출: 버튼 눌림·HUD 카운트업·시트 등장·진행바 빛 띠·토스트·타자 효과가 단계마다 다르게
// 앱 화면(월드맵·퀘스트)은 로그인 스펙 e2e/motion-tiers.spec.ts. 테스트 전용 페이지라 서버 env PYROAD_TEST_PAGES=1 (support/env.ts)

import { test, expect, type Page } from '@playwright/test';
import { watchCspViolations } from '../support/test';
import {
  AMBIENT,
  IDLE_LOOPS,
  MINIMAL_ALLOW,
  MOTION_MODES,
  blurredCount,
  loopNames,
  loopViolations,
  runningLoops,
  type MotionMode,
} from '../support/motion';
import {
  formatTimeLeft,
  msUntilKstMidnight,
} from '../../src/lib/world/missions';

let violations: string[] = [];
// 하이드레이션이 어긋나면 React 가 트리를 새로 그려 잡아 둔 요소가 떨어진다 (B68: CI 에서만 가끔 "not attached")
let hydrationErrors: string[] = [];
test.beforeEach(async ({ page }) => {
  violations = await watchCspViolations(page);
  hydrationErrors = [];
  page.on('pageerror', (e) => {
    if (/Minified React error #4(18|19|21|23|25)\b|hydrat/i.test(e.message))
      hydrationErrors.push(e.message);
  });
});
test.afterEach(() => {
  expect(violations, 'CSP 위반이 없어야 함 (B27)').toEqual([]);
  expect(hydrationErrors, '하이드레이션 불일치가 없어야 함 (B68)').toEqual([]);
});

async function openCatalog(page: Page, mode?: MotionMode) {
  const q = mode ? `?motion=${mode.tier}&reduced=${mode.reduced}` : '';
  await page.goto(`/dev/design${q}`);
  await expect(
    page.getByRole('heading', { name: 'pyRoad 디자인 카탈로그' }),
  ).toBeVisible();
  // 서버 HTML 에도 부트 스크립트의 data-motion="full" 이 있어 아래 확인만으로는 하이드레이션을 기다리지 못함 (B91)
  await expect(page.getByTestId('design-catalog')).toHaveAttribute(
    'data-hydrated',
    'true',
    { timeout: 30_000 },
  );
  if (mode) {
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-motion', mode.tier);
    await expect(html).toHaveAttribute(
      'data-reduced',
      mode.reduced === 'on' ? 'true' : 'false',
    );
  }
}

/** 이 뒤에 거는 타이머·rAF 를 멈춘다(이미 건 타이머는 그대로). 1회성 연출 중 상태를 시간에 기대지 않고 확인할 때 (B78) */
async function pauseClock(page: Page) {
  await page.clock.install();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
}

/**
 * 날아가는 보상(`.dm-fly`)이 생기는 순간을 센다. 1.4초 뒤 지워져 느린 CI 러너에서는 확인 전에 사라짐 (B78·B91).
 * 시계를 세우면 뒤늦게 하이드레이션되는 시간 글자가 달라져 React #418 (B81) → 시계 대신 DOM 추가를 기록
 */
async function countFlights(page: Page): Promise<() => Promise<number>> {
  await page.evaluate(() => {
    const w = window as unknown as { __dmFly: number };
    w.__dmFly = 0;
    new MutationObserver((records) => {
      for (const r of records)
        for (const n of r.addedNodes)
          if (
            n instanceof Element &&
            (n.matches('.dm-fly') || n.querySelector('.dm-fly'))
          )
            w.__dmFly++;
    }).observe(document.body, { childList: true, subtree: true });
  });
  return () =>
    page.evaluate(() => (window as unknown as { __dmFly: number }).__dmFly);
}

/** 리그 SVG 안의 속성 쓰기를 ms 동안 센다 (전체 / transform만) */
function rigWrites(page: Page, testId: string, ms: number) {
  return page.evaluate(
    ({ testId, ms }) =>
      new Promise<{ all: number; transform: number }>((resolve) => {
        const svg = document.querySelector(`[data-testid="${testId}"] svg`);
        if (!svg) return resolve({ all: -1, transform: -1 });
        const n = { all: 0, transform: 0 };
        const mo = new MutationObserver((records) => {
          for (const r of records) {
            n.all++;
            if (r.attributeName === 'transform') n.transform++;
          }
        });
        mo.observe(svg, { attributes: true, subtree: true });
        setTimeout(() => {
          mo.disconnect();
          resolve(n);
        }, ms);
      }),
    { testId, ms },
  );
}

/** 요소의 transform 세로 이동(px). none이면 0 */
async function translateY(page: Page, selector: string): Promise<number> {
  return page.locator(selector).evaluate((el) => {
    const t = getComputedStyle(el).transform;
    if (t === 'none') return 0;
    return new DOMMatrixReadOnly(t).m42;
  });
}

test.describe('카탈로그 /dev/design (P2-12)', () => {
  test('기기 시계가 서버와 몇 분 달라도 하이드레이션이 맞는다 (B68)', async ({
    page,
  }) => {
    // 느린 러너에서 서버 HTML 과 하이드레이션 사이에 분이 넘어가는 것을 고정으로 재현
    await page.clock.install({ time: Date.now() + 3 * 60_000 });
    await page.clock.resume();
    await openCatalog(page);
    // 하이드레이션 뒤 기기 시각으로 다시 그려진 남은 시간 (afterEach 가 하이드레이션 오류를 확인)
    const timer = page.getByTestId('mission-timer').first();
    await expect(async () => {
      const now = await page.evaluate(() => Date.now());
      await expect(timer).toHaveText(
        `새 미션까지 ${formatTimeLeft(msUntilKstMidnight(now))}`,
        { timeout: 500 },
      );
    }).toPass();
  });

  test('모든 절과 공통 컴포넌트가 보이고, 공유 카드는 실제 PNG로 그려진다', async ({
    page,
  }) => {
    await openCatalog(page);
    for (const id of [
      'motion',
      'colors',
      'type',
      'shape',
      'worlds',
      'motion-tokens',
      'buttons',
      'cards',
      'alert-dialog',
      'sheet',
      'toast',
      'tabs',
      'progress',
      'hud',
      'bubble',
      'reward',
      'tooltip',
      'social-login',
      'rig',
      'costume',
      'editor',
      'run-controls',
      'output-slip',
      'error-staging',
      'success-staging',
      'quiz',
      'celebrations',
      'achievements',
      'profile',
      'share-card',
      'sound',
      'legal',
    ]) {
      await expect(page.locator(`section#${id}`)).toHaveCount(1);
    }
    // 버튼 5변형 × 3크기
    for (const v of ['primary', 'secondary', 'reward', 'danger', 'ghost']) {
      for (const s of ['sm', 'md', 'lg']) {
        await expect(page.getByTestId(`btn-${v}-${s}`)).toBeVisible();
      }
    }
    await expect(page.getByTestId('sfx-celebrate')).toBeVisible();
    // 웹폰트: 제목은 Jua로 그려진다 (앱 레이아웃 밖이라 페이지가 직접 싣는다)
    expect(
      await page.evaluate(async () => {
        await document.fonts.ready;
        return document.fonts.check('24px Jua', '카탈로그');
      }),
    ).toBe(true);
    const res = await page.request.get('/dev/design/share-card/levelup');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('image/png');
    // 확인 모달: 열고 닫으면 연 버튼으로 포커스 복귀
    await page.getByTestId('open-alert').click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.getByTestId('open-alert')).toBeFocused();
  });

  test('이용권 잠금(P14-15): 노드·책 띠지·잠금 시트(코드 자동 하이픈·/pricing QR), 가격·결제 글자 없음', async ({
    page,
  }) => {
    await openCatalog(page);
    const demo = page.getByTestId('pass-lock-demo');
    await demo.scrollIntoViewIfNeeded();
    await expect(demo.getByTestId('stage-node-pass').first()).toHaveText(
      '이용권이 필요해요',
    );
    await expect(page.getByTestId('book-pass').first()).toBeVisible();
    await page.getByTestId('pass-lock-demo-open').click();
    const sheet = page.getByTestId('pass-lock-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText(
      '여기부터는 이용권이 있으면 갈 수 있어요',
    );
    const code = sheet.getByTestId('pass-code-input');
    await code.fill('abcd2345');
    await expect(code).toHaveValue('ABCD-2345');
    // QR 은 서버가 만든 SVG (빌드 때 force-static)
    const qr = sheet.getByTestId('pass-qr');
    await expect
      .poll(() => qr.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    const res = await page.request.get('/pricing/qr.svg');
    expect(res.headers()['content-type']).toContain('image/svg+xml');
    expect(await sheet.textContent()).not.toMatch(/결제|구매|가격|\d원/);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  });

  test('이용권 상태·HUD 체험 D-n·만료 카드 (P14-16)', async ({ page }) => {
    await openCatalog(page);
    const states = page.getByTestId('pass-status-demo');
    await states.first().scrollIntoViewIfNeeded();
    await expect(states).toHaveCount(4);
    // 무료: 코드 칸 / 체험을 씀: 코드 칸 없이 안내 / 체험: D-n 알약
    await expect(states.nth(0).getByTestId('pass-code-input')).toBeVisible();
    await expect(states.nth(1).getByTestId('pass-code-input')).toHaveCount(0);
    await expect(states.nth(1)).toContainText('체험은 한 번만');
    await expect(states.nth(2).getByTestId('pass-status-badge')).toHaveText(
      'D-5',
    );
    const hud = page.getByTestId('hud-trial');
    await expect(hud).toHaveCount(2);
    await expect(hud.first()).toHaveText('D-3');
    await expect(hud.first()).toHaveAttribute('href', '/settings#pass');
    await expect(hud.nth(1)).toHaveText('오늘까지');
    const card = page.getByTestId('pass-expired').first();
    await card.scrollIntoViewIfNeeded();
    await expect(card).toContainText('체험이 끝났어요');
    await card.getByTestId('pass-expired-open').click();
    const sheet = page.getByTestId('pass-lock-sheet');
    await expect(sheet).toBeVisible();
    // 체험을 쓴 학생: 시트에 코드 칸 없이 보호자님께만
    await expect(sheet.getByTestId('pass-code-input')).toHaveCount(0);
    await expect(sheet.getByTestId('pass-guardian')).toBeVisible();
    expect(await sheet.textContent()).not.toMatch(/결제|구매|가격|\d원/);
    await page.keyboard.press('Escape');
    await card.getByTestId('pass-expired-close').click();
    await expect(page.getByTestId('pass-expired')).toHaveCount(1);
  });

  test('막대에서 단계를 고르면 이 화면에만 적용되고 기기 저장소는 그대로', async ({
    page,
  }) => {
    await openCatalog(page);
    const before = await page.evaluate(() =>
      localStorage.getItem('pyroad.motion.prefs.v1'),
    );
    await page
      .getByTestId('motion-tier-choice')
      .getByRole('radio', { name: 'minimal' })
      .click();
    await expect(page.locator('html')).toHaveAttribute(
      'data-motion',
      'minimal',
    );
    await expect(page.getByTestId('budget-idleLoops')).toHaveText('끔');
    await page
      .getByTestId('motion-reduced-choice')
      .getByRole('radio', { name: '켜기' })
      .click();
    await expect(page.locator('html')).toHaveAttribute('data-reduced', 'true');
    await expect(page).toHaveURL(/motion=minimal/);
    await expect(page).toHaveURL(/reduced=on/);
    // 자동 + 기기 설정으로 돌아가면 루트(감지) 값으로
    await page
      .getByTestId('motion-tier-choice')
      .getByRole('radio', { name: '자동' })
      .click();
    await page
      .getByTestId('motion-reduced-choice')
      .getByRole('radio', { name: '기기 설정' })
      .click();
    await expect(page.locator('html')).toHaveAttribute('data-reduced', 'false');
    // 루트 감지는 느린 러너에서 테스트 도중에도 내려갈 수 있어(실측 full → lite) 처음 값이 아니라 지금 감지 값과 비교 (B94)
    await expect
      .poll(async () => {
        const motion = await page.locator('html').getAttribute('data-motion');
        const now = await page.getByTestId('motion-now').textContent();
        return !!now?.includes(`감지 ${motion}`);
      })
      .toBe(true);
    expect(
      await page.evaluate(() => localStorage.getItem('pyroad.motion.prefs.v1')),
    ).toBe(before);
  });

  test('기기의 동작 줄이기(prefers-reduced-motion)를 따른다', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openCatalog(page);
    await expect(page.locator('html')).toHaveAttribute('data-reduced', 'true');
    await expect(page.getByTestId('budget-springs')).toHaveText('끔');
  });
});

test.describe('연출 단계 대체: 반복 연출 (P2-12)', () => {
  for (const mode of MOTION_MODES) {
    test(`${mode.name}: 허용 목록 밖 반복 연출 0개`, async ({ page }) => {
      await openCatalog(page, mode);
      // 타자 효과 커서처럼 잠깐 도는 것과 시작 지연을 지나 자리 잡을 때까지
      await page.waitForTimeout(800);
      const loops = await runningLoops(page);
      const names = loopNames(loops);
      expect(loopViolations(mode, loops), names.join(', ')).toEqual([]);

      const blurred = await blurredCount(page);
      if (mode.tier === 'full') {
        // 검사가 실제로 무언가를 잡는지 (견본이 돌고 있음). 흐림은 움직임이 아니라 단계를 따른다
        if (mode.reduced === 'off') {
          expect(names).toEqual(
            expect.arrayContaining([...AMBIENT, 'mascot-bob', 'qr-sweep']),
          );
        }
        expect(blurred).toBeGreaterThan(0);
      } else {
        expect(blurred, 'lite부터 흐림 없음').toBe(0);
        // 큰 그림자는 단색 오프셋
        const shadow = await page
          .locator('.m-shadow')
          .first()
          .evaluate((el) => getComputedStyle(el).boxShadow);
        expect(shadow).toContain('0px 4px 0px');
      }
      if (mode.tier === 'lite' && mode.reduced === 'off') {
        expect(names).toEqual(expect.arrayContaining(['mascot-bob']));
        expect(names.filter((n) => AMBIENT.includes(n))).toEqual([]);
      }
      if (mode.tier === 'minimal' && mode.reduced === 'off') {
        expect(names.filter((n) => IDLE_LOOPS.includes(n))).toEqual([]);
        // 바쁨 표시는 기능 신호라 계속 돈다
        expect(names).toEqual(
          expect.arrayContaining(['waking-dot', 'spin', 'qr-busy']),
        );
        expect(names.every((n) => n in MINIMAL_ALLOW)).toBe(true);
      }
    });
  }
});

test.describe('연출 단계 대체: 마스코트 리그 (P2-12)', () => {
  test('full은 계속 그리고, minimal은 전환 뒤 DOM 쓰기 0, 동작 줄이기는 위치·크기 쓰기 0', async ({
    page,
  }) => {
    await openCatalog(page, MOTION_MODES[0]);
    await page.getByTestId('rig-pybaem').scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    expect((await rigWrites(page, 'rig-pybaem', 1000)).all).toBeGreaterThan(0);

    await openCatalog(page, MOTION_MODES[2]);
    await page.getByTestId('rig-pybaem').scrollIntoViewIfNeeded();
    await page.waitForTimeout(1500); // 첫 전환이 끝날 때까지
    expect((await rigWrites(page, 'rig-pybaem', 1500)).all).toBe(0);

    await openCatalog(page, MOTION_MODES[3]);
    await page.getByTestId('rig-pybaem').scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    // 상태를 바꿔도(기쁨 → 춤) 몸은 그대로, 표정만 즉시
    await page
      .getByTestId('rig-pybaem')
      .getByRole('button', { name: '춤', exact: true })
      .click();
    expect((await rigWrites(page, 'rig-pybaem', 1500)).transform).toBe(0);
  });
});

test.describe('연출 단계 대체: 일회성 연출 (P2-12)', () => {
  const face = '[data-testid="btn-primary-md"] .g-btn-face';

  test('버튼 눌림: full·minimal은 3px 내려감(minimal은 전환 없음), 동작 줄이기는 움직임 0 + 면 색', async ({
    page,
  }) => {
    for (const mode of [MOTION_MODES[0], MOTION_MODES[2], MOTION_MODES[3]]) {
      await openCatalog(page, mode);
      const btn = page.getByTestId('btn-primary-md');
      await btn.scrollIntoViewIfNeeded();
      const box = (await btn.boundingBox())!;
      const before = await btn
        .locator('.g-btn-face')
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(800); // 올려놓기 전환(jellyB 602ms)이 끝날 때까지
      const hover = await translateY(page, face);
      await page.mouse.down();
      await page.waitForTimeout(200);
      const down = await translateY(page, face);
      const pressedBg = await btn
        .locator('.g-btn-face')
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      const duration = await btn
        .locator('.g-btn-face')
        .evaluate((el) => getComputedStyle(el).transitionDuration);
      // 젤리 출렁임(WAAPI `animate()`)을 거는 순간을 센다 — 약 0.6초짜리라 느린 러너에선 확인 전에 끝남 (B91)
      await btn.locator('.g-btn-face').evaluate((el) => {
        const e = el as HTMLElement & { __jelly?: number };
        const animate = e.animate.bind(e);
        e.__jelly = 0;
        e.animate = (...args) => {
          e.__jelly!++;
          return animate(...args);
        };
      });
      await page.mouse.up();
      const jelly = await btn
        .locator('.g-btn-face')
        .evaluate((el) => (el as HTMLElement & { __jelly?: number }).__jelly);
      await page.mouse.move(0, 0);

      if (mode.reduced === 'on') {
        expect(hover, `${mode.name} 올려놓기`).toBe(0);
        expect(down, `${mode.name} 누름`).toBe(0);
        expect(pressedBg, '눌림은 면 색으로').not.toBe(before);
      } else {
        expect(hover, `${mode.name} 올려놓기 1px 뜸`).toBeCloseTo(-1, 0);
        expect(down, `${mode.name} 누름 3px`).toBeCloseTo(3, 0);
        if (mode.tier === 'minimal') expect(duration).toBe('0s');
        // full만 손을 떼면 젤리 출렁임(WAAPI)
        if (mode.tier === 'full') expect(jelly).toBeGreaterThan(0);
        else expect(jelly).toBe(0);
      }
    }
  });

  test('HUD 카운트업·팝: full은 숫자가 올라가며 팝, minimal·동작 줄이기는 바로 바뀌고 금색 틴트', async ({
    page,
  }) => {
    for (const mode of [MOTION_MODES[0], MOTION_MODES[2], MOTION_MODES[3]]) {
      await openCatalog(page, mode);
      const chip = page.getByTestId('hud-live').getByTestId('hud-coin');
      await chip.scrollIntoViewIfNeeded();
      // 바뀌는 동안 보인 숫자·틴트·팝을 페이지 안에서 모은다. 느린 CI는 Playwright 호출 한 번이 수백 ms라
      // "누르고 150ms 뒤 한 번 읽기"가 이미 끝 값일 수 있음 (B54)
      await chip.evaluate((el) => {
        const log = { nums: [] as string[], flash: false, anims: 0 };
        (window as unknown as { __hud: typeof log }).__hud = log;
        new MutationObserver(() => {
          log.nums.push(el.querySelector('.g-hud-num')?.textContent ?? '');
          log.flash ||= el.hasAttribute('data-flash');
          log.anims = Math.max(log.anims, el.getAnimations().length);
        }).observe(el, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
        });
      });
      await page.getByTestId('hud-coin-up').click();
      await expect(chip.locator('.g-hud-num')).toHaveText('1,317');
      const log = await page.evaluate(
        () =>
          (
            window as unknown as {
              __hud: { nums: string[]; flash: boolean; anims: number };
            }
          ).__hud,
      );
      const mids = log.nums.filter((n) => n !== '1,280' && n !== '1,317');
      if (mode.tier === 'full' && mode.reduced === 'off') {
        expect(mids, `카운트업 중간값 ${log.nums}`).not.toEqual([]);
        expect(log.anims, '칩 팝').toBeGreaterThan(0);
        expect(log.flash).toBe(false);
      } else {
        expect(mids, '즉시 교체').toEqual([]);
        expect(log.flash).toBe(true);
      }
    }
  });

  // 단계마다 테스트 하나: 네 단계를 한 테스트에서 돌면 카탈로그를 네 번 열어 GitHub 러너에서 59~66초, 느릴 때 90초 제한을 넘김 (B147)
  const expected = {
    full: { toast: 'g-toast-in', shine: true, caret: true, pop: 'qo-pop' },
    lite: {
      toast: 'g-toast-in-lite',
      shine: true,
      caret: true,
      pop: 'qo-pop-lite',
    },
    minimal: { toast: 'g-fade-in', shine: false, caret: false, pop: 'none' },
    reduced: { toast: 'none', shine: false, caret: false, pop: 'none' },
  };
  for (const mode of MOTION_MODES.slice(0, 4)) {
    test(`시트 등장·진행바 빛 띠·토스트·타자 효과가 단계마다 다르다 (${mode.name})`, async ({
      page,
    }) => {
      const want = expected[mode.reduced === 'on' ? 'reduced' : mode.tier];
      await openCatalog(page, mode);

      // 시트 (넓은 화면 = 가운데 상자): 동작 줄이기는 전환 없이 바로, minimal은 페이드만
      // 전환 속성은 누르기 **전에** transitionrun 으로 모은다: 보이는지 확인한 뒤에 getAnimations 로 보면 minimal 페이드(150ms)가
      // 이미 끝나 있는 일이 있었다 (P3-17 전체 실행에서 3번 중 1번 실패)
      await page.evaluate(() => {
        const w = window as unknown as { __sheetTransitions: Set<string> };
        w.__sheetTransitions = new Set();
        document.addEventListener('transitionrun', (e) => {
          const el = e.target as Element | null;
          if (el?.closest?.('[data-testid="sheet-popup"]') === el)
            w.__sheetTransitions.add(e.propertyName);
        });
      });
      await page.getByTestId('open-sheet').click();
      const sheet = page.getByTestId('sheet-popup');
      await expect(sheet).toBeVisible();
      await page.waitForTimeout(400);
      const props = await page.evaluate(() =>
        [
          ...(window as unknown as { __sheetTransitions: Set<string> })
            .__sheetTransitions,
        ].sort(),
      );
      if (mode.reduced === 'on') expect(props, mode.name).toEqual([]);
      else if (mode.tier === 'minimal') expect(props).toEqual(['opacity']);
      else expect(props).toContain('transform');
      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);

      // 진행바 빛 띠
      await page.getByTestId('progress-up').click();
      const shineEl = page.getByTestId('progress-bar').locator('.g-prog-shine');
      await expect(page.getByTestId('progress-bar')).toHaveAttribute(
        'data-rising',
        /a|b/,
      );
      const shine = await shineEl.evaluate(
        (el) => getComputedStyle(el).animationName,
      );
      expect(shine !== 'none', `${mode.name} 빛 띠`).toBe(want.shine);

      // 토스트 등장
      await page.getByTestId('toast-good').click();
      const toast = page.locator('.g-toast-region .g-toast').last();
      await expect(toast).toBeVisible();
      expect(
        await toast.evaluate((el) => getComputedStyle(el).animationName),
      ).toBe(want.toast);

      // 타자 효과: minimal·동작 줄이기는 처음부터 전체 문장(커서 없음)
      await page.getByTestId('bubble-retype').click();
      await expect(
        page.getByTestId('bubble-typing').getByTestId('bubble-caret'),
      ).toHaveCount(want.caret ? 1 : 0);
      // 대사창(P6-01): 같은 대체 + 누르면 남은 글자를 한 번에
      const dialogue = page.getByTestId('dialogue-box');
      if (want.caret) {
        await expect(dialogue).toHaveAttribute('data-typing', '');
        await dialogue.click();
      }
      await expect(dialogue).not.toHaveAttribute('data-typing');
      await expect(dialogue.locator('.g-bubble-rest')).toHaveText('');

      // 결과 쪽지 줄 카드 등장 (P6-06): full 스프링 · lite 짧게 · minimal·동작 줄이기 없음, 긴 출력은 앞 12줄만
      const slipLine = page
        .locator('section#output-slip [data-verdict="pass"] .qo-line')
        .first();
      await expect(slipLine).toHaveClass(/qo-pop/);
      expect(
        await slipLine.evaluate((el) => getComputedStyle(el).animationName),
        `${mode.name} 줄 카드`,
      ).toBe(want.pop);
    });
  }
});

test.describe('동행 펫 슬롯 (P5-08)', () => {
  for (const mode of MOTION_MODES.filter((m) =>
    ['full', 'lite', '동작 줄이기(full)'].includes(m.name),
  )) {
    test(`${mode.name}: 견본 펫이 파이뱀 곁에 서고 해제 뒤에도 따라와 지도 안에 있다`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await openCatalog(page, mode);
      const demo = page.getByTestId('world-pet-demo');
      // 운영과 같은 지도 견본에는 펫이 없다
      await expect(
        page.getByTestId('world-map-1').getByTestId('world-pet'),
      ).toHaveCount(0);
      const pet = demo.getByTestId('world-pet');
      const marker = demo.getByTestId('world-current-marker');
      await demo.scrollIntoViewIfNeeded();

      const near = async () => {
        const map = (await demo.locator('.world-map').boundingBox())!;
        const p = (await pet.boundingBox())!;
        const m = (await marker.boundingBox())!;
        expect(p.x).toBeGreaterThanOrEqual(map.x - 1);
        expect(p.x + p.width).toBeLessThanOrEqual(map.x + map.width + 1);
        // 파이뱀 발치 옆 (가로로 파이뱀 폭 안팎, 바닥 높이가 비슷)
        expect(Math.abs(p.x + p.width / 2 - (m.x + m.width / 2))).toBeLessThan(
          m.width,
        );
        expect(Math.abs(p.y + p.height - (m.y + m.height))).toBeLessThan(40);
      };
      await expect(pet).toBeVisible();
      await near();
      await demo.getByTestId('pet-demo-play').click();
      await expect(page.getByText('새 스테이지가 열렸어요! 3단계')).toBeVisible(
        {
          timeout: 15_000,
        },
      );
      await page.waitForTimeout(400);
      await near();
    });
  }
});

test.describe('성공 연출 (P6-08)', () => {
  for (const mode of [MOTION_MODES[0], MOTION_MODES[2], MOTION_MODES[3]]) {
    test(`${mode.name}: 도장·별·카운트업이 단계를 따르고, Esc로 끝 상태로 건너뛴다`, async ({
      page,
    }) => {
      await openCatalog(page, mode);
      const demo = page.getByTestId('success-flags-on');
      await demo.scrollIntoViewIfNeeded();
      const full = mode.tier === 'full' && mode.reduced === 'off';
      // full: 다시 보기로 새로 그린 장면의 도중(도장이 찍히는 중)을 페이지 안에서 잡아 그 자리에서 Esc.
      // 느린 CI는 Playwright 호출 몇 번이면 1.6초 장면이 저절로 끝나 "도중" 검사가 빗나감 (B54)
      const mid = full
        ? page.evaluate(
            () =>
              new Promise<{ xp: string; stamp: number; skipMs: number }>(
                (resolve) => {
                  const q = '[data-testid="success-flags-on"]';
                  const old = document.querySelector(
                    `${q} [data-testid="quest-reward"]`,
                  );
                  const tick = () => {
                    const d = document.querySelector(q);
                    const strip = d?.querySelector(
                      '[data-testid="quest-reward"]',
                    );
                    const stamp =
                      d?.querySelector('.qx-stamp')?.getAnimations().length ??
                      0;
                    if (
                      !strip ||
                      strip === old ||
                      strip.hasAttribute('data-done') ||
                      !stamp
                    )
                      return void requestAnimationFrame(tick);
                    const xp =
                      strip.querySelector('[data-testid="reward-xp-count"]')
                        ?.textContent ?? '';
                    const t0 = performance.now();
                    dispatchEvent(
                      new KeyboardEvent('keydown', { key: 'Escape' }),
                    );
                    const wait = () =>
                      strip.hasAttribute('data-done')
                        ? resolve({ xp, stamp, skipMs: performance.now() - t0 })
                        : void requestAnimationFrame(wait);
                    wait();
                  };
                  tick();
                },
              ),
          )
        : null;
      await page.getByTestId('success-replay').click();
      const strip = demo.getByTestId('quest-reward');
      const xp = strip.getByTestId('reward-xp-count');
      await expect(strip).toBeVisible();
      await expect(strip.getByTestId('reward-stars')).toHaveAccessibleName(
        '별 2개 / 3개',
      );
      await expect(strip.getByTestId('reward-coins')).toBeVisible();
      const stampAnims = () =>
        demo.locator('.qx-stamp').evaluate((el) => el.getAnimations().length);

      if (mid) {
        // 진행 중: 숫자가 아직 끝 값 전, 도장은 내려찍는 중 → Esc 한 번에(장면 시간 1.6초를 기다리지 않고) 끝 값·끝 모습
        const m = await mid;
        expect(m.xp).not.toBe('45');
        expect(m.stamp).toBeGreaterThan(0);
        expect(m.skipMs).toBeLessThan(1000);
        await expect(strip).toHaveAttribute('data-done', 'true');
        await expect(xp).toHaveText('45');
        expect(await stampAnims()).toBe(0);
        // 축하 카드 파이뱀(리그, B32 대체): 뿌듯 → 기쁨 점프
        await expect(
          page.getByTestId('success-card').getByTestId('celebration-mascot'),
        ).toHaveAttribute('data-rig-state', 'happy');
      } else {
        // minimal·동작 줄이기: 처음부터 끝 값 (minimal 도장은 페이드, 동작 줄이기는 움직임 0)
        await expect(strip).toHaveAttribute('data-done', 'true');
        await expect(xp).toHaveText('45');
        if (mode.reduced === 'on') expect(await stampAnims()).toBe(0);
      }
      // 이야기 쪽 파이뱀: 기쁨 점프 뒤 응원
      await expect(page.getByTestId('success-pybaem')).toHaveAttribute(
        'data-rig-state',
        'cheer',
        { timeout: 3_000 },
      );
    });
  }
});

test.describe('축하 오버레이 (P6-13)', () => {
  for (const mode of MOTION_MODES) {
    test(`${mode.name}: 카드 7종 견본, 실제 오버레이는 연출 중 Esc로 끝 상태 → Enter로 다음 → 맨 뒤 스테이지 클리어`, async ({
      page,
    }) => {
      const full = mode.tier === 'full' && mode.reduced === 'off';
      await openCatalog(page, mode);
      const section = page.locator('section#celebrations');
      await section.scrollIntoViewIfNeeded();
      for (const kind of [
        'level_up',
        'badges',
        'stage_clear',
        'golden_key',
        'project_complete',
        'rewards',
        'chest',
        'free_complete',
      ]) {
        await expect(section.getByTestId(`catalog-cel-${kind}`)).toBeVisible();
      }
      // 견본도 연출이 끝나면 끝 모습 (보물상자는 열린 뚜껑)
      await expect(
        section.getByTestId('catalog-cel-chest').locator('.cel-card'),
      ).toHaveAttribute('data-settled', 'true', { timeout: 5_000 });

      // 등장 연출(약 1.3초 타이머)은 느린 CI 러너에서 클릭·확인 사이에 다 지나간다 → 시계를 세워 연출 중을 잡는다 (B78)
      if (full) await pauseClock(page);
      await page.getByTestId('celebration-open-stage').click();
      const overlay = page.getByTestId('celebration-overlay');
      const level = overlay.getByTestId('celebration-step-level_up');
      await expect(level).toBeVisible();
      await expect(
        page.getByRole('dialog', { name: '레벨 3 달성' }),
      ).toBeVisible();
      if (full) {
        // 등장 연출 중: 카드 안 1회성 애니메이션이 돈다 → Esc 한 번에 끝 상태(돌고 있는 애니메이션 0), 오버레이는 그대로
        await expect(level).not.toHaveAttribute('data-settled', /.*/);
        await page.keyboard.press('Escape');
        await expect(level).toHaveAttribute('data-settled', 'true');
        expect(
          await level.evaluate(
            (el) =>
              el.getAnimations({ subtree: true }).filter(
                (a) =>
                  a instanceof CSSAnimation &&
                  a.playState === 'running' &&
                  // 자동 넘김 막대는 연출이 아니라 타이머 표시라 Esc 뒤에도 돈다 (마우스가 카드 위면 멈춤 → 그때만 통과하던 것, B48)
                  a.animationName !== 'celebration-countdown',
              ).length,
          ),
        ).toBe(0);
        await page.clock.resume();
      } else {
        // lite는 짧게 끝나고, minimal·동작 줄이기는 처음부터 끝 상태
        await expect(level).toHaveAttribute('data-settled', 'true', {
          timeout: mode.tier === 'lite' && mode.reduced === 'off' ? 3_000 : 500,
        });
      }
      await expect(overlay.getByTestId('celebration-cta')).toBeFocused();
      const stage = overlay.getByTestId('celebration-step-stage_clear');
      await expect(async () => {
        if (!(await stage.isVisible())) await page.keyboard.press('Enter');
        await expect(stage).toBeVisible({ timeout: 500 });
      }).toPass({ timeout: 15_000 });
      await expect(stage.getByTestId('celebration-map-cta')).toBeFocused();
      // 닫으면 연 버튼으로 포커스 복귀, 뒤 화면 조용히 해제
      await overlay.getByRole('button', { name: '모두 닫기' }).click();
      await expect(overlay).toHaveCount(0);
      await expect(page.getByTestId('celebration-open-stage')).toBeFocused();
      await expect(page.locator('html')).not.toHaveAttribute(
        'data-celebrating',
      );
    });
  }
});

test.describe('별점 (P8-05)', () => {
  test('다시 풀어 새 별 띠 · 시트 "복습 도전 가능" 딱지', async ({ page }) => {
    await openCatalog(page, MOTION_MODES[3]);
    const retry = page.getByTestId('success-retry');
    await retry.scrollIntoViewIfNeeded();
    const strip = retry.getByTestId('quest-reward');
    await expect(strip).toHaveAttribute('data-review', 'true');
    await expect(strip.getByTestId('reward-new-stars')).toHaveText('새 별 +2');
    await expect(strip.getByTestId('reward-xp')).toHaveCount(0);
    await expect(strip.getByTestId('reward-stars')).toHaveAccessibleName(
      '별 3개 / 3개',
    );

    const demo = page.getByTestId('stage-sheet-demo');
    await demo.scrollIntoViewIfNeeded();
    await demo.getByRole('button', { name: '통과한 스테이지' }).click();
    const sheet = page.getByTestId('stage-sheet');
    // 별 3개 미만 줄(코드 퀘스트·퀴즈)마다 딱지 (§12-Q64)
    await expect(sheet.getByTestId('stage-sheet-review').first()).toHaveText(
      '복습 도전 가능',
    );
  });
});

test.describe('스테이지 보물상자 (P8-06)', () => {
  for (const mode of [MOTION_MODES[0], MOTION_MODES[2], MOTION_MODES[3]]) {
    test(`${mode.name}: 3상태 · 열 수 있는 상자만 들썩(full·lite) · 열기 → 상자 축하 카드`, async ({
      page,
    }) => {
      await openCatalog(page, mode);
      const demo = page.getByTestId('stage-chest-demo');
      await demo.scrollIntoViewIfNeeded();
      const rows = demo.getByTestId('stage-chest');
      await expect(rows).toHaveCount(5);
      await expect(rows.nth(0)).toHaveAttribute('data-state', 'locked');
      await expect(rows.nth(1)).toHaveAttribute('data-state', 'ready');
      await expect(rows.nth(2)).toHaveAttribute('data-state', 'opened');
      // 내용 공개형: 안에 든 것을 열기 전부터 (마지막 스테이지 50)
      await expect(rows.nth(0)).toContainText('코인 30');
      await expect(rows.nth(3)).toContainText('코인 50');
      // 별은 채웠어도 코드 퀘스트 0개면 잠김 (§12-Q65 (c))
      await expect(rows.nth(4)).toHaveAttribute('data-state', 'locked');
      await expect(rows.nth(4)).toContainText('코드 퀘스트를 하나 풀면 열려요');
      await expect(demo.getByTestId('stage-chest-open')).toHaveCount(1);

      const names = loopNames(await runningLoops(page));
      const moving = mode.tier !== 'minimal' && mode.reduced === 'off';
      expect(names.includes('sc-wiggle')).toBe(moving);
      // 노드 견본(통과 · 보물상자 열 수 있음)의 작은 상자
      expect(names.includes('wn-chest')).toBe(moving);
      await expect(
        page.getByTestId('world-node-states').locator('.wn-chest'),
      ).toHaveCount(1);
      // 별 100% 노드: 금색 왕관 (움직임 없음, §12-Q65 (d))
      await expect(
        page
          .getByTestId('world-node-states')
          .locator('.wn[data-perfect] .wn-perfect'),
      ).toHaveCount(1);

      await demo.getByTestId('stage-chest-open').click();
      const overlay = page.getByTestId('celebration-overlay');
      await expect(overlay.getByTestId('celebration-step-chest')).toBeVisible();
      // 카탈로그엔 카드 견본도 같은 제목 id 를 써서 대화 상자 이름 대신 제목으로 (실제 화면은 e2e/world-chest.spec.ts)
      await expect(
        overlay.getByRole('heading', { name: '보물상자가 열렸어요!' }),
      ).toBeVisible();
      await expect(overlay.getByTestId('celebration-live')).toContainText('30');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(overlay).toBeHidden();
    });
  }
});

test.describe('데일리 미션 (P8-07)', () => {
  for (const mode of [MOTION_MODES[0], MOTION_MODES[2], MOTION_MODES[3]]) {
    test(`${mode.name}: 진행·달성·받음·지난 보상 · 받기 → 받았어요, 보상이 HUD 로 날아감(full만)`, async ({
      page,
    }) => {
      const full = mode.tier === 'full' && mode.reduced === 'off';
      await openCatalog(page, mode);
      const demo = page.getByTestId('mission-list-demo');
      await demo.scrollIntoViewIfNeeded();
      const first = demo.getByTestId('mission-demo').first();
      await expect(first.getByTestId('mission-quest_2')).toHaveAttribute(
        'data-state',
        'doing',
      );
      await expect(first.getByTestId('mission-review_1')).toContainText(
        '받았어요',
      );
      await expect(
        first.getByRole('heading', { name: /지난 보상/ }),
      ).toBeVisible();
      await expect(first.getByText('어제')).toBeVisible();
      await expect(first.getByTestId('mission-timer')).toContainText(
        '새 미션까지',
      );
      // HUD 견본: 받을 보상이 있으면 금색 점
      await expect(
        page.getByTestId('world-hud-demo').getByTestId('hud-mission').last(),
      ).toHaveAttribute('data-ready');

      const flights = await countFlights(page);
      await first
        .getByTestId('mission-daily_quiz')
        .getByTestId('mission-claim')
        .click();
      await expect(first.getByTestId('mission-daily_quiz')).toHaveAttribute(
        'data-state',
        'claimed',
      );
      const flying = await flights();
      if (full) expect(flying).toBeGreaterThan(0);
      else expect(flying).toBe(0);
    });
  }
});

test.describe('출석 도장 (P8-08)', () => {
  for (const mode of [MOTION_MODES[0], MOTION_MODES[2], MOTION_MODES[3]]) {
    test(`${mode.name}: 3일째 도장 → 칸에 출석 도장·코인 날아감(full만), 7일째 → 방패 든 상자 카드`, async ({
      page,
    }) => {
      await openCatalog(page, mode);
      const demo = page.getByTestId('attendance-demo-section');
      await demo.scrollIntoViewIfNeeded();
      const [third, seventh] = [
        demo.getByTestId('attendance-demo').nth(0),
        demo.getByTestId('attendance-demo').nth(1),
      ];
      await expect(third.getByTestId('attendance-cell-3')).toHaveAttribute(
        'data-state',
        'next',
      );
      await expect(demo.getByTestId('attendance-demo').nth(2)).toContainText(
        '방패가 불꽃을 지켜 줬어요',
      );
      // HUD 견본: 방패 2개
      await expect(
        page.getByTestId('world-hud-demo').getByTestId('hud-shields'),
      ).toHaveAttribute('data-n', '2');

      const flights = await countFlights(page);
      await third.getByTestId('attendance-stamp').click();
      await expect(third.getByTestId('attendance-cell-3')).toHaveAttribute(
        'data-state',
        'done',
      );
      await expect(
        third.getByTestId('attendance-cell-3').locator('.at-stamp'),
      ).toBeVisible();
      // 코인은 도장이 닿는 순간 HUD 견본으로 (full 만, 나머지는 날아가지 않음)
      if (mode.tier === 'full' && mode.reduced === 'off')
        await expect.poll(flights).toBeGreaterThan(0);
      else expect(await flights()).toBe(0);

      await seventh.getByTestId('attendance-stamp').click();
      const overlay = page.getByTestId('celebration-overlay');
      await expect(overlay.getByTestId('celebration-step-chest')).toContainText(
        '스트릭 방패',
      );
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(overlay).toBeHidden();
      // 찍은 7일째 칸: 도장 + 모서리 열린 상자 (§12-Q66 ⑤). 다른 찍은 칸에는 없음
      const seventhCell = seventh.getByTestId('attendance-cell-7');
      await expect(seventhCell).toHaveAttribute('data-state', 'done');
      await expect(seventhCell.locator('.at-stamp')).toBeVisible();
      await expect(
        seventhCell.locator('.at-chest-mark [data-reward="chestOpen"]'),
      ).toBeVisible();
      await expect(seventh.locator('.at-chest-mark')).toHaveCount(1);
    });
  }
});

test.describe('업적 도감 (P8-10)', () => {
  for (const mode of [MOTION_MODES[0], MOTION_MODES[2], MOTION_MODES[3]]) {
    test(`${mode.name}: 실루엣·비밀·반짝임 → 받기 → 지갑 잔액·코인 날아감(full만), 반짝임은 full·lite만 돎`, async ({
      page,
    }) => {
      await openCatalog(page, mode);
      const book = page
        .getByTestId('achievement-book-demo')
        .getByTestId('achievement-book');
      await book.scrollIntoViewIfNeeded();
      await expect(book.getByTestId('achievement-level_50')).toContainText(
        '???',
      );
      await expect(book.getByTestId('achievement-quests_10')).toHaveAttribute(
        'data-state',
        'locked',
      );
      await expect(book.getByText('실수도 실력이 돼요!')).toBeVisible();
      const ready = book.getByTestId('achievement-stage_clear');
      const glint = ready.locator('.ab-glint').first();
      const anim = await glint.evaluate(
        (el) => getComputedStyle(el).animationName,
      );
      expect(anim).toBe(
        mode.tier === 'full' && mode.reduced === 'off' ? 'ab-glint' : 'none',
      );
      await expect(glint).toBeVisible();

      const flights = await countFlights(page);
      await ready.getByTestId('achievement-claim').click();
      await expect(ready).toHaveAttribute('data-state', 'earned');
      await expect(book.locator('[data-ab-wallet]')).toContainText(
        '코인 1,250개',
      );
      const flying = await flights();
      if (mode.tier === 'full' && mode.reduced === 'off')
        expect(flying).toBeGreaterThan(0);
      else expect(flying).toBe(0);
    });
  }
});

test.describe('휴식 알림 (P8-12)', () => {
  for (const mode of [MOTION_MODES[0], MOTION_MODES[3]]) {
    test(`${mode.name}: 권유 → 10초 쉬기 → 다 쉬었어요, Esc는 조금만 더`, async ({
      page,
    }) => {
      await openCatalog(page, mode);
      const open = page.getByTestId('rest-demo-ask');
      await open.scrollIntoViewIfNeeded();
      await open.click();
      const ask = page.getByRole('dialog', { name: '40분이나 모험했어요!' });
      await expect(ask).toBeVisible();
      await expect(ask.getByRole('button', { name: '5분 쉬기' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);

      await open.click();
      await page.getByRole('button', { name: '5분 쉬기' }).click();
      await expect(page.getByRole('timer')).toHaveText(/^0:(10|0\d)$/);
      await expect(
        page.getByRole('dialog', { name: '다 쉬었어요!' }),
      ).toBeVisible({
        timeout: 15_000,
      });
      await page.getByRole('button', { name: '다시 모험하기' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });
  }
});

test.describe('꾸미기 렌더러 (P9-04)', () => {
  for (const width of [360, 1280]) {
    test(`${width}px: 코스튬 × 포즈 격자가 스킨을 따라 다시 칠해지고 격자만 가로로 밀린다`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await openCatalog(page);
      const grid = page.getByTestId('costume-grid');
      await grid.scrollIntoViewIfNeeded();
      // 조각 12(메이커 베레모·탐정 모자 P11-14 포함) + 다 입기 1 행 × 14상태
      await expect(grid.locator('tr[data-costume]')).toHaveCount(13);
      await expect(grid.locator('td svg')).toHaveCount(13 * 14);
      await expect(
        grid.locator('svg text, svg foreignObject, svg image'),
      ).toHaveCount(0);
      // 스킨 바꾸기: 몸색이 하늘파랑으로
      await grid.getByRole('button', { name: '하늘파랑' }).click();
      await expect(grid.locator('table')).toHaveAttribute('data-skin', 'sky');
      await expect(
        grid
          .locator('tr[data-costume="hat_wizard"] td')
          .first()
          .locator('ellipse[fill="#88BCE2"]'),
      ).toHaveCount(2);
      // 격자는 제 상자 안에서만 넘친다 (페이지 가로 넘침 없음)
      const box = await grid.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      await expect(
        page.getByTestId('costume-live').locator('svg[role="img"]'),
      ).toBeVisible();
      await grid.screenshot({
        path: testInfo.outputPath(`costume-grid-${width}.png`),
      });
    });
  }
});

test.describe('꾸민 아바타·테두리 (P9-05)', () => {
  for (const width of [360, 1280]) {
    test(`${width}px: 모자는 32px 칩 안에, 테두리 3종이 칩과 같은 크기로 겹치고 화면 안에 있다`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await openCatalog(page);
      const demo = page.getByTestId('user-avatar-look-demo');
      await demo.scrollIntoViewIfNeeded();
      const avatars = demo.getByTestId('user-avatar');
      await expect(avatars).toHaveCount(5 * 3);
      for (const art of ['sprout', 'star', 'wave'])
        await expect(
          demo.locator(`svg.avatar-frame[data-art="${art}"]`).first(),
        ).toBeVisible();
      // 32px: 모자(마법사 −12) 끝이 칩 위로 나가지 않음
      const small = demo
        .locator('[data-look="마법사 + 별빛 테두리"]')
        .getByTestId('user-avatar')
        .last();
      const chip = await small.boundingBox();
      const hat = await small.locator('[data-hat="wizard"]').boundingBox();
      expect(chip!.width).toBe(32);
      expect(hat!.y).toBeGreaterThanOrEqual(chip!.y - 0.5);
      // 테두리는 칩과 같은 칸 (바깥 크기 그대로)
      const ring = await small.locator('svg.avatar-frame').boundingBox();
      expect(Math.round(ring!.width)).toBe(32);
      const box = await demo.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      await demo.screenshot({
        path: testInfo.outputPath(`avatar-look-${width}.png`),
      });
    });
  }
});

test.describe('상점 아이템 카탈로그 (P9-01)', () => {
  for (const width of [360, 1280]) {
    test(`${width}px: 아이템 26종(메이커 4종 P11-14 포함)이 썸네일·가격과 함께 보이고 칸이 화면 안에 있다`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openCatalog(page);
      const section = page.locator('#shop');
      await section.scrollIntoViewIfNeeded();
      const items = section.locator('[data-item]');
      await expect(items).toHaveCount(26);
      await expect(section.locator('[data-item="pet_dragon"]')).toContainText(
        '1,500',
      );
      await expect(section.locator('[data-item="golden_key"]')).toContainText(
        '한 주에 1개',
      );
      await expect(
        section.locator('[data-item^="pet_"] svg[viewBox="0 0 48 48"]'),
      ).toHaveCount(5); // 느릿이 (P11-14)
      for (const box of await items.evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect().right),
      ))
        expect(box).toBeLessThanOrEqual(width);
    });
  }
});

test.describe('상점 화면 (P9-02)', () => {
  for (const width of [360, 1280]) {
    test(`${width}px: 가짜 서버 상점에서 미리 보기 → 구매 → 축하 → 바로 입기, 칸이 화면 안`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openCatalog(page);
      const demo = page.getByTestId('catalog-shop-screen');
      await demo.scrollIntoViewIfNeeded();
      await expect(demo.locator('[data-item]')).toHaveCount(12); // 코스튬 탭 (메이커 모자 2 P11-14 포함)
      await demo.getByRole('button', { name: /^마법사 모자,/ }).click();
      const sheet = page.getByTestId('shop-sheet');
      await expect(sheet.getByTestId('shop-stage')).toHaveAttribute(
        'data-look',
        /"hat":"wizard"/,
      );
      await sheet.getByTestId('shop-buy').click();
      await sheet.getByTestId('shop-buy-confirm').click();
      const card = page.getByTestId('celebration-step-purchase');
      await expect(card).toContainText('마법사 모자');
      await card.getByTestId('purchase-wear').click();
      await expect(page.getByTestId('celebration-overlay')).toHaveCount(0);
      await expect(demo.locator('[data-item="hat_wizard"]')).toHaveAttribute(
        'data-state',
        'equipped',
      );
      // 코인 부족·오류 상태 견본
      await expect(page.getByTestId('catalog-shop-error')).toContainText(
        '상점 문을 열지 못했어요',
      );
      await expect(
        page.getByTestId('catalog-purchase-pet_dragon'),
      ).toContainText('용용이');
      // 페이지 전체 가로 넘침 없음 (B73: HUD 견본은 자기 칸 안에서만 가로로 밈)
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
    });
  }
});

test.describe('보스 배틀 (P9-12)', () => {
  for (const width of [360, 1280]) {
    test(`${width}px: 공격 = HP 한 칸·보스 깜빡, 피격 = 하트 한 개·무대 흔들림, 숫자는 글자로, 가로 넘침 없음`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await openCatalog(page, { name: 'full', tier: 'full', reduced: 'off' });
      const demo = page.getByTestId('boss-live');
      await demo.scrollIntoViewIfNeeded();
      const hp = demo.getByTestId('boss-hp');
      await expect(hp.getByRole('progressbar')).toHaveAttribute(
        'aria-valuetext',
        '보스 HP 5/5',
      );
      // 가장 긴 보스 이름도 말줄임 없이 다 보이고 무대 밖으로 안 나감 (B98: 360에서 "출력 대…")
      expect(
        await demo.evaluate((arena) => {
          const name = arena.querySelector<HTMLElement>('.bb-hp-name')!;
          const was = name.textContent;
          name.textContent = '이야기 뒤죽박죽 버그버그';
          const ok =
            name.scrollWidth <= name.clientWidth &&
            arena.querySelector('.bb-hp')!.getBoundingClientRect().right <=
              arena.getBoundingClientRect().right;
          name.textContent = was;
          return ok;
        }),
      ).toBe(true);
      await demo.getByTestId('boss-demo-attack').click();
      await expect(hp).toHaveAttribute('data-hp', '4');
      await expect(demo.locator('.bb-rig[data-flash]')).toHaveCount(1);
      await expect(demo.locator('.bb-shot')).toHaveCount(1);
      await demo.getByTestId('boss-demo-hurt').click();
      await expect(demo.getByTestId('boss-hearts')).toHaveAttribute(
        'aria-label',
        '하트 2개 남음',
      );
      await expect(demo.locator('.bb-stage[data-shake]')).toHaveCount(1);
      await expect(demo.locator('.bb-heart[data-breaking]')).toHaveCount(1);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
      await demo.screenshot({
        path: testInfo.outputPath(`boss-live-${width}.png`),
      });
      await page
        .getByTestId('boss-states')
        .screenshot({ path: testInfo.outputPath(`boss-states-${width}.png`) });
    });
  }

  test('동작 줄이기: 별탄·흔들림 애니메이션 없이 "−1" 글자와 하트·HP 값만 바뀐다', async ({
    page,
  }) => {
    await openCatalog(page, { name: 'reduced', tier: 'full', reduced: 'on' });
    const demo = page.getByTestId('boss-live');
    await demo.scrollIntoViewIfNeeded();
    await demo.getByTestId('boss-demo-hurt').click();
    await expect(demo.getByTestId('boss-hearts')).toHaveAttribute(
      'data-hearts',
      '2',
    );
    const names = await demo.evaluate((el) =>
      [...el.querySelectorAll('.bb-stage, .bb-heart, .bb-rig, .bb-shot')]
        .map((n) => getComputedStyle(n).animationName)
        .filter((n) => n !== 'none'),
    );
    expect(names).toEqual([]);
    await expect(demo.locator('.bb-dmg')).toBeVisible();
  });
});
