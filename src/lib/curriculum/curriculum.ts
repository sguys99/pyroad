/**
 * 공개 커리큘럼 `/curriculum` (P14-05). 원본은 content/ YAML, `npm run content:build`가 허용한 필드만 골라
 * curriculum.generated.ts 로 만든다(정답·힌트·출력 예시 없음). 숫자는 모두 여기서 센다 — 문구에 직접 적지 않는다
 */
import { CURRICULUM } from './curriculum.generated';

export { CURRICULUM };

export type CurriculumQuestType = 'code' | 'project' | 'quiz' | 'boss';

export interface CurriculumStage {
  order: number;
  title: string;
  description: string;
  /** 랜드마크 그림 열쇠 (stage.yaml theme_name) */
  theme: string;
  isFinal: boolean;
  /** 로그인만 하면 무료 (stage.yaml `free`, §12-Q96) */
  free: boolean;
  /** 이용권 없이 끝낼 수 있는 퀘스트 수 (stage.yaml `free_quests`, §12-Q109). free 스테이지는 퀘스트 수 전부, 없으면 0 */
  freeQuests: number;
  concepts: string[];
  quests: { title: string; type: CurriculumQuestType }[];
}

export interface CurriculumWorld {
  slug: string;
  order: number;
  title: string;
  description: string;
  stages: CurriculumStage[];
}

export const curriculumPath = (slug: string) => `/curriculum/${slug}`;
export const stageAnchor = (order: number) => `stage-${order}`;

const TYPE_LABEL: Record<CurriculumQuestType, string> = {
  code: '코드 쓰기',
  project: '프로젝트',
  quiz: '퀴즈',
  boss: '보스전',
};

/** "코드 쓰기 6개, 퀴즈 4개, 보스전 1개" (없는 유형은 뺌) */
export function questTypeSummary(stage: CurriculumStage): string {
  return (Object.keys(TYPE_LABEL) as CurriculumQuestType[])
    .map((type) => [type, stage.quests.filter((q) => q.type === type).length])
    .filter(([, n]) => n)
    .map(([type, n]) => `${TYPE_LABEL[type as CurriculumQuestType]} ${n}개`)
    .join(', ');
}

/** 목록 차례의 개념 한 줄: 괄호 밖 쉼표로 나눠 겹치지 않게 앞의 넷 */
export function tocConcepts(stage: CurriculumStage): string {
  const names = stage.concepts.flatMap((c) => c.split(/, (?![^(]*\))/));
  return [...new Set(names)].slice(0, 4).join(', ');
}

export function countQuests(worlds: readonly CurriculumWorld[]): number {
  return worlds
    .flatMap((w) => w.stages)
    .reduce((n, s) => n + s.quests.length, 0);
}

export function countStages(worlds: readonly CurriculumWorld[]): number {
  return worlds.reduce((n, w) => n + w.stages.length, 0);
}
