-- ============================================================
-- 00068 되돌리기: is_stage_unlocked 를 00064 규칙(진도 AND (is_free OR has_full_access))으로, beta_summary 를 00067 로, stages.free_quests 열을 지움 (P14-27)
-- 값은 content/ stage.yaml 의 free_quests 에서 다시 만들어지므로 잃는 데이터 없음.
-- 주의: 무료 범위를 되살리려면 이전 커밋의 seed(1권 01~03 is_free = true)도 함께 넣거나 아래 UPDATE 를 실행
--   UPDATE public.stages SET is_free = true WHERE id IN ('a1000000-0000-0000-0000-000000000001','a1000000-0000-0000-0000-000000000002','a1000000-0000-0000-0000-000000000003');
-- 운영 SQL Editor 로 BEGIN; … COMMIT; 으로 감싸서 실행합니다.
-- ============================================================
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
REVOKE ALL ON FUNCTION public.is_stage_unlocked(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_stage_unlocked(UUID, UUID) TO service_role;
-- beta_summary 를 00067 로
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

  -- 3. 무료 범위 다음 스테이지에 들어선 체험자
  WITH o AS (
    SELECT s.id, s.title, s.is_free, w."order" AS wo, s."order" AS so
      FROM public.stages AS s
      JOIN public.worlds AS w ON w.id = s.world_id
  ), lf AS (
    SELECT o.wo, o.so FROM o WHERE o.is_free ORDER BY o.wo DESC, o.so DESC LIMIT 1
  ), nx AS (
    SELECT o.id, o.title, o.wo, o.so
      FROM o JOIN lf ON (o.wo, o.so) > (lf.wo, lf.so)
     ORDER BY o.wo, o.so
     LIMIT 1
  )
  SELECT jsonb_build_object(
    'world', nx.wo,
    'stage', nx.so,
    'title', nx.title,
    'entered', (SELECT count(DISTINCT up.user_id)
                  FROM public.user_progress AS up
                  JOIN public.quests AS q ON q.id = up.quest_id
                 WHERE q.stage_id = nx.id
                   AND up.user_id IN (SELECT r.user_id FROM public.access_code_redemptions AS r))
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
REVOKE ALL ON FUNCTION public.beta_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.beta_summary() TO service_role;
ALTER TABLE public.stages DROP COLUMN IF EXISTS free_quests;
