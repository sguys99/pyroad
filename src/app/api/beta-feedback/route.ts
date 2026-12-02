import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { reportServerError } from '@/lib/api/serverError';
import { consumeRateLimit } from '@/lib/tutor/rateLimit';
import { moderateText } from '@/lib/moderation/filter';
import { guardianUserId } from '@/lib/guardian-report/load';
import {
  BETA_MESSAGES,
  GUARDIAN_PERSONAL_INFO,
  betaFeedbackSchema,
  type BetaFeedbackError,
  type BetaRole,
} from '@/lib/access/betaFeedback';
import { loadBetaSurvey } from '@/lib/access/betaFeedbackServer';
import { trackServerEvent } from '@/lib/analytics/server';

/**
 * 베타 설문 받기 (P14-18, 계획서 B막 "베타 피드백·지표"). `POST { role, satisfaction, … }`
 *
 * - 누구인지: 보호자 = 리포트 토큰을 서버에서 학생 id 로(`guardianUserId`, 로그인 없음) · 학생 = `auth.getUser()` id 만
 * - 요청 한도(`beta:<role>`, 학생 id 기준)를 다른 검사보다 먼저. 토큰은 128비트라 맞혀 볼 수 없어 토큰 없는 시도는 따로 세지 않음.
 *   한도 확인이 실패하면 막지 않음(다른 API 와 같은 fail-open — 하루 1회는 DB unique 가 지킴)
 * - 받는 때: 체험 10일째부터·이용권 만료 뒤(`loadBetaSurvey().open`, 리포트 화면과 같은 판단). 학생도 같은 규칙(만료 카드에서만 보임)
 * - 한 줄 의견은 게시판 금칙어 필터(`moderateText`) — 개인정보·연락처는 따로 안내. 하루 1회 = 00066 unique(23505) → 409
 * - 응답 `{ ok: true }` 또는 `{ ok: false, code, message }`. DB 오류 메시지·의견 글은 기록·응답에 넣지 않음.
 *   제한 모드(보호자 동의 전) 학생도 받음: 남에게 보이는 쓰기가 아님.
 * - 분석 이벤트 `beta_feedback_submit`(P14-19): 저장된 뒤 역할·만족도·(보호자) 지불 의향만. 의견 글·토큰은 넣지 않음
 */

const RATE_LIMIT = { perMinute: 3, perDay: 10 };

function fail(
  role: BetaRole,
  code: BetaFeedbackError,
  status: number,
  message = BETA_MESSAGES[role][code],
) {
  return NextResponse.json(
    { ok: false, code, message },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const role: BetaRole =
    (body as { role?: unknown } | null)?.role === 'student'
      ? 'student'
      : 'guardian';
  const parsed = betaFeedbackSchema.safeParse(body);
  if (!parsed.success) {
    const long = parsed.error.issues.some(
      (i) => i.path[0] === 'comment' && i.code === 'too_big',
    );
    return fail(role, long ? 'too_long' : 'bad_request', 400);
  }
  const input = parsed.data;

  let userId: string;
  if (input.role === 'guardian') {
    const id = await guardianUserId(input.token);
    if (id === 'error') return fail(role, 'server', 500);
    if (!id) return fail(role, 'gone', 404);
    userId = id;
  } else {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return fail(role, 'unauthorized', 401);
    userId = user.id;
  }

  const admin = createAdminClient();
  const quota = await consumeRateLimit(
    admin,
    userId,
    `beta:${role}`,
    RATE_LIMIT,
    'beta-feedback',
  );
  if (!quota.allowed) return fail(role, 'rate_limited', 429);

  const comment = input.role === 'guardian' ? (input.comment ?? null) : null;
  if (comment) {
    const m = moderateText(comment);
    if (!m.ok)
      return fail(
        role,
        'moderation',
        400,
        m.category === 'personal_info' || m.category === 'contact'
          ? GUARDIAN_PERSONAL_INFO
          : undefined,
      );
  }

  const survey = await loadBetaSurvey(admin, userId, role);
  if (!survey) return fail(role, 'server', 500);
  if (!survey.open) return fail(role, 'closed', 403);
  if (survey.sentToday) return fail(role, 'already', 409);

  const { error } = await admin.from('beta_feedback').insert({
    user_id: userId,
    role,
    satisfaction: input.satisfaction,
    willingness: input.role === 'guardian' ? input.willingness : null,
    comment,
  });
  if (error) {
    // 같은 날 두 번 동시에: 00066 하루 1회 unique
    if (error.code === '23505') return fail(role, 'already', 409);
    reportServerError(error, { area: 'beta-feedback', op: 'insert' });
    return fail(role, 'server', 500);
  }
  trackServerEvent({
    headers: request.headers,
    userId,
    name: 'beta_feedback_submit',
    props: {
      role,
      satisfaction: input.satisfaction,
      ...(input.role === 'guardian' && { willingness: input.willingness }),
    },
    path: role === 'guardian' ? '/guardian/[id]' : '/world',
  });
  return NextResponse.json(
    { ok: true },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
