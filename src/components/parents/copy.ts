/**
 * 보호자 안내 `/parents` 문구 (P14-06). 랜딩 보호자 섹션(`landing/sections/parents/parents.ts`)의 방식 그대로:
 * 보호자께 하는 말이라 존댓말, **모든 문장은 지금 코드·문서로 확인한 사실만** 쓰고 근거를 문장 위 주석에 둔다. 바뀌면 같이 고친다.
 * - 개수·시간은 콘텐츠 생성물과 코드 상수에서 온다 (글자로 적지 않음)
 * - 이용권이 꺼져 있는 동안(B막 전) 가격·이용권·참여코드를 말하지 않는다. "무료로 시작"만
 * - 랜딩 FAQ와 같은 질문·답을 되풀이하지 않는다 → FAQPage 구조화 데이터도 없음(FAQ는 랜딩 한 곳)
 */
import { GRADE_LEVEL } from '@/lib/curriculum/copy';
import { CURRICULUM, type CurriculumWorld } from '@/lib/curriculum/curriculum';
import { CONSENT_GRACE_DAYS } from '@/lib/consent/status';
import type { GuardianReport } from '@/lib/guardian-report/report';
import { DAILY_QUIZ_COUNT } from '@/lib/quest/dailyQuiz';
import { REST_AFTER_MS, REST_MS, SNOOZE_MS } from '@/lib/rest/restTimer';

const minutes = (ms: number) => ms / 60_000;
const REST_AFTER = minutes(REST_AFTER_MS);

export const PARENTS_META = {
  title: '집에서 시작하는 초등학생 파이썬, 보호자 안내',
  // 아래 본문을 줄인 말 (배우는 내용·휴식·안전·리포트·시작 순서가 이 페이지에 있음)
  description:
    '초등학생 코딩 교육을 집에서 시작하는 보호자를 위한 안내예요. 파이썬으로 무엇을 배우는지, 한 번에 얼마나 하는지, 안전 원칙과 주간 리포트, 시작하는 순서를 적었어요.',
} as const;

export const HERO = {
  heading: '집에서 시작하는 초등학생 파이썬',
  // 이 페이지의 절 제목 그대로 · Pyodide 브라우저 실행 (랜딩 LETTER learning)
  lead: '아이가 그림책 지도를 따라 걸으며 진짜 파이썬 코드를 써요. 옆에서 지켜보실 어른을 위해 배우는 내용과 안전, 집에서 시작하는 순서를 이 쪽에 모았어요.',
} as const;

/** 첫 화면의 차례. 왼쪽은 절 제목, 오른쪽은 한마디 답 */
export const TOC = [
  // content/ 생성물의 월드 수
  {
    id: 'learn',
    q: '무엇을 만들며 배우나요',
    a: `그림책 ${CURRICULUM.length}권`,
  },
  // restTimer.ts REST_AFTER_MS (P8-12)
  {
    id: 'day',
    q: '한 번에 얼마나 하나요',
    a: `${REST_AFTER}분이면 쉬자고 권해요`,
  },
  // 처리방침 2: 다른 이용자에게 공개되는 정보는 닉네임과 캐릭터뿐
  {
    id: 'safe',
    q: '누가 무엇을 볼 수 있나요',
    a: '친구에겐 닉네임과 파이뱀',
  },
  // P9-15 guardian_report: 학생이 설정에서 만든 비공개 링크
  { id: 'report', q: '한 주 공부를 어떻게 보나요', a: '아이가 보낸 비밀 링크' },
  // Pyodide 자체 호스팅, 설치 없음
  {
    id: 'start',
    q: '집에서 어떻게 시작하나요',
    a: '설치할 것이 없어요',
  },
] as const;

/* ───────────── 무엇을 배우나 */

/** 그 권에서 만드는 프로젝트 이름 (content 퀘스트 quest_type: project) */
export const projectTitles = (w: CurriculumWorld) =>
  w.stages
    .flatMap((s) => s.quests)
    .filter((q) => q.type === 'project')
    .map((q) => q.title);

export const LEARN = {
  heading: '책 한 권을 걸으면 작품이 남아요',
  // PRD 대상·튜터 프롬프트와 같은 학년(GRADE_LEVEL) · 프로젝트 퀘스트가 권마다 있음(테스트가 확인)
  lead: `${GRADE_LEVEL} 눈높이에 맞춘 글자 코딩이에요. 기초에서 시작해 권마다 배운 것을 모아 프로젝트를 완성해요.`,
  // stageOrder.ts · is_stage_unlocked: 스테이지는 순서대로 열린다 (랜딩 LETTER learning)
  order: '스테이지가 순서대로 열려서 개념을 한 단계씩 쌓아요.',
} as const;

/* ───────────── 하루 */

export const DAY = {
  heading: '한 번 앉으면 이렇게 흘러가요',
  stops: [
    {
      id: 'map',
      // 지도 화면 /world, 스테이지 순서대로 열림(stageOrder.ts), 진행 저장(처리방침 요약 "다음에 이어서 할 수 있게")
      title: '지도에서 갈 곳을 골라요',
      body: '지난번에 멈춘 곳이 지도에 남아 있어서 이어서 걸어요.',
    },
    {
      id: 'code',
      // Pyodide 브라우저 실행 · OutputPanel 에러 메시지 (랜딩 LETTER learning 두 문장)
      title: '공책에 코드를 쓰고 돌려요',
      body: '에러가 나면 메시지를 읽고 틀린 곳을 스스로 찾는 연습을 해요.',
    },
    {
      id: 'hint',
      // QuestHints MAX_HINTS 3 · 버튼으로만 · xp.ts 힌트 0회 1.5배·1회 1.25배. 황금키 확인 창: 정답 주문이 공책에 써지고 XP·뱃지 없음
      title: '막히면 힌트를 꺼내요',
      body: '힌트는 아이가 누를 때만 한 단계씩, 세 번까지 나와요. 끝내 막히면 황금키로 정답을 보고 넘어갈 수 있지만 경험치와 뱃지는 받지 못해요.',
    },
    {
      id: 'reward',
      // 약관 제11조: 보상은 학습 활동으로만, 확률형 뽑기·결제 없음
      title: '별과 코인을 모아요',
      body: '보상은 공부해야만 모여요. 코인은 돈으로 살 수 없고 뽑기도 없어요.',
    },
    {
      id: 'rest',
      // P8-12 RestReminder: 연속 40분 → "5분 쉬기"/"조금만 더 할래요"(20분 뒤 다시), 막지 않는 권유
      title: `${REST_AFTER}분이 되면 쉬자고 해요`,
      body: `이어서 ${REST_AFTER}분을 하면 파이뱀이 ${minutes(REST_MS)}분 쉬기를 권해요. 더 하고 싶다고 하면 막지 않고 ${minutes(SNOOZE_MS)}분 뒤에 다시 물어봐요.`,
    },
  ],
  // 정해 둔 분량 없음(강의 시간·일정이 없어 Course 에도 안 적음, P14-05) · dailyQuiz.ts 하루 최대 3문제(열린 스테이지) · 퀴즈 4종은 누르기만(Phase 7)
  note: `하루에 꼭 해야 하는 분량은 없어요. 바쁜 날은 휴대폰으로 오늘의 퀴즈만 풀어도 돼요. 하루에 많아야 ${DAILY_QUIZ_COUNT}문제이고, 자판 없이 눌러서 풀어요.`,
} as const;

/* ───────────── 안전 */

export const SAFE = {
  heading: '누가 무엇을 볼 수 있나요',
  columns: ['보이는 것', '보이지 않는 것'],
  rows: [
    {
      who: '다른 아이들',
      // 처리방침 2: 공개되는 정보는 닉네임과 캐릭터뿐 + 이용자가 직접 올린 게시글·갤러리 작품 (§2.6·P3-13)
      see: '닉네임과 꾸민 파이뱀, 아이가 직접 올린 게시판 글과 작품',
      hide: '실명, 이메일, 사진',
    },
    {
      who: '보호자',
      // P9-15 guardian_report(00050) 집계만, 리포트 바닥 글 "학생의 코드·질문 내용은 담지 않습니다"
      see: '아이가 보낸 비밀 링크의 한 주 공부 기록',
      hide: '아이가 쓴 코드와 질문',
    },
    {
      who: 'AI 회사',
      // §12-Q80·처리방침 요약: 기본 튜터는 준비해 둔 힌트·답, 코드·질문이 AI 회사로 가지 않음. 본인 키 등록 때만 전송(처리방침 7: 닉네임·이메일·계정 식별자는 보내지 않음)
      see: '지금은 없어요. 파이뱀은 미리 준비해 둔 힌트와 답으로 도와줘요. 설정에서 본인 AI 키를 직접 등록했을 때만 문제 내용과 아이의 코드, 질문이 그 회사로 가요.',
      hide: '닉네임, 이메일, 계정 정보',
    },
    {
      who: '광고 회사',
      // 처리방침 요약 "광고를 하지 않고, 내 정보를 다른 사람에게 팔거나 주지 않아요" · 광고·추적 쿠키 없음
      see: '없어요. 광고를 하지 않고 광고 추적 쿠키도 쓰지 않아요.',
      hide: '아이의 모든 정보',
    },
  ],
  rulesHeading: '아이와 함께 지키는 약속',
  rules: [
    // 약관 제11조 "결제, 유료 아이템, 확률형 뽑기를 제공하지 않습니다". 결제가 생겨도 보호자 쪽에만 두므로(계획서 P14-06·P14-07) "아이 화면에는"
    '아이 화면에는 결제하는 곳이 없고, 확률형 뽑기도 없어요.',
    // §12-Q80: 학생 AI 키 없이 저장된 답변. 학생 키는 선택(약관 9조 4항)
    'AI 튜터 파이뱀을 쓰려고 AI 키를 준비하실 필요가 없어요. 키 없이도 모든 퀘스트를 할 수 있어요.',
    // 약관 6조: 동의 전에는 학습 기능만
    '만 14세 미만은 보호자가 동의하기 전까지 공부만 할 수 있어요. 게시판 글쓰기와 작품 올리기, 자랑 카드, 보호자 링크는 동의한 뒤에 열려요.',
    // 약관 6조 4항 · 처리방침 5
    '동의는 언제든 철회하실 수 있고, 아이 정보의 열람이나 삭제를 요청하실 수 있어요.',
    // 약관 10조 · 처리방침 9-5 (P1-18): 금칙어·개인정보 필터, 서로 다른 3명 신고 시 자동 숨김
    '게시판 글은 금칙어와 개인정보를 걸러 내고, 서로 다른 세 사람이 신고하면 자동으로 숨겨요.',
    // 약관 10조 갤러리 3항: 정해진 스티커로만 반응
    '친구 작품에는 댓글 대신 정해진 스티커로만 응원해요.',
  ],
} as const;

/* ───────────── 주간 리포트 */

export const REPORT = {
  heading: '한 주 공부는 링크로 받아 보세요',
  body: [
    // GuardianReportSection(설정 "보호자에게 보여 주기" → 비밀 링크 만들기) · /guardian/[token] 비로그인 열람, 이번 주·지난 주(WeekTabs)
    '아이가 설정의 ‘보호자에게 보여 주기’에서 비밀 링크를 만들어 보내 드리면, 보호자는 로그인 없이 이번 주와 지난 주 기록을 보실 수 있어요.',
    // GuardianReportView: 요일별 학습·새로 익힌 내용·보스 관문·다음에 할 것 · 인쇄하기(GuardianReportActions)
    '요일마다 푼 퀘스트 수, 새로 익힌 내용, 통과한 보스, 다음에 할 퀘스트가 나오고 인쇄도 돼요.',
    // 링크는 이용자가 만들 때만 생기고 볼 때마다 학습 기록에서 계산 (처리방침 2 표). 메일·문자 발송 기능 없음
    '메일이나 문자로 보내 드리지는 않아요. 링크를 여실 때마다 그때까지의 기록이 보여요.',
    // 설정 화면 끄기·다시 만들기(DELETE·POST /api/guardian-report, 옛 링크 404)
    '아이가 링크를 끄거나 새로 만들면 전에 받으신 링크는 닫혀요.',
  ],
  caption: '리포트에 나오는 요일 그래프예요. 숫자는 예시예요.',
} as const;

/** 예시 그래프 숫자 (가짜라고 화면에 적는다). 날짜는 낭독 문구와 눈금에만 쓰는 2026-11-16(월)~22(일) */
export const REPORT_SAMPLE: Pick<GuardianReport, 'days'> = {
  days: [2, 0, 3, 1, 0, 4, 0].map((quests, i) => ({
    date: `2026-11-${16 + i}`,
    quests,
    stamp: quests > 0,
    future: false,
  })),
};

/* ───────────── 집에서 시작 */

export const START = {
  heading: '집에서는 이렇게 시작해요',
  steps: [
    {
      // 랜딩 FAQ install·device
      title: '웹 브라우저로 pyRoad를 열어요',
      body: '설치할 프로그램은 없어요. 휴대폰과 태블릿에서도 되고, 코드를 칠 때는 키보드가 있으면 더 편해요.',
    },
    {
      // 랜딩 #try TrialSection "로그인 없이 30초면 돼요" (공책의 글자를 고치고 실행)
      title: '로그인하기 전에 먼저 맛봐요',
      body: '첫 화면의 ‘30초 체험’에서 로그인 없이 코드를 고쳐 돌려 볼 수 있어요.',
      link: { href: '/#try', label: '30초 체험 해 보기' },
    },
    {
      // LoginSheet 카카오·네이버·Google만(랜딩 FAQ login) · 약관 7조 2항 다른 수단 = 다른 계정
      title: '아이와 함께 로그인해요',
      body: '카카오, 네이버, Google 계정으로 로그인하고 비밀번호는 따로 만들지 않아요. 다른 계정으로 들어오면 기록이 이어지지 않으니 처음 쓴 계정을 기억해 주세요.',
    },
    {
      // P3-15 GuardianConsentPanel "보호자님의 이름·연락처는 받지 않습니다", 나중에 하기(guardian-later) · 약관 6조 3항 30일
      title: '보호자 동의를 해 주세요',
      body: `만 14세 미만이면 같은 화면에서 보호자 동의를 받아요. 보호자의 이름과 연락처는 받지 않아요. 나중에 하셔도 되지만 ${CONSENT_GRACE_DAYS}일 안에 동의가 없으면 계정과 학습 기록을 지워요.`,
    },
    {
      // 온보딩 nickname·skin·grade(건너뛰기 가능) · 약관 7조 3항 닉네임에 실명·학교 이름 금지 · 콘텐츠 첫 퀘스트
      title: '별명을 짓고 길을 떠나요',
      body: `진짜 이름이나 학교 이름이 들어가지 않은 별명을 함께 지어 주세요. 첫 퀘스트는 “${CURRICULUM[0].stages[0].quests[0].title}”예요.`,
    },
  ],
  limitsHeading: '미리 알아 두세요',
  limits: [
    // 온보딩 학년 1~6 선택 입력 · 내용 수준 4~6학년(GRADE_LEVEL)
    `내용은 ${GRADE_LEVEL}에 맞췄어요. 더 어린 아이도 가입할 수 있지만 글을 읽고 따라 하는 곳이라 처음에는 옆에서 함께해 주세요.`,
    // PRODUCT.md: 오프라인 없음(PWA는 홈 화면 추가만)
    '인터넷이 연결되어 있어야 해요.',
    // 반응형 웹 + Phase 7 폰 퀴즈, 코드 입력 키보드(랜딩 FAQ device)
    '휴대폰은 퀴즈를 풀기에 좋고, 긴 코드는 키보드가 있는 기기에서 쓰는 편이 나아요.',
  ],
} as const;

export const CLOSING = {
  heading: '첫 퀘스트는 아이와 함께 해 보세요',
  // site.ts SITE_DESCRIPTION "무료로 시작하는" (P14-04, B막 뒤에도 맞는 말)
  body: '무료로 시작할 수 있어요. 자세한 규칙은 이용약관과 개인정보처리방침에 있어요.',
  // 이용권을 켠 뒤(B막)에만. 값·범위는 여기서 말하지 않고 /pricing 한 곳에 (P14-07)
  pricing: '무료로 볼 수 있는 범위와 이용 방법은 이용 안내에 적어 두었어요.',
} as const;
