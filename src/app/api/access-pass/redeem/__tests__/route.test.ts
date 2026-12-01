import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  quota: { allowed: true, retry_after: 0, remaining: 4 } as Record<
    string,
    unknown
  >,
  redeem: { data: null, error: null } as { data: unknown; error: unknown },
  rpc: vi.fn(),
  revalidatePath: vi.fn(),
  track: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: mocks.user } }) },
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ rpc: mocks.rpc }),
}));

vi.mock('@/lib/analytics/server', () => ({ trackServerEvent: mocks.track }));

import { POST } from '../route';

const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/access-pass/redeem', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );

const calls = (fn: string) =>
  mocks.rpc.mock.calls.filter(([name]) => name === fn);

beforeEach(() => {
  mocks.user = { id: 'u1' };
  mocks.quota = { allowed: true, retry_after: 0, remaining: 4 };
  mocks.redeem = {
    data: {
      result: 'ok',
      starts_at: '2026-12-01T01:00:00+00:00',
      ends_at: '2026-12-15T01:00:00+00:00',
    },
    error: null,
  };
  mocks.rpc
    .mockReset()
    .mockImplementation(async (fn: string) =>
      fn === 'consume_rate_limit'
        ? { data: mocks.quota, error: null }
        : mocks.redeem,
    );
  mocks.revalidatePath.mockReset();
  mocks.track.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/access-pass/redeem (P14-14)', () => {
  it('로그인하지 않으면 401, 한도·RPC 를 부르지 않음', async () => {
    mocks.user = null;
    const res = await post({ code: 'ABCD-EFGH' });
    expect(res.status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it('성공: 로그인 id·정규화한 코드로 RPC, endsAt 응답, 월드맵 무효화', async () => {
    const res = await post({ code: ' abcd-efgh ', userId: 'u2' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      result: 'ok',
      startsAt: '2026-12-01T01:00:00+00:00',
      endsAt: '2026-12-15T01:00:00+00:00',
    });
    expect(mocks.rpc).toHaveBeenCalledWith('consume_rate_limit', {
      p_user_id: 'u1',
      p_bucket: 'access:redeem',
      p_per_minute: 5,
      p_per_day: 20,
    });
    expect(mocks.rpc).toHaveBeenCalledWith('redeem_access_code', {
      p_user_id: 'u1',
      p_code: 'ABCDEFGH',
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/world', 'layout');
    // 분석 (P14-19): 결과만, 코드 값 없음
    expect(mocks.track).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        name: 'access_code_submit',
        props: { result: 'ok' },
      }),
    );
    expect(JSON.stringify(mocks.track.mock.calls)).not.toMatch(/ABCD|abcd/);
  });

  it.each([
    [{ code: 'ABCDEFG0' }],
    [{ code: 'ABC' }],
    [{ code: 12345678 }],
    [{}],
    ['not json'],
  ])(
    '형식이 틀리면 RPC 없이 invalid 422 — 한도는 차감함 (%j)',
    async (body) => {
      const res = await post(body);
      expect(res.status).toBe(422);
      expect(await res.json()).toEqual({
        ok: false,
        result: 'invalid',
        message: '코드를 다시 확인해 볼까요?',
      });
      expect(calls('consume_rate_limit')).toHaveLength(1);
      expect(calls('redeem_access_code')).toHaveLength(0);
    },
  );

  it.each([
    ['invalid', '코드를 다시 확인해 볼까요?'],
    ['expired', '입력 기간이 지난 코드예요'],
    ['used_up', '이 코드는 다 쓰였어요'],
    ['already_used', '체험은 한 번만 할 수 있어요'],
  ])('RPC 결과 %s → 422 + 쉬운 말, 무효화 없음', async (result, message) => {
    mocks.redeem = {
      data: { result, starts_at: null, ends_at: null },
      error: null,
    };
    const res = await post({ code: 'ABCDEFGH' });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ ok: false, result, message });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    expect(mocks.track.mock.calls[0][0].props).toEqual({ result });
  });

  it('한도를 넘으면 429 + Retry-After, 형식 검사·RPC 전에', async () => {
    mocks.quota = { allowed: false, retry_after: 42, scope: 'minute' };
    const res = await post({ code: 'ABCDEFGH' });
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('42');
    expect((await res.json()).message).toBe('잠깐 쉬었다가 다시 해 볼까요?');
    expect(calls('redeem_access_code')).toHaveLength(0);
    expect(mocks.track.mock.calls[0][0].props).toEqual({
      result: 'rate_limited',
    });
  });

  it('RPC 오류는 500 일반 문구, DB 메시지를 내보내지 않음', async () => {
    mocks.redeem = {
      data: null,
      error: { code: 'PT404', message: 'user_not_found secret detail' },
    };
    const res = await post({ code: 'ABCDEFGH' });
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain('user_not_found');
    expect(JSON.parse(text).result).toBe('server');
  });

  it('알 수 없는 결과도 500', async () => {
    mocks.redeem = { data: { result: 'weird' }, error: null };
    expect((await post({ code: 'ABCDEFGH' })).status).toBe(500);
  });
});
