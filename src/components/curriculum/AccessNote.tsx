import { PASS_ENABLED } from '@/lib/access/flags';
import { CURRICULUM } from '@/lib/curriculum/curriculum';

/** 스테이지 무료·이용권 표시 (stage.yaml `free`). 이용권이 꺼져 있으면(B막 전) 아무것도 그리지 않는다 */
export function AccessNote({ free }: { free: boolean }) {
  if (!PASS_ENABLED) return null;
  return <span className="cu-access">{free ? '무료' : '이용권'}</span>;
}

/** 이용권이 켜졌을 때만 쓰는 무료 범위 한 문장. 무료는 전체 순서의 맨 앞이라(content:build 검사) 마지막 무료 스테이지까지 */
export function freeRangeText(): string {
  const w = CURRICULUM.findLast((c) => c.stages.some((s) => s.free));
  const last = w?.stages.findLast((s) => s.free);
  return `${w?.order}권 ${w?.title} ${last?.order}단계까지는 무료이고, 그다음은 이용권으로 이어져요.`;
}
