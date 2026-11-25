import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 공지 RSS (P14-03): 쿠키 없는 anon 조회, 필요한 컬럼만, 오류는 503 + no-store

const DB_SECRET = 'permission denied for table notices';
const mocks = vi.hoisted(() => ({
  data: [] as unknown[] | null,
  error: null as unknown,
  createArgs: [] as unknown[],
  calls: [] as unknown[][],
  captured: [] as unknown[],
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: (...args: unknown[]) => {
    mocks.createArgs = args;
    const b = {
      from: (t: string) => (mocks.calls.push(['from', t]), b),
      select: (c: string) => (mocks.calls.push(['select', c]), b),
      order: (...a: unknown[]) => (mocks.calls.push(['order', ...a]), b),
      limit: async (n: number) => {
        mocks.calls.push(['limit', n]);
        return { data: mocks.data, error: mocks.error };
      },
    };
    return b;
  },
}));
vi.mock('@/lib/observability/server', () => ({
  captureServerError: (error: unknown) => mocks.captured.push(error),
}));

import { GET, dynamic } from '../route';

let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  mocks.data = [
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      title: '새 소식',
      content: '본문',
      created_at: '2026-11-25T00:00:00Z',
    },
  ];
  mocks.error = null;
  mocks.calls = [];
  mocks.captured = [];
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54521');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  consoleError.mockRestore();
});

describe('GET /notice/rss.xml', () => {
  it('RSS + 짧은 공유 캐시, 쿠키 없음', async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(
      'application/rss+xml; charset=utf-8',
    );
    expect(res.headers.get('cache-control')).toMatch(
      /^public, s-maxage=600, stale-while-revalidate=\d+$/,
    );
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('content-security-policy')).toContain(
      "default-src 'none'",
    );
    expect(await res.text()).toContain('<title>새 소식</title>');
    expect(dynamic).toBe('force-dynamic');
  });

  it('anon 키로 최근 20개의 필요한 컬럼만 읽는다 (글쓴이 없음)', async () => {
    await GET();
    expect(mocks.createArgs.slice(0, 2)).toEqual([
      'http://127.0.0.1:54521',
      'anon-key',
    ]);
    expect(mocks.calls).toEqual([
      ['from', 'notices'],
      ['select', 'id, title, content, created_at'],
      ['order', 'created_at', { ascending: false }],
      ['limit', 20],
    ]);
  });

  it('DB 오류: 503 + no-store, DB 문구는 로그·Sentry에만', async () => {
    mocks.data = null;
    mocks.error = { code: '42501', message: DB_SECRET };
    const res = await GET();
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.text()).not.toContain(DB_SECRET);
    expect(String(mocks.captured[0])).toContain(DB_SECRET);
  });
});
