# 분석 이벤트 설계 (P1-17)

> - 결정: §12-Q22 — 외부 서비스 없이 Supabase `analytics_events` 테이블 + API Route + `track()` 추상화. 비용·국외 이전 없음.
> - 원칙: 아동 대상이라 **익명 ID만** 저장하고 개인정보는 수집하지 않습니다(§2.6, §7 PostHog 행). IP·User-Agent 원문·URL 쿼리도 저장하지 않습니다.
> - 코드: `src/lib/analytics/`(이벤트 정의·`track()`·서버 기록), `src/app/api/analytics/route.ts`, 마이그레이션 `supabase/migrations/00017_analytics_events.sql`
> - 운영 적용: [v0.4 런북](release/v0.4-runbook.md) ① 9번, "분석 이벤트 (운영, P1-17)"
> - 운영 지표 화면: `/admin`(관리자만, P12-09) — 이 표의 이벤트를 DB 함수 `monitoring_summary`(00062)로 합계만 읽음. [monitoring.md](monitoring.md)

## 1. 무엇을 재나 (§1 성공 지표와의 연결)

| §1 지표 | 이 도구로 재는 방법 | 쓰는 이벤트 | 한계 |
|---|---|---|---|
| 랜딩 → 로그인 전환율 (현재 대비 +30%) | 날짜별 `랜딩 세션 수 → CTA 누른 세션 수 → 로그인 성공 사용자 수(가입)` 비율 (SQL 1) | `landing_view`, `landing_cta_click`, `login_success` | 비로그인 세션 ID와 로그인 사용자 ID를 **잇지 않으므로** 사람 단위 퍼널이 아니라 날짜별 합계 비율입니다(개인을 이어 붙이지 않는 쪽을 택함). "현재" 기준값이 없으므로 **v0.4 배포 뒤 Phase 4(랜딩 개편) 전 2주를 기준선**으로 씁니다 |
| 가입 → 첫 퀘스트 시작 → 첫 완료 (온보딩) | 가입 코호트별 시작률·완료률·첫 완료까지 걸린 시간 (SQL 2) | `login_success(new_user)`, `quest_start`, `quest_complete` | 로그인 사용자 ID(HMAC)는 계속 같으므로 사람 단위로 이어집니다 |
| D1 / D7 재방문율 (40% / 20%) | 정식 측정은 출석 데이터(Phase 8). 그 전에는 서버 이벤트가 있는 날을 "활동한 날"로 근사 (SQL 4) | 로그인 사용자의 모든 서버 이벤트 | 월드맵만 보고 퀘스트를 열지 않은 날은 빠집니다 |
| 세션당 완료 퀘스트 수 (3개 이상) | 정식 측정은 `user_progress`. 이벤트로는 30분 간격 세션 근사 (SQL 5) | `quest_complete`, 그 밖의 서버 이벤트 | 처음 완료만 기록하므로 다시 풀기는 세지 않습니다 |
| 모바일 세션 비율 (측정 시작) | 날짜별 기기 유형 비율 (SQL 3) | 모든 이벤트의 `device` | iPadOS Safari는 Mac으로 보고하므로 `desktop`으로 셉니다. 퀴즈(모바일 퀘스트) 완료율은 Phase 7에서 `quest_complete`에 퀘스트 유형이 생기면 같은 방식으로 |
| 힌트 사용 (보상 설계·난이도 조정 참고) | 퀘스트별 힌트 단계 분포, 시작 대비 힌트 비율 (SQL 6) | `hint_used`, `quest_start` | |
| 30초 체험 → 로그인 전환 (P4-03) | 날짜별 `랜딩 세션 → 체험을 만진 세션 → 체험 성공 세션 → 체험 CTA에서 로그인을 고른 세션` (SQL 8). 오류 종류 분포로 어디서 막히는지 | `landing_view`, `trial_start`, `trial_run`, `trial_success`, `landing_cta_click(cta=trial)` | 같은 탭 세션(`sid`) 안에서는 이어서 셉니다. 로그인 성공(`login_success`)은 사용자 ID라 체험 세션과 잇지 않습니다(위 랜딩 전환과 같은 한계) |

이 도구는 **제품 개선용 합계**를 보는 곳입니다. 특정 아이의 행동을 들여다보거나 보상·제재 판단에 쓰지 않습니다.

## 2. 이벤트 목록

모든 속성은 **자유 문자열이 없는** 정해진 값(enum·UUID·범위가 있는 정수·불리언)입니다. 정해 둔 키 밖의 값이 오면 서버가 거부합니다(zod `.strict()`, `src/lib/analytics/schema.ts`). 퀘스트 id는 공개 콘텐츠 id라 개인정보가 아닙니다.

| 이름 | 기록하는 곳 | 속성 | 언제 | 횟수 |
|---|---|---|---|---|
| `landing_view` | 브라우저 `track()` — `src/components/landing/LandingViewTracker.tsx` (`src/app/page.tsx`) | 없음 | 랜딩을 열 때 | 볼 때마다 |
| `landing_cta_click` | 브라우저 `track(…, { immediate: true })` — `HeroSection`(→ `LoginButton` `onBeforeLogin`), `LandingHeader` | `cta`: `hero`·`header`·`trial`(30초 체험 성공 뒤 "모험을 저장하려면 로그인!", P4-03), `provider`: `google`·`kakao`·`naver`, `shared`(선택, 불리언): 공용 기기 체크 "학교·도서관 컴퓨터예요"를 켜고 골랐는지(P4-09) | 로그인 버튼을 누른 직후(OAuth로 떠나기 전에 바로 전송) | 누를 때마다 |
| `trial_start` | 브라우저 `track()` — `src/components/landing/sections/trial/TrialNotebook.tsx` (P4-03) | 없음 | 랜딩 30초 체험 공책을 처음 만질 때(글자를 고치거나·보조 키·추천 주문·"주문 걸기"). 데모가 자동으로 치는 것은 세지 않음 | 페이지당 1번 |
| `trial_run` | 브라우저 `track()` — 같은 곳 (P4-03) | `result`: `ok`(찍힘)·`no_print`(print 없이 식만)·오류 종류(`src/lib/landing/miniPython/errors.ts`의 `MINI_ERROR_KINDS`: `unterminated_string`·`unclosed_paren`·`print_typo`·`unquoted_text`·`zero_division`·`str_plus_number`·`unsupported` 등 21가지). **아이가 쓴 코드·출력은 보내지 않음** | "주문 걸기"(또는 Enter·추천 주문)를 누를 때 | 누를 때마다 |
| `trial_success` | 브라우저 `track()` — 같은 곳 (P4-03) | `runs`: 몇 번째 주문에서 처음 성공했나(1~99 정수) | 체험 공책에서 처음 print 결과가 나왔을 때 | 페이지당 1번 |
| `login_success` | 서버 — `src/app/auth/callback/route.ts` | `provider`: `google`·`kakao`·`naver`·`unknown`, `new_user`: 가입 직후 첫 로그인 | 코드 교환 성공 뒤 | 로그인마다. `new_user=true`는 사용자당 1번(dedupe) |
| `onboarding_complete` | 서버 — `src/app/api/onboarding/route.ts` (P3-11) | `skin`: 파이뱀 색 6종 id(`green`·`sky`·`sunset`·`berry`·`violet`·`sunny`), `grade_given`: 학년을 골랐는지(학년 값·닉네임은 보내지 않음), `returning`: 온보딩 전부터 학습하던 기존 사용자였는지(P3-12, 서버가 경험치·진행 행으로 판별) | `complete_onboarding` RPC가 처음 온보딩을 마친 것으로 처리했을 때 | 사용자당 1번(dedupe) |
| `quest_start` | 서버 — 퀘스트 페이지 서버 컴포넌트 `trackQuestStart()` (**아래 4. 연결 대기**) | `quest_id` | 퀘스트에 처음 들어올 때. 잠긴 스테이지로 돌려보낼 때는 기록하지 않음 | 사용자·퀘스트마다 1번(dedupe) |
| `quest_complete` | 서버 — `src/app/api/quest/complete/route.ts` | `quest_id`, `hints_used`(0~99), `used_golden_key`, `level_up`, `stage_cleared` | `complete_quest` RPC가 **처음** 완료로 처리했을 때(값은 모두 DB 함수가 정한 것) | 사용자·퀘스트마다 1번 |
| `hint_used` | 서버 — `src/app/api/tutor/route.ts`·`stream/route.ts`의 `withHintTracking()` (`record_hint` 경로) | `quest_id`, `level`(1~3) | 튜터가 힌트 내용을 보내기 시작한 때(`record_hint`와 같은 시점, 끊긴 요청은 세지 않음) | 받을 때마다 |
| `motion_tier_change` | 브라우저 `track()` — `src/lib/motion/MotionTierProvider.tsx` (P2-15) | `from`·`to`: `full`·`lite`·`minimal`(바뀌기 전·후 적용 단계), `cause`: `measured`(실측 자동 하향)·`user`(설정 화면에서 바꿈·"다시 재 보기"), `setting`: `auto`·`full`·`lite`·`minimal`(그때의 움직임 설정), `reduced`: `system`·`on`·`off`(그때의 동작 줄이기 설정), `elapsed_s`: 페이지를 연 뒤 초(0~86400 정수) | 자동 하향은 실측 샘플러가 한 단계 내릴 때(페이지당 최대 2번, 내려간 단계는 기기에 저장되어 다음 세션은 그 단계에서 시작하므로 반복되지 않음). 사용자는 설정을 고를 때 | 바뀔 때마다 |
| `pwa_install_prompt` | 브라우저 `track()` — `src/components/pwa/useInstallFlow.ts` (P4-11) | `via`: `world`(월드맵 쪽지)·`settings`(설정 화면), `platform`: `android`(브라우저 설치 창)·`ios`(그림 안내), `result`: `accepted`·`dismissed`(안드로이드 설치 창에서 고른 것)·`guide`(iOS 안내를 엶 — iOS는 실제로 추가했는지 알 수 없음) | "홈 화면에 추가" 버튼을 눌러 설치 창에서 고르거나 iOS 안내를 열 때 | 누를 때마다 |
| `pwa_installed` | 브라우저 `track()` — `src/lib/pwa/installPrompt.ts` (P4-11) | 없음 | 브라우저가 `appinstalled`를 보낼 때(Chromium만, iOS는 알 수 없음) | 설치할 때마다 |
| `continue_click` | 브라우저 `track()` — `src/components/world/ContinueCta.tsx` (P5-10) | `kind`: `recent`(하다 만 퀘스트)·`next`(다음 차례)·`start`(진행 0, "모험 시작하기"), `place`: `head`(지도 머리)·`float`(모바일 아래 떠 있는 버튼) | 월드맵 이어하기 버튼을 누를 때(퀘스트 id는 보내지 않음, 실제 진입은 `quest_start`) | 누를 때마다 |
| `quiz_try_run` | 브라우저 `track()` — `src/components/quest/quiz/QuizTryRun.tsx` (P7-07) | `kind`: 퀴즈 종류(`multiple_choice`·`fill_blank`·`parsons`·`bug_hunt`), `edited`: 처음 코드에서 바꿔 돌렸는지 | 퀴즈를 맞힌 뒤(또는 정답 공개 뒤) "직접 실행해 보기" 칸에서 실행할 때(코드·출력·퀘스트 id는 보내지 않음) | 누를 때마다 |
| `phone_quiz_pick` | 브라우저 `track()` — `src/components/world/PhoneQuizPick.tsx`·`src/components/quest/PhoneQuizNote.tsx` (P7-11) | `place`: `world`(월드맵 이어하기 아래 "폰에서 하기 좋은 퀴즈")·`quest`(코드 퀘스트 첫 진입 쪽지), `action`: `show`·`click` | 휴대폰·태블릿(좁은 화면 또는 터치)에서 추천이 보일 때와 눌러 퀴즈로 갈 때(퀘스트 id·제목은 보내지 않음) | show는 화면에 들어올 때 1번(퀘스트 쪽지는 기기당 1번), click은 누를 때마다 |
| `daily_quiz_open` | 브라우저 `track()` — `src/components/quest/quiz/DailyQuiz.tsx` (P7-10) | `total`: 오늘 문제 수(0~3), `done`: 이미 끝낸 수(0~3) | 오늘의 퀴즈 화면 `/daily`를 열 때(퀘스트 id는 보내지 않음) | 열 때마다 |
| `daily_quiz_finish` | 브라우저 `track()` — `src/components/quest/quiz/DailyQuiz.tsx` (P7-10) | `correct`: 맞힌 수(0~3), `stars`: 오늘 받은 별 합(0~9) | 이 화면에서 오늘의 마지막 문제를 끝냈을 때(이미 다 푼 날 다시 열면 보내지 않음) | 하루 1번(같은 탭) |
| `rest_reminder_shown` | 브라우저 `track()` — `src/components/rest/RestReminder.tsx` (P8-12) | `snoozed`: "조금만 더"를 고른 뒤 다시 뜬 것인지 | 40분 연속 모험(탭이 보이는 시간)으로 휴식 알림이 뜰 때(실행·채점 중이면 끝난 뒤) | 뜰 때마다 |
| `rest_reminder_choice` | 브라우저 `track()` — 같은 파일 (P8-12) | `choice`: `rest`(5분 쉬기)·`more`(조금만 더, Esc·덮개 포함)·`done`(5분을 다 쉼)·`stop`(쉬다가 일찍 돌아감) | 휴식 알림에서 고를 때 | 고를 때마다 |
| `shop_purchase` | 서버 — `src/app/api/shop/purchase/route.ts` (P9-03) | `item_id`: 상점 카탈로그 id(`src/lib/shop/catalog.ts` `SHOP_ITEMS` 22종, 공개 정의라 개인정보 아님), `kind`: `costume`·`frame`·`editor_theme`·`pet`·`consumable`, `price`: 그때 가격(정수) | `purchase_item` RPC가 구매를 처리했을 때(잔액은 보내지 않음). 경제 밸런스(무엇을 언제 사나) 조정용 | 살 때마다 |
| `share_view` | 브라우저 `track()` — `src/components/share/ShareCta.tsx` (P9-08, 비로그인 포함) | `kind`: 카드 종류 `levelup`·`stage`·`achievement`·`weekly`·`creation`(작품, P11-08), 또는 `gone`(없음·비공개·만료 404 화면). **카드 id·닉네임은 보내지 않음**(경로의 22자 id도 `normalizePath`가 `[id]`로) | 공유 페이지 `/share/[cardId]`를 열 때(브라우저라 미리보기 수집기는 세지 않음) | 열 때마다 |
| `share_cta_click` | 브라우저 `track(…, { immediate: true })` — 같은 파일 (P9-08) | `kind`: 위와 같음 | 공유 페이지 "나도 해보기"(→ 랜딩 30초 체험)를 누를 때. 공유 → 방문 → 체험·가입 퍼널(날짜별 합계) | 누를 때마다 |
| `share_open` | 브라우저 `track()` — `src/components/share/ShareSheet.tsx` (P9-09, 로그인) | `kind`: 카드 종류 `levelup`·`stage`·`achievement`·`weekly`·`creation`(작품, P11-08). **카드 id 는 보내지 않음** | 공유 시트를 열 때 | 열 때마다 |
| `share_channel` | 브라우저 `track()` — 같은 파일 (P9-09) | `kind`: 위와 같음, `channel`: `kakao`(메시지 창을 띄움)·`web_share`(기기 공유를 마침)·`save_image`(저장 시작)·`copy_link`(복사함). 받는 사람·카드 id 없음 | 공유 시트에서 채널을 쓸 때(그만두기·실패는 보내지 않음). 열기 → 채널 → 방문(`share_view`) 퍼널 | 쓸 때마다 |
| `share_manage` | 서버 — `src/app/api/share-cards/[id]/route.ts` (P9-11) | `kind`: 카드 종류, `action`: `hide`(숨기기)·`show`(다시 공개, 새 90일)·`delete`(지우기). 카드 id·닉네임 없음 | "내 자랑 카드"에서 숨기기·다시 공개·지우기가 성공했을 때. 아이들이 공개를 얼마나 거두는지(공개 기간·안내 문구 조정용) | 할 때마다 |
| `guardian_report_link` | 서버 — `src/app/api/guardian-report/route.ts` (P9-15) | `action`: `create`(만들기·다시 만들기)·`off`(끄기). 토큰·링크 없음 | 설정 "보호자에게 보여 주기"에서 링크를 만들거나 끈 게 성공했을 때. 얼마나 쓰고 얼마나 거두는지 | 할 때마다 |
| `guardian_report_view` | 브라우저 `track()` — `src/components/guardian-report/GuardianReportActions.tsx` (P9-15, 비로그인) | `week`: `this`(이번 주)·`last`(지난 주). **토큰·닉네임·학습 수치는 보내지 않음**(경로의 22자 토큰도 `normalizePath`가 `[id]`로) | 보호자가 `/guardian/[token]` 리포트를 열 때(브라우저라 미리보기 수집기는 세지 않음) | 열 때마다 |
| `tutor_free_question` | 서버 — `src/app/api/tutor/helpers.ts`·`route.ts` (P9-17) | `result`: `answered`(AI 답)·`fallback`(AI 실패로 저장된 답변)·`blocked`(질문을 거름)·`answer_blocked`(답을 거르고 저장된 답변). **질문·답 내용과 거른 갈래·규칙은 보내지 않음**(갈래·규칙은 서버 로그 `[tutor-abuse]`에만, [tutor-free-input.md](tutor-free-input.md) §3) | 퀘스트 "파이뱀에게 물어보기" 자유 질문을 보냈을 때(한도 초과·형식 오류는 기록하지 않음). 거름 비율·폴백 비율로 필터·프롬프트 조정 | 보낼 때마다 |
| `pass_lock_view` | 브라우저 `track()` — `src/components/access/PassLockPanel.tsx`의 `view`(P14-19): 월드맵 잠금 노드(`WorldMap`)·잠긴 책(`LockedBook`)의 잠금 시트, 퀘스트 주소·실력 확인의 잠금 안내 화면(`PassLockScreen`) | `world`: 그림책 N권(1~20), `stage`: 그 책의 스테이지 번호(0 = 책 전체 잠금 — 잠긴 책·실력 확인). 코드·이름 없음 | 잠금 시트를 열 때·잠금 안내 화면에 들어올 때(설정 이용권·만료 카드 시트는 잠금이 아니라 보내지 않음) | 열 때마다 |
| `access_code_submit` | 서버 — `src/app/api/access-pass/redeem/route.ts` (P14-19) | `result`: `ok`·`invalid`(형식·없는 코드)·`expired`·`used_up`·`already_used`·`rate_limited`·`server`. **넣은 코드 값은 보내지 않음** | 로그인한 학생이 참여코드를 넣을 때(비로그인 401은 안 셈) | 넣을 때마다 |
| `pass_expired_view` | 서버 — `src/app/api/access-pass/expired-seen/route.ts` (P14-19) | `kind`: `trial`(참여코드 체험)·`pass`(그 밖 이용권) | 월드맵 만료 카드가 화면에 보여 본 기록(`users.settings.pass.expiredSeen`)을 남겼을 때 | 끝난 이용권 하나에 1번(dedupe `pass_expired_view:<ends_at 초>`) |
| `beta_feedback_submit` | 서버 — `src/app/api/beta-feedback/route.ts` (P14-19) | `role`: `guardian`·`student`, `satisfaction`: 1~5, `willingness`(보호자만): `none`·`3m`·`12m`·`other`. **의견 글·리포트 토큰은 보내지 않음** | 설문이 저장된 뒤(하루 1회·받는 때가 아님·금칙어로 거절된 것은 안 셈). 보호자 설문은 리포트 토큰의 학생 익명 ID로 남음 | 보낼 때마다(하루 1회) |
| `pricing_view` | 브라우저 `track()` — `src/components/pricing/PricingViewTracker.tsx` (`/pricing`, 비로그인 포함, P14-19) | `from`: `lock`(잠금 안내의 보호자님께 보내기)·`qr`(그 QR)·`settings`(설정·`/redeem`의 이용권 상태)·`expired`(만료 카드)·`report`(보호자 리포트)·`parents`(보호자 안내 `/parents`)·`faq`(랜딩 FAQ "무료인가요?", P14-21)·`direct`(쿼리 없음·모르는 값) | 이용 안내를 열 때. 출처는 주소의 `?from=`(`pricingPath()`)을 브라우저가 읽고 주소창에서 지움 — 정적 페이지 그대로, canonical 은 쿼리 없는 `/pricing` | 열 때마다 |

- **서버 이벤트는 클라이언트가 보낼 수 없습니다.** `/api/analytics`는 `landing_view`·`landing_cta_click`·`motion_tier_change`·`pwa_install_prompt`·`pwa_installed`·`continue_click`·`quiz_try_run`·`phone_quiz_pick`·`daily_quiz_open`·`daily_quiz_finish`·`rest_reminder_shown`·`rest_reminder_choice`·`trial_start`·`trial_run`·`trial_success`·`share_view`·`share_cta_click`·`share_open`·`share_channel`·`guardian_report_view`만 받습니다(나머지는 400). 그래서 로그인·온보딩·시작·완료·힌트 지표는 조작할 수 없고(지표 신뢰도), RLS 회귀 AN-3·AN-4가 테이블 직접 쓰기도 막혀 있는지 확인합니다.
- 새 이벤트를 더할 때: `events.ts`(타입·이름) → `schema.ts`(strict 스키마) → 이 표. DB는 이름 형식(`^[a-z][a-z0-9_]{1,47}$`)·크기만 보므로 마이그레이션이 필요 없습니다.
- `motion_tier_change`는 **기기 성능 분포로 연출 단계 임계값을 조정**하려는 것입니다(P12-04: 놓친 프레임 25%, 창 4개 중 3개). 프레임 수치·화면 크기·기기 모델 같은 지문 정보는 보내지 않고 단계 이름과 경과 초만 보냅니다. `device`(서버가 UA로 판별한 유형)와 함께 보면 "태블릿에서 자동 하향이 얼마나 자주, 몇 초 만에 일어나는지"를 알 수 있습니다(SQL 7, 비율·되돌림·직접 고른 설정은 [P12-04-low-end.md](perf/P12-04-low-end.md) §8 ①~③과 출시 뒤 판단 기준 §4). 클라이언트 이벤트라 부풀릴 수 있지만 보상·지표 판정에 쓰지 않는 진단용입니다.

## 3. 저장 형태와 익명 ID

`analytics_events` (00017, **service_role 전용**: RLS ON + 정책 없음 + anon·authenticated 권한 없음. service_role도 UPDATE 없음 = 기록은 고치지 않음)

| 컬럼 | 값 |
|---|---|
| `id` | UUID |
| `occurred_at` | 서버가 받은 시각 (클라이언트 시계는 믿지 않음) |
| `name` | 이벤트 이름 |
| `actor` | `user`(로그인) · `visitor`(비로그인) |
| `anon_id` | 아래 익명 ID (base64url 22자, DB CHECK) |
| `source` | `server` · `client` |
| `props` | 위 속성 (jsonb 객체, 512바이트 이하) |
| `device` | `mobile` · `tablet` · `desktop` · `unknown` — 서버가 User-Agent로 판별하고 **원문은 버림** |
| `path` | 경로 템플릿만 (`/`, `/quest/[id]`, `/auth/callback`). 쿼리·해시는 버리고 UUID는 `[id]`, 이상한 조각은 `[x]`로 (`normalizePath`) |
| `dedupe_key` | "처음 한 번" 이벤트용 (`quest_start:<quest id>` 등). `(anon_id, dedupe_key)` UNIQUE + `ON CONFLICT DO NOTHING` |

**익명 ID**
- 로그인 사용자: `base64url(HMAC-SHA256(ANALYTICS_SALT, "pyroad:analytics:user:" + user id))` 앞 22자(132비트). 서버(`anonymizeUserId`)만 만듭니다.
  - 같은 사용자는 늘 같은 값 → 가입 코호트·재방문을 계산할 수 있습니다.
  - salt는 서버 env에만 있으므로 DB·내보낸 CSV만으로는 사용자와 이을 수 없습니다. P1-19 로그 해시(`sha256(user id)`)와 달리 user id를 아는 사람도 salt 없이는 같은 값을 만들 수 없습니다.
  - **salt를 바꾸면** 그 뒤의 ID가 모두 바뀌어 기존 기록과 이어지지 않습니다(복구할 것은 없음, 연속성만 끊김). 그래서 한 번 정하면 바꾸지 않습니다.
  - 탈퇴하면 `/api/account/delete`가 HMAC으로 그 사용자의 행을 지웁니다(`deleteUserAnalytics`).
- 비로그인 방문자: 탭마다 브라우저가 만든 128비트 난수(`crypto.getRandomValues`)를 **sessionStorage**(`pyroad.analytics.sid`)에 둡니다. 쿠키·localStorage를 쓰지 않으므로 탭을 닫으면 사라지고 다음 방문과 이어지지 않습니다. 저장소를 쓸 수 없으면(개인 정보 보호 모드) 그 페이지 동안만 메모리에 둡니다.
- 로그인 뒤 브라우저 이벤트도 서버가 HMAC ID로 바꿔 저장하고 세션 ID는 버립니다(비로그인 기록과 로그인 사용자를 잇지 않음).

**저장하지 않는 것**: user id, 이메일·이름·닉네임·프로필, IP(`x-forwarded-for`), User-Agent 원문, URL 쿼리·해시·referrer, 학생 코드·출력·튜터 대화, 화면 크기 같은 지문 정보.

**보존**: 180일. pg_cron이 없으므로 `/api/analytics`가 인스턴스마다 1시간에 한 번 `prune_analytics_events()`(최대 5,000행, 오래된 것부터)를 부르고, 밀리면 런북 SQL로 직접 실행합니다.

## 4. 흐름

```
브라우저 track(name, props)            서버 (Route Handler·Server Component)
  ├ DNT/GPC 켜짐 → 버림                 ├ ANALYTICS_SALT 없음 / DNT·GPC 헤더 → 버림
  ├ 개발: 콘솔만 · 테스트: off          ├ 속성 strict 검사 (틀리면 로그만)
  ├ 큐 → 2초 또는 10건 → fetch keepalive └ after() 로 응답 뒤에 analytics_events upsert
  └ immediate·pagehide·탭 숨김 → sendBeacon(text/plain)
           │
           ▼
POST /api/analytics
  1. 다른 출처(Origin·Sec-Fetch-Site) → 403      4. ANALYTICS_SALT 없음·DNT/GPC → 204 (버림)
  2. 8KB 초과 → 413                              5. getUser(): 로그인이면 HMAC ID, 아니면 sid
  3. zod strict (클라이언트 이벤트만, ≤10건) → 400  6. 한도 → 429 + Retry-After
                                                 7. insert, 기회적 보존 정리 → 204
```

- **남용 방지**: 로그인은 사용자별 `consume_rate_limit(user, 'analytics:client')`(기본 분당 20·하루 300 요청, env `ANALYTICS_LIMIT_USER`). 비로그인은 사용자 단위가 없어(세션 ID는 클라이언트가 마음대로 바꿈) **전체 합계** `consume_global_rate_limit('analytics:visitor')`(기본 분당 120·하루 5,000 요청, env `ANALYTICS_LIMIT_VISITOR`)로 테이블 크기의 상한을 둡니다. 봇이 이 한도를 다 쓰면 그날 비로그인 지표만 덜 쌓이고(화면 영향 없음), 분 창마다 처음 한 번 Sentry warning `analytics visitor limit exceeded`가 갑니다. 한도 DB 호출이 실패하면 통과시킵니다.
- **실패해도 사용자 경험에 영향 없음**: 클라이언트는 응답을 보지 않고 재시도하지 않습니다. 서버 이벤트는 던지지 않고(`[analytics] … 실패` 로그 + Sentry `area:analytics`), 응답을 기다리게 하지 않습니다(`after()`).
- **연결 대기 — `quest_start`**: 퀘스트 페이지(`src/app/(protected)/quest/[questId]/page.tsx`)는 B38이 수정 중이라 P1-17에서는 고치지 않았습니다. B38 뒤에 잠긴 스테이지 redirect **다음**, `return` 전에 한 줄을 넣습니다(사용자·퀘스트마다 한 번만 남으므로 매 방문 불러도 됨):
  ```ts
  import { headers } from 'next/headers';
  import { trackQuestStart } from '@/lib/analytics/server';
  // … if (!stageUnlocked && progress?.status !== 'completed') redirect(STAGE_LOCKED_REDIRECT); 다음
  trackQuestStart(await headers(), user.id, quest.id);
  ```
  클라이언트(`useQuestSession`)에서는 기록하지 않습니다(클라이언트 이벤트로 두면 퍼널을 부풀릴 수 있음).

## 5. 개인정보·동의 판단 (한국 개인정보 보호법 기준, 법률 자문 아님)

- **비로그인 세션 ID**: 탭 단위 난수이고 서버가 IP·User-Agent 원문을 저장하지 않으므로, 이 테이블만으로도, 다른 정보와 합쳐도 사람을 알아보기 어렵습니다. 개인정보 보호법 제2조 제1호의 개인정보가 아닌 익명 정보로 볼 여지가 큽니다(제58조의2).
- **로그인 HMAC ID**: salt를 가진 운영자는 `users`와 대조해 다시 알아볼 수 있으므로 **가명정보이자 개인정보**로 다룹니다(제2조 제1호 다목). 회원 서비스 제공 중에 생기는 "서비스 이용 기록"을 서비스 개선 목적으로 처리하는 것이므로,
  - 개인정보 처리방침에 수집 항목(서비스 이용 기록: 로그인·퀘스트 시작·완료·힌트 사용 이벤트, 기기 유형), 목적(서비스 개선·통계), 보유 기간(180일, 탈퇴 시 즉시 삭제), 제3자 제공·국외 이전 없음을 적어야 합니다(제30조).
  - 14세 미만 아동은 가입 때 법정대리인 동의를 받는 항목(제22조의2)에 "서비스 이용 기록"이 들어 있어야 합니다. 들어 있지 않으면 동의 문구·처리방침을 갱신합니다 → **사용자 작업**.
  - 맞춤형 광고·프로파일링·외부 전송은 하지 않습니다(개인정보보호위원회 「아동·청소년 개인정보 보호 가이드라인」의 최소 수집 원칙).
- **쿠키 배너**: 한국 법은 EU ePrivacy처럼 쿠키 사전 동의 배너를 요구하지 않습니다. 대신 처리방침에 "개인정보를 자동으로 수집하는 장치의 설치·운영 및 그 거부에 관한 사항"을 적어야 합니다(제30조 제1항). 이 도구는 **쿠키를 쓰지 않고**(sessionStorage만, 탭을 닫으면 삭제) 거부 방법(브라우저의 추적 거부 DNT·GPC 설정)을 존중하므로, **배너는 필요 없고 처리방침 한 단락**이면 됩니다. 처리방침 예시:
  > 서비스 개선을 위해 로그인·퀘스트 이용 기록을 사용자를 알아볼 수 없는 익명 번호로 바꿔 180일 동안 보관합니다. 로그인하지 않은 방문은 브라우저 탭을 닫으면 사라지는 임시 번호로만 셉니다. 쿠키는 쓰지 않으며, 브라우저에서 '추적 거부(Do Not Track)' 또는 'Global Privacy Control'을 켜면 기록하지 않습니다. 탈퇴하면 바로 지웁니다.
- **DNT·GPC 존중**: 한국에서는 법적 효력이 없지만 아동 서비스라 보수적으로 따릅니다. 처리방침의 "거부 방법"이 되고, 브라우저(`track()`)와 서버(`DNT: 1`·`Sec-GPC: 1` 헤더) 모두 같은 규칙입니다. Brave 등 GPC가 기본으로 켜진 브라우저 사용자는 지표에서 빠지므로 비율은 이를 감안해 읽습니다.
- 출시 전 개인정보 처리방침 문구는 전문가 검토를 권합니다(P12-06 점검 대상).

## 6. 환경별 동작

| 환경 | 브라우저 `track()` | 서버 기록 |
|---|---|---|
| 운영 Production (`ANALYTICS_SALT` 있음) | 보냄 | 기록 |
| Preview·로컬 (`ANALYTICS_SALT` 없음) | production 빌드면 보내지만 서버가 버림(204) | 안 함 |
| `npm run dev` | 콘솔에만 `[analytics] name props` (보내지 않음) | `ANALYTICS_SALT`를 넣으면 로컬 DB에 기록 |
| 테스트 (vitest) | off | env를 넣은 테스트만 |

- 로컬에서 저장까지 확인: `.env.local`에 `ANALYTICS_SALT`와 `NEXT_PUBLIC_ANALYTICS_MODE=send`를 넣고 `npm run dev` → 랜딩 열기·로그인 → `docker exec supabase_db_pyroad psql -U postgres -c "select name, actor, device, path, props from analytics_events order by occurred_at desc limit 10"`.
- 나중에 PostHog 등으로 옮길 때: 브라우저는 `track.ts`의 transport, 서버는 `server.ts`의 `insertAnalyticsRows`만 바꾸면 됩니다(호출부는 그대로). 그때도 익명 ID·속성 규칙과 국외 이전 고지(§12-Q22)를 다시 확인합니다.

## 7. 확인용 SQL

SQL Editor(postgres)에서 실행합니다. 날짜는 KST(`public.kst_date`, 00012). 매일 보는 합계(사용·퍼널·§1 지표·튜터·건강)는 관리자 화면 `/admin`(운영 지표, P12-09 — 정의·경고 기준·같은 숫자를 내는 SQL은 [monitoring.md](monitoring.md))에서 봅니다.

```sql
-- 1. 랜딩 → CTA → 로그인 (날짜별 합계, 최근 28일). 비로그인 세션과 로그인 사용자는 잇지 않으므로 합계 비율
select public.kst_date(occurred_at) as day,
       count(distinct anon_id) filter (where name = 'landing_view')      as landing_sessions,
       count(distinct anon_id) filter (where name = 'landing_cta_click') as cta_sessions,
       count(distinct anon_id) filter (where name = 'login_success')     as login_users,
       count(distinct anon_id) filter (where name = 'login_success' and (props->>'new_user')::boolean) as signups,
       round(100.0 * count(distinct anon_id) filter (where name = 'landing_cta_click')
             / nullif(count(distinct anon_id) filter (where name = 'landing_view'), 0), 1) as cta_rate_pct,
       round(100.0 * count(distinct anon_id) filter (where name = 'login_success' and (props->>'new_user')::boolean)
             / nullif(count(distinct anon_id) filter (where name = 'landing_view'), 0), 1) as signup_per_landing_pct
  from public.analytics_events
 where occurred_at >= now() - interval '28 days'
 group by 1 order by 1 desc;

-- 2. 가입 코호트 퍼널: 가입 → 첫 퀘스트 시작 → 첫 완료 (최근 28일 가입자, 주별)
with signup as (
  select anon_id, min(occurred_at) as at
    from public.analytics_events
   where name = 'login_success' and (props->>'new_user')::boolean
     and occurred_at >= now() - interval '28 days'
   group by anon_id
), first_of as (
  select e.anon_id, e.name, min(e.occurred_at) as at
    from public.analytics_events e join signup s using (anon_id)
   where e.name in ('quest_start', 'quest_complete')
   group by 1, 2
)
select date_trunc('week', public.kst_date(s.at))::date as signup_week,
       count(*) as signups,
       count(fs.anon_id) as started,
       count(fc.anon_id) as completed,
       round(100.0 * count(fs.anon_id) / count(*), 1) as start_pct,
       round(100.0 * count(fc.anon_id) / count(*), 1) as complete_pct,
       round((percentile_cont(0.5) within group (order by extract(epoch from fc.at - s.at) / 60))::numeric, 1)
         as median_min_to_first_complete
  from signup s
  left join first_of fs on fs.anon_id = s.anon_id and fs.name = 'quest_start'
  left join first_of fc on fc.anon_id = s.anon_id and fc.name = 'quest_complete'
 group by 1 order by 1 desc;

-- 3. 일별 활성 익명 ID와 기기 비율 (최근 28일). user = 그날 서버 이벤트가 있는 로그인 사용자, visitor = 랜딩 세션
select public.kst_date(occurred_at) as day,
       count(distinct anon_id) filter (where actor = 'user')    as active_users,
       count(distinct anon_id) filter (where actor = 'visitor') as visitor_sessions,
       round(100.0 * count(distinct anon_id) filter (where device in ('mobile', 'tablet'))
             / nullif(count(distinct anon_id), 0), 1) as mobile_tablet_pct
  from public.analytics_events
 where occurred_at >= now() - interval '28 days'
 group by 1 order by 1 desc;

-- 4. D1·D7 재방문 근사 (첫 활동일 코호트, 출석 데이터(Phase 8) 전까지)
with days as (
  select distinct anon_id, public.kst_date(occurred_at) as d
    from public.analytics_events where actor = 'user'
), first_day as (
  select anon_id, min(d) as d0 from days group by 1
)
select f.d0 as cohort_day, count(*) as users,
       round(100.0 * count(*) filter (where exists (select 1 from days x where x.anon_id = f.anon_id and x.d = f.d0 + 1)) / count(*), 1) as d1_pct,
       round(100.0 * count(*) filter (where exists (select 1 from days x where x.anon_id = f.anon_id and x.d = f.d0 + 7)) / count(*), 1) as d7_pct
  from first_day f
 where f.d0 >= public.kst_today() - 35 and f.d0 <= public.kst_today() - 7
 group by 1 order by 1 desc;

-- 5. 세션당 처음 완료한 퀘스트 수 (30분 넘게 이벤트가 없으면 새 세션, 최근 28일 근사)
with e as (
  select anon_id, name, occurred_at,
         lag(occurred_at) over (partition by anon_id order by occurred_at) as prev
    from public.analytics_events
   where actor = 'user' and occurred_at >= now() - interval '28 days'
), s as (
  select *, sum(case when prev is null or occurred_at - prev > interval '30 minutes' then 1 else 0 end)
              over (partition by anon_id order by occurred_at) as session_no
    from e
)
select count(*) as sessions,
       round(avg(completed), 2) as avg_completed_per_session,
       round(100.0 * count(*) filter (where completed >= 3) / nullif(count(*), 0), 1) as sessions_3plus_pct
  from (select anon_id, session_no, count(*) filter (where name = 'quest_complete') as completed
          from s group by 1, 2) x;

-- 6. 퀘스트별 시작·완료·힌트 (최근 28일, 시작이 많은 순)
select q.title,
       count(distinct e.anon_id) filter (where e.name = 'quest_start')    as started,
       count(distinct e.anon_id) filter (where e.name = 'quest_complete') as completed,
       count(*) filter (where e.name = 'hint_used')                       as hints,
       count(*) filter (where e.name = 'hint_used' and e.props->>'level' = '3') as hint_level3,
       round(100.0 * count(*) filter (where e.name = 'quest_complete' and (e.props->>'hints_used')::int = 0)
             / nullif(count(*) filter (where e.name = 'quest_complete'), 0), 1) as no_hint_complete_pct
  from public.analytics_events e
  join public.quests q on q.id = (e.props->>'quest_id')::uuid
 where e.name in ('quest_start', 'quest_complete', 'hint_used')
   and e.occurred_at >= now() - interval '28 days'
 group by q.id, q.title order by started desc limit 50;

-- 7. 연출 단계 변경 (P2-15, 최근 28일): 원인·기기 유형별 하향 횟수와 정착 시간 중앙값
select props->>'cause' as cause, device,
       props->>'from' || '→' || (props->>'to') as change,
       count(*) as events,
       count(distinct anon_id) as ids,
       percentile_cont(0.5) within group (order by (props->>'elapsed_s')::int) as median_elapsed_s
  from public.analytics_events
 where name = 'motion_tier_change' and occurred_at >= now() - interval '28 days'
 group by 1, 2, 3 order by events desc;

-- 8. 30초 체험 퍼널 (P4-03, 날짜별 탭 세션 수, 최근 28일) + 오류 종류 분포
select public.kst_date(occurred_at) as day,
       count(distinct anon_id) filter (where name = 'landing_view')  as landing_sessions,
       count(distinct anon_id) filter (where name = 'trial_start')   as trial_sessions,
       count(distinct anon_id) filter (where name = 'trial_success') as success_sessions,
       count(distinct anon_id) filter (where name = 'landing_cta_click' and props->>'cta' = 'trial') as trial_cta_sessions
  from public.analytics_events
 where occurred_at >= now() - interval '28 days'
 group by 1 order by 1 desc;

select props->>'result' as result, count(*) as runs, count(distinct anon_id) as sessions
  from public.analytics_events
 where name = 'trial_run' and occurred_at >= now() - interval '28 days'
 group by 1 order by runs desc;
-- 9. 이용권 베타 퍼널 (P14-19, 최근 28일, 사람 단위 합계): 잠금을 본 학생 → 코드 결과 → 만료 카드 → 이용 안내 출처
--    체험자·활동일·지불 의향 같은 판단 숫자는 /admin 베타 절(beta_summary, monitoring.md "베타")
select count(distinct anon_id) filter (where name = 'pass_lock_view')                                as lock_viewers,
       count(distinct anon_id) filter (where name = 'access_code_submit' and props->>'result' = 'ok') as code_ok_users,
       count(*) filter (where name = 'access_code_submit' and props->>'result' <> 'ok')             as code_fail_tries,
       count(distinct anon_id) filter (where name = 'pass_expired_view')                             as expired_seen_users
  from public.analytics_events
 where occurred_at >= now() - interval '28 days';

select props->>'from' as from, count(*) as views, count(distinct anon_id) as sessions
  from public.analytics_events
 where name = 'pricing_view' and occurred_at >= now() - interval '28 days'
 group by 1 order by views desc;

select props->>'world' || '권 ' || (props->>'stage') || '단계' as place, count(distinct anon_id) as students
  from public.analytics_events
 where name = 'pass_lock_view' and occurred_at >= now() - interval '28 days'
 group by 1 order by students desc;
```
