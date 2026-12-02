import { describe, it, expect } from 'vitest';
import { buildCelebrationEvents, levelUpEvents } from '../celebrationEvents';
import type { QuestCompleteResponse } from '../rewards';
import { achv } from '@/lib/quest/__tests__/achievementFixture';

const base: QuestCompleteResponse = {
  already_completed: false,
  xp_gained: 50,
  total_xp: 150,
  level_before: 1,
  level_after: 1,
  new_achievements: [],
  stage_cleared: null,
  next_quest_id: 'q2',
  golden_keys: 3,
  hints_used: 0,
  used_golden_key: false,
  coins_earned: 10,
  coins_balance: 10,
  level_ups: [],
  stars: 3,
  best_stars: 3,
  new_stars: 3,
  solved_directly: false,
  solution_copy: false,
};
const stage = {
  stage_id: 's1',
  order: 1,
  title: '시작의 숲',
  concepts: ['print'],
};

describe('buildCelebrationEvents (완료 응답 → 축하 이벤트 목록)', () => {
  it('코드 퀘스트: 스테이지 클리어 → 레벨 업 → 뱃지(받은 순서)', () => {
    expect(
      buildCelebrationEvents(
        {
          ...base,
          level_after: 2,
          level_ups: [{ level: 2, coins: 20 }],
          stage_cleared: stage,
          new_achievements: [achv('first_code'), achv('stage_clear')],
        },
        { kind: 'code', questTitle: '변수' },
      ),
    ).toEqual([
      { type: 'stage_clear', stage },
      {
        type: 'level_up',
        level: 2,
        fromLevel: 1,
        title: expect.any(String),
        coins: 20,
      },
      { type: 'badge', badge: achv('first_code') },
      { type: 'badge', badge: achv('stage_clear') },
    ]);
  });

  it('무료 범위 마지막 스테이지(freeFinale, P14-15)를 처음 깨면 무료 완주 — 스테이지를 안 깼거나 다시 풀기면 없음', () => {
    const ctx = { kind: 'code' as const, questTitle: 'q', freeFinale: true };
    expect(
      buildCelebrationEvents(
        { ...base, stage_cleared: { ...stage, order: 3 } },
        ctx,
      ),
    ).toEqual([
      { type: 'stage_clear', stage: { ...stage, order: 3 } },
      { type: 'free_complete', lastOrder: 3 },
    ]);
    expect(buildCelebrationEvents(base, ctx)).toEqual([]);
    expect(
      buildCelebrationEvents(
        { ...base, already_completed: true, stage_cleared: stage },
        ctx,
      ),
    ).toEqual([]);
    // 이용권이 있는 학생(freeFinale false)은 스테이지 클리어만
    expect(
      buildCelebrationEvents(
        { ...base, stage_cleared: stage },
        { ...ctx, freeFinale: false },
      ),
    ).toEqual([{ type: 'stage_clear', stage }]);
  });

  it('새로 일어난 일이 없으면 빈 목록', () => {
    expect(
      buildCelebrationEvents(base, { kind: 'code', questTitle: '변수' }),
    ).toEqual([]);
  });

  it('프로젝트가 스테이지 마지막이면 프로젝트 완성 하나에 스테이지 클리어를 담는다 (P1-10)', () => {
    expect(
      buildCelebrationEvents(
        {
          ...base,
          stage_cleared: stage,
          new_achievements: [achv('first_code')],
        },
        { kind: 'project', questTitle: '나만의 게임' },
      ),
    ).toEqual([
      {
        type: 'project_complete',
        questTitle: '나만의 게임',
        xpGained: 50,
        stage,
      },
      { type: 'badge', badge: achv('first_code') },
    ]);
  });

  it('스테이지 중간 프로젝트는 stage: null', () => {
    expect(
      buildCelebrationEvents(base, {
        kind: 'project',
        questTitle: '나만의 게임',
      }),
    ).toEqual([
      {
        type: 'project_complete',
        questTitle: '나만의 게임',
        xpGained: 50,
        stage: null,
      },
    ]);
  });

  it('황금키로 연 퀘스트: 큰 축하 대신 황금키 확인, 스테이지 클리어는 그대로 (P1-10)', () => {
    // 황금키 완료는 서버가 뱃지를 주지 않으므로(Q25, 00019) new_badges 는 늘 비어 있음
    expect(
      buildCelebrationEvents(
        {
          ...base,
          xp_gained: 0,
          used_golden_key: true,
          stage_cleared: stage,
          new_achievements: [],
        },
        { kind: 'code', questTitle: '변수' },
      ),
    ).toEqual([
      { type: 'golden_key', kind: 'code', questTitle: '변수' },
      { type: 'stage_clear', stage },
    ]);
    // 프로젝트에서 한 단계라도 황금키를 썼으면(XP 0) 프로젝트 완성 대신 황금키 확인
    expect(
      buildCelebrationEvents(
        { ...base, xp_gained: 0, used_golden_key: true },
        { kind: 'project', questTitle: '나만의 게임' },
      ),
    ).toEqual([
      { type: 'golden_key', kind: 'project', questTitle: '나만의 게임' },
    ]);
  });

  it('이미 완료한 퀘스트(already_completed): 그냥 다시 풀기·중복 요청은 빈 목록', () => {
    expect(
      buildCelebrationEvents(
        { ...base, already_completed: true, xp_gained: 0, new_stars: 1 },
        { kind: 'code', questTitle: 'x' },
      ),
    ).toEqual([]);
  });

  it('황금키 퀘스트를 처음 직접 풀면(P8-05) 퀘스트 카드 없이 레벨 업·뱃지만', () => {
    expect(
      buildCelebrationEvents(
        {
          ...base,
          already_completed: true,
          used_golden_key: true,
          solved_directly: true,
          stage_cleared: null,
          level_after: 2,
          new_achievements: [achv('first_code')],
        },
        { kind: 'code', questTitle: 'x' },
      ).map((e) => e.type),
    ).toEqual(['level_up', 'badge']);
  });
});

describe('levelUpEvents (P8-08 미션·출석 등 퀘스트 밖 보상 → 레벨 업 카드)', () => {
  it('레벨이 오르면 도착 레벨·칭호·지나간 레벨 코인 합', () => {
    expect(
      levelUpEvents({
        level_before: 4,
        level_after: 5,
        level_ups: [{ level: 5, coins: 100 }],
      }),
    ).toEqual([
      expect.objectContaining({
        type: 'level_up',
        level: 5,
        fromLevel: 4,
        coins: 100,
      }),
    ]);
  });
  it('안 올랐으면 빈 목록', () => {
    expect(levelUpEvents({ level_before: 3, level_after: 3 })).toEqual([]);
  });
});
