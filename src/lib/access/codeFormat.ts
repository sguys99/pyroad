// 참여코드 형식 도우미 (P14-14·16). zod 없이 — 미들웨어(§12-Q104 ① 바로가기 쿠키)도 import 해서 묶음에 zod 가 들어가지 않게 나눔

/**
 * 참여코드 형식 (P14-14). 대문자 8자, 헷갈리는 0·O·1·I·L 제외 — SQL `access_codes_code_format`(00064)과 같은 규칙.
 * 입력·바로가기 링크·관리자 화면(P14-15·16·17)이 함께 쓴다. 클라이언트에서도 import 가능(비밀 없음)
 */
export const ACCESS_CODE_RE = /^[A-HJKMNP-Z2-9]{8}$/;

/** 공백·하이픈 제거 + 대문자 (SQL `redeem_access_code`와 같은 정규화). 형식이 틀리면 null */
export function normalizeAccessCode(raw: string): string | null {
  const code = raw.replace(/[\s-]/g, '').toUpperCase();
  return ACCESS_CODE_RE.test(code) ? code : null;
}

/** 화면 표시 `XXXX-XXXX`. 정규화한 코드에만 */
export function formatAccessCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/**
 * 입력 중 글자 → 화면 값 (잠금 시트·설정, P14-15). 영문·숫자만 대문자로 8자까지, 5번째 글자부터 `XXXX-XXXX` 하이픈을 붙임.
 * 4글자일 땐 하이픈을 붙이지 않아 지우기(Backspace)가 걸리지 않는다. 형식 검사는 제출 때 `normalizeAccessCode`
 */
export function formatAccessCodeInput(raw: string): string {
  const c = raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

/** §12-Q104 ① 코드 바로가기 링크(`/redeem`, P14-16 화면). 화면은 코드를 채워 두기만 하고 자동 제출하지 않음 */
export function redeemPath(code: string): string {
  return `/redeem?code=${formatAccessCode(code)}`;
}

/**
 * §12-Q104 ① 바로가기 코드를 로그인·온보딩 너머로 들고 가는 쿠키 (P14-16). OAuth `redirectTo`에 쿼리를 붙이지 않으므로(B43)
 * 미들웨어가 `/redeem?code=`에서 심고 → 로그인·온보딩 뒤 `/world`로 오면 `/redeem`으로 되돌리고 → `/redeem` 화면이 지운다.
 * 값은 정규화한 코드만(비밀 아님, 다른 사람에게 나눠 주는 초대 코드) — 화면이 지워야 해서 HttpOnly 아님
 */
export const REDEEM_COOKIE = 'pyroad-redeem';
export const REDEEM_COOKIE_MAX_AGE = 60 * 60;

/** `/redeem?code=` 값 → 입력칸에 채울 `XXXX-XXXX` (P14-16). 없으면 '', 형식이 틀리면 null(빈 칸 + 안내) */
export function redeemInitialCode(
  raw: string | string[] | undefined,
): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return '';
  const code = normalizeAccessCode(value.slice(0, 32));
  return code ? formatAccessCode(code) : null;
}
