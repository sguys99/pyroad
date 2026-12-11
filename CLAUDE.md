# CLAUDE.md

pyRoad - AI 동물 마스코트 튜터와 함께 퀘스트를 깨며 파이썬을 배우는 초등학생 전용 웹 학습 플랫폼. 계획·설계 결정·진행 현황은 `docs/4.upgrade-plan.md` (§2가 공통 기준).

## 문서 읽기 규칙 (토큰 절약, 반드시 지킴)

- **계획서는 통째로 Read 금지.** `docs/4.upgrade-plan.md`(약 93KB: 상태표·§2 공통 기준·§9 남은 일(Phase 0~13 남은 것, Phase 14 C·D막)·§10 마일스톤·§11 리스크·§12 결정 Q91~·§13 최근 기록)와 `docs/4.upgrade-plan-archive.md`(약 900KB: 완료 체크리스트·§0·§1·§3~§8 제안·§12 Q1~Q90·지난 §13, 고치지 않고 정리 때 맨 아래에 덧붙이기만). `grep -n`으로 줄 번호를 찾고 `Read`의 `offset`·`limit`(40~80줄)로 그 부분만 읽는다. 긴 줄이 많으니 grep 결과는 `| cut -c1-200`.
  - 작업 항목·결정·버그(`P14-30`, `§12-Q80`, `B32`)는 두 파일을 함께: `grep -n 'Q80' docs/4.upgrade-plan*.md` — 보관 문서는 지난 작업의 배경이 필요할 때만
  - 섹션 목차: `grep -n '^#\{2,4\} ' docs/4.upgrade-plan.md` (상태표 7~16줄 — 줄 번호는 바뀌니 grep이 기준)
  - §13에 한 줄 추가할 때는 `tail -3`으로 마지막 줄만 보고 Edit. 계획서가 다시 커지면(150KB 넘게) 끝난 항목·지난 §13을 보관 문서 맨 아래로 옮긴다
- `docs/design/*.md`(특히 `components.md` 110KB)·`docs/2.PRD-v2.md`도 같은 방식: 먼저 `grep -n '^#' 파일`로 목차, 필요한 절만 읽는다.
- 아래 링크 문서는 **그 영역을 건드릴 때만** 연다. 이 파일의 규칙으로 충분하면 열지 않는다.
- 검색에서 제외: `node_modules/`, `.claude/worktrees/`, `public/pyodide/`, `design/`(시안 프로토타입), `spikes/`, `.next/` — 해당 작업일 때만 본다.

## 기술 스택 (핵심 제약만)

- Next.js 15.5 (App Router, Turbopack), React 19, TS strict, Tailwind v4, Base UI. 공통 게임 UI는 `src/components/ui/`
- Supabase (Auth·PostgreSQL·RLS·SSR). 로컬 Supabase CLI는 2.115.0 고정
- AI 튜터: 멀티 프로바이더 `src/lib/tutor/providers/`(팩토리). Anthropic·OpenAI는 학생 본인 키(암호화 저장)로만. 서버 키는 Gemini 무료 티어만인데 **운영에는 넣지 않음**(약관 18세 미만 금지, §12-Q80 — 운영은 저장된 답변만, 학생 Google 키도 받지 않음)
- Pyodide 314.0.7 자체 호스팅(`public/pyodide/`, predev·prebuild가 복사) + module Worker `public/workers/pyodide-worker.mjs`, 실행 로직은 공용 코어 `pyodide-core.mjs`
- 에디터 CodeMirror 6 `src/lib/editor/` (pyRoad Mono, 14~20px 짝수만)
- 애니메이션: Framer Motion·CSS keyframes·canvas-confetti. 마스코트는 SVG 리그 `src/components/characters/rig/`(기본 스타일 B). **Lottie는 재생하지 않음**(B32) — 일회성 이펙트만 `lottie_light` 지연 로드 + `public/animations/` + `assets:check` 통과
- 사운드: `src/lib/sound/` + `SoundProvider`(`useSfx`·`useBgm`), 파일은 `public/sounds/`(`scripts/build-sounds.sh`, 버전 파일 이름)
- 폰트 자체 호스팅 `src/fonts/`: 제목 Jua · 본문 pyRoad Sans · 코드 pyRoad Mono(퀘스트만)
- zod, react-markdown, Lucide, Sentry(DSN 없으면 꺼짐, 최소 수집), 자체 분석 `track()` + `analytics_events`
- npm, ESLint Flat, Prettier, Vitest, Playwright / Vercel 배포, GitHub Actions CI

## 디렉토리 (눈에 안 띄는 것만)

- `content/worlds/` 퀘스트 원본 YAML → `supabase/seed.sql`(생성물, 직접 수정 금지)
- `src/app/(protected)/` 로그인 필요 화면, `api/` API Routes, `(legal)/`·`share/`·`guardian/`·`notice/` 비로그인, `admin/` 관리자만(나머지 404), `dev/` 테스트 전용(운영 404)
- `src/lib/`: `quest/`(useQuestSession·answerKeys·rewardRpc), `content/`(zod 스키마), `design/`(토큰 원본), `motion/`, `celebration/`, `time/`(KST), `security/`(CSP) …
- `supabase/` migrations·rollback·tests(RLS 회귀) / `scripts/release/` 운영 SQL 묶음 / `e2e/` Playwright / `docs/release/` 런북
- 디자인 입구: `PRODUCT.md`·`DESIGN.md`, 상세 `docs/design/`

## 명령어

```bash
npm install && cp .env.example .env.local   # 필수: NEXT_PUBLIC_SUPABASE_URL·ANON_KEY, SUPABASE_SERVICE_ROLE_KEY. GEMINI_API_KEY는 로컬 시험용(운영 금지)
npm run db:start | db:status | db:reset | db:types | db:stop   # Docker, 포트 5452x
npm run dev | build          # build는 postbuild로 CSP·폰트 preload·랜딩 바이트 예산 검사
npm run content:build [-- --check]   # YAML과 seed.sql을 같은 커밋에
npm run lint; npx prettier --check .; npx next typegen && npx tsc --noEmit
npx vitest run               # 단위 (npm test는 watch)
npm run test:pyodide | test:content | test:rls | test:rls:ci | test:e2e | test:visual
npm run tokens:check | fonts:check | assets:check    # 디자인 검사 (CI)
```

그 밖의 스크립트(`perf:*`, `balance:*`, `licenses:*`, `fonts:build`, `assets:svg`, `share-card:render`, `shots:readme`)는 `package.json`에서 찾는다.
다른 프로젝트의 Supabase 스택(포트 54321~54327·54421~54424)·컨테이너는 건드리지 않는다.

## 코딩 컨벤션

- 서버 컴포넌트 기본, 클라이언트는 `'use client'`. 파일명: 컴포넌트 PascalCase, 유틸 camelCase, 테스트는 `__tests__/`
- env는 `.env.local`(커밋 금지). 새 env는 `.env.example`에 공개/서버·필수/선택과 함께
- 화면 문구는 초등학생용 쉬운 한국어. 공개 정보는 닉네임 + 아바타만, 분석·Sentry에 개인정보·학생 코드 금지 (§2.6)

### Supabase·API

- 클라이언트 `src/lib/supabase/`: `server.ts`, `admin.ts`(service_role, 서버 전용). 클라이언트 컴포넌트는 `client.ts` 정적 import 대신 `loadBrowserClient()`(B33)
- 인증 페이지는 `(protected)` + `src/middleware.ts`(새 경로는 `PROTECTED_PATHS`에도, B120). API는 `auth.getUser()`로 확인한 id만
- 응답에 DB 오류 메시지 금지: `reportServerError`(`src/lib/api/serverError.ts`)로 기록, 응답은 일반 문구
- 관리자 판별은 `isAdminUser`(`src/lib/admin.ts`, `app_metadata.role`, B37). 이메일·`user_metadata` 비교 금지
- **정답·힌트·`solution_code`는 `quest_answer_keys`(service_role 전용)에만**, 읽기는 `src/lib/quest/answerKeys.ts`(서버 전용). 클라이언트로 내려보내지 않음
- **보상·채점·힌트 기록은 service_role RPC만**(`complete_quest`·`use_golden_key`·`reset_progress`는 `rewardRpc.ts`, `record_hint`). 완료 API는 서버에서 재채점. 클라이언트 쓰기 경로·클라이언트용 채점 RPC 금지 (§2.3)
- **이용권 판단은 SQL `is_stage_unlocked`·`has_full_access`만**(무료 범위는 `stages.free_quests`, §12-Q109). TS `getStageStatuses`의 `pass_required`는 화면 표시용 사본, API·보상에서 따로 판단 금지. 아이 화면에는 결제·가격 없음 (§2.6, §12-Q91)
- **운영 DB는 읽기 전용**(Supabase MCP). 적용은 사용자가 Phase 끝에 런북(`docs/release/`)대로. `supabase db push`·`link` 금지

### 마이그레이션 (세부: `supabase/README.md`)

- `supabase/migrations/000NN_<설명>.sql` 다음 번호, 멱등하게. 적용한 파일은 고치지 않고 새 파일. 되돌리기는 `supabase/rollback/`
- 머리 주석에 **릴리즈 단계 ①(추가형)/③(권한 회수형)** — 한 파일에 섞지 않음. 앱은 ①만 적용된 DB와 ①+③ DB 모두에서 동작. 새 객체의 REVOKE는 ①에
- 모든 테이블·뷰·함수에 GRANT/REVOKE 명시(운영은 anon에 자동 노출, 로컬은 자동 부여 없음). SELECT 컬럼 권한은 회수하지 않음. 뷰는 `security_invoker = true`
- `SECURITY DEFINER`는 `SET search_path = ''` + `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated`(인자 타입까지)
- RLS 정책은 `(select auth.uid())` + `TO authenticated`. 사용자 테이블은 `REFERENCES public.users(id) ON DELETE CASCADE` (B28)
- 운영 SQL Editor 붙여넣기는 CRLF가 됨(B39): 값·검사용 문자열 리터럴에 실제 줄바꿈 금지(`E'…\n…'` 또는 CR·LF 모두 제거). 새 마이그레이션은 `scripts/release/build-release-sql.mjs`의 `RELEASES`와 런북 표에 추가, 확인은 `RLS_CRLF=1 npm run test:rls:ci`
- 스키마 변경 후 `db:reset` → `db:types` → tsc. 권한 변경은 `test:rls` 후 `supabase/tests/expectations.mjs` 기대값·스냅샷을 같은 커밋에서 갱신

### 콘텐츠·퀘스트 엔진

- 퀘스트 원본은 `content/`(`content/README.md`). 퀘스트 화면은 `useQuestSession`(진행·저장·힌트·실행·채점·완료·축하) + `src/components/quest/questRenderers.ts` 유형별 렌더러. 렌더러에 세션 로직 복제 금지
- Worker 프로토콜 `run / stdout / stderr / input-request / answer / stop / done`, 실행 로직은 `pyodide-core.mjs`에만. 보안 경계는 JS 쪽 (§2.9)
- 튜터 프로바이더는 `factory.ts`로만 추가. 축하는 `src/lib/celebration/` 시퀀서, 컨페티는 `src/lib/confetti.ts`의 `fireConfetti()`만
- 날짜·스트릭은 KST `src/lib/time/kst.ts`(SQL `public.kst_date()`). 실행 환경 TZ에 기대지 않음

### 화면·디자인 (세부는 `docs/design/` 해당 파일의 해당 절만)

- 색·글꼴·반경·그림자·모션은 토큰만: `src/lib/design/tokens.ts`(모션 `src/lib/motion/tokens.ts`) → `globals.css`. 하드코딩 금지(`tokens:check`, 예외는 `tokens.md` §6)
- 버튼·카드·모달·시트·토스트·탭·HUD는 `src/components/ui/` 공통 컴포넌트로. 새 컴포넌트·상태는 `/dev/design` 카탈로그(`src/app/dev/design/_catalog/`)에도 진열
- 쓰지 않는 패턴: 측면 색 띠·제목을 되풀이하는 머리말 라벨·반짝이 아이콘(4각 별은 보상 순간만)·카드 속 카드, 금색은 보상에만 (전체 목록은 `components.md` §0)
- 반복 연출은 CSS transform·opacity만(Framer `repeat: Infinity`·SMIL 금지). 연출 단계는 JS `useMotionTier().budget`, CSS `<html data-motion data-reduced>`(`@media prefers-reduced-motion` 대신). e2e `design-catalog.spec.ts`·`motion-tiers.spec.ts`가 검사 (§2.10)
- 캐릭터 연출은 리그(`MascotRig`·포즈 표). 효과음은 `useSfx`, 소리만으로 정보를 주지 않음
- 랜딩 예산(JS 250KB·렌더 차단 CSS 15KB gzip, postbuild 실패): `globals.css`는 랜딩 소스만 `@source`로 훑고 앱 화면 틀은 `@/app/app.css`도 import. 컴포넌트 전용 CSS는 그 컴포넌트가 import, 랜딩 첫 화면 밖 섹션 CSS는 `deferredStyles.ts`로. 랜딩 문구를 바꾸면 `fonts:build -- --landing`
- 받은 에셋(폰트·사운드·이미지·Lottie)은 출처·라이선스·원본 해시를 `docs/assets-license.md`에 같은 커밋에서(`assets:check`). 래스터는 정지 그림만
- 테스트 전용 페이지는 `/dev/*` + `isTestPagesEnabled()`(`src/lib/env/testPages.ts`, 동적 렌더). 운영 env에 `PYROAD_TEST_PAGES` 금지
- CSP(`src/lib/security/csp.ts`): `'unsafe-eval'` 금지. 새 페이지가 정적으로 굳으면 postbuild 실패 → 동적 렌더로, 공개 페이지만 `STATIC_PAGE_PATHS`에. 외부 출처 추가 시 CSP·테스트도 수정

## 브랜치 & 커밋 (배경: 계획서 §2.7·§10을 grep)

### 브랜치

- v1.0 이후(§12-Q84) 모두 `main`에서 분기: 기능 `feat/<주제>`, 긴급 수정 `hotfix/<주제>`, 문서만 `docs/<주제>`. Phase 단위 작업은 `feat/phaseN`(최신 `main`에서, 병행 Phase끼리 base로 삼지 않음 — 한쪽이 병합되면 다른 쪽에서 즉시 `git merge main`)
- hotfix 병합 후 `main`을 진행 중인 브랜치에 반영. 운영 앱·DB를 바꾸는 핫픽스 병합 시 `v1.0.N` 주석 태그(같은 날 여러 개면 하나, 문서만이면 없음)와 README 배지를 함께
- 공유 브랜치에 `--force` 금지. rebase는 푸시 전 커밋에만, 푸시 후엔 `git merge main`. 불가피하면 본인 브랜치에서만 `--force-with-lease`

### 커밋

- 형식 `<이모지> <타입>: <한글 요약> (<작업 ID>)` — 예: `✨ feat: 닉네임 설정 화면 추가 (P3-05)`. 이모지 맵은 `.claude/commands/git/commit.md`
- **작업 항목 1개 = 커밋 1개**, 항목마다 즉시 `git push`
- 같은 커밋에서 계획서의 해당 체크박스·상단 상태표·§13 진행 기록 한 줄을 갱신 — **위 "문서 읽기 규칙"대로 grep + 부분 Read로만**
- 계획서 충돌 시 양쪽 변경을 모두 살리고, 상태표 수치는 체크박스를 다시 세어 재계산(두 파일 합계: `grep -c '\- \[x\] \*\*P14-' docs/4.upgrade-plan*.md`)

### PR & 릴리즈

- Phase 종료 시 `feat/phaseN` → `main` PR 1개, 제목 `🎉 feat: Phase N <Phase명> 완료`. 본문은 `.github/pull_request_template.md`(완료 ID 목록, DB·env 변경, UI 변경 시 360/768/1280 스크린샷)
- **병합은 Merge commit** (squash 금지)
- 마일스톤 태그는 병합 후 `main`에서 `git tag -a vX.Y -m "..." && git push origin vX.Y` (v1.0만 `v1.0.0`)
- `main` 필수 체크: `lint-typecheck`·`unit`·`content`·`pyodide`·`rls`·`build`·`e2e-smoke`(`docs/ci.md`). PR 전 로컬에서 lint·prettier·tsc·vitest(+ 해당되면 `test:content`·`test:rls:ci`·`test:e2e`)

### 스파이크

- 코드 `spikes/p0-XX-<주제>/`, 보고서 `docs/spikes/P0-XX-<주제>.md`. 앱 빌드·lint·테스트에서 제외 (`spikes/README.md`)
