/**
 * 이용권 상품·체험·유예 값 (§12-Q94·Q95·Q97). 값을 바꿀 때는 여기만. 자동 갱신은 없음(정기결제 아님).
 * 서버 화면(`/pricing`)에서만 읽는다. 학생 화면·클라이언트 컴포넌트는 import하지 않는다
 */
import 'server-only';

export interface PassProduct {
  months: number;
  /** 원 */
  price: number;
}

export const PASS_PRODUCTS: readonly PassProduct[] = [
  { months: 3, price: 29_000 },
  { months: 12, price: 79_000 },
];

/** 참여코드 체험 (학생 한 명당 한 번) */
export const TRIAL_DAYS = 14;

/** 약관 시행일 전 가입자에게 시행일부터 그대로 열어 두는 날수 (`legacy` 이용권, 시행일 = 공지일 + 30일 §12-Q105) */
export const LEGACY_GRACE_DAYS = 30;

/** 한 달로 나눈 값. 실제보다 싸 보이지 않게 10원 단위로 올림 */
export function monthlyPrice({ months, price }: PassProduct): number {
  return Math.ceil(price / months / 10) * 10;
}

/** "29,000원" */
export const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
