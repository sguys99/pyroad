import type { CurriculumWorld } from '@/lib/curriculum/curriculum';
import { withObjectParticle } from '@/lib/korean';
import { getWorld } from '@/lib/world/worlds';

/** 앞 권 다음에 이 권이 열리는 조건 (world.yaml unlock_rule·skill-check.yaml). 랜딩 세계관과 같은 말 */
export function unlockSentence(
  world: CurriculumWorld,
  prev: CurriculumWorld,
): string {
  const info = getWorld(world.slug);
  if (info?.unlock_rule.type !== 'previous_world_cleared') return '';
  const skip = info.skill_check
    ? ` ${withObjectParticle(prev.title)} 이미 잘 안다면 실력 확인 퀴즈로 바로 열 수 있어요.`
    : '';
  return `${prev.title}의 마지막 프로젝트를 끝내면 ${world.order}권이 열려요.${skip}`;
}
