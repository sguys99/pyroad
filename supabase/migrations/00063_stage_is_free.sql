-- ============================================================
-- 무료 범위 스테이지 표시 stages.is_free (Idempotent)   (P14-12, §12-Q96)
-- 릴리즈 단계: ① 추가형 (열 하나 추가, 기본값 false. 이전 앱은 이 열을 읽지 않으므로 그대로 동작)
--
-- 배경
--   B막 이용권: 로그인만 하면 1권 스테이지 01~03 은 무료, 그다음은 이용권. 원본은 content/ stage.yaml 의 `free: true`이고
--   content:build 가 seed.sql 의 stages 업서트에 is_free 를 싣는다(공개 화면은 curriculum.generated.ts 의 free 를 읽음).
--   이용권 판단(is_stage_unlocked 확장)은 P14-13(00064)이 이 열을 읽는다.
--
-- 하는 일
--   stages.is_free BOOLEAN NOT NULL DEFAULT FALSE. 값은 같은 묶음의 콘텐츠 seed 가 채운다(이 파일은 값을 쓰지 않음).
--
-- 권한: stages 는 표 단위 권한(00003 GRANT ALL)에 행 접근은 RLS(00011 stages_select_authenticated, 로그인 사용자 SELECT 만)라
--   새 열도 그대로 따름 — 컬럼 권한을 따로 주거나 회수하지 않음(supabase/README.md). 쓰기는 seed(소유자)뿐.
--
-- 되돌리기: supabase/rollback/00063_stage_is_free.rollback.sql
-- 운영 SQL Editor 로 적용할 때는 BEGIN; … COMMIT; 으로 감싸서 실행합니다 (supabase/README.md).
-- 적용 후 NOTICE `[00063] stages.is_free 열 (기본 false, 값은 콘텐츠 seed)` 확인
-- ============================================================

ALTER TABLE public.stages ADD COLUMN IF NOT EXISTS is_free BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN public.stages.is_free IS
  '로그인만 하면 무료인 스테이지 (content/ stage.yaml free, §12-Q96). 무료는 전체 순서의 맨 앞에 이어짐(content:build 검사)';

-- 자기 검증: NOT NULL 기본 false 열
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'stages' AND column_name = 'is_free'
       AND data_type = 'boolean' AND is_nullable = 'NO' AND column_default = 'false'
  ) THEN
    RAISE EXCEPTION '[00063] stages.is_free 가 boolean NOT NULL DEFAULT false 가 아님';
  END IF;
  RAISE NOTICE '[00063] stages.is_free 열 (기본 false, 값은 콘텐츠 seed)';
END $$;
