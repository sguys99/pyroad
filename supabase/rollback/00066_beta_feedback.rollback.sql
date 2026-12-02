-- ============================================================
-- 00066 되돌리기: beta_feedback 지우기   (P14-18)
-- 마이그레이션 실행 대상이 아님 (supabase/migrations 밖에 둠). 문제가 생겼을 때 사용자가 직접 실행합니다.
-- ※ 받은 설문이 모두 사라짐. 남기려면 먼저 내보내기: COPY (SELECT role, satisfaction, willingness, comment, created_at FROM public.beta_feedback) TO STDOUT CSV HEADER
-- 새 앱을 그대로 두면 설문 보내기만 500(일반 문구), 리포트·월드맵·/admin/feedback 은 설문·목록만 비어 보임
-- 실행 후 상태 = 00065 까지 적용된 상태
-- 실행: SQL Editor 에서 BEGIN; … COMMIT; 으로 감싸거나
--       docker exec -i supabase_db_pyroad psql -U postgres -v ON_ERROR_STOP=1 -1 < supabase/rollback/00066_beta_feedback.rollback.sql
-- ============================================================

DROP TABLE IF EXISTS public.beta_feedback;
