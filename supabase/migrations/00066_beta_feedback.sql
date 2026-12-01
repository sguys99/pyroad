-- ============================================================
-- 베타 피드백 설문 (Idempotent)   (P14-18, 계획서 B막 "베타 피드백·지표")
-- 릴리즈 단계: ① 추가형 (새 테이블 1개 — 기존 객체는 건드리지 않음)
--
-- 배경: 이용권 베타(§12-Q91)에서 C막(결제) 진행을 판단할 근거. 보호자는 주간 리포트(`/guardian/[token]`, 토큰으로 학생 식별)에서
--   체험 10일째부터·이용권 만료 뒤에 만족도 1~5·지불 의향·한 줄 의견, 학생은 만료 카드에서 만족도(이모지 5개)만.
--   받는 곳은 `POST /api/beta-feedback`(service_role) 하나: 토큰·로그인 확인, 받는 조건, 요청 한도, 금칙어(게시판 필터)를 거친 뒤 INSERT
--
-- 하는 일
--   1. beta_feedback: user_id(학생, CASCADE — 탈퇴하면 같이 지워짐) · role(guardian·student) · satisfaction 1~5 ·
--      willingness(none·3m·12m·other, 보호자만 필수) · comment(1~500자, 보호자만) · created_at
--      하루 1회 = (user_id, role, KST 날짜) unique 표현식 인덱스(kst_date 는 IMMUTABLE). 어기면 23505 → API 가 "오늘은 이미 보내 주셨어요"
--   2. 권한: service_role 전용(RLS 켜고 정책 없음). 학생·보호자는 읽지도 쓰지도 못함 — 관리자 목록(/admin/feedback)도 service_role
--   3. 자기 검증
--
-- 앱 호환: 이 파일 없는 DB 에서 새 앱이 쓰면 42P01 → API 500(일반 문구), 리포트·월드맵은 설문만 안 보임
-- 확인: supabase/tests BF-1~BF-3
-- 되돌리기: supabase/rollback/00066_beta_feedback.rollback.sql
-- 운영 SQL Editor 로 적용할 때는 BEGIN; … COMMIT; 으로 감싸서 실행합니다 (supabase/README.md).
-- ============================================================

-- ------------------------------------------------------------
-- 1. beta_feedback
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.beta_feedback (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role         TEXT        NOT NULL,
  satisfaction SMALLINT    NOT NULL,
  willingness  TEXT,
  comment      TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT beta_feedback_role_check CHECK (role IN ('guardian', 'student')),
  CONSTRAINT beta_feedback_satisfaction_check CHECK (satisfaction BETWEEN 1 AND 5),
  CONSTRAINT beta_feedback_willingness_check CHECK (willingness IN ('none', '3m', '12m', 'other')),
  CONSTRAINT beta_feedback_comment_length CHECK (char_length(comment) BETWEEN 1 AND 500),
  -- 학생은 만족도만, 보호자는 지불 의향까지 (의견은 선택)
  CONSTRAINT beta_feedback_role_fields CHECK (
    (role = 'student' AND willingness IS NULL AND comment IS NULL)
    OR (role = 'guardian' AND willingness IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS beta_feedback_daily_key
  ON public.beta_feedback (user_id, role, public.kst_date(created_at));
CREATE INDEX IF NOT EXISTS beta_feedback_created_idx ON public.beta_feedback (created_at DESC);

COMMENT ON TABLE public.beta_feedback IS
  '베타 설문 (P14-18). 보호자(리포트)·학생(만료 카드), 하루 1회(user·role·KST 날짜). service_role 전용(RLS ON, 정책 없음): /api/beta-feedback · /admin/feedback';

-- ------------------------------------------------------------
-- 2. 권한
-- ------------------------------------------------------------
ALTER TABLE public.beta_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.beta_feedback FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.beta_feedback TO service_role;

-- ------------------------------------------------------------
-- 3. 자기 검증
-- ------------------------------------------------------------
DO $$
BEGIN
  IF has_table_privilege('anon', 'public.beta_feedback', 'SELECT')
     OR has_table_privilege('anon', 'public.beta_feedback', 'INSERT')
     OR has_table_privilege('authenticated', 'public.beta_feedback', 'SELECT')
     OR has_table_privilege('authenticated', 'public.beta_feedback', 'INSERT')
     OR has_table_privilege('authenticated', 'public.beta_feedback', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.beta_feedback', 'DELETE') THEN
    RAISE EXCEPTION '[00066] anon/authenticated 가 beta_feedback 에 권한이 있음';
  END IF;
  IF NOT has_table_privilege('service_role', 'public.beta_feedback', 'INSERT') THEN
    RAISE EXCEPTION '[00066] service_role 이 beta_feedback 에 쓸 수 없음';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'beta_feedback_daily_key') THEN
    RAISE EXCEPTION '[00066] 하루 1회 인덱스가 없음';
  END IF;
  RAISE NOTICE '[00066] 베타 설문: beta_feedback service_role 전용, 하루 1회(user·role·KST 날짜)';
END $$;
