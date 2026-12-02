-- ============================================================
-- 00063 되돌리기: stages.is_free 열을 지움 (P14-12)
-- 값은 content/ stage.yaml 의 free 에서 다시 만들어지므로 잃는 데이터 없음. 단 00064(P14-13) 이후 함수가 이 열을 읽으면 먼저 00064 를 되돌림
-- 지금 seed.sql 은 is_free 를 쓰므로, 되돌린 뒤에는 이전 커밋의 seed 로만 콘텐츠를 다시 넣을 수 있음
-- 운영 SQL Editor 로 BEGIN; … COMMIT; 으로 감싸서 실행합니다.
-- ============================================================
ALTER TABLE public.stages DROP COLUMN IF EXISTS is_free;
