// P14-15: SQL is_stage_unlocked(실제 마이그레이션 전부를 PGlite 로)가 TS 사본 getStageStatuses 와 같은 표(stageUnlockCases.ts)를 따르는지.
// SQL 은 boolean 이라 잠긴 이유는 "이용권을 줘도 false 인가"로 가른다 (locked ⇔ 이용권이 있어도 false).
// `npm run test:content` 에서 돈다(마이그레이션을 모두 실행해 느림).

import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

import { replay } from '../../../../scripts/content/lib/pglite';
import {
  UNLOCK_CASES,
  UNLOCK_FIXTURE,
  fixtureQuests,
  fixtureStageId,
  fixtureWorldId,
  type StageKey,
} from './stageUnlockCases';

const USER = 'c3000000-0000-4000-8000-000000000001';
const quests = fixtureQuests();

/** 케이스마다: 진행·합격·이용권을 갈아 끼우고 스테이지마다 (그대로, 이용권을 준 채) 두 번 물음 */
type Answer = Record<StageKey, { asIs: boolean; withAccess: boolean }>;
const answers = new Map<string, Answer>();

async function setup(db: PGlite) {
  // 마이그레이션이 넣은 콘텐츠 행(월드 등)을 비우고 견본만 — 스테이지 순서가 월드를 넘어 이어지므로 다른 행이 끼면 안 됨
  await db.exec(`
    TRUNCATE public.worlds CASCADE;
    INSERT INTO auth.users (id) VALUES ('${USER}');
    INSERT INTO public.users (id) VALUES ('${USER}') ON CONFLICT DO NOTHING;
    ${UNLOCK_FIXTURE.worlds
      .map(
        (
          w,
        ) => `INSERT INTO public.worlds (id, slug, "order", title, theme, description, unlock_rule)
                VALUES ('${w.id}', 'unlock-w${w.order}', ${w.order}, 'w${w.order}', 't', 'd', '{"type":"open"}'::jsonb);`,
      )
      .join('\n')}
    ${UNLOCK_FIXTURE.stages
      .map(
        (
          s,
        ) => `INSERT INTO public.stages (id, world_id, "order", title, theme_name, description, is_final, is_free, free_quests)
                VALUES ('${fixtureStageId(s.key)}', '${fixtureWorldId(s.world)}', ${s.order}, '${s.key}', 't', 'd', false, ${s.free}, ${s.freeQuests});`,
      )
      .join('\n')}
    ${quests
      .map(
        (
          q,
        ) => `INSERT INTO public.quests (id, stage_id, "order", title, concept, quest_type, quiz_kind, prompt_skeleton, validation_type, xp_reward)
                VALUES ('${q.id}', '${fixtureStageId(q.stage)}', ${q.order}, '${q.key}', 'c', '${q.type}',
                        ${q.type === 'quiz' ? `'multiple_choice'` : 'NULL'}, '{}'::jsonb, 'output_match', 10);`,
      )
      .join('\n')}
  `);

  for (const c of UNLOCK_CASES) {
    await db.exec(`
      DELETE FROM public.user_progress WHERE user_id = '${USER}';
      DELETE FROM public.skill_check_attempts WHERE user_id = '${USER}';
      DELETE FROM public.entitlements WHERE user_id = '${USER}';
      ${c.completed
        .map(
          (
            key,
          ) => `INSERT INTO public.user_progress (user_id, quest_id, status, completed_at)
                    VALUES ('${USER}', '${quests.find((q) => q.key === key)!.id}', 'completed', now());`,
        )
        .join('\n')}
      ${(c.skillPass ?? [])
        .map(
          (
            order,
          ) => `INSERT INTO public.skill_check_attempts (user_id, world_id, set_no, submitted_at, score, total, passed)
                      VALUES ('${USER}', '${fixtureWorldId(order)}', 1, now(), 9, 10, true);`,
        )
        .join('\n')}
    `);
    const ask = async () =>
      Object.fromEntries(
        await Promise.all(
          UNLOCK_FIXTURE.stages.map(async (s) => {
            const { rows } = await db.query<{ ok: boolean }>(
              'SELECT public.is_stage_unlocked($1, $2) AS ok',
              [USER, fixtureStageId(s.key)],
            );
            return [s.key, rows[0].ok] as const;
          }),
        ),
      ) as Record<StageKey, boolean>;
    const grant = `INSERT INTO public.entitlements (user_id, source, starts_at, ends_at)
                   VALUES ('${USER}', 'admin', now() - interval '1 day', now() + interval '1 day');`;
    if (c.access) await db.exec(grant);
    const asIs = await ask();
    if (!c.access) await db.exec(grant);
    const withAccess = await ask();
    answers.set(
      c.name,
      Object.fromEntries(
        UNLOCK_FIXTURE.stages.map((s) => [
          s.key,
          { asIs: asIs[s.key], withAccess: withAccess[s.key] },
        ]),
      ) as Answer,
    );
  }
}

beforeAll(async () => {
  await replay({ seeds: [], inspect: setup });
});

describe('SQL is_stage_unlocked = getStageStatuses 표 (P14-15)', () => {
  it.each(UNLOCK_CASES)('$name', (c) => {
    const got = answers.get(c.name)!;
    for (const s of UNLOCK_FIXTURE.stages) {
      const want = c.expected[s.key];
      expect(got[s.key].asIs, `${s.key} 열림`).toBe(want === 'open');
      expect(got[s.key].withAccess, `${s.key} 진도로는 열림`).toBe(
        want !== 'locked',
      );
    }
  });
});
