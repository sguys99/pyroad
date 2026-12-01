import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { reportServerError } from '@/lib/api/serverError';
import { consumeRateLimit } from '@/lib/tutor/rateLimit';
import { trackServerEvent } from '@/lib/analytics/server';
import {
  REDEEM_MESSAGES,
  redeemBodySchema,
  type RedeemResult,
} from '@/lib/access/code';

/**
 * 참여코드 입력 (P14-14, §12-Q91~Q97). `POST { code }` — 설정 > 이용권·`/redeem` 화면(P14-16)이 부른다.
 *
 * - 사용자는 `auth.getUser()`로 확인한 id 만. 판정·지급은 service_role RPC `redeem_access_code`(00064)만
 * - 요청 한도(`access:redeem`)를 형식 검사보다 먼저 차감 → 형식이 틀린 시도도 세어 무차별 대입을 막음.
 *   `consume_rate_limit` 창은 분·하루뿐이라 계획서의 "10분 5회" 대신 분당 5·하루 20(하루 총량은 더 빡빡함).
 *   한도 확인이 실패하면 막지 않음(다른 API 와 같은 fail-open — 코드별 인원·마감·1인 1회는 SQL 이 지킴)
 * - 형식이 틀리면 RPC 를 부르지 않고 invalid
 * - 제한 모드(보호자 동의 전)에서도 받음: 남에게 보이는 쓰기가 아니라서 `guardianWriteGate`를 부르지 않음
 * - 응답: 성공 200 `{ ok, result: 'ok', startsAt, endsAt }`, 그 밖 `{ ok: false, result, message }` (아이용 문구).
 *   DB 오류 메시지는 넣지 않음.
 * - 분석 이벤트 `access_code_submit`(P14-19): 로그인한 요청의 결과마다 result 만 (코드 값은 보내지 않음)
 */

const RATE_LIMIT = { perMinute: 5, perDay: 20 };

function fail(
  result: Exclude<RedeemResult, 'ok'>,
  status: number,
  headers?: Record<string, string>,
) {
  return NextResponse.json(
    { ok: false, result, message: REDEEM_MESSAGES[result] },
    { status, headers: { 'Cache-Control': 'no-store', ...headers } },
  );
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const done = (result: RedeemResult, res: Response) => {
    trackServerEvent({
      headers: request.headers,
      userId: user.id,
      name: 'access_code_submit',
      props: { result },
    });
    return res;
  };

  const admin = createAdminClient();
  const quota = await consumeRateLimit(
    admin,
    user.id,
    'access:redeem',
    RATE_LIMIT,
    'access',
  );
  if (!quota.allowed)
    return done(
      'rate_limited',
      fail('rate_limited', 429, { 'Retry-After': String(quota.retryAfter) }),
    );

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const parsed = redeemBodySchema.safeParse(body);
  if (!parsed.success) return done('invalid', fail('invalid', 422));

  const { data, error } = await admin.rpc('redeem_access_code', {
    p_user_id: user.id,
    p_code: parsed.data.code,
  });
  const row = data as {
    result?: unknown;
    starts_at?: string | null;
    ends_at?: string | null;
  } | null;
  if (error || !row || typeof row.result !== 'string') {
    reportServerError(error ?? new Error('알 수 없는 응답'), {
      area: 'access',
      op: 'redeem',
    });
    return done('server', fail('server', 500));
  }

  switch (row.result) {
    case 'ok':
      revalidatePath('/world', 'layout');
      revalidatePath('/worlds');
      revalidatePath('/settings', 'layout');
      return done(
        'ok',
        NextResponse.json(
          {
            ok: true,
            result: 'ok',
            startsAt: row.starts_at,
            endsAt: row.ends_at,
          },
          { headers: { 'Cache-Control': 'no-store' } },
        ),
      );
    case 'invalid':
    case 'expired':
    case 'used_up':
    case 'already_used':
      return done(row.result, fail(row.result, 422));
    default:
      reportServerError(new Error(`알 수 없는 결과 ${row.result}`), {
        area: 'access',
        op: 'redeem',
      });
      return done('server', fail('server', 500));
  }
}
