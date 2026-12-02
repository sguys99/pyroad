import { z } from 'zod';
import { GUARDIAN_TOKEN } from '@/lib/guardian-report/report';

/**
 * 베타 설문 (P14-18, 계획서 B막 "베타 피드백·지표"). 서버(API)·클라이언트(설문 화면)가 같이 읽는 값.
 * 표 `beta_feedback`(00066)의 CHECK 와 같은 규칙: 만족도 1~5, 지불 의향 4택(보호자만), 한 줄 의견 ≤ 500자(보호자만, 선택).
 * 지불 의향의 금액 글자는 서버 전용 `products.ts`에서 만든다(`betaFeedbackServer.ts`) — 여기에는 값만
 */

export const BETA_COMMENT_MAX = 500;

/** 지불 의향: `3m`·`12m`은 `PASS_PRODUCTS`의 개월 수 */
export const WILLINGNESS = ['none', '3m', '12m', 'other'] as const;
export type Willingness = (typeof WILLINGNESS)[number];

/** 체험 며칠째부터 보호자 설문을 받는지 (계획서: 체험 10일째부터·만료 뒤) */
export const SURVEY_FROM_TRIAL_DAY = 10;

const satisfaction = z.number().int().min(1).max(5);

/**
 * 보내는 몸통. textarea `maxLength`와 같은 UTF-16 길이로 재므로 통과하면 DB char_length(코드 포인트) ≤ 500 도 늘 참.
 * 빈 의견은 없음(null)으로
 */
export const betaFeedbackSchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('student'), satisfaction }).strict(),
  z
    .object({
      role: z.literal('guardian'),
      token: z.string().regex(GUARDIAN_TOKEN),
      satisfaction,
      willingness: z.enum(WILLINGNESS),
      comment: z
        .string()
        .trim()
        .max(BETA_COMMENT_MAX)
        .transform((s) => s || null)
        .nullish(),
    })
    .strict(),
]);
export type BetaFeedbackBody = z.infer<typeof betaFeedbackSchema>;
export type BetaRole = BetaFeedbackBody['role'];

export type BetaFeedbackError =
  | 'bad_request'
  | 'too_long'
  | 'moderation'
  | 'unauthorized'
  | 'gone'
  | 'closed'
  | 'already'
  | 'rate_limited'
  | 'server';

/** 보호자께는 존댓말, 학생에게는 쉬운 말 */
export const BETA_MESSAGES: Record<
  BetaRole,
  Record<BetaFeedbackError, string>
> = {
  guardian: {
    bad_request:
      '보내 주신 내용을 확인하지 못했습니다. 페이지를 새로 고친 뒤 다시 보내 주세요.',
    too_long: `의견은 ${BETA_COMMENT_MAX}자까지 적을 수 있습니다.`,
    moderation: '다른 표현으로 바꿔 적어 주시겠어요?',
    unauthorized: '이 리포트 링크는 열 수 없습니다.',
    gone: '이 리포트 링크는 열 수 없습니다.',
    closed: '지금은 설문을 받지 않습니다.',
    already: '오늘은 이미 보내 주셨어요. 감사합니다.',
    rate_limited: '잠시 뒤에 다시 보내 주세요.',
    server: '지금은 저장하지 못했습니다. 잠시 뒤에 다시 보내 주세요.',
  },
  student: {
    bad_request: '보낸 내용을 이해하지 못했어요. 다시 골라 볼까요?',
    too_long: '보낸 내용을 이해하지 못했어요. 다시 골라 볼까요?',
    moderation: '보낸 내용을 이해하지 못했어요. 다시 골라 볼까요?',
    unauthorized: '로그인이 필요해요.',
    gone: '로그인이 필요해요.',
    closed: '지금은 받지 않아요.',
    already: '오늘은 이미 알려 줬어요. 고마워요!',
    rate_limited: '잠시 뒤에 다시 해 볼까요?',
    server: '앗, 지금은 보내지 못했어요. 잠시 뒤에 다시 해 볼까요?',
  },
};

/** 개인정보가 걸렸을 때 보호자께 (게시판 필터의 personal_info·contact) */
export const GUARDIAN_PERSONAL_INFO =
  '전화번호, 주소, 이메일, 학교 같은 개인정보는 빼고 적어 주세요.';

/** 학생 만료 카드: 이모지 5개 = 만족도 1~5 (글자 라벨이 낭독·툴팁) */
export const STUDENT_FACES = [
  { value: 1, emoji: '😢', label: '별로였어요' },
  { value: 2, emoji: '😕', label: '조금 아쉬웠어요' },
  { value: 3, emoji: '🙂', label: '괜찮았어요' },
  { value: 4, emoji: '😄', label: '재미있었어요' },
  { value: 5, emoji: '🤩', label: '정말 재미있었어요' },
] as const;
