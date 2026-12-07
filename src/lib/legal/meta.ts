/**
 * 약관·개인정보처리방침의 운영자 정보와 버전 (P3-14, §12-Q37).
 *
 * 버전은 문서를 고칠 때마다 날짜(YYYY-MM-DD)로 올린다. 온보딩(P3-11)·보호자 동의(P3-15)는 동의할 때의 버전을
 * 기록하므로(`agreements.ts`), 버전이 바뀌면 다시 동의를 받을지 그 화면에서 판단할 수 있다.
 * 개정할 때는 같은 커밋에서 `terms.ts`·`privacy.ts`의 `history`에 한 줄을 더한다.
 */
import { resolveSiteUrl } from '@/lib/seo/site';

/** 운영자 = 개인정보 보호책임자 (개인 개발자, §12-Q37) */
export const LEGAL_OPERATOR = {
  serviceName: 'pyRoad',
  /** canonical·sitemap과 같은 값 (`NEXT_PUBLIC_SITE_URL`, P14-01) */
  serviceUrl: resolveSiteUrl(),
  name: '유기홍',
  kind: '개인 개발자',
  email: 'sguys99@gmail.com',
} as const;

// 이전 판의 시행일(이력): 약관 2026-11-16(v0.9 작품 갤러리), 처리방침 2026-11-18(v1.0 자체 점검). 각 문서의 `history`에 남아 있다.
// 그때도 다시 동의는 받지 않았다(기존 동의 기록은 예전 버전 그대로, 새 가입·보호자 동의부터 새 버전으로 기록).

// v1.4 이용권 개정(P14-21, §12-Q97): 약관 제11조(무료 범위·이용권·참여코드 체험)·부칙(기존 이용자 30일 유예)과
// 처리방침(이용권·참여코드 사용 기록·베타 의견). 공지 먼저, 30일 뒤 배포(§12-Q105): 개정 공지일 N, 시행일 = v1.4 배포일 = N + 30일
// — 두 문서가 같은 날. 기존 회원 legacy 이용권은 시행일 + 30일(LEGACY_PASS_END_DATE) 0시 KST까지.
// 다시 동의는 받지 않는다(판단 근거와 질문: docs/legal/v1.0-review-questions.md F절).
// TODO(v1.4 런북 1절, 공지일에): 아래 날짜를 시행일(공지일 + 30일)로 바꾸고 PASS_TERMS_DATE_CONFIRMED = true 로.
//   legacy 이용권 SQL 은 운영 묶음을 만들 때 이 값을 그대로 읽고(scripts/release/build-release-sql.mjs), 공지 문안
//   docs/release/v1.4-notice.md 의 날짜는 손으로 맞춘다. 확정 전에는 Vercel Production 빌드가 실패한다(postbuild `scripts/release/check-legal-date.ts`)
/** v1.4 개정 시행일 = 배포일 (YYYY-MM-DD). 공지일 = 시행일 = 배포일 2026-12-02(사용자 결정 — 이용자가 없어 공지 기간을 두지 않음, §12-Q108). 이 줄 형식을 바꾸면 build-release-sql.mjs passTermsDate 도 */
export const PASS_TERMS_DATE = '2026-12-02';
/** 위 날짜를 실제 배포일로 확정했는지 */
export const PASS_TERMS_DATE_CONFIRMED: boolean = true;

/**
 * 두 문서의 지금 판 = 시행일 (YYYY-MM-DD, 두 문서 같은 날). v1.4 개정(PASS_TERMS_DATE) 뒤 탈퇴·기록 지우기 경로를
 * "프로필 → 계정 관리"에서 "설정 → 계정 관리"로 고친 판(B151, 내용 변경 없는 경로 정정이라 공지 기간 없이 — 사용자 결정).
 * legacy 이용권·부칙 날짜는 계속 PASS_TERMS_DATE.
 * 2026-12-07: 약관 제11조 무료 범위를 "1권 1~3단계"에서 "1권 1단계 퀘스트 3개"로 줄인 판(P14-27, §12-Q109 — 이용자가 없어 공지 기간 없이,
 * 사용자 결정). 처리방침은 내용 변경 없이 판만 맞춤
 */
const LEGAL_DOCS_DATE = '2026-12-07';
/** 이용약관 버전 (동의 기록에 남음) */
export const TERMS_VERSION = LEGAL_DOCS_DATE;
/** 개인정보처리방침 버전 */
export const PRIVACY_VERSION = LEGAL_DOCS_DATE;
export const TERMS_EFFECTIVE_DATE = LEGAL_DOCS_DATE;
export const PRIVACY_EFFECTIVE_DATE = LEGAL_DOCS_DATE;

/**
 * 시행일 전에 가입한 이용자에게 이용권 범위 잠금(약관 제11조 제2항)을 적용하기 시작하는 날 = 시행일 + 30일
 * (`LEGACY_GRACE_DAYS`, 테스트가 대조. products.ts 는 server-only 라 여기서 import 하지 않음).
 * `legacy` 이용권의 ends_at 은 이 날 0시(KST)
 */
export const LEGACY_PASS_END_DATE = addDays(PASS_TERMS_DATE, 30);

/** 법적 고지 페이지 (비로그인 열람, 정적 렌더 — `src/lib/security/csp.ts`의 STATIC_PAGE_PATHS) */
export const LEGAL_LINKS = [
  { href: '/terms', label: '이용약관' },
  { href: '/privacy', label: '개인정보처리방침' },
  { href: '/licenses', label: '오픈소스 고지' },
] as const;

export type LegalPath = (typeof LEGAL_LINKS)[number]['href'];

/** "2026-12-08" + 30 → "2027-01-07" (UTC 날짜 계산이라 시간대와 무관) */
function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "2026-11-06" → "2026년 11월 6일" (시간대와 무관한 문자열 변환) */
export function formatLegalDate(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return date;
  return `${m[1]}년 ${Number(m[2])}월 ${Number(m[3])}일`;
}
