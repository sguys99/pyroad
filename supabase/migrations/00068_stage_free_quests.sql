-- ============================================================
-- 스테이지 맛보기 퀘스트 수 stages.free_quests (Idempotent)   (P14-27, §12-Q109)
-- 릴리즈 단계: ① 추가형 (열 하나 추가 · is_stage_unlocked·beta_summary 다시 정의, 시그니처 그대로)
--
-- 배경
--   무료 범위를 "1권 01~03 스테이지 전체"(00063 is_free)에서 "1권 첫 스테이지의 퀘스트 3개"로 줄임(사용자 결정 §12-Q109:
--   퀘스트 3개쯤 풀면 참여코드를 넣어야 이어 가게). 원본은 content/ stage.yaml 의 `free_quests: 3`, content:build 가 seed 의
--   stages 업서트에 싣는다. 01~03 의 `free: true`는 같은 seed 가 false 로 바꾼다.
--
-- 규칙 (판단은 여전히 is_stage_unlocked 한 곳 — 퀘스트 페이지·튜터·complete_quest·use_golden_key·submit_quiz_answer·
--   boss_answer·record_seen_unlocks 가 모두 이 함수를 부름)
--   진도 조건 AND (is_free OR has_full_access OR 이 스테이지에서 완료한 퀘스트 수 < free_quests)
--   → 이용권 없이도 그 스테이지에서 퀘스트 free_quests 개를 끝낼 때까지 열려 있고, 그 뒤로는 이용권이 있어야 함.
--     어느 퀘스트든 개수로 셈(퀴즈 포함). 완료 수가 다 차면 이미 푼 퀘스트 다시 하기도 이용권이 있어야 함.
--   skill_check_start(00064)는 그대로: 월드 첫 스테이지가 is_free 가 아니면 이용권 — 2·3권 첫 스테이지는 free_quests 0.
--
--   beta_summary(00067)의 paid_stage: 경계를 "마지막 무료 스테이지 다음"에서 "무료가 아닌 첫 스테이지"로, 들어섬 =
--     그 스테이지 진행 기록(코드 저장·답·완료)이 free_quests 보다 많은 체험자 (맛보기만 한 학생은 세지 않음). 나머지 그대로
--
-- 권한: stages 는 표 단위 권한 + RLS(00063 과 같음), 새 열도 그대로. is_stage_unlocked 는 service_role 전용 그대로 다시 적용
--
-- 적용 후 NOTICE `[00068] is_stage_unlocked = 진도 AND (무료 OR 이용권 OR 맛보기 퀘스트 남음), beta_summary 경계 = 무료가 아닌 첫 스테이지` 확인
-- 확인: supabase/tests AP-6 · BETA-2
-- 되돌리기: supabase/rollback/00068_stage_free_quests.rollback.sql
-- 운영 SQL Editor 로 적용할 때는 BEGIN; … COMMIT; 으로 감싸서 실행합니다 (supabase/README.md).
-- ============================================================

ALTER TABLE public.stages ADD COLUMN IF NOT EXISTS free_quests SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE public.stages DROP CONSTRAINT IF EXISTS stages_free_quests_check;
ALTER TABLE public.stages ADD CONSTRAINT stages_free_quests_check CHECK (free_quests >= 0);

COMMENT ON COLUMN public.stages.free_quests IS
  '이용권 없이 이 스테이지에서 끝낼 수 있는 퀘스트 수 (content/ stage.yaml free_quests, §12-Q109). 0 = 없음. is_free 스테이지는 이 값과 상관없이 무료';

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
    -- 00068: 맛보기 퀘스트(free_quests)를 다 끝내기 전까지는 이용권 없이도 열림
    AND (
      COALESCE((SELECT s.is_free FROM public.stages s WHERE s.id = p_stage_id), false)
      OR public.has_full_access(p_user_id)
      OR COALESCE((SELECT s.free_quests FROM public.stages s WHERE s.id = p_stage_id), 0) > (
        SELECT count(*)
          FROM public.user_progress up
          JOIN public.quests q ON q.id = up.quest_id
         WHERE up.user_id = p_user_id AND up.status = 'completed' AND q.stage_id = p_stage_id)
    );
$$;

COMMENT ON FUNCTION public.is_stage_unlocked(UUID, UUID) IS
  '스테이지 잠금 (00012, 00026 퀴즈 제외, 00046 이 스테이지·뒤 스테이지에 완료가 있으면 열림, 00052 실력 확인 퀴즈 합격이면 월드 첫 스테이지 열림, 00064 AND (is_free OR has_full_access), 00068 OR 완료 수 < free_quests). TS 사본 src/lib/world/getStageStatuses.ts';

REVOKE ALL ON FUNCTION public.is_stage_unlocked(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_stage_unlocked(UUID, UUID) TO service_role;

-- beta_summary: 00067 과 같고 3절(paid_stage)만 바뀜
CREATE OR REPLACE FUNCTION public.beta_summary()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_today    DATE := public.kst_today();
  v_codes    JSONB;
  v_trial    JSONB;
  v_stage    JSONB;
  v_feedback JSONB;
BEGIN
  -- 1. 참여코드 합계 (코드별 수는 /admin/codes)
  SELECT jsonb_build_object(
    'codes',     count(*),
    'receiving', count(*) FILTER (WHERE c.active AND c.redeem_until > now() AND c.redeemed_count < c.max_redemptions),
    'redeemed',  coalesce(sum(c.redeemed_count), 0),
    'remaining', coalesce(sum(c.max_redemptions - c.redeemed_count)
                   FILTER (WHERE c.active AND c.redeem_until > now() AND c.redeemed_count < c.max_redemptions), 0)
  ) INTO v_codes
  FROM public.access_codes AS c;

  -- 2. 체험자: 활동일 14일 중앙값 · 만료 뒤 7일 재방문
  WITH t AS (
    SELECT r.user_id,
           public.kst_date(r.redeemed_at) AS d0,
           (SELECT max(e.ends_at) FROM public.entitlements AS e WHERE e.user_id = r.user_id) AS last_end
      FROM public.access_code_redemptions AS r
  ), act AS (
    SELECT t.user_id, a.d
      FROM t
      CROSS JOIN LATERAL (
        SELECT l.d FROM public.streak_learning_days(t.user_id) AS l(d)
        UNION
        SELECT m.day FROM public.user_daily_missions AS m WHERE m.user_id = t.user_id
      ) AS a(d)
  ), per AS (
    SELECT t.d0,
           t.last_end IS NOT NULL AND t.last_end <= now()
             AND public.kst_date(t.last_end) + 7 < v_today AS expired_done,
           (SELECT count(*) FROM act WHERE act.user_id = t.user_id AND act.d BETWEEN t.d0 AND t.d0 + 13) AS days14,
           EXISTS (SELECT 1 FROM act
                    WHERE act.user_id = t.user_id
                      AND act.d >  public.kst_date(t.last_end)
                      AND act.d <= public.kst_date(t.last_end) + 7) AS back7
      FROM t
  )
  SELECT jsonb_build_object(
    'households',         count(*),
    'window_done',        count(*) FILTER (WHERE per.d0 + 13 < v_today),
    'active_days_median', percentile_cont(0.5) WITHIN GROUP (ORDER BY per.days14) FILTER (WHERE per.d0 + 13 < v_today),
    'expired_cohort',     count(*) FILTER (WHERE per.expired_done),
    'expired_back',       count(*) FILTER (WHERE per.expired_done AND per.back7)
  ) INTO v_trial
  FROM per;

  -- 3. 무료 범위 밖에 들어선 체험자 (00068: 경계 = 무료가 아닌 첫 스테이지, 맛보기 퀘스트(free_quests)보다 많이 진행해야 셈)
  WITH o AS (
    SELECT s.id, s.title, s.is_free, s.free_quests, w."order" AS wo, s."order" AS so
      FROM public.stages AS s
      JOIN public.worlds AS w ON w.id = s.world_id
  ), nx AS (
    SELECT o.id, o.title, o.free_quests, o.wo, o.so
      FROM o
     WHERE NOT o.is_free
     ORDER BY o.wo, o.so
     LIMIT 1
  )
  SELECT jsonb_build_object(
    'world', nx.wo,
    'stage', nx.so,
    'title', nx.title,
    'free_quests', nx.free_quests,
    'entered', (SELECT count(*)
                  FROM (SELECT up.user_id
                          FROM public.user_progress AS up
                          JOIN public.quests AS q ON q.id = up.quest_id
                         WHERE q.stage_id = nx.id
                           AND up.user_id IN (SELECT r.user_id FROM public.access_code_redemptions AS r)
                         GROUP BY up.user_id
                        HAVING count(*) > nx.free_quests) AS t)
  ) INTO v_stage
  FROM nx;

  -- 4. 설문: 사람·역할마다 가장 최근 1개
  WITH latest AS (
    SELECT DISTINCT ON (f.user_id, f.role) f.role, f.satisfaction, f.willingness
      FROM public.beta_feedback AS f
     ORDER BY f.user_id, f.role, f.created_at DESC
  )
  SELECT jsonb_build_object(
    'guardian', jsonb_build_object(
      'respondents',      count(*) FILTER (WHERE l.role = 'guardian'),
      'satisfaction_avg', round(avg(l.satisfaction) FILTER (WHERE l.role = 'guardian'), 2),
      'none',             count(*) FILTER (WHERE l.role = 'guardian' AND l.willingness = 'none'),
      '3m',               count(*) FILTER (WHERE l.role = 'guardian' AND l.willingness = '3m'),
      '12m',              count(*) FILTER (WHERE l.role = 'guardian' AND l.willingness = '12m'),
      'other',            count(*) FILTER (WHERE l.role = 'guardian' AND l.willingness = 'other')
    ),
    'student', jsonb_build_object(
      'respondents',      count(*) FILTER (WHERE l.role = 'student'),
      'satisfaction_avg', round(avg(l.satisfaction) FILTER (WHERE l.role = 'student'), 2)
    )
  ) INTO v_feedback
  FROM latest AS l;

  RETURN jsonb_build_object(
    'generated_at', now(),
    'today', v_today,
    'codes', v_codes,
    'trial', v_trial,
    'paid_stage', v_stage,
    'feedback', v_feedback
  );
END
$fn$;

COMMENT ON FUNCTION public.beta_summary() IS
  '베타 지표 합계 (P14-19, docs/monitoring.md "베타"). 체험·만료·스테이지 진입(00068: 무료가 아닌 첫 스테이지, 맛보기보다 많이)·설문. user id 를 내보내지 않음. service_role 전용: /admin';

REVOKE ALL ON FUNCTION public.beta_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.beta_summary() TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'stages' AND column_name = 'free_quests'
       AND data_type = 'smallint' AND is_nullable = 'NO'
  ) THEN
    RAISE EXCEPTION '[00068] stages.free_quests 가 smallint NOT NULL 이 아님';
  END IF;
  IF has_function_privilege('anon', 'public.is_stage_unlocked(uuid, uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.is_stage_unlocked(uuid, uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.is_stage_unlocked(uuid, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION '[00068] 검증 실패: is_stage_unlocked 실행 권한이 service_role 전용이 아님';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.is_stage_unlocked(uuid, uuid)'::regprocedure
                  AND prosrc LIKE '%has_full_access%' AND prosrc LIKE '%free_quests%' AND prosrc LIKE '%skill_check_attempts%') THEN
    RAISE EXCEPTION '[00068] 검증 실패: is_stage_unlocked 에 맛보기 퀘스트 규칙이 없음';
  END IF;
  IF has_function_privilege('anon', 'public.beta_summary()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.beta_summary()', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.beta_summary()', 'EXECUTE') THEN
    RAISE EXCEPTION '[00068] 검증 실패: beta_summary 실행 권한이 service_role 전용이 아님';
  END IF;
  PERFORM public.beta_summary();
  RAISE NOTICE '[00068] is_stage_unlocked = 진도 AND (무료 OR 이용권 OR 맛보기 퀘스트 남음), beta_summary 경계 = 무료가 아닌 첫 스테이지';
END $$;
