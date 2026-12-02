-- ============================================================
-- 이용권·참여코드 데이터 모델과 스테이지 잠금 확장 (Idempotent)   (P14-13, §12-Q91~Q97)
-- 릴리즈 단계: ① 추가형 (새 테이블 3개·새 함수 2개 · is_stage_unlocked·skill_check_start·submit_quiz_answer 다시 정의)
--
-- 배경 (계획서 "B막 설계 — 이용권·참여코드 베타")
--   로그인만 하면 1권 01~03(stages.is_free, 00063)은 무료, 그다음은 이용권(entitlements 한 줄 = 기간 하나)이 있어야 열림.
--   판단은 SQL is_stage_unlocked 한 곳: 기존 진도 조건 AND (is_free OR has_full_access). 퀘스트 페이지·튜터(checkStageUnlocked)·
--   complete_quest·use_golden_key·submit_quiz_answer·boss_answer·record_seen_unlocks 가 모두 이 함수를 불러 화면·API·보상이 함께 잠김.
--   만료되면 진도·XP·코인·업적·작품은 그대로, 이용권 범위 스테이지만 다시 잠김(이 함수가 매번 now() 로 판단).
--   ※ 이 파일만 적용하면 기존 회원도 4단계부터 잠김 → 운영은 같은 날 legacy 이용권 SQL(공지일 + 30일, P14-22 런북)을 함께 실행
--
-- 우회 경로 감사 (보상·진행을 주는 service_role RPC)
--   is_stage_unlocked 를 부름 → 자동으로 잠김: complete_quest(00041) · use_golden_key(00006) · submit_quiz_answer(00031) ·
--     boss_answer(00046) · record_seen_unlocks(00025, 잠긴 스테이지는 해제 연출 기록 안 함)
--   이 파일이 막음: skill_check_start(00052) — 2월드 이후는 모두 이용권 범위. 합격 기록(업적 "실력 인정")·월드 건너뛰기를
--     이용권 없이 얻지 않게, 그 월드 첫 스테이지가 무료가 아니고 이용권이 없으면 pass_required(PT403).
--     skill_check_submit 은 그날 시작한 도전이 있어야 해서 시작만 막으면 됨(같은 날 시작 뒤 만료되는 틈은 합격 기록뿐이라 둠)
--   예외(잠그지 않음, 계획서): 오늘의 퀴즈(간격 반복 복습) — submit_quiz_answer 가 이미 판정한 퀴즈(stars_judged_on 있음)는
--     이용권이 없어도 받음. 처음 푸는 퀴즈는 is_stage_unlocked 그대로(잠긴 스테이지면 stage_locked)
--   그대로 둠: open_stage_chest(별 합계는 잠금 RPC 로만 쌓임 — 이용권 중 모은 상자를 만료 뒤 여는 것은 이미 얻은 보상) ·
--     record_hint(힌트 수 기록, 보상 아님. 튜터 API 가 checkStageUnlocked 로 먼저 막음) · claim_daily_mission·stamp_attendance·
--     claim_achievement·상점·자랑 카드·작품(스테이지와 무관하거나 이미 쌓인 기록에서 파생)
--
-- 하는 일
--   1. access_codes: 참여코드. code 는 대문자 8자(0·O·1·I·L 제외, CHECK), 화면은 XXXX-XXXX. service_role 전용
--   2. access_code_redemptions: 사용 기록. user_id PK = 학생 한 명은 체험 코드를 평생 한 번만. service_role 전용
--      code_id 는 ON DELETE RESTRICT — 쓰인 코드를 지워 기록이 사라지면 다시 체험할 수 있게 되므로 끄기(active=false)만
--   3. entitlements: 이용권 한 줄 = 기간 하나 [starts_at, ends_at). 본인 SELECT 만(설정·HUD 표시), 쓰기는 service_role
--      (참여코드·legacy 런북·C막 결제·관리자가 한 줄씩 씀 — 발급 함수 없이 service_role 이 직접 INSERT)
--   4. has_full_access(user): 지금(now()) 유효한 이용권이 있는지. SECURITY INVOKER·service_role 전용
--   5. redeem_access_code(user, code): SECURITY DEFINER·service_role 전용 (/api/access-pass/redeem, P14-14)
--   6. is_stage_unlocked: 00052 AND (is_free OR has_full_access) — 시그니처 그대로
--   7. skill_check_start: 00052 + 이용권 확인
--   8. submit_quiz_answer: 00031 + 이미 판정한 퀴즈는 이용권 없이도 (오늘의 퀴즈)
--   9. 권한 + 자기 검증
--
-- 권한 판단
--   has_full_access 는 is_stage_unlocked 와 같이 service_role 전용(EXECUTE 는 service_role 만). 사용자 id 를 인자로 받아
--   authenticated 에게 열면 남의 이용권 여부를 알아낼 수 있음. 학생 화면은 entitlements 본인 행 SELECT(RLS)로 상태를 보고,
--   잠금 판단은 서버(service_role)만. SECURITY INVOKER 라 service_role(표 권한 ALL)과 DEFINER RPC(소유자) 안에서만 읽힘
--
-- redeem_access_code 반환 { result, starts_at, ends_at }
--   result: ok · invalid(형식이 틀림·없는 코드·꺼진 코드) · expired(입력 마감 지남) · used_up(인원 다 참) · already_used(이미 체험함)
--   검사 순서는 계획서 그대로: 활성 → 마감 → 남은 수 → 이미 체험. ok 가 아니면 starts_at·ends_at 은 null
--   코드 정규화: 공백·하이픈 제거 + 대문자 (API zod 도 같은 정규화, 여기서 한 번 더)
--   이어 붙이기: 이미 유효한(끝이 지금 뒤인) 이용권이 있으면 그 끝 중 가장 늦은 때부터 duration_days 만큼
--   잠금 순서: users(학생마다 한 줄로, 보상 RPC 와 같은 앞 순서) → access_codes(FOR UPDATE, 동시 입력에도 max_redemptions 초과 없음)
--   오류(message): invalid_arguments(PT400) · user_not_found(PT404)
--
-- 적용 후 NOTICE `[00064] 이용권·참여코드: 코드·사용 기록 service_role 전용, 이용권 본인 읽기만, is_stage_unlocked = 진도 AND (무료 OR 이용권)` 확인
-- 확인: supabase/tests AP-1~AP-8
-- 되돌리기: supabase/rollback/00064_access_pass.rollback.sql
-- 운영 SQL Editor 로 적용할 때는 BEGIN; … COMMIT; 으로 감싸서 실행합니다 (supabase/README.md).
-- ============================================================

-- ------------------------------------------------------------
-- 1. access_codes
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.access_codes (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  code            TEXT        NOT NULL,
  label           TEXT        NOT NULL,
  duration_days   INTEGER     NOT NULL DEFAULT 14,
  max_redemptions INTEGER     NOT NULL,
  redeemed_count  INTEGER     NOT NULL DEFAULT 0,
  redeem_until    TIMESTAMPTZ NOT NULL,
  active          BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT access_codes_code_key UNIQUE (code),
  -- 대문자 8자, 헷갈리는 0·O·1·I·L 제외 (영문 23 + 숫자 8 = 31자)
  CONSTRAINT access_codes_code_format CHECK (code ~ '^[A-HJKMNP-Z2-9]{8}$'),
  CONSTRAINT access_codes_label_length CHECK (char_length(btrim(label)) BETWEEN 1 AND 60),
  CONSTRAINT access_codes_duration_range CHECK (duration_days BETWEEN 1 AND 366),
  CONSTRAINT access_codes_max_positive CHECK (max_redemptions >= 1),
  CONSTRAINT access_codes_count_range CHECK (redeemed_count BETWEEN 0 AND max_redemptions)
);

COMMENT ON TABLE public.access_codes IS
  '참여코드 (P14-13). code 대문자 8자(0·O·1·I·L 제외), 화면 XXXX-XXXX. 발급은 /admin/codes(service_role). 학생·anon 권한 없음';

-- ------------------------------------------------------------
-- 2. access_code_redemptions
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.access_code_redemptions (
  user_id     UUID        PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  code_id     UUID        NOT NULL REFERENCES public.access_codes(id) ON DELETE RESTRICT,
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS access_code_redemptions_code_idx ON public.access_code_redemptions (code_id);

COMMENT ON TABLE public.access_code_redemptions IS
  '참여코드 사용 기록 (P14-13). user_id PK = 체험 코드는 평생 한 번. 쓰기는 redeem_access_code 만, service_role 전용';

-- ------------------------------------------------------------
-- 3. entitlements
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.entitlements (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  source         TEXT        NOT NULL,
  starts_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ends_at        TIMESTAMPTZ NOT NULL,
  access_code_id UUID        REFERENCES public.access_codes(id) ON DELETE RESTRICT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT entitlements_source_check CHECK (source IN ('access_code', 'legacy', 'purchase', 'admin')),
  CONSTRAINT entitlements_period CHECK (ends_at > starts_at),
  CONSTRAINT entitlements_code_source CHECK ((source = 'access_code') = (access_code_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS entitlements_user_ends_idx ON public.entitlements (user_id, ends_at);

COMMENT ON TABLE public.entitlements IS
  '이용권 (P14-13). 한 줄 = 기간 [starts_at, ends_at). source access_code·legacy·purchase·admin. 본인 SELECT 만, 쓰기는 service_role';

-- ------------------------------------------------------------
-- 4. has_full_access
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_full_access(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.entitlements e
     WHERE e.user_id = p_user_id
       AND e.starts_at <= now()
       AND e.ends_at > now());
$$;

COMMENT ON FUNCTION public.has_full_access(UUID) IS
  '지금 유효한 이용권이 있는지 (P14-13). service_role 전용 — 남의 이용권 여부를 학생이 알 수 없게. 잠금 판단은 is_stage_unlocked';

-- ------------------------------------------------------------
-- 5. redeem_access_code
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.redeem_access_code(p_user_id UUID, p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code  TEXT;
  v_row   RECORD;
  v_start TIMESTAMPTZ;
  v_end   TIMESTAMPTZ;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'invalid_arguments' USING ERRCODE = 'PT400';
  END IF;
  v_code := upper(regexp_replace(COALESCE(p_code, ''), '[[:space:]-]', '', 'g'));
  IF v_code !~ '^[A-HJKMNP-Z2-9]{8}$' THEN
    RETURN jsonb_build_object('result', 'invalid', 'starts_at', NULL, 'ends_at', NULL);
  END IF;

  -- 같은 학생의 동시 입력을 한 줄로 (보상 RPC 와 같은 앞 순서: users 먼저)
  PERFORM 1 FROM public.users u WHERE u.id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'user_not_found' USING ERRCODE = 'PT404';
  END IF;

  -- 같은 코드의 동시 입력을 한 줄로 → 남은 수를 넘겨 쓰지 않음
  SELECT c.id, c.duration_days, c.max_redemptions, c.redeemed_count, c.redeem_until, c.active
    INTO v_row
    FROM public.access_codes c
   WHERE c.code = v_code
     FOR UPDATE;
  IF NOT FOUND OR NOT v_row.active THEN
    RETURN jsonb_build_object('result', 'invalid', 'starts_at', NULL, 'ends_at', NULL);
  END IF;
  IF v_row.redeem_until <= now() THEN
    RETURN jsonb_build_object('result', 'expired', 'starts_at', NULL, 'ends_at', NULL);
  END IF;
  IF v_row.redeemed_count >= v_row.max_redemptions THEN
    RETURN jsonb_build_object('result', 'used_up', 'starts_at', NULL, 'ends_at', NULL);
  END IF;
  IF EXISTS (SELECT 1 FROM public.access_code_redemptions r WHERE r.user_id = p_user_id) THEN
    RETURN jsonb_build_object('result', 'already_used', 'starts_at', NULL, 'ends_at', NULL);
  END IF;

  -- 이어 붙이기: 끝이 지금 뒤인 이용권이 있으면 가장 늦은 끝부터
  SELECT GREATEST(now(), COALESCE(max(e.ends_at), now()))
    INTO v_start
    FROM public.entitlements e
   WHERE e.user_id = p_user_id AND e.ends_at > now();
  v_end := v_start + make_interval(days => v_row.duration_days);

  INSERT INTO public.access_code_redemptions (user_id, code_id) VALUES (p_user_id, v_row.id);
  INSERT INTO public.entitlements (user_id, source, starts_at, ends_at, access_code_id)
  VALUES (p_user_id, 'access_code', v_start, v_end, v_row.id);
  UPDATE public.access_codes SET redeemed_count = redeemed_count + 1 WHERE id = v_row.id;

  RETURN jsonb_build_object('result', 'ok', 'starts_at', v_start, 'ends_at', v_end);
END;
$$;

COMMENT ON FUNCTION public.redeem_access_code(UUID, TEXT) IS
  '참여코드 입력 (P14-13): 코드 행 FOR UPDATE → 활성·마감·남은 수·이미 체험 → 이용권(이어 붙임)·사용 기록·카운트. service_role 전용: /api/access-pass/redeem';

-- ------------------------------------------------------------
-- 6. is_stage_unlocked: 00052 AND (무료 스테이지 OR 이용권)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_stage_unlocked(p_user_id UUID, p_stage_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH cur AS (
    SELECT w."order" AS world_order, s."order" AS stage_order, s.world_id
      FROM public.stages s
      JOIN public.worlds w ON w.id = s.world_id
     WHERE s.id = p_stage_id
  ),
  prev AS (
    SELECT p.id
      FROM cur
      JOIN public.stages p ON true
      JOIN public.worlds pw ON pw.id = p.world_id
     WHERE (pw."order", p."order") < (cur.world_order, cur.stage_order)
     ORDER BY pw."order" DESC, p."order" DESC
     LIMIT 1
  )
  SELECT (
      NOT EXISTS (SELECT 1 FROM prev)
      OR (
        EXISTS (SELECT 1 FROM public.quests q JOIN prev ON q.stage_id = prev.id
                 WHERE q.quest_type <> 'quiz')
        AND NOT EXISTS (
          SELECT 1
            FROM public.quests q
            JOIN prev ON q.stage_id = prev.id
           WHERE q.quest_type <> 'quiz'
             AND NOT EXISTS (
               SELECT 1 FROM public.user_progress up
                WHERE up.user_id = p_user_id AND up.quest_id = q.id AND up.status = 'completed'))
      )
      -- 00046: 이 스테이지나 뒤 스테이지에서 이미 완료한 퀘스트가 있으면 계속 열림 (앞 스테이지에 보스가 새로 생겨도)
      OR EXISTS (
        SELECT 1
          FROM cur
          JOIN public.user_progress up ON up.user_id = p_user_id AND up.status = 'completed'
          JOIN public.quests q ON q.id = up.quest_id
          JOIN public.stages s ON s.id = q.stage_id
          JOIN public.worlds w ON w.id = s.world_id
         WHERE (w."order", s."order") >= (cur.world_order, cur.stage_order)
      )
      -- 00052: 그 월드의 실력 확인 퀴즈에 합격했으면 월드의 첫 스테이지가 열림
      OR EXISTS (
        SELECT 1
          FROM cur
          JOIN public.skill_check_attempts a ON a.user_id = p_user_id AND a.world_id = cur.world_id AND a.passed
         WHERE NOT EXISTS (SELECT 1 FROM public.stages s2
                            WHERE s2.world_id = cur.world_id AND s2."order" < cur.stage_order)
      )
    )
    -- 00064: 무료 스테이지가 아니면 지금 유효한 이용권이 있어야 함 (없는 스테이지는 false)
    AND (
      COALESCE((SELECT s.is_free FROM public.stages s WHERE s.id = p_stage_id), false)
      OR public.has_full_access(p_user_id)
    );
$$;

COMMENT ON FUNCTION public.is_stage_unlocked(UUID, UUID) IS
  '스테이지 잠금 (00012, 00026 퀴즈 제외, 00046 이 스테이지·뒤 스테이지에 완료가 있으면 열림, 00052 실력 확인 퀴즈 합격이면 월드 첫 스테이지 열림, 00064 AND (is_free OR has_full_access)). TS 사본 src/lib/world/getStageStatuses.ts';

-- ------------------------------------------------------------
-- 7. skill_check_start: 00052 + 이용권 범위 월드는 이용권이 있어야 도전
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.skill_check_start(p_user_id UUID, p_world_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today   DATE := public.kst_today();
  v_first   UUID;
  v_sets    INTEGER;
  v_set     INTEGER;
  v_attempt RECORD;
BEGIN
  IF p_user_id IS NULL OR p_world_id IS NULL THEN
    RAISE EXCEPTION 'invalid_arguments' USING ERRCODE = 'PT400';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.worlds w WHERE w.id = p_world_id) THEN
    RAISE EXCEPTION 'world_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- 같은 사용자의 동시 시작·제출을 한 줄로 (보상 RPC 와 같은 앞 순서: users 먼저)
  PERFORM 1 FROM public.users u WHERE u.id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'user_not_found' USING ERRCODE = 'PT404';
  END IF;

  SELECT s.id INTO v_first FROM public.stages s WHERE s.world_id = p_world_id ORDER BY s."order" LIMIT 1;
  SELECT count(DISTINCT q.set_no) INTO v_sets FROM public.skill_check_questions q WHERE q.world_id = p_world_id;
  IF v_first IS NULL OR v_sets = 0 THEN
    RAISE EXCEPTION 'skill_check_missing' USING ERRCODE = 'PT404';
  END IF;

  IF public.is_stage_unlocked(p_user_id, v_first) THEN
    RETURN jsonb_build_object('status', 'open', 'set_no', NULL, 'attempt_on', to_char(v_today, 'YYYY-MM-DD'),
                              'score', NULL, 'total', NULL, 'passed', NULL, 'practice', '[]'::jsonb);
  END IF;

  -- 00064: 첫 스테이지가 무료가 아닌 월드(2월드 이후)는 이용권이 있어야 도전 (합격 기록·업적·건너뛰기 우회 막기)
  IF NOT (COALESCE((SELECT s.is_free FROM public.stages s WHERE s.id = v_first), false)
          OR public.has_full_access(p_user_id)) THEN
    RAISE EXCEPTION 'pass_required' USING ERRCODE = 'PT403';
  END IF;

  SELECT a.set_no, a.submitted_at, a.score, a.total, a.passed, a.practice INTO v_attempt
    FROM public.skill_check_attempts a
   WHERE a.user_id = p_user_id AND a.world_id = p_world_id AND a.attempt_on = v_today;
  IF FOUND AND v_attempt.submitted_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'done', 'set_no', v_attempt.set_no, 'attempt_on', to_char(v_today, 'YYYY-MM-DD'),
                              'score', v_attempt.score, 'total', v_attempt.total, 'passed', v_attempt.passed,
                              'practice', v_attempt.practice);
  END IF;
  IF FOUND THEN
    v_set := v_attempt.set_no;
  ELSE
    -- 묶음 번호는 실제로 있는 묶음 중에서 (1..n 이 다 있다고 가정하지 않음)
    SELECT x.set_no INTO v_set
      FROM (SELECT DISTINCT q.set_no FROM public.skill_check_questions q WHERE q.world_id = p_world_id) x
     ORDER BY x.set_no
    OFFSET public.skill_check_set_for(v_today, v_sets) - 1
     LIMIT 1;
    INSERT INTO public.skill_check_attempts (user_id, world_id, attempt_on, set_no)
    VALUES (p_user_id, p_world_id, v_today, v_set);
  END IF;
  RETURN jsonb_build_object('status', 'ready', 'set_no', v_set, 'attempt_on', to_char(v_today, 'YYYY-MM-DD'),
                            'score', NULL, 'total', NULL, 'passed', NULL, 'practice', '[]'::jsonb);
END;
$$;

-- ------------------------------------------------------------
-- 8. submit_quiz_answer: 00031 + 이미 판정한 퀴즈(오늘의 퀴즈 복습)는 이용권이 없어도
-- ------------------------------------------------------------
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_quiz_answer(
  p_user_id  UUID,
  p_quest_id UUID,
  p_answer   JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_max_answer CONSTANT INTEGER := 4096;  -- 바이트 (quiz_attempts_answer_size 와 같음)
  c_max_tries  CONSTANT INTEGER := 3;     -- 3번째 오답이면 정답 공개 + ⭐1
  c_xp_per_star CONSTANT INTEGER := 10;   -- 사용자 결정 2 (Q60)
  v_quest       RECORD;
  v_user        RECORD;
  v_progress    RECORD;
  v_last        RECORD;
  v_key         JSONB;
  v_today       DATE := public.kst_today();
  v_mode        TEXT;
  v_attempt_no  INTEGER;
  v_correct     BOOLEAN;
  v_reveal      BOOLEAN;
  v_stars       INTEGER := 0;
  v_best        INTEGER;
  v_xp          INTEGER := 0;
  v_total_xp    INTEGER;
  v_level_after INTEGER;
  v_judged_on   DATE;
  v_explanation TEXT;
  v_level_ups   JSONB := '[]'::jsonb;
  v_coins       INTEGER;
BEGIN
  IF p_user_id IS NULL OR p_quest_id IS NULL OR p_answer IS NULL THEN
    RAISE EXCEPTION 'invalid_arguments' USING ERRCODE = 'PT400';
  END IF;
  IF octet_length(p_answer::text) > c_max_answer THEN
    RAISE EXCEPTION 'answer_too_large' USING ERRCODE = 'PT413';
  END IF;

  SELECT q.id, q.stage_id, q.quest_type, q.quiz_kind
    INTO v_quest
    FROM public.quests q
   WHERE q.id = p_quest_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'quest_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_quest.quest_type <> 'quiz' THEN
    RAISE EXCEPTION 'not_quiz' USING ERRCODE = 'PT400';
  END IF;

  -- 모양만 확인 (정규형은 API 의 zod 가 먼저 봄). 틀린 id 는 오답으로 채점
  IF NOT COALESCE(CASE v_quest.quiz_kind
           WHEN 'multiple_choice' THEN jsonb_typeof(p_answer) = 'string'
           WHEN 'fill_blank'      THEN jsonb_typeof(p_answer) = 'object'
           WHEN 'parsons'         THEN jsonb_typeof(p_answer) = 'array'
           WHEN 'bug_hunt'        THEN jsonb_typeof(p_answer) = 'object'
                                       AND jsonb_typeof(p_answer->'line') = 'string'
                                       AND jsonb_typeof(p_answer->'fix') = 'string'
           ELSE false
         END, false) THEN
    RAISE EXCEPTION 'invalid_arguments' USING ERRCODE = 'PT400';
  END IF;

  SELECT k.quiz_answer INTO v_key
    FROM public.quest_answer_keys k
   WHERE k.quest_id = p_quest_id;
  IF v_key IS NULL OR jsonb_typeof(v_key->'accepted') <> 'array'
     OR jsonb_array_length(v_key->'accepted') = 0 THEN
    RAISE EXCEPTION 'answer_key_missing' USING ERRCODE = 'PT500';
  END IF;

  -- 잠금 순서: users → user_progress
  SELECT u.total_xp, u.current_level, u.coins
    INTO v_user
    FROM public.users u
   WHERE u.id = p_user_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'user_not_found' USING ERRCODE = 'PT404';
  END IF;

  -- 00064: 이미 판정한 퀴즈(별을 받은 적 있음)는 이용권이 없어도 복습할 수 있음 (오늘의 퀴즈, 계획서 "잠그지 않음").
  --   판정은 열린 스테이지에서만 생기므로 진도 잠금을 건너뛰는 길은 아님. 처음 푸는 퀴즈는 잠금 그대로
  IF NOT public.is_stage_unlocked(p_user_id, v_quest.stage_id)
     AND NOT EXISTS (SELECT 1 FROM public.user_progress up
                      WHERE up.user_id = p_user_id AND up.quest_id = p_quest_id
                        AND up.stars_judged_on IS NOT NULL) THEN
    RAISE EXCEPTION 'stage_locked' USING ERRCODE = 'PT403';
  END IF;

  INSERT INTO public.user_progress (user_id, quest_id, status)
  VALUES (p_user_id, p_quest_id, 'in_progress')
  ON CONFLICT (user_id, quest_id) DO NOTHING;

  SELECT up.status, up.best_stars, up.stars_judged_on, up.created_at
    INTO v_progress
    FROM public.user_progress up
   WHERE up.user_id = p_user_id AND up.quest_id = p_quest_id
     FOR UPDATE;

  v_mode := CASE
              WHEN v_progress.stars_judged_on IS NULL THEN 'first'
              WHEN v_progress.stars_judged_on < v_today THEN 'review'
              ELSE 'practice'
            END;

  -- 회차 이어 가기: 이 진행 행이 생긴 뒤의 마지막 시도
  SELECT qa.mode, qa.attempt_no, qa.is_correct
    INTO v_last
    FROM public.quiz_attempts qa
   WHERE qa.user_id = p_user_id AND qa.quest_id = p_quest_id
     AND qa.created_at >= v_progress.created_at
   ORDER BY qa.created_at DESC
   LIMIT 1;
  v_attempt_no := CASE
                    WHEN v_last.mode = v_mode AND NOT v_last.is_correct
                         AND v_last.attempt_no < c_max_tries
                      THEN v_last.attempt_no + 1
                    ELSE 1
                  END;

  v_correct := EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_key->'accepted') AS a(v) WHERE a.v = p_answer);
  v_reveal := NOT v_correct AND v_attempt_no >= c_max_tries;

  -- clock_timestamp: 잠금을 기다린 트랜잭션도 잠금 뒤 시각이라 시도 순서가 created_at 순서와 같음
  INSERT INTO public.quiz_attempts (user_id, quest_id, mode, attempt_no, answer, is_correct, created_at)
  VALUES (p_user_id, p_quest_id, v_mode, v_attempt_no, p_answer, v_correct, clock_timestamp());

  v_best := v_progress.best_stars;
  v_judged_on := v_progress.stars_judged_on;
  v_total_xp := v_user.total_xp;
  v_level_after := v_user.current_level;

  IF v_mode <> 'practice' AND (v_correct OR v_reveal) THEN
    v_stars := CASE WHEN v_correct THEN c_max_tries + 1 - v_attempt_no ELSE 1 END;
    v_best := GREATEST(v_progress.best_stars, v_stars);
    v_xp := (v_best - v_progress.best_stars) * c_xp_per_star;
    v_judged_on := v_today;

    UPDATE public.user_progress
       SET stars           = v_stars,
           best_stars      = v_best,
           stars_judged_on = v_today,
           status          = 'completed',
           completed_at    = COALESCE(completed_at, NOW()),
           earned_xp       = earned_xp + v_xp,
           attempts        = attempts + 1
     WHERE user_id = p_user_id AND quest_id = p_quest_id;

    IF v_xp > 0 THEN
      v_total_xp := v_user.total_xp + v_xp;
      v_level_after := public.level_for_xp(v_total_xp);
      UPDATE public.users
         SET total_xp = v_total_xp, current_level = v_level_after
       WHERE id = p_user_id;
      v_level_ups := public.grant_level_up_coins(p_user_id, v_user.current_level, v_level_after);
    END IF;
    -- 별 코인 (00031): 별 번호마다 한 번 (star:<quest_id>:<n>) → 복습으로 늘어난 별만, 리셋 뒤 다시 모아도 0
    PERFORM public.grant_star_coins(p_user_id, p_quest_id, v_best);
  ELSE
    UPDATE public.user_progress
       SET attempts = attempts + 1
     WHERE user_id = p_user_id AND quest_id = p_quest_id;
  END IF;

  SELECT u.coins INTO v_coins FROM public.users u WHERE u.id = p_user_id;

  -- 해설: 정답이면 정답 해설, 오답이면 고른 것의 해설만 (정답 해설·정답 id 는 넣지 않음)
  v_explanation := CASE
    WHEN v_correct THEN v_key->>'explanation'
    WHEN jsonb_typeof(p_answer) = 'string' THEN v_key->'explanations'->>(p_answer#>>'{}')
    WHEN v_quest.quiz_kind = 'bug_hunt'
      THEN COALESCE(v_key->'explanations'->>(p_answer->>'fix'), v_key->'explanations'->>(p_answer->>'line'))
    ELSE NULL
  END;

  RETURN jsonb_build_object(
    'correct',        v_correct,
    'attempt_no',     v_attempt_no,
    'mode',           v_mode,
    'stars',          v_stars,
    'best_stars',     v_best,
    'xp_awarded',     v_xp,
    'total_xp',       v_total_xp,
    'level_before',   v_user.current_level,
    'level_after',    v_level_after,
    'explanation',    v_explanation,
    'revealed',       CASE WHEN v_reveal
                           THEN jsonb_build_object('answer', v_key->'accepted'->0,
                                                   'explanation', v_key->>'explanation')
                      END,
    'next_review_on', to_char(v_judged_on + 1, 'YYYY-MM-DD'),
    'coins_earned',   v_coins - v_user.coins,
    'coins_balance',  v_coins,
    'level_ups',      v_level_ups);
END;
$$;

COMMENT ON FUNCTION public.submit_quiz_answer(UUID, UUID, JSONB) IS
  '퀴즈 채점·시도 기록·별·XP·코인 (P7-02, 00031, 00064 이미 판정한 퀴즈는 이용권 없이도). service_role 전용: /api/quest/answer 가 getUser() 로 확인한 id 만 넘김. 오답 응답에 정답 없음(3번째 오답의 revealed 만)';

-- ------------------------------------------------------------
-- 9. 권한 + 자기 검증
-- ------------------------------------------------------------
-- 참여코드·사용 기록: 서버 전용 (RLS ON + 정책 없음 + anon·authenticated 권한 없음)
ALTER TABLE public.access_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.access_codes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.access_codes TO service_role;

ALTER TABLE public.access_code_redemptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.access_code_redemptions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.access_code_redemptions TO service_role;

-- 이용권: 본인 행 읽기만 (설정 > 이용권·HUD), 쓰기는 service_role
ALTER TABLE public.entitlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.entitlements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.entitlements TO authenticated;
GRANT ALL ON public.entitlements TO service_role;
DROP POLICY IF EXISTS entitlements_select_own ON public.entitlements;
CREATE POLICY entitlements_select_own ON public.entitlements
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

REVOKE ALL ON FUNCTION public.has_full_access(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.redeem_access_code(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_stage_unlocked(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.skill_check_start(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_quiz_answer(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_full_access(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.redeem_access_code(UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.is_stage_unlocked(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.skill_check_start(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.submit_quiz_answer(UUID, UUID, JSONB) TO service_role;

DO $$
DECLARE
  v_fn TEXT;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['public.has_full_access(uuid)', 'public.redeem_access_code(uuid, text)',
                              'public.is_stage_unlocked(uuid, uuid)', 'public.skill_check_start(uuid, uuid)',
                              'public.submit_quiz_answer(uuid, uuid, jsonb)'] LOOP
    IF has_function_privilege('anon', v_fn, 'EXECUTE') OR has_function_privilege('authenticated', v_fn, 'EXECUTE')
       OR NOT has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION '[00064] 검증 실패: % 실행 권한이 service_role 전용이 아님', v_fn;
    END IF;
  END LOOP;
  IF has_table_privilege('anon', 'public.access_codes', 'SELECT') OR has_table_privilege('authenticated', 'public.access_codes', 'SELECT')
     OR has_table_privilege('authenticated', 'public.access_code_redemptions', 'SELECT')
     OR has_table_privilege('authenticated', 'public.entitlements', 'INSERT')
     OR has_table_privilege('anon', 'public.entitlements', 'SELECT') THEN
    RAISE EXCEPTION '[00064] 검증 실패: 코드·사용 기록·이용권 권한이 열려 있음';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.is_stage_unlocked(uuid, uuid)'::regprocedure
                  AND prosrc LIKE '%has_full_access%' AND prosrc LIKE '%skill_check_attempts%') THEN
    RAISE EXCEPTION '[00064] 검증 실패: is_stage_unlocked 에 이용권 규칙이 없음';
  END IF;
  -- 형식 CHECK: 헷갈리는 글자·소문자·하이픈·길이 거부
  BEGIN
    INSERT INTO public.access_codes (code, label, max_redemptions, redeem_until) VALUES ('ABCD-EFG', 'x', 1, now() + interval '1 day');
    RAISE EXCEPTION '[00064] 검증 실패: 하이픈 코드가 들어감';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.access_codes (code, label, max_redemptions, redeem_until) VALUES ('ABCDEFGO', 'x', 1, now() + interval '1 day');
    RAISE EXCEPTION '[00064] 검증 실패: O 가 든 코드가 들어감';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE '[00064] 이용권·참여코드: 코드·사용 기록 service_role 전용, 이용권 본인 읽기만, is_stage_unlocked = 진도 AND (무료 OR 이용권)';
END;
$$;
