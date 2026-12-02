import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  rows: [] as { source: string; starts_at: string; ends_at: string }[],
  rpc: vi.fn(),
  track: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: mocks.user } }) },
    from: () => ({
      select: () => ({
        eq: async () => ({ data: mocks.rows, error: null }),
      }),
    }),
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ rpc: mocks.rpc }),
}));

vi.mock('@/lib/analytics/server', () => ({ trackServerEvent: mocks.track }));

import { POST as handler } from '../route';

const POST = () =>
  handler(
    new Request('http://localhost/api/access-pass/expired-seen', {
      method: 'POST',
    }),
  );

beforeEach(() => {
  mocks.user = { id: 'u1' };
  mocks.rows = [];
  mocks.rpc.mockReset().mockResolvedValue({ data: true, error: null });
  mocks.track.mockReset();
});

describe('POST /api/access-pass/expired-seen (P14-16)', () => {
  it('로그인하지 않으면 401', async () => {
    mocks.user = null;
    expect((await POST()).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('끝난 이용권이 없으면 기록하지 않음', async () => {
    mocks.rows = [
      {
        source: 'access_code',
        starts_at: '2026-01-01T00:00:00Z',
        ends_at: '2999-01-01T00:00:00Z',
      },
    ];
    expect(await (await POST()).json()).toEqual({ recorded: false });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it('서버가 계산한 가장 늦게 끝난 ends_at 을 로그인 id 로 기록', async () => {
    mocks.rows = [
      {
        source: 'legacy',
        starts_at: '2026-01-01T00:00:00Z',
        ends_at: '2026-02-01T00:00:00Z',
      },
      {
        source: 'access_code',
        starts_at: '2026-02-01T00:00:00Z',
        ends_at: '2026-02-15T00:00:00Z',
      },
    ];
    expect(await (await POST()).json()).toEqual({ recorded: true });
    expect(mocks.rpc).toHaveBeenCalledWith('patch_user_settings', {
      p_user_id: 'u1',
      p_patch: { pass: { expiredSeen: '2026-02-15T00:00:00.000Z' } },
    });
    // 분석 (P14-19): 종류만, 끝난 이용권 하나에 한 번
    expect(mocks.track).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        name: 'pass_expired_view',
        props: { kind: 'trial' },
        dedupeKey: `pass_expired_view:${Date.parse('2026-02-15T00:00:00Z') / 1000}`,
      }),
    );
  });
});
