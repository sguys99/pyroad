-- ============================================================
-- 00065 되돌리기: patch_user_settings 를 00020 정의(키 motion·sound 만)로   (P14-16)
-- 마이그레이션 실행 대상이 아님 (supabase/migrations 밖에 둠). 문제가 생겼을 때 사용자가 직접 실행합니다.
-- 이미 저장된 users.settings.pass 는 남겨 둠(읽는 앱이 없으면 쓰이지 않음, 4KB CHECK 안). 지우려면 맨 아래 주석의 UPDATE
-- 새 앱을 그대로 두면 만료 카드 본 기록만 실패(카드가 방문마다 한 번 더 보일 수 있음), 화면은 막히지 않음
-- 실행 후 상태 = 00064 까지 적용된 상태
-- 실행: SQL Editor 에서 BEGIN; … COMMIT; 으로 감싸거나
--       docker exec -i supabase_db_pyroad psql -U postgres -v ON_ERROR_STOP=1 -1 < supabase/rollback/00065_pass_notice_setting.rollback.sql
-- ============================================================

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
     WHERE e.key NOT IN ('motion', 'sound') OR jsonb_typeof(e.value) <> 'object'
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
  '사용자 설정 원자적 갱신 (P2-14). settings || p_patch, 키는 motion·sound 만. service_role 전용: /api/settings';

REVOKE ALL ON FUNCTION public.patch_user_settings(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.patch_user_settings(UUID, JSONB) TO service_role;

-- UPDATE public.users SET settings = settings - 'pass' WHERE settings ? 'pass';
