// 공개 커리큘럼 예시 화면에 어느 퀘스트의 정답도 보이지 않는지 (P14-05). 그림 속 글자는 leakScan 이 못 보므로 찍는 코드를 검사한다
//   ① 거북이 자유 코드는 모든 퀘스트·프로젝트 단계의 진짜 채점에서 불합격
//   ② 화면에 보이는 코드 줄이 어떤 퀘스트의 "채워야 하는 줄"(정답 − 처음 코드)도 아님

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadContent, type LoadedQuest } from '@/lib/content/load';
import { EXECUTION_TIMEOUT_MS } from '@/lib/pyodide/constants';

import { CODE_SHOTS, QUIZ_SHOTS, SPIRAL } from '../../curriculum-shots/shots';
import { NodePyodideRunner } from '../../pyodide/nodeRunner';
import { CONTENT_DIR } from '../lib/paths';
import { checkUnit, loadUnits, planRuns } from '../lib/solutionCheck';

const { units } = loadUnits(CONTENT_DIR);
const tree = loadContent(CONTENT_DIR);
const squash = (s: string) => s.replace(/\s+/g, '');

/** 거의 모든 거북이 처음 코드에 있는 준비 줄 */
const SETUP = new Set(['importturtle', 't=turtle.Turtle()']);

/** 정답에서 처음 코드에 없던 줄 (여덟 글자 미만은 흔한 낱말이라 뺌) */
const answerLines = units.flatMap((u) => {
  const given = new Set(u.initialCode.split('\n').map(squash));
  return (u.solution ?? '')
    .split('\n')
    .map(squash)
    .filter((l) => l.length >= 8 && !given.has(l))
    .map((line) => ({ line, quest: `${u.key} ${u.title}` }));
});

function hits(code: string): string[] {
  return code
    .split('\n')
    .map(squash)
    .filter((l) => l.length >= 8 && !l.startsWith('#') && !SETUP.has(l))
    .flatMap((l) => {
      // print(식) 은 식만으로도 정답 줄의 조각이 될 수 있음 (360 / n)
      const inner = /^print\(([^"']{4,})\)$/.exec(l)?.[1];
      return answerLines
        .filter(
          ({ line }) => line.includes(l) || (!!inner && line.includes(inner)),
        )
        .map(({ quest }) => `${l} ← ${quest}`);
    });
}

function find(shot: { world: string; stage: number; title: string }) {
  const found = tree.worlds
    .find((w) => w.world.slug === shot.world)
    ?.stages.find((s) => s.stage.order === shot.stage)
    ?.quests.find((q: LoadedQuest) => q.quest.title === shot.title)?.quest;
  if (!found) throw new Error(`퀘스트가 없어요: ${shot.title}`);
  return found;
}

describe('거북이 자유 코드', () => {
  let runner: NodePyodideRunner;
  beforeAll(async () => {
    runner = await NodePyodideRunner.create({
      timeoutMs: EXECUTION_TIMEOUT_MS,
    });
  }, 180_000);
  afterAll(() => runner?.close());

  it('모든 퀘스트·프로젝트 단계에서 불합격', async () => {
    const passed: string[] = [];
    for (const unit of units) {
      const report = await checkUnit(
        runner,
        { ...unit, initialCode: '', solution: SPIRAL },
        planRuns(unit.scenarios, { seeds: 1, unseededRuns: 0 }),
        EXECUTION_TIMEOUT_MS,
      );
      expect(report.internalError, unit.key).toBeUndefined();
      expect(report.solution.length, unit.key).toBeGreaterThan(0);
      if (
        report.solution.every((r) => r.passed) ||
        report.solution.every((r) => r.questRule?.passed)
      )
        passed.push(unit.key);
    }
    process.stderr.write(
      `curriculumShots: 검증 단위 ${units.length}개에서 통과 ${passed.length}개\n`,
    );
    expect(passed).toEqual([]);
  }, 120_000);
});

describe('화면에 보이는 코드 줄이 다른 퀘스트의 답이 아님', () => {
  it('예전에 잘못 찍은 코드는 잡음', () => {
    expect(hits('total = total + i').length).toBeGreaterThan(0);
    expect(hits('print(360 / n)').length).toBeGreaterThan(0);
    expect(hits('t.color(colors[i % 3])').length).toBeGreaterThan(0);
  });

  for (const shot of CODE_SHOTS)
    it(shot.title, () => {
      const quest = find(shot);
      if (quest.quest_type !== 'code') throw new Error('코드 퀘스트가 아님');
      expect(hits(shot.code ?? quest.prompt.starter_code)).toEqual([]);
    });

  for (const shot of QUIZ_SHOTS)
    it(shot.title, () => {
      const quest = find(shot);
      if (quest.quest_type !== 'quiz') throw new Error('퀴즈가 아님');
      const quiz = quest.prompt.quiz as {
        code?: string;
        lines?: { code: string }[];
        options?: { text: string }[];
        tokens?: { text: string }[];
      };
      const visible = [
        quiz.code ?? '',
        ...(quiz.lines ?? []).map((l) => l.code),
        ...(quiz.options ?? quiz.tokens ?? []).map((o) => o.text),
      ].join('\n');
      expect(visible.trim()).not.toBe('');
      expect(hits(visible)).toEqual([]);
    });
});
