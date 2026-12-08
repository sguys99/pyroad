// 스테이지 잠금 표 (P14-15): 같은 케이스를 TS 사본(getStageStatuses.test.ts)과 SQL is_stage_unlocked(stageUnlock.content.test.ts,
// 실제 마이그레이션을 PGlite 로 실행)가 함께 검사한다 — 화면 표시와 서버 판단이 어긋나지 않게.
//
// 뜻: open = 들어갈 수 있음(SQL true) · locked = 진도 잠김 · pass_required = 진도는 닿았지만 무료가 아니고(맛보기 퀘스트도 다 씀) 이용권 없음.
// SQL 은 boolean 하나라 "이용권을 줘도 false 인가"로 잠긴 이유를 가른다: locked ⇔ (이용권이 있어도) false.

/** 견본 콘텐츠: 1권 = 1·2 무료 + 3 이용권(맛보기 퀘스트 1개, 00068)(1에는 보너스 퀴즈), 2권 = 1·2 이용권 */
export const UNLOCK_FIXTURE = {
  worlds: [
    { order: 1, id: 'c0000000-0000-4000-8000-000000000001' },
    { order: 2, id: 'c0000000-0000-4000-8000-000000000002' },
  ],
  stages: [
    { key: 'w1s1', world: 1, order: 1, free: true, freeQuests: 0 },
    { key: 'w1s2', world: 1, order: 2, free: true, freeQuests: 0 },
    { key: 'w1s3', world: 1, order: 3, free: false, freeQuests: 1 },
    { key: 'w2s1', world: 2, order: 1, free: false, freeQuests: 0 },
    { key: 'w2s2', world: 2, order: 2, free: false, freeQuests: 0 },
  ],
  /** 스테이지마다 코드 퀘스트 2개(`<key>-a`·`-b`), w1s1 에만 보너스 퀴즈 `w1s1-quiz` */
  quizStage: 'w1s1',
} as const;

export type StageKey = (typeof UNLOCK_FIXTURE.stages)[number]['key'];
export type UnlockVerdict = 'open' | 'locked' | 'pass_required';

export interface UnlockCase {
  name: string;
  /** 완료한 퀘스트 (`w1s1-a` 꼴) */
  completed: string[];
  /** 실력 확인 퀴즈에 합격한 월드 order */
  skillPass?: number[];
  /** 지금 유효한 이용권 */
  access: boolean;
  expected: Record<StageKey, UnlockVerdict>;
}

const all = (v: UnlockVerdict) =>
  ({ w1s1: v, w1s2: v, w1s3: v, w2s1: v, w2s2: v }) as Record<
    StageKey,
    UnlockVerdict
  >;
const W1 = ['w1s1-a', 'w1s1-b', 'w1s2-a', 'w1s2-b', 'w1s3-a', 'w1s3-b'];

export const UNLOCK_CASES: UnlockCase[] = [
  {
    name: '새 학생, 이용권 없음: 첫 스테이지만',
    completed: [],
    access: false,
    expected: { ...all('locked'), w1s1: 'open' },
  },
  {
    name: '보너스 퀴즈는 진도에 안 셈 (코드 퀘스트만 다 하면 다음 열림)',
    completed: ['w1s1-a', 'w1s1-b'],
    access: false,
    expected: { ...all('locked'), w1s1: 'open', w1s2: 'open' },
  },
  {
    name: '코드 퀘스트 하나 남으면 다음은 진도 잠김',
    completed: ['w1s1-a', 'w1s1-quiz'],
    access: false,
    expected: { ...all('locked'), w1s1: 'open' },
  },
  {
    name: '무료 범위를 다 깸, 이용권 없음: 다음 스테이지는 맛보기 퀘스트가 남아 열림, 그 뒤는 진도 잠김',
    completed: ['w1s1-a', 'w1s1-b', 'w1s2-a', 'w1s2-b'],
    access: false,
    expected: { ...all('locked'), w1s1: 'open', w1s2: 'open', w1s3: 'open' },
  },
  {
    name: '맛보기 퀘스트를 다 풂, 이용권 없음: 그 스테이지도 이용권 잠금 (00068)',
    completed: ['w1s1-a', 'w1s1-b', 'w1s2-a', 'w1s2-b', 'w1s3-a'],
    access: false,
    expected: {
      ...all('locked'),
      w1s1: 'open',
      w1s2: 'open',
      w1s3: 'pass_required',
    },
  },
  {
    name: '무료 범위를 다 깸, 이용권 있음: 다음 스테이지 열림',
    completed: ['w1s1-a', 'w1s1-b', 'w1s2-a', 'w1s2-b'],
    access: true,
    expected: { ...all('locked'), w1s1: 'open', w1s2: 'open', w1s3: 'open' },
  },
  {
    name: '이용권이 끝남: 다 깬 이용권 스테이지도 다시 잠기고 진도는 그대로',
    completed: W1,
    access: false,
    expected: {
      w1s1: 'open',
      w1s2: 'open',
      w1s3: 'pass_required',
      w2s1: 'pass_required',
      w2s2: 'locked',
    },
  },
  {
    name: '1권을 다 깸, 이용권 있음: 2권 첫 스테이지 열림',
    completed: W1,
    access: true,
    expected: { ...all('open'), w2s2: 'locked' },
  },
  {
    name: '실력 확인 퀴즈 합격, 이용권 없음: 2권 첫 스테이지는 이용권 잠금',
    completed: [],
    skillPass: [2],
    access: false,
    expected: { ...all('locked'), w1s1: 'open', w2s1: 'pass_required' },
  },
  {
    name: '실력 확인 퀴즈 합격, 이용권 있음: 2권 첫 스테이지 열림',
    completed: [],
    skillPass: [2],
    access: true,
    expected: { ...all('locked'), w1s1: 'open', w2s1: 'open' },
  },
  {
    name: '뒤 스테이지에 완료가 있으면 앞은 열림(00046), 그 스테이지는 이용권 잠금',
    completed: ['w1s3-a'],
    access: false,
    expected: {
      ...all('locked'),
      w1s1: 'open',
      w1s2: 'open',
      w1s3: 'pass_required',
    },
  },
  {
    name: '이용권이 있으면 무료 여부와 상관없이 진도 규칙만',
    completed: ['w1s1-a', 'w1s1-b'],
    access: true,
    expected: { ...all('locked'), w1s1: 'open', w1s2: 'open' },
  },
];

/** 퀘스트 id 표 (SQL 은 UUID 가 필요해서 결정적으로 만듦) */
export function fixtureQuests(): {
  key: string;
  stage: StageKey;
  order: number;
  type: 'code' | 'quiz';
  id: string;
}[] {
  let n = 0;
  return UNLOCK_FIXTURE.stages.flatMap((s) => {
    const qs: { key: string; type: 'code' | 'quiz' }[] = [
      { key: `${s.key}-a`, type: 'code' },
      { key: `${s.key}-b`, type: 'code' },
      ...(s.key === UNLOCK_FIXTURE.quizStage
        ? [{ key: `${s.key}-quiz`, type: 'quiz' as const }]
        : []),
    ];
    return qs.map((q, i) => ({
      ...q,
      stage: s.key,
      order: i + 1,
      id: `c2000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    }));
  });
}

export const fixtureStageId = (key: StageKey) =>
  `c1000000-0000-4000-8000-${String(
    UNLOCK_FIXTURE.stages.findIndex((s) => s.key === key) + 1,
  ).padStart(12, '0')}`;

export const fixtureWorldId = (order: number) =>
  UNLOCK_FIXTURE.worlds.find((w) => w.order === order)!.id;
