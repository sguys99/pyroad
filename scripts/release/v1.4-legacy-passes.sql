-- v1.4 기존 회원 30일 유예 = `legacy` 이용권 한 줄씩 (§12-Q97·Q105, 약관 부칙). 유예 로직은 따로 없음
-- 운영 묶음 v1.4-phase14 의 맨 끝(00063·00064·…·seed 와 같은 트랜잭션)에 build-release-sql.mjs 가 넣는다 →
-- 00064 의 잠금 확장과 이용권이 한꺼번에 들어가, 기존 회원이 잠깐이라도 4단계부터 잠기는 틈이 없음
--
-- 대상: 실행하는 때까지 가입한 public.users 전원. 약관 부칙의 "시행일 전 가입자"에, 시행일 당일 새 앱 배포 전에 옛 약관으로
--       가입한 사람까지 들어감(옛 약관에 동의했으므로). 새 앱 배포 뒤 가입자는 새 규칙(실행 뒤라 대상이 아님)
-- 기간: now() ~ (시행일 + 30일) 0시 KST = src/lib/legal/meta.ts LEGACY_PASS_END_DATE. 그날이 지난 뒤 실행하면
--       entitlements_period(ends_at > starts_at) 위반으로 묶음 전체가 되돌려짐(날짜를 다시 정해야 함)
-- 멱등: 이미 `legacy` 행이 있는 사용자는 건너뜀 (다시 붙여 넣어도 늘지 않음)
--
-- :'terms_date' = 약관 시행일. build-release-sql.mjs 가 meta.ts 의 PASS_TERMS_DATE 로 바꿔 넣음.
-- 혼자 돌려 볼 때(로컬): psql "$DB_URL" -v terms_date=2026-12-08 -1 -f scripts/release/v1.4-legacy-passes.sql
INSERT INTO public.entitlements (user_id, source, starts_at, ends_at)
SELECT u.id, 'legacy', now(), ((:'terms_date'::date + 30)::timestamp AT TIME ZONE 'Asia/Seoul')
  FROM public.users u
 WHERE NOT EXISTS (
         SELECT 1 FROM public.entitlements e
          WHERE e.user_id = u.id AND e.source = 'legacy'
       );
