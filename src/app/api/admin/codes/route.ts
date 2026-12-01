import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isAdminUser } from '@/lib/admin';
import { reportServerError } from '@/lib/api/serverError';
import {
  generateAccessCode,
  issueCodeSchema,
  redeemUntilOf,
  toggleCodeSchema,
} from '@/lib/access/adminCodes';

/**
 * 참여코드 발급·켜고 끄기 (P14-17, `/admin/codes`). 관리자(`isAdminUser`)만 — 비로그인 401, 학생 403.
 * 쓰기는 관리자 확인 뒤 service_role(`access_codes`는 학생·anon 권한 없음, 00064). 코드는 서버가 만든다(본문의 code 는 무시).
 * 쓰인 코드는 FK RESTRICT 라 지우지 않고 끈다(`active=false`) — 삭제 API 없음
 */

const NO_STORE = { 'Cache-Control': 'no-store' };
/** 31^8 ≈ 8.5e11 이라 충돌은 드묾. 연달아 겹치면 무언가 잘못된 것 */
const MAX_TRIES = 5;

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail(401, '로그인이 필요해요.');
  if (!isAdminUser(user)) return fail(403, '권한이 없어요.');
  return null;
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const parsed = issueCodeSchema().safeParse(await readJson(request));
  if (!parsed.success) return fail(400, '입력한 값을 다시 확인해 주세요.');
  const { label, maxRedemptions, durationDays, redeemUntil } = parsed.data;

  const db = createAdminClient();
  for (let i = 0; i < MAX_TRIES; i++) {
    const { data, error } = await db
      .from('access_codes')
      .insert({
        code: generateAccessCode(),
        label,
        max_redemptions: maxRedemptions,
        duration_days: durationDays,
        redeem_until: redeemUntilOf(redeemUntil),
      })
      .select('id, code')
      .single();
    if (!error && data) {
      return NextResponse.json(data, { status: 201, headers: NO_STORE });
    }
    // 23505 = unique 위반(코드가 겹침) → 새 코드로 다시
    if (error?.code !== '23505') {
      reportServerError(error ?? new Error('빈 응답'), {
        area: 'access',
        op: 'issue_code',
      });
      return fail(500, '코드를 만들지 못했어요. 다시 해 주세요.');
    }
  }
  reportServerError(new Error('코드 충돌이 계속됨'), {
    area: 'access',
    op: 'issue_code',
  });
  return fail(500, '코드를 만들지 못했어요. 다시 해 주세요.');
}

export async function PATCH(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const parsed = toggleCodeSchema.safeParse(await readJson(request));
  if (!parsed.success) return fail(400, '입력한 값을 다시 확인해 주세요.');

  const { data, error } = await createAdminClient()
    .from('access_codes')
    .update({ active: parsed.data.active })
    .eq('id', parsed.data.id)
    .select('id, active')
    .maybeSingle();
  if (error) {
    reportServerError(error, { area: 'access', op: 'toggle_code' });
    return fail(500, '바꾸지 못했어요. 다시 해 주세요.');
  }
  if (!data) return fail(404, '코드를 찾지 못했어요.');
  return NextResponse.json(data, { headers: NO_STORE });
}
