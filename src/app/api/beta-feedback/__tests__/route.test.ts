import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  user: { id: 'stu' } as { id: string } | null,
  guardianUser: 'kid' as string | null | 'error',
  survey: { open: true, sentToday: false } as {
    open: boolean;
    sentToday: boolean;
  } | null,
  quota: { allowed: true, retry_after: 0, remaining: 2 } as Record<
    string,
    unknown
  >,
  insertError: null as { code: string; message: string } | null,
  rpc: vi.fn(),
  insert: vi.fn(),
  track: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: mocks.user } }) },
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: mocks.rpc,
    from: () => ({ insert: mocks.insert }),
  }),
}));
vi.mock('@/lib/guardian-report/load', () => ({
  guardianUserId: async () => mocks.guardianUser,
}));
vi.mock('@/lib/access/betaFeedbackServer', () => ({
  loadBetaSurvey: async () =>
    mocks.survey && { status: { kind: 'free' }, ...mocks.survey },
}));

vi.mock('@/lib/analytics/server', () => ({ trackServerEvent: mocks.track }));

import { POST } from '../route';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUv';
const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/beta-feedback', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
const guardian = (extra: Record<string, unknown> = {}) =>
  post({
    role: 'guardian',
    token: TOKEN,
    satisfaction: 4,
    willingness: '3m',
    ...extra,
  });

beforeEach(() => {
  mocks.user = { id: 'stu' };
  mocks.guardianUser = 'kid';
  mocks.survey = { open: true, sentToday: false };
  mocks.quota = { allowed: true, retry_after: 0, remaining: 2 };
  mocks.insertError = null;
  mocks.rpc
    .mockReset()
    .mockImplementation(async () => ({ data: mocks.quota, error: null }));
  mocks.insert
    .mockReset()
    .mockImplementation(async () => ({ error: mocks.insertError }));
  mocks.track.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/beta-feedback (P14-18)', () => {
  it('보호자: 토큰의 학생 id 로 저장, 빈 의견은 null', async () => {
    const res = await guardian({ comment: '   ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mocks.rpc).toHaveBeenCalledWith(
      'consume_rate_limit',
      expect.objectContaining({ p_user_id: 'kid', p_bucket: 'beta:guardian' }),
    );
    expect(mocks.insert).toHaveBeenCalledWith({
      user_id: 'kid',
      role: 'guardian',
      satisfaction: 4,
      willingness: '3m',
      comment: null,
    });
  });

  it('분석 (P14-19): 저장된 뒤 역할·만족도·지불 의향만 — 의견 글·토큰 없음', async () => {
    await guardian({ comment: '아이가 좋아해요' });
    expect(mocks.track).toHaveBeenCalledTimes(1);
    const ev = mocks.track.mock.calls[0][0];
    expect(ev).toMatchObject({
      userId: 'kid',
      name: 'beta_feedback_submit',
      props: { role: 'guardian', satisfaction: 4, willingness: '3m' },
    });
    expect(JSON.stringify(ev.props)).not.toMatch(/좋아해요|AbCdEf/);
    mocks.track.mockReset();
    await post({ role: 'student', satisfaction: 5 });
    expect(mocks.track.mock.calls[0][0].props).toEqual({
      role: 'student',
      satisfaction: 5,
    });
    // 저장하지 못하면 남기지 않음
    mocks.track.mockReset();
    mocks.survey = { open: true, sentToday: true };
    await guardian();
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it('보호자: 의견은 앞뒤 공백을 지우고 저장', async () => {
    await guardian({ comment: ' 아이가 좋아해요 ' });
    expect(mocks.insert.mock.calls[0][0].comment).toBe('아이가 좋아해요');
  });

  it('보호자: 없는·꺼진 토큰은 404, 조회 실패는 500', async () => {
    mocks.guardianUser = null;
    expect((await guardian()).status).toBe(404);
    mocks.guardianUser = 'error';
    expect((await guardian()).status).toBe(500);
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('학생: 로그인 id 로 만족도만 저장, 비로그인 401', async () => {
    const res = await post({ role: 'student', satisfaction: 5 });
    expect(res.status).toBe(200);
    expect(mocks.insert).toHaveBeenCalledWith({
      user_id: 'stu',
      role: 'student',
      satisfaction: 5,
      willingness: null,
      comment: null,
    });
    mocks.user = null;
    expect((await post({ role: 'student', satisfaction: 5 })).status).toBe(401);
  });

  it('학생은 자유 글·지불 의향을 보낼 수 없음 (400)', async () => {
    const res = await post({ role: 'student', satisfaction: 3, comment: 'x' });
    expect(res.status).toBe(400);
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it.each([
    ['만족도 0', { satisfaction: 0 }],
    ['만족도 6', { satisfaction: 6 }],
    ['만족도 소수', { satisfaction: 2.5 }],
    ['없는 지불 의향', { willingness: '6m' }],
    ['모양이 틀린 토큰', { token: 'short' }],
  ])('형식 오류 400: %s', async (_, extra) => {
    const res = await guardian(extra);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('bad_request');
  });

  it('의견 500자는 통과, 501자는 too_long', async () => {
    expect((await guardian({ comment: '가'.repeat(500) })).status).toBe(200);
    const res = await guardian({ comment: '가'.repeat(501) });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: 'too_long',
      message: '의견은 500자까지 적을 수 있습니다.',
    });
  });

  it('금칙어·개인정보는 저장하지 않음 (게시판 필터)', async () => {
    const bad = await guardian({ comment: '시발 별로' });
    expect(bad.status).toBe(400);
    expect((await bad.json()).code).toBe('moderation');
    const phone = await guardian({ comment: '010-1234-5678 로 연락 주세요' });
    expect(await phone.json()).toMatchObject({
      code: 'moderation',
      message: expect.stringContaining('개인정보'),
    });
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('받는 때가 아니면 403 (체험 10일 전·이용권 쓰는 중)', async () => {
    mocks.survey = { open: false, sentToday: false };
    const res = await guardian();
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('closed');
  });

  it('하루 1회: 이미 보냈거나 동시에 보내 unique 에 걸리면 409', async () => {
    mocks.survey = { open: true, sentToday: true };
    const res = await guardian();
    expect(res.status).toBe(409);
    expect((await res.json()).message).toBe(
      '오늘은 이미 보내 주셨어요. 감사합니다.',
    );
    mocks.survey = { open: true, sentToday: false };
    mocks.insertError = { code: '23505', message: 'duplicate key' };
    expect((await guardian()).status).toBe(409);
  });

  it('요청 한도를 넘으면 429, 저장하지 않음', async () => {
    mocks.quota = { allowed: false, retry_after: 30, scope: 'minute' };
    expect((await guardian()).status).toBe(429);
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('DB 오류는 일반 문구 500 (오류 메시지를 응답에 넣지 않음)', async () => {
    mocks.insertError = { code: '42P01', message: 'relation does not exist' };
    const res = await guardian();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('relation');
  });

  it('JSON 이 아니면 400', async () => {
    expect((await post('not json')).status).toBe(400);
  });
});
