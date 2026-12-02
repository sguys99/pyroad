/**
 * 이용권(B막) 표시 (P14-05, `src/lib/world/flags.ts`의 `SHOW_STARS` 방식). B막에서 켰다 (P14-20).
 * 공개 화면(이용 안내·보호자 안내·커리큘럼·랜딩 FAQ·구조화 데이터·보호자 리포트 링크)이 이용권·가격·무료 범위를 말하는지만 정한다.
 * 실제 잠금은 DB(`stages.is_free`·`is_stage_unlocked`)라 이 값과 무관하다. 되돌릴 때(마이그레이션 롤백과 함께) false 한 줄로
 * 공개 화면이 "무료로 시작"만 말하는 A막 상태로 돌아가게 남겨 둔다. 꺼져 있으면 이용 안내는 404(§12-Q102)
 */
export const PASS_ENABLED: boolean = true;
