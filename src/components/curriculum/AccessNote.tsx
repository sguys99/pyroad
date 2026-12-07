import { PASS_ENABLED } from '@/lib/access/flags';
import { CURRICULUM } from '@/lib/curriculum/curriculum';

/** 스테이지 무료·맛보기·이용권 표시 (stage.yaml `free`·`free_quests`). 이용권이 꺼져 있으면(B막 전) 아무것도 그리지 않는다 */
export function AccessNote({
  free,
  freeQuests,
}: {
  free: boolean;
  freeQuests: number;
}) {
  if (!PASS_ENABLED) return null;
  return (
    <span className="cu-access">
      {free
        ? '무료'
        : freeQuests > 0
          ? `퀘스트 ${freeQuests}개 무료`
          : '이용권'}
    </span>
  );
}

/**
 * 이용권이 켜졌을 때만 쓰는 무료 범위 한 문장. 무료는 전체 순서의 맨 앞이고 맛보기 스테이지는 그 바로 다음이라
 * (content:build 검사) 무료·맛보기가 있는 마지막 스테이지까지
 */
export function freeRangeText(): string {
  const w = CURRICULUM.findLast((c) => c.stages.some((s) => s.freeQuests > 0));
  const last = w?.stages.findLast((s) => s.freeQuests > 0);
  if (!w || !last) return '모든 스테이지가 이용권으로 열려요.';
  const upTo = last.free
    ? `${last.order}단계까지는`
    : `${last.order > 1 ? `${last.order - 1}단계까지와 ` : ''}${last.order}단계 ${last.title}의 퀘스트 ${last.freeQuests}개는`;
  return `${w.order}권 ${w.title} ${upTo} 무료이고, 그다음은 이용권으로 이어져요.`;
}
