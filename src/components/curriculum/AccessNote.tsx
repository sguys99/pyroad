import { FREE_RANGE, PASS_ENABLED, isFreeStage } from '@/lib/access/flags';
import { CURRICULUM } from '@/lib/curriculum/curriculum';

/** 스테이지 무료·이용권 표시. 이용권이 꺼져 있으면(B막 전) 아무것도 그리지 않는다 */
export function AccessNote({ world, stage }: { world: string; stage: number }) {
  if (!PASS_ENABLED) return null;
  return (
    <span className="cu-access">
      {isFreeStage(world, stage) ? '무료' : '이용권'}
    </span>
  );
}

/** 이용권이 켜졌을 때만 쓰는 무료 범위 한 문장 */
export function freeRangeText(): string {
  const w = CURRICULUM.find((c) => c.slug === FREE_RANGE.world);
  return `${w?.order}권 ${w?.title} ${FREE_RANGE.lastStage}단계까지는 무료이고, 그다음은 이용권으로 이어져요.`;
}
