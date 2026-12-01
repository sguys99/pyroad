-- ============================================================
-- 이용권 만료 카드 "본 기록"을 users.settings.pass 에 (Idempotent)   (P14-16)
-- 릴리즈 단계: ① 추가형 (patch_user_settings 가 받는 최상위 키에 'pass' 를 더함 — 시그니처·권한 그대로)
--
-- 배경 (계획서 B막 "체험 중 HUD"): 체험·이용권이 끝난 다음 첫 방문에 한 번 "체험이 끝났어요" 카드. "한 번"을 기기와 무관하게
--   지키려면 서버 기록이 필요하다. 새 테이블 대신 이미 있는 본인 설정 묶음(users.settings, 본인 SELECT·4KB CHECK 00012)에
--   settings.pass = { "expiredSeen": "<본 이용권의 ends_at ISO>" } 한 줄을 둔다. 다음에 또 끝나면 ends_at 이 달라 다시 한 번 보임.
--   값은 앱(service_role, POST /api/access-pass/expired-seen)이 서버에서 계산한 ends_at 만 쓴다 — 클라이언트 값을 받지 않음.
--   /api/settings PATCH 는 zod strict(motion·sound)라 학생이 이 키를 보낼 수 없음
--
-- 하는 일
--   1. patch_user_settings(p_user_id, p_patch): 최상위 키 'motion'·'sound'·'pass' (값은 객체만). 나머지는 00020 그대로
--   2. 자기 검증: anon/authenticated 실행 불가 · service_role 실행 가능
--
-- 앱 호환: 이전 앱은 'pass' 를 보내지 않으므로 그대로 동작. 새 앱이 이 파일 없는 DB 에서 기록하면 invalid_settings_key(PT400) →
--   API 가 기록만 실패(카드가 다음 방문에 한 번 더 보임), 화면은 막히지 않음
-- 되돌리기: supabase/rollback/00065_pass_notice_setting.rollback.sql (00020 정의로)
-- 운영 SQL Editor 로 적용할 때는 BEGIN; … COMMIT; 으로 감싸서 실행합니다 (supabase/README.md).
-- ============================================================

-- ------------------------------------------------------------
-- 1. patch_user_settings ('pass' 키 추가)
--   오류 (message): invalid_arguments(PT400) · invalid_settings_key(PT400)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.patch_user_settings(
  p_user_id UUID,
  p_patch   JSONB
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF p_user_id IS NULL OR p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' OR p_patch = '{}'::jsonb THEN
    RAISE EXCEPTION 'invalid_arguments' USING ERRCODE = 'PT400';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_each(p_patch) AS e(key, value)
     WHERE e.key NOT IN ('motion', 'sound', 'pass') OR jsonb_typeof(e.value) <> 'object'
  ) THEN
    RAISE EXCEPTION 'invalid_settings_key' USING ERRCODE = 'PT400';
  END IF;

  UPDATE public.users AS u
     SET settings = u.settings || p_patch
   WHERE u.id = p_user_id;
  RETURN FOUND;
END;
$$;

COMMENT ON FUNCTION public.patch_user_settings(UUID, JSONB) IS
  '사용자 설정 원자적 갱신 (P2-14, P14-16). settings || p_patch, 키는 motion·sound·pass 만. service_role 전용: /api/settings · /api/access-pass/expired-seen';

REVOKE ALL ON FUNCTION public.patch_user_settings(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.patch_user_settings(UUID, JSONB) TO service_role;

-- ------------------------------------------------------------
-- 2. 자기 검증
-- ------------------------------------------------------------
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.patch_user_settings(uuid, jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.patch_user_settings(uuid, jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION '[00065] anon/authenticated 가 patch_user_settings 를 실행할 수 있음';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.patch_user_settings(uuid, jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION '[00065] service_role 이 patch_user_settings 를 실행할 수 없음';
  END IF;
  RAISE NOTICE '[00065] patch_user_settings: pass 키 허용, anon/authenticated 실행 불가';
END $$;
