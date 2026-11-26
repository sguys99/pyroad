/**
 * 이용권(B막) 표시 (P14-05, `src/lib/world/flags.ts`의 `SHOW_STARS` 방식). B막에서 켠다.
 * 꺼져 있는 동안 화면은 이용권·가격·무료 범위를 말하지 않는다("무료로 시작"만)
 */
export const PASS_ENABLED: boolean = false;

/**
 * 로그인만 하면 무료인 범위 (§12-Q96: 1권 스테이지 1~3). 표시용.
 * B막에서 content/ stage.yaml 의 `free: true`로 옮기고 이 상수는 지운다
 */
export const FREE_RANGE = { world: 'python-island', lastStage: 3 } as const;

export function isFreeStage(worldSlug: string, stageOrder: number): boolean {
  return worldSlug === FREE_RANGE.world && stageOrder <= FREE_RANGE.lastStage;
}
