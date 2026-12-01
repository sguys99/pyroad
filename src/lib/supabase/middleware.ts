import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import {
  normalizeAccessCode,
  REDEEM_COOKIE,
  REDEEM_COOKIE_MAX_AGE,
  redeemPath,
} from '@/lib/access/codeFormat';

/**
 * 보호 경로: 미인증 → / 리다이렉트. `src/app/(protected)/` 의 모든 라우트 폴더 + /onboarding(P3-11, (protected) 밖이지만 로그인 필요).
 * 폴더를 더하면 여기에도 — 빠지면 단위 테스트가 실패 (B120, P12-05 L2: /gallery·/shop·/worlds 가 빠져 있었음)
 */
export const PROTECTED_PATHS = [
  '/world',
  '/worlds',
  '/daily',
  '/quest',
  '/profile',
  '/board',
  '/settings',
  '/gallery',
  '/shop',
  '/onboarding',
  '/redeem',
];

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isProtected = PROTECTED_PATHS.some((p) =>
    request.nextUrl.pathname.startsWith(p),
  );

  // §12-Q104 ① 코드 바로가기 (P14-16): 로그인·온보딩을 거치면 쿼리가 사라지므로(B43 redirectTo 고정, 온보딩 관문) 코드를 쿠키에 맡김
  const { pathname } = request.nextUrl;
  const linkCode =
    pathname === '/redeem'
      ? normalizeAccessCode(request.nextUrl.searchParams.get('code') ?? '')
      : null;
  const keepCode = (res: NextResponse) => {
    if (linkCode)
      res.cookies.set(REDEEM_COOKIE, linkCode, {
        path: '/',
        maxAge: REDEEM_COOKIE_MAX_AGE,
        sameSite: 'lax',
        secure: request.nextUrl.protocol === 'https:',
      });
    return res;
  };

  if (!user && isProtected) {
    const url = request.nextUrl.clone();
    url.pathname = '/';
    return keepCode(NextResponse.redirect(url));
  }

  // 로그인·온보딩 뒤 기본 도착지(/world)에 오면 맡겨 둔 코드로 되돌림. 쿠키는 `/redeem` 화면이 지움(ClearRedeemCookie)
  const heldCode =
    user && pathname === '/world'
      ? normalizeAccessCode(request.cookies.get(REDEEM_COOKIE)?.value ?? '')
      : null;
  if (heldCode) {
    const url = request.nextUrl.clone();
    url.pathname = '/redeem';
    url.search = new URL(redeemPath(heldCode), url).search;
    const res = NextResponse.redirect(url);
    // 이 요청에서 갱신된 세션 쿠키를 잃지 않게
    supabaseResponse.cookies.getAll().forEach((c) => res.cookies.set(c));
    return res;
  }

  // 인증된 사용자가 /에 접근 → /world 리다이렉트
  if (user && request.nextUrl.pathname === '/') {
    const url = request.nextUrl.clone();
    url.pathname = '/world';
    return NextResponse.redirect(url);
  }

  // 로그인한 채 연 바로가기도 맡김: 온보딩 전이면 레이아웃이 /onboarding 으로 보내 쿼리를 잃음.
  // 문서 요청만 — 코드 통과 뒤 router.refresh()(fetch, Sec-Fetch-Dest: empty)가 화면이 지운 쿠키를 다시 심지 않게.
  // (미들웨어에는 Next 가 RSC 헤더를 지워서 넘김)
  return request.headers.get('sec-fetch-dest') === 'empty'
    ? supabaseResponse
    : keepCode(supabaseResponse);
}
