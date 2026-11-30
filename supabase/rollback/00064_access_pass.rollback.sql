-- ============================================================
-- 00064 되돌리기: is_stage_unlocked·skill_check_start 를 00052 정의로, submit_quiz_answer 를 00031 정의로,
--                이용권·참여코드 함수·테이블 삭제   (P14-13)
-- 마이그레이션 실행 대상이 아님 (supabase/migrations 밖에 둠). 문제가 생겼을 때 사용자가 직접 실행합니다.
-- 먼저 P14-13 이전 앱으로 되돌립니다 (P14-14 이후 앱은 redeem_access_code 를 부름).
-- 잃는 데이터: 참여코드·사용 기록·이용권 전부 (다시 적용해도 돌아오지 않음 — 필요하면 먼저 표를 내보내 둠).
--   되돌리면 모든 학생이 진도 규칙만으로 열림(무료·이용권 구분 없음)
-- 실행 후 상태 = 00063 까지 적용된 상태
-- 실행: SQL Editor 에서 BEGIN; … COMMIT; 으로 감싸거나
--       docker exec -i supabase_db_pyroad psql -U postgres -v ON_ERROR_STOP=1 -1 < supabase/rollback/00064_access_pass.rollback.sql
-- ============================================================

-- ------------------------------------------------------------
-- 1. is_stage_unlocked: 00052 정의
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
  SELECT NOT EXISTS (SELECT 1 FROM prev)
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
      );
$$;

COMMENT ON FUNCTION public.is_stage_unlocked(UUID, UUID) IS
  '스테이지 잠금 (00012, 00026 퀴즈 제외, 00046 이 스테이지·뒤 스테이지에 완료가 있으면 열림, 00052 실력 확인 퀴즈 합격이면 월드 첫 스테이지 열림). TS 사본 src/lib/world/getStageStatuses.ts';


-- ------------------------------------------------------------
-- 2. skill_check_start: 00052 정의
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
-- 3. submit_quiz_answer: 00031 정의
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

  IF NOT public.is_stage_unlocked(p_user_id, v_quest.stage_id) THEN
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
  '퀴즈 채점·시도 기록·별·XP·코인 (P7-02, 00031). service_role 전용: /api/quest/answer 가 getUser() 로 확인한 id 만 넘김. 오답 응답에 정답 없음(3번째 오답의 revealed 만)';

REVOKE ALL ON FUNCTION public.is_stage_unlocked(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.skill_check_start(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_quiz_answer(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_stage_unlocked(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.skill_check_start(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.submit_quiz_answer(UUID, UUID, JSONB) TO service_role;

-- ------------------------------------------------------------
-- 4. 이용권·참여코드 삭제 (참조 순서: 이용권·사용 기록 → 코드)
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.redeem_access_code(UUID, TEXT);
DROP FUNCTION IF EXISTS public.has_full_access(UUID);
DROP TABLE IF EXISTS public.entitlements;
DROP TABLE IF EXISTS public.access_code_redemptions;
DROP TABLE IF EXISTS public.access_codes;
