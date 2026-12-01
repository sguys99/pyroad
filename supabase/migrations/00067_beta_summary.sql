-- ============================================================
-- 베타 지표 집계 함수 (Idempotent)   (P14-19, 계획서 B막 "베타 피드백·지표", docs/monitoring.md "베타")
-- 릴리즈 단계: ① 추가형 (새 읽기 전용 함수 하나. 표·권한·다른 함수는 건드리지 않음 — 이전 앱은 부르지 않으므로 그대로 동작)
--
-- 배경
--   관리자 화면 /admin 의 "베타" 절이 C막(결제 연결) 진행 판단(§12-Q91)에 쓸 숫자를 한 번에 읽는다.
--   체험자(참여코드 사용 기록)·이용권·학습일·설문은 user_id 로 이어지는 표라 DB 안에서 세고 **합계만** 내보낸다
--   (분석 이벤트는 HMAC 익명 ID 라 이 표들과 이을 수 없음 — 그래서 활동일은 이벤트가 아니라 학습·방문 기록으로 셈).
--
-- 하는 일
--   beta_summary() → jsonb (베타 시작부터 지금까지, KST 날짜)
--     codes      코드 수 · 지금 받는 코드 수 · 입력 합계(redeemed_count) · 받는 코드의 남은 자리
--     trial      체험 가정 = 참여코드 사용 기록(학생 1명 = 1가정, 탈퇴하면 빠짐)
--                · 활동일 = 학습일(streak_learning_days: 퀘스트·퀴즈를 푼 KST 날짜) ∪ 월드맵을 연 날(user_daily_missions.day)
--                · 14일 안 활동일 중앙값: 코드를 넣은 날(d0) ~ d0+13 의 활동일 수, 14일이 다 지난 체험자만
--                · 만료 뒤 7일 재방문: 마지막 이용권 끝(max ends_at)의 KST 날짜 다음 날 ~ +7일에 활동일이 있나, 7일이 다 지난 사람만
--     paid_stage 무료 범위 다음 스테이지(콘텐츠 is_free 로 계산: 마지막 무료 스테이지 바로 다음, 하드코딩 없음)와
--                그 스테이지 퀘스트에 진행 기록(코드 저장·답·완료)이 있는 체험자 수. 무료 스테이지가 없으면 null
--     feedback   사람·역할마다 가장 최근 설문 1개: 응답 수 · 만족도 평균 · (보호자) 지불 의향 분포
--   SECURITY DEFINER: 학습일 함수 streak_learning_days 가 소유자 전용(00035)이라. search_path = '' · service_role 전용
--   (앱은 /admin 서버 컴포넌트가 isAdminUser 확인 뒤 service_role 로 부름). 읽기만(STABLE).
--   운영 SQL Editor 에서도: select jsonb_pretty(public.beta_summary());
--
-- 확인: supabase/tests BETA-1·BETA-2
-- 되돌리기: supabase/rollback/00067_beta_summary.rollback.sql
-- 운영 SQL Editor 로 적용할 때는 BEGIN; … COMMIT; 으로 감싸서 실행합니다 (supabase/README.md).
-- 적용 후 NOTICE `[00067] beta_summary: service_role 전용 (읽기만, 합계만)` 확인
-- ============================================================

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

COMMENT ON FUNCTION public.beta_summary() IS
  '베타 지표 합계 (P14-19, docs/monitoring.md "베타"). 체험·만료·스테이지 진입·설문. user id 를 내보내지 않음. service_role 전용: /admin';

REVOKE ALL ON FUNCTION public.beta_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.beta_summary() TO service_role;

-- 자기 검증
DO $$
DECLARE
  v_fn TEXT := 'public.beta_summary()';
BEGIN
  IF has_function_privilege('anon', v_fn, 'EXECUTE') OR has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION '[00067] anon/authenticated 가 % 를 실행할 수 있음', v_fn;
  END IF;
  IF NOT has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION '[00067] service_role 이 % 를 실행할 수 없음', v_fn;
  END IF;
  -- 한 번 불러 봄 (읽기만): 참조하는 표·함수가 다 있는지
  PERFORM public.beta_summary();
  RAISE NOTICE '[00067] beta_summary: service_role 전용 (읽기만, 합계만)';
END $$;
