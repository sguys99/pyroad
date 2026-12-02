# 공통 컴포넌트 (P2-11)

> - 시각 기준: 사용자가 승인한 최종 시안(§12-Q31) `design/prototypes/src/final/ui.tsx`·`reward.tsx`·`base.css`·`refine.css` (2차 수정: 테두리 없는 면 + 버튼 아랫면 3px, 그림자 한 종류, 반경 10/14/20, 중립 + 초록 + 금색)
> - 코드: `src/components/ui/` — `button.tsx`(Button·IconButton) · `card.tsx` · `alert-dialog.tsx`(확인 모달) · `sheet.tsx`(Sheet·Modal) · `toast.tsx` · `tabs.tsx` · `progress-bar.tsx` · `hud.tsx` · `speech-bubble.tsx` · `reward-icon.tsx` · `tooltip.tsx` · `use-count-up.ts`. 스타일은 `game-ui.css`(버튼·아이콘 버튼·말풍선, `globals.css`가 `@layer components`로 불러옴, 넘긴 Tailwind 클래스가 이김)와 컴포넌트가 직접 import하는 조각 `card.css`·`tooltip.css`·`overlay.css`(덮개·모달·시트)·`toast.css`·`tabs.css`·`progress-bar.css`·`hud.css`(P4-12: 랜딩 렌더 차단 CSS 예산)
> - 값은 모두 토큰([tokens.md](tokens.md))만 쓴다(`npm run tokens:check`, CSS 계약 테스트 `src/components/ui/__tests__/game-ui-css.test.ts`). 모션은 [motion-guidelines.md](motion-guidelines.md)의 단계(full / lite / minimal)와 동작 줄이기(별개 축)를 따른다: CSS는 `<html data-motion data-reduced>`, JS는 `useMotionTier().budget`
> - P2-12 카탈로그(`/dev/design`, [catalog.md](catalog.md))는 각 절 끝의 **대표 상태** 목록을 그대로 진열한다. 단계별 대체는 그 페이지 위 막대에서 바꿔 보고 e2e(`design-catalog.spec.ts`)가 검사한다

## 0. 공통 규칙

| 항목 | 규칙 |
|---|---|
| 터치 | 누르는 것은 모두 48px 이상: 버튼 sm 45 + 아랫면 3, 아이콘 버튼 48(sm은 원 40 + 누르는 자리 48), 탭 칸 48 |
| 포커스 | `:focus-visible`에 2px `--ring`(짙은 중립, 배경 12.96 · 카드 14.24:1) + 2px 간격. 버튼은 면(face)에 링 |
| 흰 면 위 | 카드·시트·모달이 `data-surface="raised"`를 붙인다 → 안의 흰 버튼(secondary·danger)·진행바 홈은 보조 면(`surface-2`)으로 바뀌어 묻히지 않음(시안 refine.css) |
| 글자 | 버튼·제목·HUD 숫자 = Jua(`font-display`), 이름표·본문·글자 버튼 = pyRoad Sans. 14px 미만 없음 |
| 소리 | 소리는 유일한 정보가 아니다: 버튼 탭 소리와 함께 눌림 모양, 토스트 글자 등 |
| 랜딩 | 랜딩이 import하는 컴포넌트(Button·Modal)는 `@/lib/design/tokens`·사운드 매니페스트를 import하지 않는다 → 랜딩 글자 서브셋(`npm run fonts:check`)이 늘지 않음. 효과음 훅은 가벼운 `@/components/providers/soundContext` |

### 쓰지 않는 패턴 (P13)

Phase 13 감사([P13-audit.md](P13-audit.md) S1~S12)에서 걸러 낸 습관이다. 새 화면·컴포넌트에도 다시 만들지 않는다. 예외는 오른쪽 링크의 표에 이유와 함께 올린 것만.

| 쓰지 않는 것 | 대신 | 예외 |
|---|---|---|
| **측면 색 띠** — 둥근 카드·줄의 한쪽 세로 띠(`::before` 띠, `inset ±Npx 0 0`, 2px 이상 색 `border-left/right`) (P13-05~07) | 그림을 카드 끝까지(책 카드), 면 색·번호 원 채움(시트 "지금 차례" 줄), 아이콘·글자. `tokens:check` `stripe`가 막음 | [tokens.md §6](tokens.md) `tokens-allow` (들여쓰기 안내선 1곳) |
| **머리말 라벨(eyebrow)** — 제목이 이미 한 말을 제목 위 작은 색 글씨로 되풀이 (P13-08) | 제목 하나. 제목에 없는 정보는 본문 첫 문장으로 | 위치 표기만 `text-kicker`: 퀘스트 경로·책 카드 "그림책 N권"·결과 상태 |
| **반짝이 아이콘** — Lucide `Sparkles`·`Sparkle`, 꾸밈용 4각 별 (P13-09) | 뜻에 맞는 아이콘(퀴즈 `MessageCircleQuestion`, 움직임 `Wind`, 전시 `Frame` …) 또는 글자만 | 보상 순간(축하·업적 획득·열 수 있는 상자)의 `Glint`(`reward-icon.tsx`)·축하 카드 |
| **카드 속 카드** — 카드·시트·모달 안에 또 테두리·그림자·배경 상자 (P13-10) | 면 한 겹 + 여백·1px `--line`·글자 위계. 강조는 옅은 면 하나 | [면 한 겹의 예외](#면-한-겹의-예외-p13-10) |
| **알약 칩 과다** — 한 줄에 같은 무게의 알약 여러 개 (P13-11) | 알약은 상태 하나(글자 포함). 유형·보상 수치·추천은 아이콘 + `text-muted` 글자, 여러 개면 0.75rem 간격 | HUD 알약, 세그먼트 탭, 실제 버튼, 그림 위 등급 딱지, 축하 카드 개념·보상 칸 |
| **가운뎃점 메타** — 성격이 다른 값을 ` · `로 이음 (P13-12) | 각자 `span` + 간격(낭독용 띄어쓰기 + `ml-2`)이나 줄 나눔. 한 줄 글자(`aria-label`·`title`·공유 카드)는 쉼표·괄호·문장 | 위치 경로("1권 · 조건의 갈림길 · 퀘스트 3-2"), 붙여 쓴 낱말 나열("이름·연락처") |
| **장식 화살표·점** — 글 링크 뒤 `→`·`›`, 글자 앞 꾸밈 점·색 불릿 (P13-12) | 글 링크는 밑줄 + 색, 목록은 기본 불릿 | 화살표: 주 버튼·통째로 링크인 카드·줄, 펼침 꺾쇠, 길 안내 "설정 → 계정". 점: 상태를 뜻하는 알림·결과 탭·범례 점(낭독 문구와 함께) |
| **배경 + 테두리 이중 강조** — 옅은 틴트 면에 같은 색조 테(1.5~2px, `inset 0 0 0 Npx`) (P13-13) | 면 하나(받을 수 있는 칸·고른 것) 또는 테 하나(도장·도장 자리·"여기를 눌러요" 고리) | [테두리와 면을 함께 두는 예외](#테두리와-면을-함께-두는-예외-p13-13) |
| **뜻 없는 점선** — "비어 있음·잠김·보조"의 기본값 `dashed`·`dotted` (P13-14) | 옅은 면 `--surface-2` 또는 1px 실선 `--line`, 상태는 아이콘·글자·흐림 | [점선을 남기는 곳](#점선을-남기는-곳-p13-14) |
| **유리 효과·형광펜·장식 그라데이션** — 반투명 + `backdrop-filter`, 제목 형광펜 띠, 그림이 아닌 그라데이션 (P13-15) | 불투명 면 + 1px 선, 강조 글자는 `--primary-text` 한 색, 단색 면 | 그림 속 그라데이션(하늘·원통 음영·접힌 자국·지도 길), 에디터 찾기 강조(형광펜 관례) |
| **튀는 easing을 일반 컨트롤에** — 카드 호버·모달·시트·토스트·목록 등장에 스프링·back-out (P13-16) | `--easing-out` + 표준 길이(`--dur-*`) | 캐릭터·보상·도장·버튼 눌림 복귀 — [motion-guidelines.md](motion-guidelines.md) §4.1 |
| **금색을 보상 밖에** — "지금 여기"·선택·패널·테두리·틀림에 금색 (P13-03) | 지금 여기·선택 = 초록, 패널 = 중립, 틀림·주의 = `--caution*` | 보상 계열(스트릭 불꽃·황금 열쇠·"전설"·메달·왕관) — [tokens.md §1](tokens.md) |

색만으로 상태를 전하지 않는다: 알약·점·면을 바꾸면 글자·아이콘·낭독 문구가 함께 간다.

### 모션 단계별 동작 (한눈에)

| 컴포넌트 | full | lite | minimal | 동작 줄이기 |
|---|---|---|---|---|
| 버튼 눌림 | 3px 내려감 → 손 떼면 jellyB(602ms) + 찌그러짐 출렁임(WAAPI, 시안 `pressRelease`) | 3px → face 스프링(418ms) | 3px 즉시 오르내림 | 움직임 0, 면 색만 진해짐(`--press`) |
| 버튼 올려놓기(마우스) | 1px 뜸 | 1px | 1px(즉시) | 없음 |
| 누를 수 있는 카드 | 2px 뜸 · 1px 내려앉음, body 스프링 | face 스프링 | 즉시 | 움직임 0, 누르면 보조 면 색 |
| 모달·시트(넓은 화면) | 아래 24px · -1.5° · 96%에서 떠오름(body 스프링), 덮개 220ms 페이드 | 12px 미끄러짐 220ms | 페이드 150ms | 즉시(덮개도) |
| 바텀시트(모바일) | 아래에서 body 스프링으로 올라옴(넘침은 아래 치마 면이 가림, P4-09), 닫힘 220ms | 220ms | 페이드 | 즉시 |
| 툴팁 | 95% → 100% + 페이드 140ms | 같음 | 페이드만 | 즉시 |
| 토스트 | 18px 아래 · -2°에서 body 스프링 | 12px 220ms | 페이드 150ms | 즉시 |
| 탭 엄지 | face 스프링 | 220ms out | 즉시 | 즉시 |
| 진행바 채움 | scaleX 700ms out + 오르면 빛 띠 한 번 | 490ms + 빛 띠 | 150ms, 빛 띠 없음 | 즉시, 빛 띠 없음 |
| HUD 숫자 | 카운트업 700ms + 칩 팝(prop 스프링) | 490ms + 팝 | 즉시 교체 + 금색 틴트 면 700ms | 즉시 교체 + 금색 틴트 면 |
| 말풍선 | 타자 효과 34ms/글자 + 깜빡이는 커서 | 같음 | 처음부터 전체 문장 | 전체 문장, 커서 멈춤 |

반복 연출은 말풍선 커서(바쁨 표시) 하나뿐이고 CSS opacity만, 동작 줄이기에서 멈춘다(로딩 표시 `animate-spin`도 `reduced:animate-none`).

### 면 한 겹의 예외 (P13-10)

카드 안에 면을 둘 수 있는 것은 **기능상 면이 필요한 것**뿐이다. 그 밖의 "묶어 보이려는 상자"는 선과 여백으로 푼다.

| 예외 | 예 | 조건 |
|---|---|---|
| 입력·코드 | 입력창, 코드 블록·에디터, 실행 결과 쪽지(`.qo-slip`)와 나온 글자 줄, 퀴즈 코드·빈칸·줄 맞추기 칸 | 글자를 넣거나 읽는 자리 |
| 선택 컨트롤 | 퀴즈 보기 버튼, 스킨·학년 고르기, 세그먼트 탭, 스위치 | 실제로 누르는 선택지. 고른 표시는 **하나만**(면 또는 테두리) — 설정 라디오 줄·스킨 고르기·상점 종류 탭은 면 하나. 원래 윤곽선이 있는 퀴즈 칸은 아래 P13-13 예외 |
| 상태 강조 줄 | 스테이지 시트 "지금 차례" 줄, 열 수 있는 보물상자, 받을 수 있는 미션 | 목록 중 **한 상태만**, 옅은 면 하나(테두리 없음) |
| 안내·주의 한 줄 | 나이 확인 결과, 보호자 동의 전 안내, "바뀐 점" 공지 줄 | 옅은 면 하나(테두리 없음), 문장 하나 |
| 그림·도화지 | 표지·랜드마크 그림, 그림판·작품 미리보기(회색 받침 + 흰 도화지), 설정 "움직임" 미리 보기 장면, 튜토리얼 속 화면 모형 | 내용이 그림인 것 |
| 아이콘 원·알약·메달 | 번호 원, 아이콘 원, 상태 알약, 진행 막대 홈 | 카드가 아닌 작은 표식 |
| 보상 순간의 종이 한 장 | 퀘스트 통과 보상 띠 `.qx`(공책 면 위 흰 띠 + 그림자 한 종류, 테두리 없음) | "통과!" 도장이 모서리에 걸쳐 찍히는 자리라 따로 놓인 종이여야 함. 통과 순간 한 번만 (P13-13 판정) |

푼 곳(P13-10): 스테이지 시트 진행 요약·보물상자 줄, 잠긴 책의 실력 확인 안내, 업적 도감 "받을 코인" 줄, 약관 동의 줄, 설정 라디오·소리·계정 연결 줄, 갤러리 빈 상태 아이콘, 결과 "견줘 보기", 작품 저장 줄, 오늘의 미션 줄, 실력 확인 규칙 목록.

### 테두리와 면을 함께 두는 예외 (P13-13)

"강조는 하나"에서 벗어나도 되는 것은 **테두리가 꾸밈이 아니라 그 물건의 윤곽인 것**뿐이다.

| 예외 | 예 | 이유 |
|---|---|---|
| 그림 위 도장 | 지도 통과 도장 `.wn-stamp`, "열렸어요!" `.wu-banner`, 랜딩 "첫 주문!" `.ld-trial-stamp`, 퀘스트 "통과!" `.qx-stamp` | 도장은 원래 테가 있는 물건. 면은 틴트가 아니라 반투명 흰색 — 그림·글자 위에 찍혀 글자가 읽히게 하는 받침 |
| 퀴즈 칸의 상태 | 보기 `.qz-opt`, 빈칸 `.qz-fb-slot`, 버그 찾기 줄 `.qz-bh-line`, 줄 맞추기 `.qz-ps-box`의 고름·정답·틀림 | 테는 모든 상태에 있는 컨트롤 윤곽선(흰 공책 면 위 흰 칸)이고 상태가 그 색을 바꿀 뿐. 면까지 바꿔야 채점 결과가 색약·작은 화면에서도 읽힘(표시 아이콘·글자와 함께, 색만으로 구분하지 않음) |
| 진행 점·칸 | 오늘의 퀴즈·실력 확인 점(`.dq-dot`·`.sk-dot`), 퀘스트 단계 막대의 지금 칸 `.qp-seg` | 8~24px 표식. 테가 없으면 "지금"·"답함"이 옅은 색 차이 하나로만 남음 |
| 메달 | 업적 메달 `.ach-medal`·`.cel-medal`, 티어 범례 점 `.ab-tier-dot` | 메달 그림의 테(일러스트 윤곽선) |
| 입력창·포커스 | 입력창 상태 테(`ok`·`warn`), 포커스 고리 | 입력 윤곽선·접근성 |

테두리만 남긴 도장(면 없음): 출석 도장 `.at-stamp`, 등록증 도장 `.ob-stamp`·범례 `.ob-legend-stamp`, 칭호 도장 `.pf-title`·`.cel-titlecard`(5레벨 큰 칭호는 굵은 두 겹 테).

### 점선을 남기는 곳 (P13-14)

`grep -rnE "dashed|dotted" src --include='*.css' --include='*.tsx'` 전수 판정. 아래에 없는 점선은 쓰지 않는다.

| 남기는 점선 | 예 | 이유 |
|---|---|---|
| 도장 찍을 자리 | 출석 달력 "오늘 찍을 칸" `.at-cell[data-state='next']`, 등록증 빈 도장 자리 `.ob-stamp` | 도장 종이의 관례 — 점선 원·칸은 "여기에 찍어요". 찍으면 실선 도장으로 바뀜 |
| 놓을 자리(드롭 영역) | 빈칸 채우기 빈칸 `.qz-fb-slot[data-mark='empty']`, 줄 맞추기 빈 답안 칸 `.qz-ps-empty` | 채우면 실선 칸이 되는 자리. "여기에 놓아요" |
| 코드 들여쓰기 안내선 | 줄 맞추기 `.qz-ps-guide`(`border-left` 점선) | 에디터 들여쓰기 안내선의 관례(측면 띠 아님, P13-07 예외) |
| 누를 수 있는 글자 | 숫자 손잡이 `.cm-num-on .pr-tok-number`(`underline dotted`) | 테두리가 아닌 글자 밑줄. 코드 글자색을 바꾸지 않고 "눌러 볼 수 있어요"를 알리는 관례 |
| 그림 안의 점선 | 지도 길·연필 스케치·등심선(`MapArt`·`worldMap.css`의 `stroke-dasharray`), 지금 도전 중 랜드마크 고리 `.wn-ring`(지도 위 표시, 도는 움직임이 점선이라 보임), 랜딩 표지·히어로의 길, 커리큘럼의 책 사이·랜드마크 사이 길(`curriculum.css`, P14-05), 보호자 안내의 하루 길·시작 순서(`parents.css`, P14-06, 이용 안내의 참여코드 순서도 같은 길 P14-07), 카탈로그 모션 견본의 톱니 | 일러스트의 선(지도 기호) — UI 상자의 테두리가 아님 |
| 포커스 `outline` | 포커스 고리가 점선인 곳이 생기면 | 접근성 표시(지금은 모두 실선 `--ring`) |

푼 곳(P13-14): 잠긴 업적 메달(점선 둘레 삭제 — 흐린 회색 면, 잠김은 진행 막대·숫자·"비밀"), HUD "곧 열려요" 알약·버튼(옅은 면 + 흐린 아이콘 + 글자·`aria-label`), 폰 퀴즈 추천 쪽지 `.pq`(1px 실선), 메이커 작업대 `.mk`(모눈 면 하나, 테 삭제), 오늘의 퀴즈 진행 점 "정답 공개"(회색 면 + 눈 아이콘), 보호자 리포트의 아직 오지 않은 요일 칸(1px 실선 빈 칸), 작품 이름표 머리 구분선·구매 확인 "남는 코인" 합계선·실행 결과 쪽지의 입력줄 구분선(실선). 실력 확인 안내·규칙 목록은 P13-10에서.

## 1. 게임 버튼 `Button` · 아이콘 버튼 `IconButton`

**용도**: 화면의 모든 행동 버튼. 시안 `InkButton`: 테두리 없는 면 + 같은 계열의 진한 아랫면 3px(`--lip-h`), 누르면 아랫면만큼 내려간다.

| 변형 | 면 / 글자 / 아랫면 | 대비 | 쓰는 곳 |
|---|---|---|---|
| `primary` (기본) | `primary` / `onPrimary` / `primaryLip` | 글자 5.12, 눌림(동작 줄이기) 7.51, 면 vs 배경 4.66 | 화면당 주요 행동 하나 (코드 돌려보기, 다음 퀘스트로, 저장) |
| `secondary` | `surface`(흰 면 위 `surface2`) / `text` / `surfaceLip` | 14.24 / 12.07, 눌림 10.22 | 보조 행동 (멈추기, 그만두기, 힌트 받기) |
| `reward` | `accent` / `onAccent` / `accentLip` | 7.66, 눌림 4.74 | 보상·특별 행동 (황금키, 보상 받기). 버튼 안 코인은 면과 같은 금색이라 바깥 두 원에 `on-accent` 테(P13-19, `game-ui.css`) |
| `danger` | `surface`(`surface2`) / `error` / `surfaceLip` | 5.68 / 4.82, 눌림(`errorSoft`) 4.88 | 되돌릴 수 없는 행동 (탈퇴, 리셋, 신고). 색을 늘리지 않으려 빨간 면 대신 오류색 글자 |
| `ghost` | 면 없음 / `text`, 1px `lineStrong` 밑줄(offset 4px), 올려놓으면 `primaryText` | 12.96 / 5.18 | 글자 버튼 (더 보기, 건너뛰기) |

크기: `sm` 45px(+3, 반경 10, 16px) · `md` 48px(+3, 반경 14, 18px) · `lg` 54px(+3, 반경 14, 20px). 비활성은 변형과 상관없이 `surface2` 면 + `textMuted`(4.94) 글자, 아랫면에 내려앉은 납작한 모양, 색 있는 아이콘은 55%.

**props** (`Omit<BaseUI Button.Props, 'className'>` +)

| prop | 타입 | 기본 | 설명 |
|---|---|---|---|
| `variant` | `'primary' \| 'secondary' \| 'reward' \| 'danger' \| 'ghost'` | `primary` | |
| `size` | `'sm' \| 'md' \| 'lg'` | `md` | |
| `icon` · `iconRight` | ReactNode | — | 글자 앞·뒤 아이콘 (1.15em으로 맞춤). `aria-hidden`을 붙여 넘긴다 |
| `loading` | boolean | false | 앞 아이콘 자리에 도는 표시 + `aria-busy` + 누를 수 없음. 변형 색은 유지 |
| `sfx` | `SfxId \| false` | primary·reward = `tap`, 나머지 없음 | 다른 소리를 내는 버튼(실행 `run`, 힌트, 축하 CTA)은 `false` |
| `href` | string | — | Next `<Link>`로 그림 (역할은 link 그대로) |
| `pressed` | boolean | false | 눌린 모양 고정 (카탈로그용) |
| `render` · `nativeButton` | Base UI | — | 대화 상자 Trigger·Close가 이 버튼을 그릴 때 |

**접근성**: 네이티브 `<button>`(또는 링크), 글자가 이름. 키보드 Space·Enter에도 눌림 모양(`data-pressed`). 로딩 중 `aria-busy`, 비활성은 `disabled`.

`IconButton`: `label`(필수 `aria-label`) · `size` `md`(48 보조 면 원) / `sm`(투명 40 원 + 48 누르는 자리) · `pressed`(눌린 모양 고정, 카탈로그용). HUD 소리 토글, 시트·토스트 닫기.

```tsx
<Button size="lg" icon={<Play aria-hidden />} loading={running} sfx={false}>코드 돌려보기!</Button>
<Button variant="secondary" icon={<Square aria-hidden />}>멈추기</Button>
<Button variant="reward" size="sm" icon={<RewardIcon kind="key" size={22} />}>황금키</Button>
<Button href={`/quest/${id}`} className="w-full">다음 퀘스트로 →</Button>
<IconButton label="닫기"><X aria-hidden /></IconButton>
```

**대표 상태**: 5변형 × 3크기 × {기본, 올려놓기, 눌림(`pressed`), 로딩, 비활성, 포커스} + 아이콘 앞·뒤·없음 + 흰 면(카드) 위 secondary·danger + 동작 줄이기에서 눌림(면 색). IconButton md·sm × {기본, 눌림, 포커스}.

## 2. 카드 `Card` · `CardButton` · `CardTitle` · `CardDescription`

**용도**: 정보 묶음. 테두리 없이 흰 면 + `shadow-card`. `radius` `m`(14, 기본) · `l`(20, 큰 카드·패널), `padding` `none`·`sm`(12)·`md`(16, 기본)·`lg`(24). `data-surface="raised"`.

`CardButton`: 카드 전체가 버튼(`href`면 링크). 올려놓으면 2px 뜨고 누르면 내려앉음(§0 표), `focus-ring`. 카드 안에 다른 버튼을 넣지 않는다(중첩 상호작용 금지).

`CardTitle` = Jua `text-h3`, `CardDescription` = `text-small` `textMuted`(카드 위 5.83).

```tsx
<Card radius="l" className="space-y-3"><CardTitle>오늘의 퀘스트</CardTitle>…</Card>
<CardButton href="/quest/abc"><CardTitle>첫 번째 인사</CardTitle></CardButton>
```

**대표 상태**: Card m·l × padding 4종, 안에 secondary 버튼·진행바(보조 면으로 바뀜). CardButton {기본, 올려놓기, 눌림, 포커스} × 버튼·링크.

## 3. 확인 모달 `AlertDialog*`

**용도**: 되묻기(지울까요?·탈퇴할까요?·신고할까요?). Base UI AlertDialog: `role="alertdialog"`, 포커스 가두기, Esc, 바깥 스크롤 잠금, 닫으면 연 버튼으로 포커스 복귀. 덮개 `bg-scrim`(덮개 위 흰 글자 최악 4.59), 상자 흰 면 + `shadow-pop` + 반경 20, 패딩 24.

부품: `AlertDialog`(Root) · `Trigger`(`render={<Button …/>}`로 게임 버튼) · `Content`(`size` `default` 28rem / `sm` 22rem, sm은 버튼 두 칸 격자) · `Header` · `Media`(48 원) · `Title`(Jua h3) · `Description`(`text-small` muted) · `Footer`(모바일 세로 역순, sm 이상 가로 오른쪽) · `Action`(게임 버튼, 기본 primary) · `Cancel`(기본 secondary).

```tsx
<AlertDialog>
  <AlertDialogTrigger render={<Button variant="danger" size="sm" />}>탈퇴하기</AlertDialogTrigger>
  <AlertDialogContent>
    <AlertDialogHeader><AlertDialogTitle>정말 탈퇴하시겠어요?</AlertDialogTitle><AlertDialogDescription>…</AlertDialogDescription></AlertDialogHeader>
    <AlertDialogFooter><AlertDialogCancel>취소</AlertDialogCancel><AlertDialogAction variant="danger">탈퇴하기</AlertDialogAction></AlertDialogFooter>
  </AlertDialogContent>
</AlertDialog>
```

**대표 상태**: default·sm × {제목+설명, Media 있음} × 버튼 {primary 확인, danger 확인, 로딩} + 360폭(세로 버튼) · 동작 줄이기(즉시).

## 4. 바텀시트 `Sheet` · 모달 `Modal`

**용도**: 화면 위에 뜨는 긴 내용(설정 묶음, 안내, 고르기). 시안 `Sheet`: **모바일은 아래에서 올라오는 시트**(위 모서리 20, 손잡이 표시, safe-area 여백), **768px 이상은 가운데 대화 상자**(35rem, `wide` 45rem). `Modal`은 늘 가운데(28rem). Base UI Dialog(`role="dialog"` `aria-modal`, 포커스 가두기·Esc·덮개 누르기·포커스 복귀).

| prop | 설명 |
|---|---|
| `open` · `defaultOpen` · `onOpenChange` · `trigger` | 제어·비제어 둘 다 |
| `title` (필수) · `hideTitle` · `description` | 대화 상자 이름·설명 (`aria-labelledby`·`describedby`) |
| `media` · `align` | 제목 위 그림, 머리글 가운데 정렬 (인앱 브라우저 안내) |
| `footer` | 버튼 줄 (모바일 세로 역순) |
| `closeLabel` · `showClose` | 오른쪽 위 48px 닫기 버튼 (기본 "닫기") |
| `initialFocus` | 처음 포커스 (기본 첫 포커스 가능한 요소) |
| `finalFocus` | 닫은 뒤 포커스 (기본: 열기 전 포커스 요소). 주소로 열린 겹창처럼 연 버튼이 없을 때 준다 (P5-06 스테이지 시트 → 노드) |
| `closeOnBack` | 기기·브라우저 뒤로 가기로 닫기 (P4-09, `use-back-to-close.ts`): 열면 같은 주소로 기록 항목 하나(지금 `history.state` 복사), 뒤로 가기면 닫히고 화면은 그대로, 다른 방법으로 닫으면 그 항목을 거둠. 랜딩 로그인 시트가 켬 |
| `wide` (Sheet) | 넓은 화면 45rem |

시트 안에서 닫는 버튼: `<SheetClose render={<Button variant="secondary" />}>그만두기</SheetClose>`. 끌어서 닫기는 넣지 않았다(선택 항목, 닫기 버튼·Esc·덮개로 충분, 필요하면 Base UI Drawer 검토).

주의 (P4-09): **처음부터 `open`인 채로 마운트하면 Base UI가 등장 전환을 건너뛴다.** 늦게 불러와 여는 시트는 닫힌 채 한 번 그린 다음 프레임에 연다(`useLazyLoginSheet`). 제목 글자색은 상자에서 물려받는다: `cn`(tailwind-merge)이 `text-h2`·`text-foreground` 같은 크기 토큰과 색을 한 무리로 보고 앞의 것을 지운다(제목이 17px로 나오던 원인).

**대표 상태**: Sheet 360(아래 시트·손잡이) · 1280(가운데) · wide · 긴 내용 스크롤, Modal 기본·media+가운데. 열리는 중(full·lite·minimal)·동작 줄이기.

## 5. 토스트 `ToastRegion` · `Toast` · `useToastQueue` · `ToastViewport`

**용도**: 짧은 알림(저장했어요, 잠긴 스테이지). 시안의 담백한 쪽지: 흰 면(또는 의미색 틴트) + `shadow-pop` + 반경 14, 화면 아래 가운데(최대 26.25rem, safe-area 위). 글자 `text-small` 15px.

| tone | 면 | 글자 대비 |
|---|---|---|
| `info` | `surface` | 14.24 |
| `good` | `successSoft` | 12.21 |
| `warn` | `warningSoft` | 12.69 |
| `error` | `errorSoft` | 12.22 |

- **`ToastRegion`은 늘 떠 있는 `role="status"` `aria-live="polite"` 영역**: 화면에 먼저 두고 그 안에 `Toast`를 넣어야 낭독기가 새 알림을 읽는다.
- `Toast` props: `tone` · `icon`(36 원) · `duration`(ms, 기본 4000, 0이면 저절로 안 닫힘; 끝나기 140ms 전 흐려짐) · `onClose`(있으면 닫기 버튼, 바로 닫힘) · `closeLabel`.
- 여러 개: `const { toasts, show, dismiss } = useToastQueue(3)` + `<ToastViewport toasts={toasts} onDismiss={dismiss} />`.
- 버튼 하나 (P4-11): `action={<Button size="sm">추가하기</Button>}` — 글 뒤, 닫기 앞. 행동을 고를 때까지 남아야 하므로 `duration={0}`과 함께 쓴다(월드맵 "홈 화면에 추가" 쪽지).

**대표 상태**: 4 tone × {아이콘 있음/없음} × {닫기 버튼 있음/없음}, 두 줄 문구, 쌓인 3개, 360폭.

## 6. 세그먼트 탭 `SegmentedTabs`

**용도**: 같은 화면 안의 보기 바꾸기(퀘스트 모바일 이야기/코드/결과). 시안 `.f-seg`: 보조 면 알약 안에서 주색 엄지가 미끄러짐. 고른 칸 글자 `onPrimary` on `primary` 5.12, 나머지 `text` on `surface2` 12.07.

props: `items`(`{ value, label, icon?, panelId? }[]`) · `value` · `onValueChange` · `aria-label`(필수) · `idBase`(탭 id `<idBase>-<value>`, 패널 `aria-labelledby`용).

**접근성**: `role="tablist"`·`tab`·`aria-selected`, roving tabindex(고른 탭만 Tab 순서), ←/→(끝에서 돌아감)·Home·End로 옮기며 바로 고름(자동 활성화), `panelId`가 있으면 `aria-controls`. 칸 너비는 같다(엄지가 transform 하나로 움직이게).

**대표 상태**: 2·3·4칸 × 각 칸 선택, 포커스 링, 아이콘 있는 칸, 360 꽉 찬 폭.

## 7. 진행바 `ProgressBar`

**용도**: XP·스테이지·퀘스트 진행. 시안 `InkProgress`: 보조 면 홈 + 주색(또는 금색) 채움, 원형 끝. **채움은 `transform: scaleX()`만** 움직인다.

| prop | 기본 | 설명 |
|---|---|---|
| `value` · `max` | — · 100 | 넘치면 자름 |
| `label` 또는 `aria-labelledby` | — | 이름 (필수) |
| `valueText` | 백분율 | 낭독기가 읽을 값 ("120 / 200 XP") |
| `tone` | `primary` | `reward` = 금색 |
| `size` | `md` 10px | `sm` 6px · `lg` 14px |
| `animateOnMount` | false | 화면에 들어올 때 0에서 채워 올라감 (월드맵·프로필 XP) |

값이 오르면 `data-rising`(a/b 번갈아)으로 빛 띠가 한 번 지나간다(full·lite). 채움 색은 장식(UI 3:1 대상 아님) — 값은 `aria-valuenow`·옆 글자로 함께 보여 준다.

**대표 상태**: 0 · 40 · 100% × primary·reward × sm·md·lg, 오르는 순간(빛 띠), 흰 카드 위.

## 8. 재화 HUD `CurrencyHud` · `LevelSeal` · `HudCounter` · `useCountUp`

**용도**: 레벨·경험치·보물 한 줄. 시안 `Hud`: 레벨 도장(48 주색 원, "Lv" 14px + Jua 숫자) · XP 바(96px, "경험치" 캡션) · 코인·별·(퀘스트에서만) 황금키 칩(보조 면 알약 + 보상 아이콘 26 + Jua 20px 숫자) · 끝 자리(소리 토글).

- 숫자는 `hud-num`(고정 폭 숫자 + 최소 폭 3.2ch, 오른쪽 정렬) → 카운트업 중 칩 폭이 흔들리지 않음
- 값이 오르면 `useCountUp`(ease-out 3차, `DURATION.progress`, lite 70%, minimal·동작 줄이기 즉시) + 칩 팝(`scale(1.25) rotate(-4deg)` → 제자리, prop 스프링). minimal·동작 줄이기는 칩을 `accentSoft`로 700ms(색만, 글자 12.69)
- 640px 미만: 칸 사이를 좁히고 숫자 18px, "경험치"는 낭독기에만, 1만 이상은 `formatCompact`("1.2만", "1.5억")
- 낭독기: 그룹 "내 레벨과 보물", 도장 "레벨 3", 칩 "코인 1,234개"(보이는 숫자는 `aria-hidden`이라 카운트업 중간값을 읽지 않음), XP 바 "다음 레벨까지 경험치"

```tsx
<CurrencyHud level={3} xp={{ value: 40, max: 100 }} coins={1280} stars={14} keys={2} end={<SoundToggle />} />
```

지금 앱에는 코인·별 재화가 없어 `CurrencyHud` 전체는 아직 화면에 없다(Phase 8~9에서 값 연결). 퀘스트 상태바가 `LevelSeal`(sm 40px)·`useCountUp`을, 월드맵·책장 HUD(§13-5 `WorldHud`)가 `LevelSeal`·`ProgressBar`·소리 토글을 쓴다.

**대표 상태**: 전체(코인·별·키·소리) 1280·360, 키 없음(월드맵), 큰 수(12,345 → 1.2만), 값 오름 순간(팝·카운트업)·동작 줄이기(금색 틴트), LevelSeal md·sm·두 자리.

## 9. 말풍선 `SpeechBubble`

**용도**: 마스코트·튜터 대사. 시안 `Bubble`: 흰 면 + 그림자 한 종류 + 반경 14 + 꼬리, 위에 화자 이름표(14px 700, `primaryText` 5.69).

| prop | 설명 |
|---|---|
| `speaker` · `speakerIcon` · `badge` | 이름표, 앞 아이콘, 뒤 배지("저장된 답변") |
| `tone` | `tutor`(흰 면) · `good`(`successSoft`) · `bug`(`errorSoft`, 이름표 `error` 4.88) · `quiet`(`surface2`, 그림자 없음) |
| `tail` | `left`(왼쪽 캐릭터) · `top` · `none` |
| `text` + `typing` · `onTypingDone` | 문자열 대사의 타자 효과 (34ms/글자) |
| `children` | 마크다운 등 아무 내용 (`text`가 없을 때) |

타자 효과는 **전체 문장을 처음부터 배치하고 아직 안 나온 글자만 `visibility: hidden`** → 상자 크기가 흔들리지 않는다. 보이는 글자는 `aria-hidden`이고 `sr-only`에 전체 문장이 있어 낭독기는 한 번에 읽는다. minimal·동작 줄이기는 처음부터 전체 문장. 스트리밍 대사(AI 튜터)는 `children` + `.g-caret` 커서.

**대표 상태**: 4 tone × 꼬리 3종, 타자 중(커서)·끝, 긴 대사 두 줄 이상, 배지 있는 이름표, 360폭.

### 9-1. 대사창 `DialogueBox` (P6-01)

게임 대사창: 왼쪽 캐릭터 칸(6rem, 좁은 쪽 4.5rem, 리그는 칸 폭에 맞춰 줄어듦) + 말풍선(`SpeechBubble` 꼬리 left) + 타자 효과. 퀘스트 이야기 쪽의 파이뱀 대사가 처음 쓰는 곳.

| prop | 설명 |
|---|---|
| `text` | 대사. 바뀌면 처음부터 다시 타자 |
| `speaker` · `tone` | 이름표, 말풍선 tone |
| `character(speaking)` | 캐릭터를 그리는 함수. 글자가 나오는 동안 `speaking=true` → 리그 `talking`에 넘김 |

- 넘기기: 대사창을 누르거나(탭·클릭) 포커스한 채 Enter·Space → 남은 글자를 한 번에(`useTyping().skip`). 타자 중에만 `tabindex=0`·`data-typing`
- minimal·동작 줄이기는 처음부터 전체 문장. 낭독기는 글자 조각을 숨기고 `aria-live="polite"` 전체 문장을 대사가 바뀔 때 한 번만
- 효과음 자리: 블립은 P6-14가 `useDialogueBlip(shown)`으로 (컴포넌트 주석)

**대표 상태**: 타자 중(커서)·넘긴 뒤·끝, `good` tone(통과), 360폭.

## 10. 보상 아이콘 `RewardIcon` · `Stars`

시안 `reward.tsx`를 옮김: 금색 하나(`accent`) + 그 진한 톤 1px 안팎(`accentLip`) + 밝은 쪽(`accentLight`), 빈 별은 `line` + 옅은 `lineStrong`. 색은 Tailwind 토큰 클래스(`fill-accent` …)라 이모지·하드코딩 색이 없다. `kind` `coin`·`star`·`starEmpty`·`key`·`chest`·`chestOpen`(P8-06 보물상자, 몸통 `accent-text`·띠 `accent`·안쪽 `accent-light` — 축하 `ChestCard`와 같은 칠), `size`(px, 보기 상자 32), `label`이 있으면 `role="img"`, 없으면 장식.

`Stars n max size label`: 화면 낭독기에 "별 2개 / 3개" 한 번.

**대표 상태**: 6종 × 20·26·34px, Stars 0~3, 비활성 버튼 안(55%).

## 11. 툴팁 `Tooltip*`

shadcn(Base UI) 툴팁을 토큰으로: 짙은 면 `secondary` + 흰 글자 14px(14.24:1), 반경 10, `shadow-pop`. 등장 `.g-tooltip`(§0 표).

## 12. 소셜 로그인 버튼 `SocialLoginButton` · `SocialLoginButtons` · 로그인 시트 `LoginSheet` · `LoginSheetButton` (P3-05)

**용도**: 카카오·네이버·Google 로그인. 코드 `src/components/auth/` (스타일 `social-login.css` — 버튼 컴포넌트가 import, 로고·문구 `brandMarks.tsx`). 로그인 호출은 provider마다 **`useSocialLogin(provider)`(P1-14 헬퍼)로만** 한다(버튼이 Supabase를 직접 부르지 않음).

게임 버튼과 다른 점: 각 사 가이드가 면 색·글자색·로고를 정해 두어 **아랫면(lip)을 붙이지 않는다**(카카오는 규정 밖 색 금지라 진한 노랑 아랫면도 안 됨, Google은 흰 면 + 1px 테두리 고정). 그래서 브랜드 색은 pyRoad 토큰이 아니라 `social-login.css`의 provider별 사용자 정의 속성이고(테마를 바꿔도 그대로, [tokens.md](tokens.md) §6), 눌림은 1px 움직임 + 얇은 상태 층으로만 알린다.

| provider | 면 | 글자 | 로고 | 문구 | 가이드 (2026-11-06 확인) |
|---|---|---|---|---|---|
| 카카오 | `#FEE500` | `#000000` 85% (대비 12.5:1) | 말풍선 심볼 `#000000`, 20px | 카카오 로그인 (가이드 완성형) | [카카오 로그인 디자인 가이드](https://developers.kakao.com/docs/latest/ko/kakaologin/design-guide): radius 12px, 레이블 높이 ≤ 컨테이너 1/3, 늘리면 심볼+레이블 묶음은 가운데, 심볼 형태·비율·색 변경 금지. 심볼 경로는 카카오 리소스 미리 보기 SVG에서 떼어 옴 |
| 네이버 | **`#03A94D`** | `#FFFFFF` (대비 3.09:1 → 19px 굵게 = WCAG 큰 글자 AA. 옛 `#03C75A`였다면 2.25:1로 미달) | N 로고 `#FFFFFF`, 17px | 네이버 로그인 (공식 애셋 문구) | [네이버 로그인 버튼 사용 가이드](https://developers.naver.com/docs/login/bi/bi.md): 지정 녹색이 `#03C75A` → `#03A94D`로 바뀜(계획서의 `#03C75A`는 옛 값), 로고·레이블 흰색(**Phase 2의 "글자색 확인" = 흰색**), N 로고 완성형 16px 이상, 레이블은 로고 높이보다 작게, 가운데 정렬이면 간격 8px. N 경로는 공식 PNG 애셋(4배)에서 재어 옮김 |
| Google | `#FFFFFF` + 1px 안쪽 테두리 `#747775` | `#1F1F1F` (16.5:1), 테두리 4.5:1 | 4색 G, 20px | Google로 로그인 | [Sign in with Google 브랜딩 가이드](https://developers.google.com/identity/branding-guidelines): 밝은 테마 색, 문구 현지화 허용, 비율 유지, 다른 버튼보다 덜 눈에 띄게 두지 않음. G는 GIS 버튼 라이브러리가 지금 그리는 4색 경로 그대로 |

**어긋남과 이유**
- 글꼴: 카카오는 "OS 기본 시스템 서체", Google은 Google Sans Medium을 권하지만 세 버튼 모두 pyRoad Sans 700(Pretendard, 시스템 한글 고딕과 같은 계열)으로 통일했다. Google Sans는 자체 호스팅할 수 있는 라이선스가 아니다.
- Google G: 브랜딩 페이지의 새 다운로드 묶음은 그라디언트 "super G"(Figma 내보내기, `foreignObject` 원뿔 그라디언트 + 흐림 필터)다. Safari의 `foreignObject` 렌더 차이와 무게 때문에, Google이 GIS 공식 버튼에서 **지금도 그리는** 4색 G 경로를 썼다(2026-11-06 `credential_button_library`에서 확인). GIS가 바꾸면 따라 바꾼다.
- Google 문구: GIS 기본 한국어 "Google 계정으로 로그인"은 320px 화면 시트(안쪽 288px)에서 한 줄에 들어가지 않아 같은 뜻의 "Google로 로그인"을 쓴다(가이드: 현지화 허용, Google 자격 증명으로 로그인함이 분명할 것).
- 크기: 세 버튼 높이 54px(게임 버튼 lg 면과 같음, 터치 48 이상), 반경 12px(카카오 규정을 세 버튼에 같게). 네이버 기본 애셋 반경(약 8px)과 다르지만 네이버 가이드는 반경을 정하지 않는다.
- 상태 층: 올려놓기·눌림 때 면 위에 짙은 중립(`--text`) 5%·10%를 얹는다. 면 색 자체는 바꾸지 않는다.

| 상태 | 모양 |
|---|---|
| 기본 | 로고 + 글자 묶음 가운데, 19px 굵게 |
| 올려놓기(마우스) | 1px 뜸 + 상태 층 5% |
| 눌림 | 1px 내려앉음 · 98.5% + 10% (full = face 스프링 · lite = 짧게 · minimal = 즉시 · 동작 줄이기 = 움직임 0, 색만) |
| 로딩 | 로고·글자 그대로 + 오른쪽 끝 바쁨 표시(`animate-spin reduced:animate-none`), `aria-busy`, 누를 수 없음 |
| 비활성 | 브랜드 색 그대로 45%로 흐리게 |
| 포커스 | 2px `--ring` + 2px 간격 |
| 오류 (묶음) | 버튼을 되살리고 아래에 "앗, 로그인을 시작하지 못했어요…" (`role="alert"`, 오류색 글자) |
| 큰 버튼 `size="lg"` (P3-09) | 60px · 21px 글자 · 로고도 같은 비율(카카오 레이블 높이 ≤ 1/3 유지). 카카오톡 인앱의 카카오 버튼 |
| 최근에 사용 (P3-08) | 그 버튼이 맨 위 + 오른쪽 위 모서리에 금색 알약 "최근에 사용"(`accent`/`onAccent` 7.66:1, 14px 굵게, 흰 테두리 2px, 위로 8px 나와 브랜드 면을 거의 덮지 않음). 등장 full = prop 스프링 팝 · lite = 220ms · minimal = 페이드 · 동작 줄이기 = 없음. 알약은 `aria-hidden`, 낭독기는 버튼 밖 문장 "최근에 ○○로 로그인했어요"를 `aria-describedby`로 읽음(버튼 이름은 브랜드 문구 그대로) |

**props**
- `SocialLoginButton`: `provider` · `loading` · `disabled` · `sfx`(기본 `tap`) · `recent`(최근에 사용 이름표, P3-08) · `size`(`md` 54px / `lg` 60px, P3-09) · `pressed`·`hovered`(카탈로그 고정) + 나머지 `<button>` 속성. 모양만, 호출 없음.
- `SocialLoginButtons`: `providers`(기본 `NEXT_PUBLIC_LOGIN_PROVIDERS`로 켠 것, 비우면 카카오 → 네이버 → Google 모두, P3-09) · `lastUsed`(P3-08: 맨 위로 + 이름표) · `onBeforeLogin(provider)`(분석 이벤트) · `preview(provider)`(카탈로그용 가짜 로그인) · `browser`(인앱 판별 결과를 직접 줌, 카탈로그·테스트) · `portalClassName`(인앱 안내 대화 상자 글꼴 변수) · `className`. 순서는 `orderProviders(providers, [카카오톡 인앱이면 kakao, lastUsed])`. 하나를 누르면 그 버튼만 바쁨·나머지 비활성(두 번 눌림 막음), 결과 `redirecting`이면 바쁨 유지, `external-browser`·`browser-guide`면 되살림, `error`면 되살리고 오류 문구. bfcache로 돌아오면(`pageshow`) 바쁨을 푼다. 인앱 처리(P3-09)는 아래 "인앱 브라우저".
- `LoginSheet`: `open` · `onOpenChange` · `cta`(분석 스키마 `landing_cta_click.cta` 값, provider를 고를 때 보냄) · `context`(머리말, P4-09: `hero` "어떤 계정으로 모험을 시작할까?" · `header` "어떤 계정으로 들어갈까?" · `trial` "모험을 저장하려면 로그인!", 주지 않으면 `cta`로) · `heading`(제목 직접) · `providers`(카탈로그) · `preview` · `className` · `lastUsed`(주지 않으면 열 때마다 이 기기 저장값 `readLastLogin()`, P3-08, 지금 숨긴 수단이면 기록 없음으로 봄). 최근 기록이 있으면 한마디가 "지난번엔 ○○로 들어왔어. 같은 계정으로 들어와야 모험이 이어져!"(자동 계정 연결이 없어서, §2.8), 없으면 "어떤 걸로 들어가도 돼. 다음에도 같은 걸로 들어와 줘!"(X3). `Sheet`(`closeOnBack`) + 손 흔드는 파이뱀(`PybaemRig state="wave"`, 닫혀 있으면 `paused`) + 제목 + 한마디 + 버튼 + 안내 두 줄("이름·사진은 다른 친구에게 보이지 않아요" · "만 14세가 안 된 친구는 들어온 뒤 보호자님과 함께 동의해요", P3-15). 최근 이름표는 full에서 팝 뒤 한 번 살랑(`rotate`, 1회), lite는 짧은 팝만.
- `LoginSheetButton`: 게임 버튼 props + `cta` · `context` · `heading`. 누르면 시트를 연다. 시트 모듈은 `useLazyLoginSheet`로 올려놓기·포커스 때 미리 받고, 누르면 닫힌 채 그린 뒤 다음 프레임에 연다(첫 열림에도 등장 연출, 첫 화면 JS 밖). 체험 성공 CTA(P4-03)는 `cta="trial"`(스키마에 값이 들어간 뒤) 또는 `cta="hero" context="trial"`. 시트는 body로 포털되므로 **랜딩 서브셋 글꼴 변수**(`displayLanding`·`sansLanding`)를 시트 상자에 직접 넘긴다(안 넘기면 제목이 Jua가 아니라 시스템 글꼴).

```tsx
<LoginSheetButton cta="hero" size="lg" iconRight={<Rocket aria-hidden />}>모험 시작하기</LoginSheetButton>
<SocialLoginButtons onBeforeLogin={(provider) => track('landing_cta_click', { cta, provider }, { immediate: true })} />
```

**대표 상태**: 세 버튼 × {기본, 올려놓기, 눌림, 로딩(누른 버튼 + 나머지 비활성), 비활성} + 흰 면 위 + 최근에 사용(세 provider 바꿔 보기·다시 보기) + 카카오톡 인앱(카카오 크게 + Google 안내 한 줄) + 인앱 Google 안내 대화 상자 + 로그인 실패 사유 7종(시트 · `/auth/error` 패널) + 로그인 계정 연결 4가지(Google만 · 카카오만 · 둘 · 셋) + 눌러 보기(가짜 로그인 → 오류) + 로그인 시트(히어로 · 헤더 · 체험 성공 머리말, 기록 없음 · 최근 = 카카오, 세 provider, 360 아래 시트 · 768 이상 가운데). 카탈로그 `#social-login`. 반응형·포커스 복귀·Esc·뒤로 가기·단계별 등장은 e2e `login-modal.spec.ts`.

**인앱 브라우저 (P3-09)**: 판별은 `detectInAppBrowser(ua?)`(판별표 테스트 `src/lib/browser/__tests__/detectInAppBrowser.test.ts`: 카카오톡·네이버 앱 iOS/Android, 인스타그램, 페이스북, 라인, 밴드, 그 밖 웹뷰, 일반 브라우저).
- **카카오톡 인앱**: 외부로 보내지 않는다. 카카오 버튼을 맨 위에 크게(`lg`) — 카카오톡 안에서 바로 로그인된다. 최근에 쓴 수단은 그다음
- **Google**만 누를 때 외부 브라우저로 보낸다(`needsExternalBrowser`, `signInWithOAuth` **전에**: PKCE verifier 쿠키가 시작한 브라우저에 남으므로). 인앱이면 버튼 아래 "Google 로그인은 Chrome·Safari 같은 브라우저에서 열려요" 한 줄. 외부 브라우저를 열었으면 "브라우저를 열었어요. 거기서 Google 로그인을 한 번 더 눌러 줘!", 열 수 없는 인앱(iOS 인스타그램 등)이면 `InAppBrowserGuide`: provider별 문구("앗! 여기서는 Google 로그인이 안 돼요" + 앱 이름 + 막는 이유) · 브라우저에서 열기 · 주소 복사 · **이 앱 안에서 바로 되는 카카오·네이버 버튼**(누르면 안내를 닫고 그 수단으로 로그인). 안내도 body로 포털되므로 랜딩 서브셋 글꼴 변수를 `portalClassName`으로 받는다
- **네이버**는 인앱 WebView에서도 되므로 외부로 보내지 않는다. Android(크롬·인앱)에서는 `queryParams: { appscheme: 'true' }`로 "네이버 앱으로 자동로그인" 버튼을 켠다(`NAVER_APPSCHEME_ON_ANDROID`, iOS는 값 없이도 보임). 실 앱 스모크 N-8에서 확인하고 문제가 있으면 상수만 끈다
- **공용 기기 모드** (P4-09, §12-Q44): 로그인 시트 버튼 아래 체크 `SharedDeviceCheck` "학교·도서관 컴퓨터예요" + 한 줄 설명(진짜 체크박스, 이름은 제목만·설명은 `aria-describedby`, 줄 전체 48px). 기본 꺼짐, 이 기기 `localStorage` `pyroad.sharedDevice.v1`(`src/lib/auth/sharedDevice.ts`, 저장소가 막히면 이 페이지 안에서만). 켜면 `getOAuthCredentials(…, { sharedDevice })`가 카카오·네이버 `prompt=login`, Google `prompt=select_account`(`SHARED_DEVICE_PARAMS`, 근거는 그 주석), 네이버 `appscheme`은 빼고, 카카오 scope 덮어쓰기와 한 객체로 합친다. 카카오톡 인앱에서는 체크를 숨기고 카카오 `prompt`도 뺀다(미지원). 켜져 있으면 최근 로그인 기록을 쓰지도(시트) 남기지도(`LastLoginRecorder`) 않는다. 로그아웃(`LogoutButton`)하면 "○○ 사이트에서도 로그아웃해 줘" 안내 창(`sharedLogoutMessage`) → "알겠어"로 처음 화면. 분석 `landing_cta_click.shared`(불리언)
- **버튼 숨기기** `NEXT_PUBLIC_LOGIN_PROVIDERS=kakao,google`: 네이버 검수 전 배포용(docs/release/v0.4-phase3-providers.md §7)

**로그인 실패 안내 (P3-10)**: `/auth/callback`이 `error`·`error_code`·`error_description`(코드가 없는 콜백 포함)과 교환 오류(`exchangeCodeForSession`의 `code`·`name`)를 사유 enum 하나로 바꾼다(`src/lib/auth/loginError.ts`). 원문은 주소·화면·분석에 싣지 않고, 설정 오류·모르는 오류만 코드 이름으로 `reportServerError`(Sentry, area `auth` op `callback`).

| 사유 | 들어오는 값 | 파이뱀 | 제목 · 설명 (via = 시도한 provider. 로그인 버튼이 누르기 직전 sessionStorage `pyroad.loginAttempt.v1`에 적고 안내가 읽음 — `redirectTo`에는 싣지 않음, B43) |
|---|---|---|---|
| `cancelled` | `access_denied` (취소·동의 거부) | encourage | "[카카오 ]로그인을 그만뒀구나" · "괜찮아! 취소하거나 동의하지 않으면 들어갈 수 없어. 마음이 바뀌면 아래에서 다시 골라 줘." |
| `identity_taken` | `identity_already_exists` (계정 연결 P3-07) | think | "이미 다른 계정에 연결돼 있어" · "이 [Google ]계정은 다른 pyRoad 계정에서 쓰고 있어. 그 계정으로 로그인하면 거기 기록을 볼 수 있어." |
| `expired` | `bad_oauth_state`(Site URL `/`로 옴) · `bad_oauth_callback` · `flow_state_expired` | confused | "로그인 시간이 지났어" · "너무 오래 걸렸거나 주소가 바뀌었어. 처음부터 다시 해 볼까?" |
| `reused` | `flow_state_already_used` · `flow_state_not_found` | think | "이미 끝난 로그인이야" · "같은 로그인 화면을 두 번 열었어. 버튼을 한 번 더 눌러 줘." (첫 요청이 이미 로그인시켰으면 안내 없이 `next`로) |
| `other_browser` | PKCE verifier 없음 `pkce_code_verifier_not_found` · `bad_code_verifier` | confused | "처음 그 화면에서 다시 해 줘" · "로그인을 시작한 곳과 지금 화면이 달라. 처음 버튼을 누른 브라우저나 앱에서 다시 눌러 줘." |
| `unavailable` | `server_error`("Error getting user email") · `provider_disabled` · `oauth_provider_not_supported` · `unexpected_failure` · `manual_linking_disabled` | sad | "지금은 [네이버 ]로그인을 쓸 수 없어" · "다른 방법으로 들어가 볼래? 계속 안 되면 어른에게 알려 줘." |
| `unknown` | 그 밖 (code·error 모두 없음, 옛 `?error=auth`) | sad | "앗, 로그인이 잘 안 됐어" · "잠시 뒤에 다시 해 볼까? 다른 방법으로 들어가도 돼." |

- **redirectTo는 쿼리 없는 `/auth/callback`** (B43): Supabase Redirect URLs는 쿼리까지 비교하므로 `?via=`를 붙이면 정확한 주소만 등록된 운영에서 Site URL로 샜다. 시도한 수단은 sessionStorage로 옮김. `?next=`는 계정 연결·탈퇴 재인증만(Redirect URLs `https://pyroad.vercel.app/**` 필요)
- **어디로**: 랜딩에서 시작한 로그인(기본 `next`)은 `/?login_error=<사유>` → `LandingLoginError`가 로그인 시트를 저절로 열어(`LoginSheet notice`) 표정·제목·설명을 바꾸고 주소에서 그 키를 지운다. 버튼이 바로 아래라 "다시 해 볼까?"는 버튼을 누르는 것. GoTrue가 콜백을 거치지 않고 Site URL로 바로 보낸 `?error=…&error_code=bad_oauth_state`(조각으로 온 값 포함)도 같은 표로 읽는다. 랜딩 밖에서 시작한 흐름(설정의 계정 연결처럼 `next`가 있음)은 `/auth/error?reason=…&next=…` 화면(`AuthErrorView` → `LoginErrorPanel`: 정지 파이뱀 + 돌아가기 `next` + 처음 화면으로, `next`는 다시 `safeNext`)
- **다른 방법 한마디** `loginErrorHint` (금색 옅은 면 + 전구): 카카오톡 인앱에서 Google이 실패 → "카카오톡에서는 카카오 로그인이 가장 빨라! 노란 카카오 버튼을 눌러 봐." · 네이버가 다른 브라우저 문제 → "네이버 앱으로 넘어가지 말고, 이 화면에서 아이디로 로그인해 봐." · 설정 오류·모르는 오류 → "카카오·Google 계정이 있으면 그걸로 들어가 봐."(보이는 provider만). 취소·재전송에는 없음
- 연출: 시트는 기존 단계 규칙(리그 표정 전환, 동작 줄이기 = 정지 표정), `/auth/error`는 정지 그림이라 움직임이 없다
- Kakao KOE 오류(동의 화면 설정 문제)는 카카오 화면에서 멈추고 앱으로 돌아오지 않으므로 이 표로는 잡히지 않는다 → 설정·스모크 테스트로 예방(docs/release/v0.4-phase3-providers.md)
- 분석 이벤트 `login_error {reason}`은 아직 넣지 않았다(이벤트 정의 파일을 다른 작업이 고치는 중) → 후속

**로그인 계정 연결 (P3-07)**: 설정 → "로그인 계정 연결"(`src/components/settings/LinkedAccountsSection.tsx`, 모양만은 `LinkedAccountsList`). 줄마다 브랜드 로고 원(각 사 면 색, `.g-social-chip-*`) + 이름 + "연결됨 · 연결한 날"/"연결 안 됨" + 끊기·연결하기(sm). 이메일·이름·provider 식별자는 보이지 않는다. 규칙(`src/lib/auth/accountLinks.ts`): Google이 있는 계정에 카카오·네이버 붙이기(확인된 방향), 카카오·네이버만 있는 계정에 Google 붙이기(허용, 스모크 L-3), 이메일 없는 계정끼리(카카오 ↔ 네이버)는 막고 "Google을 먼저 연결하면 붙일 수 있어요". 마지막 로그인 수단은 끊기 막힘(화면·`POST /api/account/unlink` 둘 다). 연결은 `useLinkIdentity`(P1-14 헬퍼 인자로 `linkIdentity`, 돌아올 곳 `/settings?linked=<provider>`, 인앱 Google은 시작하지 않고 브라우저 안내), 실패(`identity_already_exists` = "이미 다른 계정에 연결돼 있어" + 합치기는 아직 안 됨 · 어른이 운영자에게 메일)는 P3-10 `/auth/error` → 설정으로. 끊기는 확인 창 → API(우리 쪽 `unlinkIdentity` 먼저, 그다음 Kakao provider unlink, 네이버는 직접 끊기 안내) → 끊은 수단이 "최근에 사용" 기록이면 지움(`forgetLastLoginIf`). 연결 흐름의 콜백은 `#lp=` 배지를 남기지 않는다(새로 붙인 수단은 최근 로그인이 아님).

**최근 로그인 기록 (P3-08)**: `/auth/callback`이 세션 사용자의 `user_metadata.iss`로 provider를 정해(`loginProviderFromUser`) 리다이렉트 주소에 `#lp=<provider>` 조각을 붙이고, 루트 레이아웃의 `LastLoginRecorder`가 `localStorage` `pyroad.lastLogin.v1` = `{ provider, at }`에 저장한 뒤 `history.replaceState`로 조각을 지운다(`src/lib/auth/lastLogin.ts`). 쿼리가 아니라 조각인 이유: 서버·로그·분석으로 가지 않고, 미들웨어가 다시 리다이렉트해도(/world → /onboarding) 브라우저가 조각을 이어 붙인다. 1년 지난 기록은 무시하고 로그아웃해도 지우지 않는다. 쿠키를 쓰지 않으므로 개인정보처리방침 10절 "인증 쿠키만"이 그대로 맞다. UI 힌트일 뿐 인가에 쓰지 않는다.

## 13. 첫 로그인 온보딩 "모험가 등록증" · 30초 튜토리얼 (P3-11)

**용도**: 처음 로그인한 아이가 약속(약관 동의) → 닉네임 → 파이뱀 색 → (선택) 학년을 정하면 등록증 칸이 하나씩 채워지고, 마지막에 금색 도장(도장 = 완료 기록)이 찍힌 뒤 쪽을 넘겨 30초 튜토리얼로 간다. 코드 `src/components/onboarding/`(스타일 `onboarding.css` — 랜딩 CSS 예산 밖이라 globals.css가 아니라 `src/app/onboarding/layout.tsx`·카탈로그가 불러옴), 연출 박자표 `src/lib/celebration/onboardingFx.ts`, 단계 목록 `src/lib/onboarding/steps.ts`. 화면 `/onboarding`(관문: `(protected)/layout.tsx`가 `users.onboarded_at` NULL이면 보냄), 다시 보기 `/onboarding/tutorial`(설정 "튜토리얼 다시 보기").

| 조각 | 모양 | 접근성 |
|---|---|---|
| `OnboardingFlow` | 넓은 화면(1024px~): 왼쪽 안내(파이뱀 + 말풍선 + 단계 판 + 버튼) 36rem · 오른쪽 등록증 21rem(따라 붙음). 좁은 화면: 위에 등록증 띠(compact). 위 막대 = 뒤로(48 원) + 진행 점 | 단계가 바뀌면 단계 제목(`h1`, tabIndex -1)으로 포커스, 파이뱀 대사는 `aria-live="polite"` |
| `RegistrationCard` | 흰 면 + 그림자 한 종류 + 반경 20. 머리 = 고른 색 파이뱀 정지 그림(72) + 제목 "모험가 등록증"(머리말 라벨 없음 — P13-08) + 도장 자리. 칸(이름·파이뱀 색·학년)은 옅은 선으로만 구분, 지금 단계 칸은 초록 틴트 면. 이름은 Jua 18px(10자도 360폭에서 안 잘림). `variant="compact"` = 좁은 화면 띠 | 정의 목록(`dl`), 도장이 찍히면 `role="img"` "등록 도장" |
| `OnboardingStamp` | 빈 자리 = 점선 고리 "도장"(장식) · 찍힘 = 금색 글자색 고리 2.5px + 금색 틴트 면 + 금색 별 + Jua "등록", -8° (md 64 · lg 84) | 금색 글자 on 금색 틴트 5.28 |
| `StepDots` | 지난 = 초록 점, 지금 = 초록 알약(scaleX 2.4, 칸 폭 그대로), 남은 = 옅은 점, 마지막(도장) = 금색 | "5단계 중 2단계: 이름" 한 줄 |
| `NicknameField` | 큰 입력칸(Jua 22px, 1px 입력 테두리, 오른쪽 글자 수) + 안내 한 줄(두 줄 높이 예약) + [추천 이름 쓰기(금색, 중복일 때)] [🎲 다른 이름 추천] | 안내는 `aria-describedby` + `aria-live`. **빨간색을 쓰지 않음**: 문제 = 금색 경고 글자 + 정보 아이콘, 통과 = 초록 체크. 한글 조합 중에는 판단하지 않음 |
| `SkinPicker` | 6칸(3×2) = 그 색 파이뱀 정지 그림 64 + 이름, 칸 높이 116px. 고른 칸 = 초록 고리 2px + 체크 + 초록 틴트 면, 그림이 기쁨 표정 | 라디오 묶음: ←→↑↓·Home·End로 옮기며 고름, 고른 칸만 Tab 순서. 색만이 아니라 고리·체크·이름으로 구분 |
| `GradePicker` | 1~6학년 칩 56px(360폭 3×2, 640~ 한 줄). 고른 칩 = 초록 면 + 흰 글자 5.12 | 라디오 묶음 (같은 키보드) |
| `GuideMascot` | 라이브 파이뱀(96 · 마지막 쪽 132) + 말풍선(타자 효과). **파이뱀이 아이가 고른 색으로 바뀜**(리그 `palette`, CSS fill 전환) | 리그는 장식, 대사는 글자로 |
| `OnboardingTutorial` | 위 = "30초 튜토리얼" · 점 4 · 건너뛰기, 장면(초록 틴트 16:10, 640~ 16:9) + 번호 원 + 제목 + 파이뱀 대사 + [이전] [다음/모험 시작!]. 장면 4종(`TutorialScenes`): 지도에서 반짝이는 스테이지 누르기 · `print("안녕!")` 쓰고 ▶ 실행 → 결과 · 힌트·질문 대화 · 별 3개 + "완료" 도장. Pyodide를 불러오지 않는 흉내 | 장면은 장식(`aria-hidden`), 같은 내용을 제목·대사가 글자로. ←→ 키로도 넘김 |

**기존 사용자 (P3-12)**: 온보딩 전에 학습한 아이(`onboardingVariant`: 경험치 > 0 · 진행 행 · 닉네임 — `src/lib/onboarding/returning.ts`)는 같은 단계를 반가운 말로 본다(문구는 `src/components/onboarding/copy.ts` 한 곳). 약속 단계 위 "바뀐 점" 한 줄(금색 틴트 면 `.ob-news`: 진짜 이름·사진 대신 별명과 파이뱀, 기록은 그대로), 예전 닉네임이 금칙어까지 통과하면 그대로 채우고 아니면 새로 추천 + "새로 정해야 해", 도장 쪽 "새 등록증을 받았어요!" + "지금까지 모은 경험치 N XP와 기록은 그대로예요" + [30초 튜토리얼 볼래요](보조) · [이미 알아요, 이어서 모험!](주, 바로 월드맵). 그 전까지 다른 친구에게는 공개 이름 `모험가NNNN`.

**나이 확인 · 보호자 동의 · 제한 모드 (P3-15, §12-Q5·Q35·Q36)**: 약속 다음에 **나이** 단계(`AgeCheck`: 태어난 해 칩 12개(올해-5 ~ 올해-16) + "○○년보다 전" + "잘 모르겠어요" → 경계 해(올해-14)면 달 칩 → 이번 달이면 "생일 지났어요?"; 모두 라디오 묶음, 결과 한 줄 — 만 14세 미만은 금색 틴트, 이상은 초록 틴트). 계산은 `src/lib/consent/age.ts`(KST, 모름 = 만 14세 미만), **서버도 다시 계산해 결과(`age_band`)만 저장**. 만 14세 미만이면 **보호자** 단계(`GuardianConsentPanel`: "보호자님께" 옅은 보조 면에 법 근거·처리 정보 요약(존댓말, 아이용 판과 말투를 구분) + 보호자 항목 2개(필수) + 관계 칩(엄마·아빠·그 밖의 보호자, 선택) + "이름·연락처는 받지 않습니다"; [보호자로서 동의합니다] / [나중에 보호자와 함께 할게요]). 나중이면 도장 쪽에 금색 틴트 안내. 제한 모드 화면 조각(`src/components/consent/`, 스타일 `consent.css`): 맨 위 띠 `ConsentBanner`(월드맵·게시판·프로필은 조용한 초록 틴트, 7일 이하 남으면 퀘스트 빼고 모든 화면에 금색 경고 "N일 남았어요", 오른쪽 [보호자 동의하기]), 게시판 글쓰기·댓글 자리 `RestrictedNotice`(금색 틴트 + 손잡은 하트, compact 한 줄), 나중에 동의 `/onboarding/guardian`(같은 판 + 금색 "동의" 도장 쾅), 설정 칸 `GuardianConsentStatus`. 모두 움직임 없음(새 질문만 한 번 8px 떠오름, minimal·동작 줄이기는 없음). 카탈로그 `#consent`.

**파이뱀 반응**: 약속 다 함 → 기쁨, 닉네임 확인 중 → 생각 · 통과 → 기쁨("“별빛코더”! 정말 멋진 이름이야!") · 규칙 → 갸우뚱 · 중복 → 놀람, 색 고름 → 그 색으로 바뀌며 기쁨 점프(`replay`), 학년 → 설명, 도장 → 놀람 → 쾅 순간 기쁨.

**연출 단계별** (모두 1회성, transform·opacity만. 반복은 튜토리얼 지도 "지금 여기" 고리 하나 `.m-loop`)

| 연출 | full | lite | minimal | 동작 줄이기 |
|---|---|---|---|---|
| 도장 (260ms 뒤) | 2.3배·-22°에서 가속 내려찍기 220ms(`stampIn`) → body 스프링 안착 + 종이 떨림(steps 3) + 금색 방울 7개 + 작은 컨페티 44(금색·초록) + `tap` | 154ms + 스프링, 떨림·방울 없음, 컨페티 30% | 페이드 150ms, 컨페티 없음 | 처음부터 제자리 (도장 색·글자, 파이뱀 표정·후광) |
| 쪽 넘김 → 튜토리얼 | 왼쪽 축으로 넘어가며 사라짐(page 700ms) → 새 쪽이 14°에서 펼쳐짐(slow 360ms) | 페이드 140ms | 즉시 | 즉시 |
| 주사위 | 데구르르 540ms + 이름 4번 바뀜(80ms) | 70% | 이름만 바로 | 이름만 바로 |
| 색 칸 톡 · 진행 점 | prop 스프링 0.9→1 · 알약 220ms | 같음 | 즉시 | 즉시 |
| 튜토리얼 장면 | 키프레임(손가락 탭·타자·실행 눌림·결과 팝·말풍선·별 하나씩·도장) | 길이·지연 70%(`--ob-k`) | 끝 상태 | 끝 상태 |

도장 연출 중 화면 어디든 누르거나 Enter·Space·Esc → 끝 상태(§12-Q28). 연출 길이·곡선은 토큰(`DURATION`·`EASING`·`springTiming`)만.

**대표 상태** (카탈로그 `#onboarding`): 등록증 빈 칸·칸 강조·10자 닉네임 + 학년 비밀 + 도장, 위 띠 빈/찍힘, 도장 빈 자리·md·lg + 다시 찍기, 진행 점 5단계, 색 고르기 + 안내 파이뱀, 학년 칩, 닉네임 처음·확인 중·통과·규칙·중복 + 추천, 튜토리얼 장면 4종 + 다시 재생.

## 13-1. 앱 아이콘 · 홈 화면에 추가 (P4-11)

- 아이콘: `src/lib/pwa/iconArt.tsx` 한 벌(브랜드 초록 면 + 파이뱀 리그 정지 그림 + 언덕·금색 반짝이, 글자 없음)을 `next/og`로 빌드 때 PNG 생성. 파비콘 `/icon`(32, 얼굴만) · `/apple-icon`(180, 불투명) · manifest `/pwa/icon-192.v1.png`·`icon-512.v1.png`·`maskable-512.v1.png`(그림은 가운데 80% 원 안). 그림을 바꾸면 `PWA_ICON_VERSION`을 올린다.
- 안내: 월드맵 쪽지 `InstallHint`(공통 토스트 + `action`, 서로 다른 날 3번째 방문부터, 닫으면 30일) · 설정 `InstallAppSection`(늘 있음). 안드로이드는 브라우저 설치 창(`beforeinstallprompt`, `InstallPromptCatcher`가 로그인 화면에서 잡음), iOS는 그림 안내 시트 `IosInstallGuide`(공유 → 홈 화면에 추가 → 추가). 데스크톱·이미 설치·앱 안 브라우저는 쪽지 없음. 판별은 `src/lib/pwa/install.ts`. 카탈로그 `#pwa`.

## 13-2. 월드맵 스테이지 노드 `StageNode` · 지금 위치 `CurrentMarker` (P5-04)

시안 `design/prototypes/src/final/World.tsx` `StageNode`·`.f-here`를 옮김. 코드 `src/components/world/StageNode.tsx`, 모양 `src/components/world/map/worldMap.css`(`.wn*`).

- **랜드마크는 지도가 한 번만 그린다**: `MapArt` 길 레이어가 스테이지 `theme_name` 랜드마크를 그리고(잠김 = 연필 스케치, 열림 = 색), 노드는 그 위의 투명한 버튼 + 알약 이름표(번호 원 + 이름) + 별 합계(`stars`/`maxStars`) + 도장이다. **별이 기록되기 전(Q51, `SHOW_STARS = false`)에는 별 대신 완료 퀘스트 수("3/7", 통과면 초록 체크)**. 예전 카드 아이콘(`StageIllustration`·`illustrations/`)은 지웠다
- **크기 단위**: 노드·도장·파이뱀은 지도 1단위(`--u` = `100cqi / 레이아웃 폭`, `.world-map`이 컨테이너)와 랜드마크 배율(`--ns` = `node_scale`, 보스는 `--s` 1.15)로 잡아 지도와 같이 커지고 작아진다. 글자는 고정(이름표 15px · 넓은 지도 16px, 별·잠김·칩 14px)
- **상태**(`data-state`): `locked` 옅은 면 + `text-muted`(surface-2 위 AA) + "🔒 잠김" · `pass` 이용권 잠금(P14-15, `pass_required`: 진도는 닿았지만 무료가 아니고 이용권 없음) 이름표는 잠김과 같은 흐린 면, 아래 알약만 먹색 면(`--secondary`) + 흰 글자 "🔒 이용권이 필요해요"(면 무게·글자가 달라 진도 잠김과 한눈에 나뉨, 금색 아님), 누르면 잠금 시트(§13-13) · `open` 진행 중인데 아직 0개 · `current` 진행 중 · `clear` 통과 도장(손으로 찍은 기울기). `open`·`current`는 초록 이름표 + 번호 원 둘레 **진행률 링**(완료 퀘스트/전체, 금색 호) + 랜드마크 둘레 점선 고리
- **보스**(`is_final`, `data-boss`): 지도 랜드마크 1.15배 + 왕관(MapArt `BossCrown`), 이름표에 왕관 아이콘 + 금색 번호 원 + 금색 테. 데이터만 보고 정한다
- **지금 위치** `CurrentMarker`: 진행 중 스테이지 옆(가로 지도는 왼쪽, 세로 지도는 지도 가운데 쪽, `--dx`. 그쪽이 지도 밖으로 잘리면 반대쪽 — `markerSide`, P5-10, 모든 월드·노드 단위 테스트, `data-testid="world-current-marker"`)에 큰 파이뱀(`PybaemStatic` 정지 리그, 엔진 없음) + "지금 여기!" 금색 칩. 잠금 해제 연출(§13-7) 동안은 `live`로 라이브 `PybaemRig`(next/dynamic, 기쁨 → 응원)를 쓰고 칩이 "새 곳 도착!"
- **누르기**: 노드 전체가 `<button>`(가로 96px 이상 · 랜드마크부터 별까지, 포커스는 이름표에 3px 링). `aria-label` = "3단계 조건의 갈림길, 도전 중, 지금 여기, 퀘스트 2/8 완료"(SHOW_STARS면 "별 5/24" 추가)(보스는 "(보스 스테이지)"). 잠긴 노드는 `aria-disabled`라 포커스·탭이 되고 누르면 안내 쪽지("2단계를 통과하면 열려요"). 동작은 `WorldMap`의 `useOpenStage()` 한 곳 — 열린 노드는 차례 시트(13-3)

| 연출 | full | lite | minimal | 동작 줄이기 |
|---|---|---|---|---|
| 등장 (노드 → 파이뱀 차례) | 85% → 100% + 페이드, 0.1초 간격 | 70% 길이 | 페이드만 | 즉시 |
| 파이뱀 통통 `.mascot-bob` | 돎 | 돎 | 정지 | 정지 |
| 지금 노드 고리 `wn-ring` (transform·opacity) | 돎 | 돎 | 정지(옅은 고리만) | 정지 |
| 이름표 올려놓기 | 2px 뜸 | 같음 | 같음 | 같음(전환 140ms) |

**대표 상태**: 잠김 · 열림 · 진행 중(링) · 통과(도장) · 보스 — 카탈로그 "월드 지도" 절 `world-node-states`, 지도 견본은 1·2 통과 · 3 진행 중.

## 13-3. 스테이지 차례 시트 `StageSheet` (P5-06)

시안 `World.tsx` `StageSheet`(#stage, `.f-toc*`)를 옮김. 코드 `src/components/world/StageSheet.tsx`, 모양 `stageSheet.css`(`.ss*`). 틀은 공통 `Sheet wide`(768px 미만 바텀시트 + 손잡이, 이상 가운데 대화 상자).

- **넓은 화면은 책 한 쪽**: 종이 결(`paper-fiber`) + 왼쪽 묶음 쪽 그늘. 머리는 랜드마크 그림(지도와 같은 `Landmark`, 재질은 `.wm`·`.wm-art` 규칙) 왼쪽 + "N단계 · 지금 모험 중/통과한 곳" + 제목(대화 상자 이름) + 설명
- **진행 요약**: "퀘스트 2/7 완료" + `ProgressBar sm`. `SHOW_STARS`(Q51)면 별 합계도
- **차례**: 퀘스트마다 줄 전체가 `<Link>`(56px 이상). 번호 원(완료면 체크) · 제목 · 배울 개념 한 줄(`quests.concept` 공개 열, `--text-caption` 옅은 글자, 길면 줄임표라 줄 높이가 늘지 않음, 줄 이름에 ", 배울 개념 …"으로 들어가 스크린리더도 같은 단서로 복습할 퀘스트를 고름 — 정답·힌트는 쓰지 않음) · 상태 알약 하나(완료 · 지금 차례 · 하는 중 · 아직) + 메타 `.ss-meta`(아이콘 + `text-muted` 글자, 0.75rem 간격, P13-11): 유형(코드 `Code2` · "<종류> 퀴즈" `MessageCircleQuestion` · 보스 `Crown` — 보스는 `quest_type: boss` 또는 마지막 스테이지의 마지막 퀘스트), "복습 도전 가능", `is_mobile_friendly`면 휴대폰·태블릿 폭에서 "폰에서 하기 좋아요". 끝: 완료 = "다시 하기"(SHOW_STARS면 별 0~3도), 첫 미완료 = 줄만 강조(옅은 초록 면 + 초록으로 채운 번호 원·흰 숫자 + "지금 차례" 알약 — 측면 띠는 쓰지 않음, P13-06, `aria-current="step"`)하고 끝은 화살표 — 시작·이어하기 버튼은 시트 아래 주 버튼 하나뿐(P5-14: 줄 안 "이어하기"와 중복 제거), 나머지 = 화살표. 열린 스테이지 안 퀘스트는 서버 가드(B38, 스테이지 단위)상 모두 열리므로 건너뛰어 열 수 있다
- **보물상자**(P8-06, `SHOW_CHEST`, `StageChest.tsx`·`stageChest.css` `.sc*`): 진행 요약 아래 한 줄 — 진행 요약도 상자 줄도 제 면·그림자 없이 시트 면 위에 바로 놓이고 둘 사이는 1px 선(P13-10). 상자 그림(`RewardIcon chest/chestOpen` 48) · "보물상자" + 별 합계(퀴즈 별 포함)/목표(`chestGoal` = 코드 퀘스트 × 3의 70% 올림) · 한 줄 안내 · 모으는 중엔 `ProgressBar sm` · **안에 든 것**(코인 30, 마지막 스테이지 50 — 내용 공개형 §2.6). 목표를 채우면 옅은 금색 면 하나(테두리 없음) + 금색 `Button reward sm` "열기"(`stage-chest-open`, 24rem 미만은 아래 줄 전체). 열면 `/api/world/chest` → 시트를 닫고 지도 위에 축하 `ChestCard`(시퀀서, 효과음 `chest`), 카드를 닫으면 `router.refresh()`로 HUD 코인·상자 상태. 실패는 안내 한 줄(`role=alert`). 상자 들썩 `sc-wiggle`·반짝 `sc-glint`(full·lite, minimal·동작 줄이기는 멈춘 반짝 점). 지도 노드는 별 합계 옆 작은 상자(`.wn-chest`, 가끔 들썩)와 이름에 ", 보물상자를 열 수 있어요"만
- **주 버튼**: 첫 미완료 퀘스트 "N번 퀘스트 시작하기/이어하기"(`stage-sheet-start`), 시트 아래에 붙어(sticky) 차례가 길어도 보인다. 다 끝낸 스테이지는 없음
- **열기·닫기**(`WorldMap` `useOpenStage`): 열면 `?stage=<id>`를 `history.pushState`로 남긴다(서버 렌더 없음). 기기 뒤로 가기 = 닫기, 시트에서 퀘스트로 갔다 뒤로 오면 시트가 다시 열려 있음. 닫기 버튼·Esc·덮개로 닫으면 이 화면이 쌓은 항목은 `history.back()`, 주소로 열린 경우는 `replaceState`로 지움. 닫으면 그 노드로 포커스(`finalFocus`). 잠긴 노드는 시트 대신 안내 쪽지. `questsByStage`를 안 주면(카탈로그 틴트 견본) 열지 않음
- 효과음 없음(탭 소리는 P5-11)

| 연출 | full | lite | minimal | 동작 줄이기 |
|---|---|---|---|---|
| 시트 | 공통 Sheet와 같음 (스프링으로 올라옴 / 기울어 떠오름) | 220ms | 페이드 | 즉시 |
| 차례 줄 등장 `ss-in` (transform·opacity, 한 번) | body 스프링, 45ms 간격 | 220ms, 25ms 간격 | 페이드 | 없음 |

**대표 상태**: 진행 중(완료 2 · 지금 차례 · 하는 중 · 퀴즈 · 휴대폰 추천) · 통과(모두 다시 하기) · 보스 스테이지 — 카탈로그 "월드 지도" 절 `stage-sheet-demo`, 지도 견본의 열린 노드를 눌러도 뜸.

## 13-4. 월드 책 `WorldBook` · 지도 머리 `WorldMapHead` · 다음 권 `NextBooks` · 잠긴 책 `LockedBook` · 책장 `WorldShelf` (P5-01)

월드 = 그림책 한 권(Q2·Q48·Q50). 코드 `src/components/world/book/`, 모양 `worldBook.css`(`.wb-*`), 문구는 순수 함수 `src/lib/world/worldBook.ts`(`unlockText`·`bookNo`·`worldPath`·`toBook`, 단위 테스트). 시안 `World.tsx` 머리(f-world-head)·`NextBooks`(f-next)·랜딩 책 표지(f-book, refine.css)를 옮김. 표지 그림은 랜딩 세계관 `WorldCoverArt`를 그대로 쓰고, 재질 CSS는 책장 범위(`.wb-art`)로 복사(랜딩 CSS를 import하면 Turbopack이 랜딩 글꼴 preload를 앱 라우트에 붙여 `fonts:build-check`가 실패).

- **주소**: `/world` = 진행 중 월드 지도(리다이렉트 없이 같은 `WorldMapScreen`), `/world/[slug]` = 그 월드(없는 slug는 404 화면, 잠김·준비 중은 지도 대신 `LockedBook` — 서버 판정), `/worlds` = 책장. 모두 `(protected)`(미들웨어 `/world` 접두), 동적 렌더
- **책 카드 상태 4종**: 모험 중(진행바 + "스테이지 2/7"·"퀘스트 12/44"를 간격으로 나눔(P13-12) + "지도 펼치기") · 다 읽었어요(체크) · 잠겨 있어요(자물쇠 걸쇠 + 채도 낮춘 정지 그림) · 준비 중(모래시계). 지금 모험 중인 월드는 초록 책갈피 "지금 읽는 책". **측면 띠 없음(P13-05)** — 표지 그림이 카드 가장자리까지 차고(카드 반경을 물려받아 닿는 모서리만 둥글게) 월드 색은 그림이 맡는다. 흰 면 한 겹, 줄마다 나무 선반. 640px 아래와 지도 아래 "다음 권"은 가로 카드(정사각 그림이 왼쪽 위 | 글 — 카드 높이를 따라 늘이면 그림이 잘려서 비율 고정, 아래 남는 왼쪽 면은 카드 면 그대로, P13-19. 실력 확인 안내는 글 칸 아래에 1px 선으로 나뉜 문단 + 버튼 — 점선 상자 없음, P13-10), 책장은 640px 2권·1024px 3권 세로 표지(그림이 윗면 끝까지, 10:7). 권 표기 "그림책 N권"은 제목 위 `text-muted` 별도 줄 하나뿐(표지 위 "N권" 알약은 없앰, 사용자 확인 2026-11-18). 잠김은 표지 위 불투명한 흰 걸쇠(자물쇠·모래시계, 본문 색) + 상태 글자 + 해제 조건 줄이 알림(색에 기대지 않음). 열린 책은 카드 전체가 지도 링크(`CardButton`), 잠긴 책은 누를 수 없음. 상태는 글자·아이콘으로도
- **해제 조건**: "파이썬 섬을 다 모험하면 열려요"(받침 조사 `withObjectParticle`). 앞 월드가 준비 중이면 건너뛰고 그 앞의 진짜 월드 기준(`unlock.previousWorld`는 바로 앞이라 그대로 쓰지 않음). 준비 중은 "지금 만들고 있어요." 앞에 붙임
- **지도 머리**: kicker "그림책 N권" + h1 "<월드> 모험 지도" + "n/7 스테이지 통과" + 보조 버튼 "월드 바꾸기"(`/worlds`). 지도 아래 "다음 권 미리 보기"(뒤 월드 두 권까지, 같은 책 카드) + "책장 전체 보기". 상단 HUD는 §13-5
- **책 ↔ 지도 전환**(`bookTransition.ts`): View Transitions API가 있으면 full = 누른 표지와 새 화면의 지도(`.world-map`)에 같은 `view-transition-name: world-book`을 붙여 표지가 지도 자리로 펼쳐짐(반대로 "월드 바꾸기"는 지도가 그 월드 표지로 접힘), 길이 `--dur-page`·`--easing-page`. lite = 짧은 교차 페이드(`--dur-fast`), minimal·동작 줄이기·미지원 브라우저 = 그냥 이동(새 화면 등장은 `PageTransition` 규칙). 새 화면 렌더는 최대 2.5초 기다리고 끝나면 이름·`<html data-book-vt>`를 거둠. 수정 키·가운데 클릭은 브라우저 기본. 반복 연출 없음
- **BGM**: 각 지도 화면은 그 월드 `map.yaml`의 `bgm`(크로스페이드는 P5-11). 퀘스트 → 월드맵 링크는 그 퀘스트의 월드 지도(`worldPath`)
- **e2e 테스트 월드**: `content:build -- --fixtures e2e/fixtures/content`가 `build/e2e/worlds.json`·`rows.json`을 만들고, 테스트 페이지가 켜진 서버에 `PYROAD_E2E_WORLDS`가 있을 때만 `serverWorlds()`가 월드 목록 뒤에 더함(운영 seed·커밋 생성물은 그대로). 스펙 `e2e/world-select.spec.ts`가 DB에 행을 넣고 지움
- **이용권 범위 책**(P14-15, `needsPass` = 모든 스테이지가 이용권 범위 + 이용권 없음, 지금 2·3권): 표지 왼쪽 아래 먹색 띠지 "🔒 이용권"(낭독 "이용권이 필요해요"). 진도 잠김 걸쇠와 따로 보여 둘 다면 둘 다. 실력 확인 퀴즈는 권하지 않음(`skillCheckOfferOf` null — 도전도 이용권 필요). 잠긴 책 안내(`LockedBook`)는 한 줄 + "이용권 알아보기"(잠금 시트). 이용권이 끝나 다 깬 스테이지가 다시 잠겨도 진도로는 통과로 세어 책 상태는 그대로
- **새로 열렸어요**(P5-05): 열린 월드의 첫 스테이지가 아직 잠금 해제 연출을 못 본(본 기록에 없는) 스테이지면 책장의 상태 칩이 금색 "새로 열렸어요!"(`fresh`, 자물쇠 열린 아이콘). 그 지도를 열어 연출을 보면 사라짐
- **카탈로그**: "월드 지도" 절의 "월드 책 표지 5종 · 지도 머리"

## 13-5. 월드맵 HUD `WorldHud` (P5-07, Q47)

월드맵(`/world`·`/world/[slug]`)과 책장(`/worlds`) 위에 붙어 따라오는(sticky) 얇은 바. 코드 `src/components/world/WorldHud.tsx`(클라이언트) + `WorldHudBar.tsx`(서버: 월드맵 데이터 → 값, 스트릭 계산), 모양 `worldHud.css`(`.wh-*`). 시안 `Hud`(ui.tsx)에서 로고 대신 내 아바타·닉네임.

- **순서**: 아바타(현재 스킨, 32) + 닉네임(→ `/profile`, 이름 "닉네임, 내 프로필") · `LevelSeal` + XP 바("다음 레벨까지 경험치", 최고 레벨은 "최고 레벨") · 스트릭 불꽃 · 코인(`HudCounter`, P8-04) · 오늘의 미션 칸(P8-07) · 상점 칩(P9-02) · 소리 토글 · 메뉴
- **실제 값**: 닉네임·스킨·레벨·XP·스트릭·코인 잔액(`users.coins`, P8-04: 이 탭에서 마지막으로 본 값을 sessionStorage `pyroad:hud-coins`에 두고, 퀘스트에서 받고 돌아오면 그 값부터 `HudCounter` `from`으로 카운트업 + 칩 팝 — minimal·동작 줄이기는 바로 바꾸고 금색 틴트, 서버 HTML은 잔액 그대로). **곧 열려요**(Q47): 1024px부터 점선 알약 안에 흐린 아이콘 버튼 둘("곧 열려요" 금색 글자, 랜딩 soon 배지 톤), 그 아래는 점선 버튼 하나("오늘의 미션·상점, 곧 열려요"). 누르면 쪽지 "상점은 곧 열려요! 조금만 기다려 줘." Phase 8~9에서 칩을 `HudCounter`로 바꿔 값만 연결. **상점(P9-02)**: 곧 열려요에서 빠지고 금색 면 알약 링크 `.wh-shop`(640px+, 1024px+ "상점" 글자) + 코인 칩 자체가 `/shop` 링크(이름 "코인 n개, 상점 가기", 모든 폭) + 메뉴 시트 맨 위 "상점". 곧 열려요는 미션 칸이 없을 때(미션)만
- **스트릭**(`src/lib/time/streak.ts` `currentStreak`): 직접 푼(황금키 아님) 완료 시각의 KST 날짜로 오늘부터 거꾸로 센다. 오늘 아직 안 풀었으면 어제까지 이어진 일수를 유지(`today: false`). 3일 뱃지(`has_three_day_streak`)와 같은 정의 — 단위 테스트가 `reward-rules.json` 표로 대조. 0일은 꺼진 회색 불꽃("불꽃이 꺼져 있어요"), 1일 이상은 금색 불꽃 + 노란 틴트("3일 연속 모험 중"). 누르면 쪽지(0일: "오늘 퀘스트를 하나 풀면 불꽃이 켜져요!", 오늘 아직: "오늘도 풀면 4일이 돼요.")
- **오늘의 미션 칸**(P8-07, `DailyMissions.tsx` `MissionHudButton`·`MissionList`, 모양 `dailyMissions.css` `.wh-mission`·`.dm-*`): 칩 모양(`.wh-chip`) 아이콘 + 달성 수 "n/3", 받을 보상이 있으면 금색 테두리·옅은 금색 면 + 금색 점(`data-ready`), 이름 "오늘의 미션 n/3 달성, 받을 보상 k개". 누르면 `Sheet` "오늘의 미션": 요약(달성 수 알약 + 한 줄) → 미션 카드(종류 아이콘 원 · 이름 · 난이도 점 3개 · 진행 중이면 `ProgressBar sm` · 보상 알약 코인/XP) — 진행 중 / 달성(옅은 금색 면 하나 + `Button reward sm` "받기") / 받음(초록 체크 "받았어요"). 줄은 제 면·테두리 없이 아래 1px 선(P13-10) → "지난 보상"(지난 6일 달성·안 받은 것, "어제"·"11월 9일" 꼬리표, 7일 보관) → "새 미션까지 3시간 12분"(30초마다, 자정이 지나면 새로 고침). 받으면 `/api/missions/claim` → 효과음 `coin` + 코인(full 3개·lite 1개)·XP 알약이 버튼에서 HUD 코인 칩·레벨 도장으로 날아감(한 번, transform·opacity, minimal·동작 줄이기는 없음 — HUD 칩 색 반짝임) + `router.refresh()`로 HUD 카운트업, 낭독 "코인 15개와 15 XP를 받았어요!"(레벨 업이면 "레벨 업! Lv n, 코인 m개 더!"). 서버(`WorldHudBar`)는 이 칸을 `Suspense` 슬롯으로 넘겨(읽는 동안 같은 자리 흐린 `MissionHudPlaceholder`) 지도 렌더를 기다리게 하지 않음. 미션을 못 읽으면(00034 전 DB) 칸이 빠짐
- **스트릭·방패·출석**(P8-08): 불꽃 값은 서버 `world_daily_status`(학습일 = 퀘스트·퀴즈를 푼 KST 날짜 + 방패로 메운 날, 방패 정산 뒤). 방패가 있으면 불꽃 칩 오른쪽 위에 작은 방패 1~2개(`.wh-shields`, 칩 폭 그대로·글자 없음), 이름 "…, 방패 n개", 쪽지에 개수와 어제를 지켰으면 "어제는 방패가 불꽃을 지켜 줬어요". 불꽃 반짝임(`data-spark`): 오늘 풀어 1일(처음 켜짐)·3일이 됐고 이 기기에서 그 값을 못 봤으면 한 번(localStorage `pyroad:hud-streak`) — full 불꽃 톡 + 금색 둘레 2번 · lite 둘레 1번 · minimal·동작 줄이기 없음. 출석 진입점은 바에 더하지 않음: 월드맵 맨 위 **출석 카드** `AttendanceCard`(`AttendanceCard.tsx`·`attendance.css` `.at-*`, 오늘 출석 전일 때만 · 흰 쪽지(윗변 색 띠 없음, P13-07) · 7칸 달력 `AttendanceCalendar`(찍은 칸 금색 "출석" 도장 −8°, 오늘 칸 금색 점선, 7일째 상자, 칸 아래 코인) · 7일째 상자에 든 것 한 줄 · `Button reward sm` "출석 도장 꾹!" → 도장 `stampSlam` + `coin` + 코인 날아감 → 7일째면 `ChestCard`(방패 줄) · 찍은 뒤 닫기) + 메뉴 시트 맨 위 `AttendanceMenuSection`(보기만, 방패 n/2). 320px에서 7칸 한 줄
- **메뉴**: `IconButton` "메뉴" → `Sheet` "메뉴"(업적 도감 — 받을 코인이 있으면 금색 점·알약, §13-9 · 공지사항·게시판 링크 버튼, 로그아웃 `LogoutButton variant="menu"`). 포커스 가두기·Esc·연 버튼으로 복귀는 공통 시트
- **반응형**: 640px 미만은 한 줄 약 59px — 칸 사이 4px, 도장 40, XP 바는 바 아래 4px 띠(글자 "경험치"는 숨김), 상점 칩은 빠짐(코인 칩·메뉴 시트로 들어감), 미션 칸은 아이콘 + 점만, 불꽃은 숫자만, 코인 1만 이상은 "1.2만", 닉네임 줄임표 · 400px 미만은 닉네임 글자도 빠지고 아바타만(링크 이름은 그대로), 바의 소리 토글은 메뉴 시트 "소리" 줄로·칸 사이 2px(P8-07, 320px에 코인 4자리까지). 640px 이상 65px. 숫자는 고정 폭(`tabular-nums`)
- **겹침**: HUD z 40 < 시트·모달 덮개 50 < 토스트 70. HUD 쪽지는 바 바로 아래 가운데(아래 가운데 InstallHint·잠긴 스테이지 쪽지와 안 겹침). ConsentBanner는 HUD 위 흐름에 있고, 스크롤하면 HUD만 붙음
- **연출**: 등장 한 번(full = 0.5rem 내려오며 `--dur-base`, lite = 페이드 `--dur-fast`, minimal·동작 줄이기 = 없음). 레벨이 오르면 `LevelSeal` 팝, XP 바는 빛 띠(공통 컴포넌트 그대로). 반복 없음
- 옛 `ProfileSummary` 카드(아바타·Lv·XP·뱃지 5개)는 HUD와 겹쳐 지웠다. 뱃지는 프로필 화면에 있음
- **카탈로그**: "월드 지도" 절의 "월드맵 HUD (P5-07)" — 스트릭 0·1·7일, 긴 닉네임, 최고 레벨, 미션 1/3·받을 보상 있음(P8-07) + "데일리 미션 (P8-07)" — 진행·달성·받음·지난 보상, 다 받음, 미션 없는 날(받기는 가짜 요청으로 날아가기까지) + HUD 견본 "스트릭 방패 2개 · 어제를 방패가 지킴"(P8-08) + "출석 도장 (P8-08)" — 3일째·7일째 상자·방패가 지킴·메뉴 달력(도장은 가짜 요청으로 쾅·상자 카드까지). 축하 절에 "출석 7일째 상자"·"미션 받기로 레벨 업" 묶음

## 13-6. 이어하기 CTA `ContinueButton` · `ContinueFloat` (P5-10)

"지난번에 하던 퀘스트 계속하기". 코드 `src/components/world/ContinueCta.tsx`(클라이언트), 모양 `continueCta.css`(`.wc-*`), 대상 고르기는 순수 함수 `pickContinue`(`src/lib/world/mapData.ts`, 단위 테스트). 시안 `World.tsx` 머리 오른쪽 "이어서 하기 >".

- **대상**: 열린 스테이지의 미완료 퀘스트 중 진행 행(`user_progress`, 처음 코드를 고칠 때 자동 저장으로 생김)이 가장 늦게 생긴 것(`recent`) → 없으면 다음 차례 = 현재 스테이지의 첫 미완료(`next`) → 진행 행이 하나도 없으면 같은 첫 퀘스트를 "모험 시작하기"(`start`). 잠긴 스테이지 퀘스트는 진행 행이 남아 있어도 고르지 않음(퀘스트 페이지 가드 B38과 같은 판정). 열린 퀘스트를 다 깼으면 버튼 없음(다음 권은 지도 아래 "다음 권 미리 보기"·"월드 바꾸기"가 안내). `user_progress`에 `updated_at`이 없어 "마지막으로 손댄"이 아니라 "마지막으로 시작한" 퀘스트
- **모양**: 주 버튼 두 줄 — 첫 줄 "이어서 하기"/"모험 시작하기"(Jua), 보조 줄 "3단계 · 퀘스트 이름"(본문 글꼴 캡션, 길면 줄임표) + 오른쪽 꺾쇠. 낭독 이름 "이어서 하기: 3단계 따옴표의 비밀". 주소 `/quest/<id>`
- **자리**: 지도 머리 오른쪽(월드 바꾸기 다음, 모든 폭). 1024px 미만(세로 지도)은 머리 버튼이 HUD 밑으로 지나가면 아래 가운데 떠 있는 버튼(`ContinueFloat`, 왼쪽에 흰 원 속 파이뱀 얼굴)이 나타나고, 머리가 다시 보이면 숨음. 숨었을 때 `inert`. 페이지 아래 여백 7rem으로 다음 권 미리 보기를 가리지 않음. 떠 있는 동안 버튼 뒤 화면 아래 6.5rem에 바탕색 페이드 띠(`::before`, 누름 통과)를 깔아 지나가는 글자가 버튼 둘레로 비치지 않게 하고, 그림자는 버튼 쪽에 둠(B125)
- **겹침**: 떠 있는 버튼 z 30 < HUD 40 < 시트·모달 덮개 50 < 토스트 70. 아래 가운데 쪽지(InstallHint·잠긴 스테이지 B38·잠긴 노드)가 떠 있으면 같은 자리라 비켜 줌(`body:has(.g-toast)`), 쪽지가 닫히면 돌아옴. ConsentBanner는 맨 위라 겹치지 않음
- **연출**: 떠 있는 버튼 들고 나기 한 번 — full·lite = 아래에서 미끄러져 올라옴(`--dur-base`) + 페이드, minimal = 페이드만, 동작 줄이기 = 즉시. 반복 없음
- **분석**: `continue_click { kind: recent|next|start, place: head|float }` ([docs/analytics.md](../analytics.md)). 퀘스트 id는 보내지 않음
- **카탈로그**: "월드 지도" 절의 "이어하기 CTA (P5-10)" — recent·next·start·긴 이름 × 머리·떠 있는 버튼. e2e `world-continue.spec.ts`

## 13-7. 잠금 해제 연출 `useStageUnlock` · `UnlockLayer` (P5-05, Q49)

Phase 5 시그니처 연출. 새로 열린 스테이지에서 **한 번만** 재생하고 본 기록을 서버에 남긴다. 코드: 흐름 `src/components/world/unlock/useStageUnlock.ts`, 겹 `UnlockLayer.tsx`·`unlock.css`(`.wu-*`), 박자표 `src/lib/celebration/unlockFx.ts`, 비교 규칙 `src/lib/world/unlockSeen.ts`(단위 테스트), 쓰기 `POST /api/world/unlocks` → service_role RPC `record_seen_unlocks`(00025, 열린 스테이지만). 시안 `Signature.tsx` UnlockLayer·`beats.ts` buildUnlock·`World.tsx` 해제 데모.

- **언제**: 월드맵 데이터가 본 기록(`user_seen_unlocks`)과 지금 열린 스테이지(`unlockedStageIds`)를 비교(`planUnlocks`). 이 지도에서 새로 열린 것 중 가장 뒤 스테이지 하나를 연출하고(`pickUnlockIndex`), 이 지도의 새 스테이지를 모두 기록. 다른 월드의 새 스테이지는 그 지도를 열 때
- **기존 사용자**: 기록이 하나도 없으면(배포 전부터 있던 사용자·새 사용자) 지금 열린 스테이지를 **연출 없이** 모두 기록 → 배포 직후 연출이 줄줄이 나오지 않음. 진행 리셋(`/api/account/reset`)은 기록도 지워 다시 열 때 연출이 나옴. 본 기록을 못 읽으면(00025 전 DB) 연출·기록 모두 없음
- **한 번만**: 끝나면(건너뛰어도) 기록 저장. 실패해도 화면은 그대로(다음 방문에 한 번 더 나올 수 있음). 같은 세션에서 다시 오면 저장 전이어도 다시 틀지 않음(모듈 `handled`)
- **연출 전 모습**: 새 노드는 잠김 모습(연필 스케치 + "잠김" 이름표), 지난 길은 이전 노드까지, 이전 노드 도장은 아직 없음, 파이뱀은 이전 노드 옆. 연출 중 열림 큐에서 실제 상태로 바뀌고, 끝나면 효과를 걷어 React가 그린 실제 자리와 맞음
- **화면 밖**: 새 노드가 화면 밖(또는 위에 붙는 HUD 밑)이면 먼저 그쪽으로 부드럽게 스크롤한 뒤 시작 — 들어올 때 자리 잡기와 같은 `scrollMapTo`(넓은 지도가 HUD 아래 한 화면에 들어가면 지도 위 끝을 HUD 밑에, 아니면 노드를 가운데, B97·B124). 노드 차례 등장은 생략(연출이 주인공)
- **건너뛰기**: 재생 중 화면 어디든 누르거나 Enter·Space·Esc → 끝 상태(시안 attachSkip). 그 누름의 click은 삼켜 밑의 노드·버튼이 같이 눌리지 않음
- **문구·접근성**: 끝나면 토스트 "새 스테이지가 열렸어요! 2단계 변수의 숲"(지도의 `ToastViewport`, `role=status` → 낭독기 한 번). 겹은 모두 `aria-hidden`·누름 통과. 효과음 자리 `sfx('unlock')`(자물쇠 깨질 때, P5-11이 정리)
- **책장**: 새로 열린 월드는 상태 칩 "새로 열렸어요!"(§13-4)

| 박자 | full (약 3.5초) | lite (약 2.2초) | minimal · 동작 줄이기 |
|---|---|---|---|
| 통과 도장 쾅 | 2.3배 → 0.9배 220ms(stampIn) + body 안착 + 지도 떨림(steps 3) + 잉크 튐 6 | 160ms + face 안착 | 끝 상태로 바로 (도장·길·컬러 랜드마크·열린 이름표·파이뱀 새 자리) + 문구 토스트 |
| 잉크 길 | 650ms ink | 360ms | 〃 |
| 자물쇠 | 흔들흔들 420ms → 반으로 깨져 떨어짐 460ms + 조각 5 | 바로 깨짐 300ms | 〃 |
| 스케치 → 컬러 | 잉크 방울 280ms → 얼룩 마스크 600ms | 둥근 번짐 360ms | 〃 |
| 파이뱀 | 길 따라 깡충 2번 720ms + 착지 눌림, 라이브 리그 기쁨 → 응원 | 미끄러져 500ms | 〃 (정지 그림) |
| 열림 | 이름표 팝(body) + "열렸어요!" 도장(2.4초 뒤 흐려짐) | 이름표 팝(face) + 도장 | 도장 없음 |

**대표 상태**: 카탈로그 "월드 지도" 절 `world-unlock-demo`의 "해제 보기 (데모)"(2단계 통과 → 3단계 열림, 기록 안 보냄, 누를 때마다 처음부터). e2e `world-unlock.spec.ts`.

## 13-8. 동행 펫 슬롯 `PetSlot` (P5-08) · 펫 그림 `PetArt` (P9-01)

지도 위 지금 위치 파이뱀을 따라다닐 펫의 **자리만** 먼저 정해 둔 것. 코드: `src/components/world/PetSlot.tsx`(`PetConfig`·`PetSlot`), 자리 계산 `src/lib/world/worlds.ts`(`PET_SLOT`·`petOffset`), 스타일 `worldMap.css`(`.wn-pet`·`.wu-pet-walker`), 이동 `unlockFx.ts`(`pet`·`petWalk`·`PET_LAG`).

- **데이터**: `WorldMap`의 `pet?: PetConfig | null` (`{ id: PetId }`). 저장은 `users.avatar_config.pet`(펫 아이템 id) → `petFromAvatarConfig`(`src/lib/shop/catalog.ts`, 모르는 값은 null). 운영 지도는 `pet`을 주지 않으면 내가 데려간 펫(P9-05 `useMyLook`), 없으면 DOM 없음
- **그림** (P9-01): `src/components/characters/pets.tsx`의 `PetArt`(id → 그림 표) — 삐약이(병아리)·꼬북이(아기 거북)·여울이(아기 여우)·용용이(아기 용). 리그 스타일 B와 같은 말씨: 파스텔 면 + 몸색 진한 톤 외곽선 1.3, 눈·입 잉크 `#3B2F25`, 볼터치 `#F2879B`, 바닥 그림자 `#828A7C`. 48×48, 바닥선 y≈44, 훅·`<text>`·래스터 없음(정지 그림·공유 카드에서도 그대로). 상점 썸네일도 같은 그림
- **자리**: 지금 위치 파이뱀과 같은 노드 겹(`.world-node.z-20`)에서 파이뱀보다 **먼저** 그려 파이뱀 뒤에 섬(노드 z-10 위). 가로 위치는 노드에서 `--px` 지도 단위 = 파이뱀 쪽(`markerSide`)으로 `92 + 48`(파이뱀 발치 바깥쪽). 바닥은 파이뱀과 같은 선(노드 + 6단위)
- **크기**: 폭 `max(28px, 44 × --u)`(파이뱀 116의 약 40%), 높이는 그림 비율. 그림은 `svg` 폭 100%
- **잘림 방지**: `petOffset`이 바깥 자리가 지도 폭(반폭 22단위)을 넘으면 노드 쪽 `92 − 48`(파이뱀 몸 뒤로 반쯤 가림)으로. 파이뱀이 이미 지도 안(`HERE_MARKER`)이고 펫은 그보다 낮아 위아래는 따로 검사하지 않음. 모든 월드 × 가로·세로 × 노드를 단위 테스트가 확인
- **대기**: `.mascot-bob`(파이뱀과 엇박자 −0.6초), full·lite만 (motion-guidelines 허용 목록)
- **잠금 해제 이동**(§13-7 ⑤): full은 파이뱀보다 `PET_LAG` 160ms 늦게 같은 길(`samplePath`)을 작게 3번 깡충(높이 14), lite는 파이뱀과 같이 500ms 미끄러짐, minimal·동작 줄이기는 연출 없이 새 자리로 바로. 첫 스테이지(길 없음)는 파이뱀처럼 톡 나타남. 이동 중 서는 자리 차이(`--px` 이전 → 새)는 길을 따라 고르게 옮김
- **접근성**: `aria-hidden`(장식), 누름 없음

**대표 상태**: 카탈로그 "월드 지도" 절 `world-pet-demo`(삐약이 + "해제 보기"), "상점 아이템 카탈로그" 절(`#shop`, P9-01)에 펫 4종과 모든 아이템 썸네일·가격. e2e `design-catalog.spec.ts` "동행 펫 슬롯".

## 13-9. 업적 도감 `AchievementBook` (P8-10)

`/profile/achievements`(로그인, 동적 렌더). 코드 `src/components/achievements/AchievementBook.tsx`(클라이언트)·`achievementBook.css`(`.ab-*`), 화면 값은 순수 함수 `src/lib/quest/achievementBook.ts`(`buildAchievementBook`·`summarizeBook`·`markClaimed`·`METRIC_HINT`, 단위 테스트), 서버 `src/app/(protected)/profile/achievements/page.tsx`. 메달은 `AchievementMedal`(티어 색 `achievementMedal.css`).

- **들어오는 곳**: 프로필 "내 모음" 카드의 업적 줄(P13-23, 받을 코인이 있으면 금색 알약 `.ach-ready` "받을 코인") · 월드맵 메뉴 시트 "업적 도감" 줄(받을 수가 있으면 금색 숫자 알약, 메뉴 버튼 오른쪽 위 금색 점 `.ach-dot`, 이름 "메뉴, 받을 업적 보상 n개" — 미션 칸 P8-07과 같은 금색). 월드맵 로더가 코인 안 받은 본인 업적 수를 같은 병렬 묶음에서 읽음(`achievementsReady`)
- **서버**: 먼저 `evaluate_achievements`(멱등, 목표에 닿았는데 기록 안 된 업적을 여기서도 잡음) → 정의(본인 권한) · 내 업적 · `achievement_progress`(service_role, 확인한 id) · 잔액. 숨김 업적은 얻기 전에 이름·아이콘·조건·진행을 내려보내지 않음
- **위**: "← 프로필" · 지갑 `HudCounter coin`(받으면 응답 `coins_balance`로 카운트업). 요약 카드: "업적 도감" + 얻은 수/전체(41, 숨김 포함 — "???" 칸도 보이므로 프로필 카드도 같은 셈) · `ProgressBar` · 티어 알약 3개(브론즈·실버·골드 수) · 받을 코인 줄(위 1px 선 + 코인 그림 + 합 + 업적 수 + `Button reward sm` "모두 받기" — 테두리·면 없음, P13-10) 또는 안내 한 줄
- **거르기**: `SegmentedTabs` 모두 · 얻었어요 · 도전 중 (카테고리 6개는 320px에서 같은 폭 탭에 안 들어가 절로)
- **절**: 학습 · 별 · 퀴즈 · 꾸준함 · 성장 · 실패 칭찬, 제목 + 얻은 수/전체 + 한 줄 소개. **실패 칭찬**은 옅은 초록 면 + 새싹 + "실수도 실력이 돼요! 틀리고 다시 해 본 용기에 주는 업적이에요"
- **분류 진열장 (P13-23, §12-Q89)**: 분류 사이는 여백 + 1px `--line`, 면은 실패 칭찬(`--primary-soft`)만 — 코드 바다·메이커 시티는 띠 없이 월드 색 아이콘 + 소개 줄. 900px부터 분류 머리(`.ab-sec-side`: 제목·수·소개)가 왼쪽 12.5rem 열에 `sticky`로 따라오고 메달은 오른쪽(화면 폭 `max-w-4xl`)
- **칸**(360 3열 · 480px부터 `auto-fill minmax(7rem, 1fr)`): 칸에 면·테 없이 메달 + 이름 + 상태 한 줄. 얻음 = 티어 색 메달 + 날짜 · 받을 수 있음 = 메달 옆 반짝 별 둘 + `Button reward sm` "받기 10" · 아직 = 실루엣(흐린 면) + 짧은 진행 막대 아래 n/목표 · 비밀 = "?" 메달 + "???" + "비밀". 칸 위쪽(메달·이름·상태)은 한 버튼, 이름 "첫 코드, 브론즈, 얻었어요 2026. 11. 10." / "코드 탐험가, 실버, 아직, 4/10" / "비밀 업적, 골드, 아직 비밀이에요"
- **상세 시트**(`Sheet`, 가운데 정렬): 큰 메달 · 티어 알약 · 카테고리·코인 · 얻었으면 설명, 아직이면 얻는 법 한 줄(`METRIC_HINT`, 지표마다 "퀘스트 10개를 혼자 풀어요") + 진행 막대 · 얻은 날 · "코인 N개 받기" 또는 "코인을 받았어요"
- **받기**: `/api/achievements/claim`(멱등, 원장 achievement/<id>) → 효과음 `coin`(버튼 기본 `tap`은 끔) + 코인이 버튼에서 위 지갑으로 날아감(`useRewardFlights(coinTarget)`, full 3개·lite 1개, minimal·동작 줄이기 없음) + 응답 잔액 + 낭독 "코인 N개를 받았어요!". `router.refresh()`는 부르지 않음(B56 — 화면 값은 응답으로). 실패면 `role=alert` 안내, 칸 그대로
- **연출**: 반짝 별 `ab-glint`(대기 루프, full·lite 1.8초, transform·opacity) · minimal·동작 줄이기는 멈춘 채 보임. 메달 올려놓으면 face 스프링으로 살짝 뜸(minimal·동작 줄이기 없음)
- **카탈로그**: "업적 도감" 절(`#achievements`) — 견본 13종(받음·받을 수 있음 3·진행·비밀·실패 칭찬), 가짜 받기. e2e `achievement-book.spec.ts`(360 메뉴 → 받기 → 원장·지갑, 넘침 없음 / 1280 4열), `design-catalog.spec.ts` "업적 도감 (P8-10)"

## 13-10. 휴식 알림 `RestReminder` · `RestReminderDialog` (P8-12, §2.6)

로그인 화면 공통 레이아웃(`(protected)/layout.tsx`)에 하나. 타이머는 순수 함수 `src/lib/rest/restTimer.ts`(가짜 시계 단위 테스트), 화면은 공통 `Modal` 위 `RestReminderDialog`(`restReminder.css`, `.rr-*`, 처음 뜰 때 `next/dynamic`으로 받음).

- **연속 플레이**: 탭이 보이는 동안 15초마다 셈(한 번에 30초 넘는 틈은 세지 않음). 탭을 숨기거나 입력이 없는 채로 10분(`BREAK_MS`, 초등 쉬는 시간)이면 처음부터. 탭 세션(sessionStorage `pyroad:rest`)이라 새로 고침·페이지 이동에도 이어짐. 서버 저장 없음
- **때**: 40분(`REST_AFTER_MS`). 퀘스트 실행·채점 중(`useRestHold`, `useQuestSession`·`useQuizSession`)이나 다른 대화 상자(축하·시트)가 떠 있으면 닫힐 때까지 미룸
- **단계**: 권유(파이뱀 `proud`, 눈·기지개·물 제안 3개, "5분 쉬기" 첫 초점) → 쉬는 중(파이뱀 `sleep`, 남은 시간 `role=timer` + 진행바, 끝 시각 기준이라 탭을 숨겨도 맞음) → 다 쉬었어요(`cheer`, "다시 모험하기"). "조금만 더 할래요"·Esc·덮개 = 20분 뒤 다시, 쉬다가 "그만 쉬고 돌아가기"도 20분 뒤. 막지 않음
- **연출·소리**: 공통 모달 연출(full 떠오름 · lite · minimal 페이드 · 동작 줄이기 즉시), 받침 색 전환은 동작 줄이기면 없음. `blip` × 0.5(뜰 때·다 쉬었을 때)
- **분석**: `rest_reminder_shown`(`snoozed`) · `rest_reminder_choice`(`rest`·`more`·`done`·`stop`)
- **e2e 빨리 감기**: 테스트 페이지가 켜진 서버(`isTestPagesEnabled`)에서만 sessionStorage `pyroad:rest:speed` 배속을 읽음 → `e2e/rest-reminder.spec.ts`. 카탈로그 "휴식 알림" 절(`#rest`)은 단계별로 당겨 띄움(쉬기 10초)

## 13-11. 프로필 `ProfileHero` · `LearningCalendar` · `ProfileStatsCard` · `ProfileLinks` · `TreasureCard` (P8-13)

`/profile`(로그인, 본인 전용 — 공개 정보 범위 §2.6은 그대로). 코드 `src/components/profile/ProfileSections.tsx`(훅 없음, 서버·카탈로그 공용)·`LearningCalendar.tsx`(클라이언트)·`profile.css`(`.pf-*`), 화면 값은 순수 함수 `src/lib/profile/profileStats.ts`(`buildCalendarMonth`·`calendarMonths`·`learnLevel`·`quizAccuracy`·`recentAchievements`, 단위 테스트). 서버는 본인 권한(사용자·진행·상자 원장·업적)과 service_role `profile_stats`(00038, 확인한 id)를 한 번에 병렬로.

- **틀 — 주인공 + 목록 (P13-23, §12-Q89)**: 머리는 카드 면 없이 바탕 위에 크게, 그 밑은 카드 4장. 360 한 열 → 768부터 두 열(머리·아래 줄은 두 칸, 그 밑은 열 단위 쌓기 `.pf-col` — 왼쪽 달력·모험 기록, 오른쪽 내 모음·별과 보물, 높이가 비슷한 짝으로 빈 곳을 줄임). 위 "← 월드맵" + 지갑 `HudCounter coin`
- **아래 보조 줄 (B144)**: "⚙ 설정 (움직임 · AI 튜터)" · "↪ 로그아웃" · "계정 관리 ›" 모두 같은 조용한 글자 버튼(`.pf-acct-sum`: 흐린 글자 `text-small`, 밑줄·알약 없음, 44px). 로그아웃은 설정과 2.5rem 떼어 잘못 누르지 않게(전엔 밑줄 링크 + 빨간 알약 + 회색 글자로 셋이 제각각)
- **계정 관리**(`AccountManagementSection`): 설정·로그아웃 줄 아래 기본 접힌 `<details>` "계정 관리 ›"(작은 본문 글꼴, 흐린 글자). 펼치면 "진행 기록 지우기" 범위 고르기(`select` 전체/스테이지) + `Button secondary sm` "리셋" 하나, "받은 업적과 코인은 그대로 남아요", 위험 톤 글자 버튼 "탈퇴하기". 확인 모달 2단계·네이버 연결 끊기 흐름은 그대로
- **머리**(면 없음, 768부터 아바타 136px — 아바타 | 이름·칭호 | 경험치, 아래 "레벨 카드 자랑하기"): 아바타(옅은 초록 원) 오른쪽 아래 초록 레벨 도장(레벨업 카드 `.cel-seal` 톤, 5레벨마다 금색 메달) · 이름 · 칭호 도장(`.cel-titlecard` 톤 — 금색 글씨 테두리, -2° 기울임, 큰 칭호는 금색 면) · "다음 칭호 ○○" + 레벨 안 XP `ProgressBar lg`(Lv 50은 "최고 레벨에 닿았어요!")
- **학습 달력**: 한 달씩, 이전·다음(`IconButton sm`, 첫 기록 달 ~ 이번 달, 최대 12개월, 끝이면 꺼짐). 일요일 시작 표(`<table>`, 요일 머리). 공부한 날 = 초록 원, 그날 푼 퀘스트 수만큼 진하게(1 · 2~3 · 4+, 4+는 흰 글자) · 방패로 지킨 날 = 금색 테 + 방패 아이콘 · 출석 도장 = 아래 금색 점 · 오늘 = `--ring` 테두리 · 앞날은 흐리게. 칸 낭독 "오늘, 11월 12일, 퀘스트 3개, 출석 도장". 아래 "이 달에 n일 공부하고 퀘스트 m개를 풀었어요" + 보는 법. 제목 줄 오른쪽 "지금 n일 연속". 날짜는 모두 KST(서버가 오늘을 정해 넘김)
- **모험 기록**: "아이콘 · 이름표 · 값" 줄 8개(1px 선, `.pf-row`, testid `stat-*`)(혼자 푼 퀘스트 · 힌트 없이 · 퀴즈 정답률(정답 시도/전체 시도, 시도 없으면 "-") · 에러를 이겨 냈어요 · 복습 도전 · 연속 학습(최고) · 방패 n/2 · 출석 도장, 퀴즈를 안 풀었으면 "아직 · 퀴즈 전이에요"). 수는 업적 지표(`achievement_stats`)와 같아 도감 진행과 어긋나지 않음
- **내 모음** (`ProfileLinks`, `<nav aria-label="내 모음">`): 줄 3개(1px 선), 줄 전체가 링크 + 끝 꺾쇠. 업적 줄 → 도감(P8-10): "업적 n/m" + 받을 코인이 있으면 `.ach-ready` + 최근 얻은 메달 3개(작은 메달, 이름은 도감에서) · 내 자랑 카드 · 내 작품함. 낭독 이름은 예전 카드와 같음("업적 도감, m개 중 n개, 받을 보상 k개")
- **별과 보물**: 코인 잔액 + "이번 주 +n"(월요일부터 번 코인) · 모은 별/최대(월드맵 `stage.stars`와 같은 합, 퀴즈 포함)와 연 보물상자는 한 줄(`.pf-sums`, P13-23) · 스테이지별 별 막대(`ProgressBar sm reward`) + 상자 아이콘(열었음·열 수 있음·모으는 중은 흐리게), 잠긴 스테이지는 흐리게
  - **월드별 접기 (B140)**: 스테이지 줄은 월드(그림책 N권 · 앱 월드 이름, 번호는 책장과 같음, 준비 중 월드는 뺌)마다 `<details>` 하나. 지금 모험 중인 월드(`getWorldStatuses().current`)만 펼치고, 나머지는 접힌 줄 = "그림책 N권 이름" · (잠긴 월드는 자물쇠 "잠김") · 별 합계 n/m · 꺾쇠(펼치면 90°). 줄 사이 가는 선, 줄 높이 44px. JS 없이 Tab·Enter·Space와 낭독기 "펼침/접힘"(랜딩 FAQ와 같은 방식). 21줄이 다 펼쳐져 오른쪽 열이 약 650px 길던 것을 맞춤 — e2e `profile.spec` 1280(펼침·키보드·두 열 높이 차 < 320px), 시각 회귀 `profile-treasure-*`(카드만, 펼친 1권 + 접힌 2·3권)
- **연출**: 반복 없음. XP 막대만 들어올 때 채워 오름(진행바 규칙)
- **카탈로그**: "프로필" 절(`#profile`) — 머리 3종(보통·큰 칭호·최고 레벨), 달력(잔디·방패·출석 / 빈 달), 모험 기록(퀴즈 있음·없음), 내 모음, 별과 보물. e2e `profile.spec.ts`(360 한 열·오늘 칸 낭독·도감 링크 / 1280 두 열, 넘침 없음)

## 13-12. 상점 `ShopScreen` · 아이템 그림 `ShopItemArt` · 구매 축하 `PurchaseCard` (P9-02)

`/shop`(로그인, 동적 렌더). 코드 `src/components/shop/ShopScreen.tsx`(클라이언트)·`ShopItemArt.tsx`(훅 없음, 카탈로그 `#shop` 썸네일과 공용)·`shop.css`(`.shop-*`), 화면 규칙은 순수 함수 `src/lib/shop/shopView.ts`(`itemState`·`lookWith`·`ownedItems`·`wearWords`·`SHOP_ERROR_TEXT`, 단위 테스트). 첫 상태는 서버 `shop_status`, 쓰기는 `src/lib/shop/api.ts` 헬퍼(`/api/shop/*`)만.

- **틀**: 위 "← 월드맵" + 지갑 `HudCounter coin`. 360 한 열(간판은 낮은 가로형: 왼쪽 이름·입은 것, 오른쪽 작은 무대) → 768부터 왼쪽 18rem(1024+ 20rem) 간판이 붙어 따라오고 오른쪽 진열대
- **간판**: 초록·옅은 초록 줄무늬 차양(아래 반원 물결 — mask) · "파이뱀 상점"(Jua) · 지금 입은 것 이름 알약(없으면 "아직 안 꾸몄어요") · 거울 무대(따뜻한 조명 면 `w3-soft` + 바닥 타원, 라이브 `PybaemRig`(받기 전엔 같은 모습 정지 그림) + 펫은 오른쪽 발치 `.mascot-bob`). 입으면 `happy` 1.6초. 시트가 열리면 거울 리그는 멈춤
- **탭**: `SegmentedTabs` "상점 | 내 옷장 N" → 상점은 종류 탭(코스튬·펫·프레임·공책·소모품, 옅은 초록 엄지 + 초록 테, 640 미만 아이콘 위·글자 아래) + 한 줄 소개. 옷장은 가방(황금키 n개 — 상한 없음 B72 · 방패 n/2) + 종류별 가진 것, 비면 생각하는 파이뱀 + "상점 둘러보기"
- **칸**(자동 채움 최소 9.25rem — 360 2열, 1280 4열): 진열 면(희귀도 면 색 + 받침 타원) 위 그림(코스튬 = 그 조각만 입힌 `PybaemStatic` 96 · 펫 `PetArt` · 프레임 = 내 아바타 + 고리(새싹 잎·별·물결) · 공책 = 줄 번호 칸 + 색 막대 세 줄 · 소모품 `RewardIcon`) · 왼쪽 위 희귀도 알약(희귀 = 하늘빛 테, 전설 = 금색 면 + 반짝 아이콘) · 이름 · 가격(코인 + Jua, 모자라면 흐리게) 또는 상태 알약(가지고 있어요 · 입는 중(초록, 칸 초록 테 + 오른쪽 위 체크) · 이번 주 샀어요 · 가득 찼어요). 칸 전체 한 버튼, 이름 "마법사 모자, 희귀, 600코인". 전설은 full 에서만 빛 줄기 3.6초(transform), 누름·hover 는 minimal·동작 줄이기 없음
- **시트**(`Sheet`, 모바일 바텀시트·768+ 가운데): 그림 = 미리 입어 보기 무대(지금 입은 것 위에 그 물건 덮어 입힘 `lookWith`, 펫은 옆, 금색 "미리 보기" 꼬리표 — 이미 입었으면 없음) 또는 큰 그림 · 이름 · 희귀도·종류(소모품은 가진 수) · 설명 · 소모품 한도 줄. 버튼: 사기(`primary`, "600코인으로 사기") → **구매 확인**(금색 면 영수증: 가격 · 지금 코인 · 점선 · 사고 나면 남는 코인, `reward` "살래요!" + `ghost` "다시 생각할래요") / **코인 부족**(모자란 수 + 모으는 방법 4칸(퀘스트·오늘의 미션·출석 도장·업적 코인) + "코인 모으러 가기" → 월드맵) / 입기·벗기(종류 말씨: 입기·벗기 · 데려가기·집에 두기 · 두르기·빼기 · 쓰기·그만 쓰기) / 이번 주 샀음(다음 월요일 날짜)·가득 참 안내. 서버 거절은 `role=alert` 빨간 면 아이용 문구
- **구매 연출**: 사면 시트를 닫고 축하 시퀀서 `purchase` 단계(`PurchaseCard`, `useWorldCelebration`): 희귀도 색 빛살 원(`repeating-conic-gradient` + 둥근 mask, 1회 회전하며 퍼짐) → 산 물건을 입은 파이뱀 기쁨 점프(`CelebrationMascot` costume·palette)·펫 톡, 아니면 흰 원 안 큰 그림 · 반짝이 셋 · "희귀 물건" 머리글 · 이름 · 설명 · 쓴 코인·남은 코인 알약. 컨페티 badge · 효과음 chest, 연출 단계·동작 줄이기·건너뛰기는 `.cel-*` 규칙 그대로. 버튼 "바로 입기"(상점이 주는 `PurchaseWearContext`로 장착, 실패하면 카드에 문구 + "나중에"로 초점) · "나중에 입을래요"(자동 넘김 없음) / 소모품 "좋아요!"(5초)
- **낭독**: 결과 한 줄 aria-live("파티 고깔을 샀어요. 남은 코인 1,090개." / "동글 안경 입기 완료!"), 입기 결과는 토스트(good)도. 무대 이름 "지금 내 모습"·"○○을 입어 본 파이뱀"
- **불러오기·오류**: `shop/loading.tsx` 뼈대(간판 + 탭 + 칸), 서버가 못 읽으면 슬픈 파이뱀 + "상점 문을 열지 못했어요" + "다시 열기"(`GET /api/shop`)
- **카탈로그**: "상점 화면" 절(`#shop-screen`) — 가짜 서버 상점(사고 입어 보기까지), 코인 모자란 아이, 오류 상태, 구매 카드 3종(희귀 코스튬·전설 펫·소모품). e2e `shop.spec.ts`(360 코인 칩·1280 상점 칩 → 구매 → 바로 입기 → 서버 반영 → 옷장에서 벗기), `design-catalog.spec.ts` "상점 화면 (P9-02)"

## 13-13. 이용권 잠금 시트 `PassLockSheet` · 몸통 `PassLockPanel` · 안내 화면 `PassLockScreen` (P14-15)

코드 `src/components/access/`, 모양 `passLock.css`(`.pl-*`), 문구 `copy.ts`. 계획서 B막 "잠금 시트" + §12-Q104 ③. **가격·결제 버튼은 없다**(§2.6 아이 화면에는 결제 없음 — 가격은 보호자용 `/pricing`에만).

- **틀**: 공통 `Sheet`(768px 미만 바텀시트, 이상 가운데 대화 상자). `media` = 파이뱀(정지 리그 `encourage`, 월드 옅은 원) + 먹색 알약 "🔒 N단계 …"(누른 곳), 제목 = 파이뱀 말 "여기부터는 이용권이 있으면 갈 수 있어요", 설명 = "지금까지 모은 별, 코인, 작품은 그대로 내 거예요."
- **참여코드**: 입력창 + "코드 넣기" 한 줄(좁으면 버튼이 아래). 입력하면서 대문자 `XXXX-XXXX`(`formatAccessCodeInput`, 4글자에선 하이픈을 안 붙여 지우기가 걸리지 않음). 형식이 틀리면 요청 없이 "코드를 다시 확인해 볼까요?", 그 밖은 API 문구(`REDEEM_MESSAGES`) 한 줄(`role=status`, 주의 글자). 성공 = 초록 글자 "이용권이 생겼어요! M월 D일까지…" + 입력창 옅은 초록 면 + 버튼 "열렸어요" + 짧은 컨페티(뱃지 세기, `fireConfetti`라 연출 단계·동작 줄이기를 따름) + 효과음 `unlock` → 1.6초(움직임 줄이면 0.8초) 뒤 `router.refresh()`로 화면이 열림
- **보호자님께 보여 주기**: 위 묶음과 1px 선으로만 나눔(상자 없음). QR(`/pricing/qr.svg`, 서버가 빌드 때 만든 SVG — 흰 바탕·검은 칸 그대로, 26rem 미만은 위로) | 설명 + 카카오톡(키가 있을 때, 글 템플릿 — 실패하면 주소 복사)·보내기(`navigator.share`가 있을 때)·주소 복사(`window.location.origin` + `/pricing`)
- **안내 화면**(`PassLockScreen`/`PassLockCard`): 이용권 범위 퀘스트 주소로 바로 왔을 때(404·월드맵 돌려보내기 대신)와 실력 확인 퀴즈 페이지. 흰 카드 한 장에 같은 머리·몸통 + "지도로 돌아가기". 실력 확인 퀴즈 시작 API가 `pass_required`(403)면 퀴즈 화면 안에서 같은 몸통
- 반복 연출 없음. 시트 등장은 공통 Sheet 규칙

**대표 상태**: 카탈로그 "월드 지도" 절 `pass-lock-demo`(노드 잠김·이용권 잠금 비교, 시트 열기, 잠긴 책 안내, 안내 카드), "월드 책 표지"의 이용권 책 2종, 축하 절의 무료 완주 카드·묶음(`free_complete`, 스테이지 카드 다음 맨 끝 — 스테이지 카드 주 버튼은 "다음").

## 13-14. 이용권 상태 `PassStatusPanel` · HUD 체험 칩 · 만료 카드 `PassExpiredCard` · `/redeem` (P14-16)

코드 `src/components/access/`(모양 `passLock.css` `.ps-*`·`.pe-*`, 문구 `copy.ts`), HUD 칩은 `WorldHud`(`.wh-trial`). 계획서 B막 "설정 > 이용권"·"체험 중 HUD" + §12-Q104 ①. 가격·결제 없음.

- **설정 > 이용권**(`/settings#pass`, 설정 맨 위 — 관리자 안내 "설정 > 이용권에 코드 입력"의 목적지): 설정 절과 같은 흰 카드 + 제목(`Ticket`) "이용권". 상태 줄(Jua) = "무료로 모험하고 있어요" / "체험하고 있어요" + 초록 알약 D-n / "이용권이 있어요" + 한 줄("M월 D일까지 모든 책을 펼칠 수 있어요", 마지막 날 KST, 올해가 아니면 연도). 그 아래 1px 선 + 잠금 시트 몸통(`PassLockPanel`) 그대로 — 코드 입력 UI 를 따로 만들지 않음. 체험을 이미 쓴 학생(본인 `entitlements`에 참여코드 줄)은 코드 칸 대신 상태 줄의 "체험은 한 번만…" 안내. 보호자님께는 이용권이 없거나 7일 안에 끝날 때만. 못 읽으면 "이용권을 확인하지 못했어요" + 몸통 그대로
- **D-n**: n = 마지막 날까지 남은 날(오늘 빼고) = `daysLeft − 1`, 마지막 날은 "오늘까지". HUD 는 체험이고 n ≤ 3 일 때만(`trialHudDays`) 작은 칩(`Ticket` + "D-3"/"오늘까지", 기본 칩 면 — 금색 아님) → `/settings#pass`. 이름 "체험 마지막 날까지 n일 남았어요, 이용권 보기". 반복 연출 없음, 등장은 HUD 그대로
- **만료 첫 방문 카드**(월드맵 맨 위, 소급 보상 카드 위): 출석 카드 쪽지(`.at`, 등장 한 번 — 연출 단계별, 동작 줄이기 없음) 안에 파이뱀(정지 `encourage`, 옅은 원) | "체험이 끝났어요"(그 밖 이용권은 "이용권 기간이 끝났어요") + "지금까지 모은 별, 코인, 작품은 그대로 내 거예요. 무료 스테이지는 계속…". 버튼 "알겠어요"(보조) · "보호자님께 보여 주기"(체험을 썼으면) 또는 "참여코드 넣기" → 잠금 시트(제목 "이용권이 있으면 모든 책을 펼칠 수 있어요"). **한 번**: 화면에 반쯤 보인 순간(IntersectionObserver — 지도가 지금 위치로 스크롤해도) 서버 본 기록(`users.settings.pass.expiredSeen` = 그 ends_at, 00065 — 기기와 무관, 닫기를 기다리지 않음). 이 방문 동안은 첫 값을 붙잡아 다른 쓰기의 새로 받기에도 남음. `feedback` 자리 = P14-18 학생 피드백
- **`/redeem?code=`**: 로그인 필요. 잠금 안내 화면과 같은 흰 카드("참여코드 넣기") + 상태 몸통, 코드는 정규화해 채우기만(자동 제출 없음), 형식이 틀리면 빈 칸 + 주의 글자 한 줄. 통과하면 결과 문구 아래 "모험 지도로 가기". 비로그인·온보딩 전에는 미들웨어 쿠키(`pyroad-redeem`, 1시간)가 코드를 들고 있다가 `/world` 도착 때 되돌림

**대표 상태**: 카탈로그 "월드 지도" 절 `pass-status-demo-section`(무료 · 체험 씀 · 체험 D-5 · 곧 끝나는 이용권), `pass-expired-demo-section`(체험 끝 · 유예 이용권 끝), "월드맵 HUD"의 체험 D-3·오늘까지.

## 14. 지금 앱에 적용한 곳 (화면 개편은 Phase 4~6)

| 컴포넌트 | 사용처 |
|---|---|
| Button | 온보딩 단계 버튼·다른 이름 추천·튜토리얼(P3-11), 실행·멈추기·실행기 다시 불러오기·다음 퀘스트로(CodePanel·QuestWorkspace), 힌트·황금키(ConversationPanel), 축하 CTA(`celebration-cta`), 월드맵 이어하기(`ContinueButton`, P5-10), 랜딩 로그인 CTA(`LoginSheetButton`: 헤더 "로그인"·히어로 "모험 시작하기"), 인앱 브라우저 안내, 설정 저장, 계정 관리, 신고·삭제 대화 상자, 게시판·공지·댓글 등록 |
| IconButton | HUD 소리 토글(`SoundToggle`)·메뉴(`WorldHud`), 시트·토스트 닫기 |
| Card | 계정 관리 (프로필은 §13-11 `.pf-card`) |
| AlertDialog | 신고, 글·공지 삭제, 리셋·탈퇴(2단계) |
| Modal | 인앱 브라우저 안내(포커스 가두기·Esc 생김) |
| Sheet | 랜딩 로그인 시트(`LoginSheet`, P3-05), 월드맵 스테이지 차례 시트(`StageSheet`, P5-06), 월드맵 HUD 메뉴(P5-07) |
| Toast | 잠긴 스테이지 안내(B38), 월드맵 잠긴 노드 누름 안내(P5-04), HUD 불꽃·곧 열려요 쪽지(P5-07), 잠금 해제 문구(P5-05) |
| SegmentedTabs | 퀘스트 모바일 이야기/코드/결과 |
| ProgressBar | 프로필 머리 XP 막대·업적·스테이지별 별, 스테이지 차례 시트 진행 요약 |
| LevelSeal · useCountUp | 퀘스트 상태바 |
| SpeechBubble | 튜터 대사·스트리밍·생각 중 |
| RewardIcon | 황금키 버튼·남은 개수, 황금키 확인 카드 |
| Tooltip | 힌트·황금키 안내 |

## 15. 뒤로 가기 `BackLink` (B100)

`src/components/ui/back-link.tsx`. 화면 맨 위 왼쪽 "‹ 월드맵" — `ChevronLeft` + 갈 곳 이름만(“…으로”·밑줄 없음), 초록 글자 600, 높이 `min-h-touch`(48px). 바로 아래 제목은 `font-display text-h2`(Jua). Tailwind 유틸리티만 써서 새 CSS가 없다.

- 쓰는 곳: 상점·프로필(자랑 카드·작품함)·업적 도감·갤러리(상세·검토)·월드 선택 책장·설정·게시판(목록·상세·글쓰기·수정)·공지(목록·상세·작성·수정)
- 앱 머리 줄(퀘스트 `QuestHeader`·오늘의 퀴즈·실력 확인 퀴즈)도 같은 `BackLink`에 `className`으로 글자 크기만 줄여 씀(B122). 퀘스트 머리는 단계 경로가 붙은 빵부스러기 줄이라 1024px 미만은 "N단계"만, 넓으면 "N단계: 스테이지 이름"
- 보호자 동의 화면(`GuardianConsentFlow`)의 "‹ 돌아가기"는 갈 곳이 정해지지 않아(`history.back`) 링크 대신 같은 클래스의 `<button>`(B144)
- 쓰지 않는 곳: 법률 문서(서비스 이름 + 문서 사이 이동 줄)
- 카탈로그 `#back-link`

## 16. 화면 폭 두 단계 (B142)

1280에서 화면마다 내용 폭이 480~1120px로 제각각이던 것 중 **읽는 화면**을 하나로: 게시판(목록·상세·글쓰기·수정)·공지(목록·상세·작성·수정)·설정은 `mx-auto max-w-lg … md:max-w-2xl` — 768부터 내용 640px(본문 16px 한글 한 줄 약 38~40자, 카드 안쪽 여백 빼고. 한글 읽기 폭 35~45자 안). 360은 그대로(`max-w-lg` 32rem 안의 화면 폭).

**격자 화면**(상점·책장·월드맵 992 `max-w-5xl`, 갤러리 1120 `max-w-6xl`, 프로필·작품함·자랑 카드 864 `max-w-4xl`, 업적 도감 736 `max-w-3xl`)은 아직 셋 이상 — 격자 칸 수·두 열 짜임이 폭에 맞춰져 있어 바꾸면 화면별 레이아웃을 다시 봐야 해서 v1.0에서는 그대로(계획서 B142 "보고만"). 새 화면은 읽는 화면이면 위 클래스, 격자면 `md:max-w-5xl`을 기본으로.

**읽는 본문 (B145)**: 공지·게시판 글 본문은 `text-body`(17px·줄 간격 1.7, 법률 문서 본문과 같은 토큰). 공지 본문은 `NoticeBody`(`src/components/notice/`, 서버 컴포넌트 — react-markdown이 클라이언트 JS에 실리지 않음)로 관리자 글의 `###` 소제목(Jua 아닌 본문 굵은 글씨)·`- ` 목록(들여쓰기·항목 간격 8px)·굵게·링크(http(s)·mailto만, 법률 문서 인라인 링크와 같은 밑줄 초록 + 초점 링)를 그리고, 옛 일반 텍스트 공지의 줄바꿈 한 번은 `pre-line`으로 살린다. raw HTML·그림·표는 그리지 않음. 게시판(학생 글)은 일반 텍스트 그대로. 카탈로그 `#notice-body`.

## 17. 불러오는 중 자리표시 `loading.tsx` (B141)

라우트 전환 동안 보이는 자리표시는 **그 화면 틀과 같은 모양**이라 실제 화면이 그려질 때 자리가 크게 바뀌지 않게: 면은 `bg-surface` + `shadow-card`(테두리 없음, 반경 20), 자리 칸은 `bg-surface-2` 알약·둥근 칸. 반복은 투명도만(`animate-pulse`, `reduced:animate-none` — 모션 허용 목록 `pulse`). `role="status"` 숨은 글 한 줄 + `aria-busy`.

- `(protected)/loading.tsx` 기본: 위 줄(‹ 뒤로 · 코인 칩) + 제목 + 카드 둘, 읽는 화면 폭(§16) — 설정·게시판·오늘의 퀴즈·실력 확인 퀴즈
- `profile/loading.tsx`: 프로필 틀(`.pf` 두 열, 864px) — 머리 카드 + 왼쪽 달력·기록 / 오른쪽 업적·자랑 카드·작품함·별과 보물 자리. 자랑 카드·작품함·업적 도감도 이것
- `world/loading.tsx`(책장 `worlds/`도 같은 것): 위에 붙는 HUD 띠(`.wh`와 같은 면·아랫선·폭) + 지도 머리 + 지도 카드(1024px 미만 세로 3:4, 넓으면 5:3)
- `quest/[questId]/loading.tsx`: 머리 줄 + 책 카드(1024px 이상 두 쪽) + 아래 레벨 줄
- 상점·갤러리는 자기 것(P9-02·P11-07)
