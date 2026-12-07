/**
 * 이용 안내 `/pricing` 문구 (P14-07). 보호자께 하는 말이라 존댓말. 이용권을 켠 뒤(B막, `PASS_ENABLED`)에만 화면에 나온다(§12-Q102).
 * 근거는 계획서 "B막 설계"와 §12-Q91·Q94~Q97. P14-20에서 켜며 실제 동작(P14-13~19)과 대조했다. 약관(P14-21)·결제(C막)가 바뀌면 다시 대조한다.
 * - 값·날수는 `products.ts`, 무료 범위는 stage.yaml `free`·`free_quests`(생성물), 개수는 콘텐츠 생성물에서 온다 (글자로 적지 않음)
 * - 할인·마감을 내세우지 않는다. 한 달 값은 나눈 값일 뿐이다
 * - 환불(청약철회)은 C막에서 약관과 함께 정한다: 지금 규칙을 지어내지 않는다 (P14-24)
 */
import 'server-only';
import {
  LEGACY_GRACE_DAYS,
  PASS_PRODUCTS,
  TRIAL_DAYS,
} from '@/lib/access/products';
import {
  CURRICULUM,
  countQuests,
  type CurriculumStage,
  type CurriculumWorld,
} from '@/lib/curriculum/curriculum';

interface RangeBook {
  world: CurriculumWorld;
  stages: readonly CurriculumStage[];
  quests: number;
}

/**
 * 무료로 걷는 스테이지(무료·맛보기, quests = 무료로 끝낼 수 있는 수) 또는 이용권이 드는 스테이지(맛보기 스테이지 포함,
 * quests = 맛보기를 뺀 수)만 남긴 권
 */
function range(free: boolean): RangeBook[] {
  return CURRICULUM.map((world) => {
    const stages = world.stages.filter((s) =>
      free ? s.freeQuests > 0 : !s.free,
    );
    const taste = stages.reduce((n, s) => n + (s.free ? 0 : s.freeQuests), 0);
    const quests = free
      ? stages.reduce((n, s) => n + s.freeQuests, 0)
      : countQuests([{ ...world, stages }]) - taste;
    return { world, stages, quests };
  }).filter((b) => b.stages.length > 0);
}

export const FREE_BOOKS = range(true);
export const PASS_BOOKS = range(false);
const total = (books: readonly RangeBook[]) =>
  books.reduce((n, b) => n + b.quests, 0);
export const FREE_QUESTS = total(FREE_BOOKS);
export const PASS_QUESTS = total(PASS_BOOKS);

export const PRICING_META = {
  title: '이용 안내: 무료 범위와 이용권',
  description: `pyRoad 퀘스트 ${FREE_QUESTS}개는 무료예요. 그다음을 여는 ${PASS_PRODUCTS.map((p) => `${p.months}개월`).join('·')} 이용권의 값, ${TRIAL_DAYS}일 참여코드 체험, 이용권이 끝난 뒤의 기록을 보호자께 안내해요.`,
} as const;

export const HERO = {
  heading: '무료로 시작하고 이용권으로 이어 가요',
  // 베타 §12-Q91 · 체험 §12-Q94
  beta: `지금은 베타 기간이라 참여코드를 받은 가정이 ${TRIAL_DAYS}일 동안 체험하고 있어요.`,
} as const;

export const PASS = {
  heading: '이용권은 기간을 골라요',
  facts: [
    // has_full_access: 이용권이 있는지만 봄 (상품 구분 없음)
    '어느 것이나 열리는 곳은 같아요.',
    // §12-Q95 자동 갱신 없음
    '기간이 끝나면 거기서 끝나요. 자동으로 이어서 결제되지 않아요.',
    // §2.6 재결정(§12-Q91): 결제·가격은 보호자 화면에만
    '아이 화면에는 값도 결제도 나오지 않아요.',
    // C막 보류 (§12-Q91)
    '아직 팔지 않아요. 결제를 열 때 이 값으로 시작하려고 해요.',
  ],
} as const;

export const RANGE = {
  heading: '어디까지 무료인가요',
  // 맛보기(stages.free_quests, 00068)는 개수만 셈 — 기간 제한은 없음
  free: `처음 퀘스트 ${FREE_QUESTS}개는 로그인만 하면 기간 제한 없이 할 수 있어요. 지도에서 색을 칠한 곳에서 시작해요.`,
  pass: `그다음 퀘스트부터는 이용권으로 열어요. ${CURRICULUM.length}권 끝까지 퀘스트 ${PASS_QUESTS}개예요.`,
  // is_stage_unlocked = 진도 조건 AND (무료 OR 이용권 OR 맛보기 남음)
  order:
    '이용권이 있어도 권 안에서는 앞 스테이지를 통과해야 다음 스테이지가 열려요. 배우는 순서는 무료일 때와 같아요.',
  // B막 설계: 잠그지 않는 것
  always:
    '오늘의 퀴즈, 상점과 꾸미기, 친구 작품, 게시판, 업적은 이용권이 없어도 그대로 쓸 수 있어요.',
} as const;

export const BETA = {
  heading: '지금은 참여코드로 체험해요',
  // §12-Q91 검증 먼저(B막 결제 없음)
  lead: '이용권을 팔기 전이라, 이용권으로 여는 곳을 참여코드로 먼저 열어 볼 수 있어요.',
  // 문의 = 약관·처리방침·랜딩 바닥 글과 같은 메일(LEGAL_OPERATOR.email). 코드를 드린다는 약속은 하지 않음
  ask: '참여코드나 이용권에 대해 궁금한 점은 메일로 물어봐 주세요.',
  steps: [
    {
      // /admin/codes 발급·안내 문구 복사(P14-17, 받을 곳은 운영자뿐) · access_codes: max_redemptions·redeem_until. 코드 하나를 여러 가정이 (§12-Q94)
      title: '참여코드를 받아요',
      body: '베타에 함께하는 가정에 운영자가 코드를 나눠 드리고 있어요. 코드마다 쓸 수 있는 인원과 입력 마감이 정해져 있어요.',
    },
    {
      // P14-14·P14-16: 설정 > 이용권
      title: '아이 계정에 코드를 넣어요',
      body: '아이가 로그인하고 설정의 이용권에서 코드를 적어요.',
    },
    {
      // redeem_access_code: now() ~ now() + duration_days, user_id unique
      title: `${TRIAL_DAYS}일 동안 이용권이 있는 것과 같아요`,
      body: '코드를 넣은 때부터 날을 세요. 체험은 아이 한 명에 한 번이에요.',
    },
    {
      // §12-Q91·Q95: 체험 = 기간제, 결제 수단을 받지 않음
      title: '끝나도 돈이 나가지 않아요',
      body: '체험할 때 카드 정보를 받지 않아요. 날이 다 되면 무료 범위로 돌아가요.',
    },
  ],
} as const;

/** 랜딩 FAQ(`landing/sections/faq/faq.ts`)에 없는 질문만. FAQPage 구조화 데이터와 글자 그대로 같다 */
export const PRICING_FAQ = [
  {
    // B막 설계 "만료되면"
    id: 'keep',
    q: '이용권이 끝나면 진도가 사라지나요?',
    a: '아니요. 푼 퀘스트와 경험치, 코인, 뱃지, 업적, 만든 작품은 그대로 남아요.',
  },
  {
    // B막 설계 "만료되면": 이용권 범위만 다시 잠김(맛보기를 다 쓴 1단계도 — 00068), 생기면 그 자리에서
    id: 'expired',
    q: '이용권이 끝난 뒤에는 무엇을 할 수 있나요?',
    a: '이용권으로 열었던 곳은 다시 잠기고, 쌓아 둔 기록은 그대로예요. 새 이용권이 생기면 멈춘 자리에서 이어 가요.',
  },
  {
    // entitlements.user_id · access_code_redemptions user_id unique · 코드 하나를 여러 가정이(§12-Q94)
    id: 'siblings',
    q: '형제자매가 이용권 하나를 같이 쓸 수 있나요?',
    a: '이용권은 아이 계정 하나에 하나예요. 진도와 보상이 계정마다 따로 쌓이니 아이마다 자기 계정으로 시작해 주세요. 체험도 아이마다 한 번씩 할 수 있고, 여러 아이를 묶은 이용권은 없어요.',
  },
  {
    // §12-Q97·Q105 legacy 이용권 (시행일 + 30일, 개정 공지는 시행일 30일 전)
    id: 'legacy',
    q: '이용권이 생기기 전에 가입했으면 어떻게 되나요?',
    a: `이용권이 생긴 날부터 ${LEGACY_GRACE_DAYS}일 동안은 이용권이 있는 것과 같아요. 그 뒤에는 새로 가입한 아이와 같은 규칙이고, 쌓아 둔 기록은 그대로예요.`,
  },
] as const;

export const CLOSING = {
  heading: '무료 퀘스트부터 풀어 보세요',
  body: '아이가 재미있어하는지 먼저 보고 정하셔도 늦지 않아요.',
} as const;
