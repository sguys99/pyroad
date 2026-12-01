import { beforeEach, describe, expect, it, vi } from 'vitest';

import { kstToday, addKstDays } from '@/lib/time/kst';

// 관리자 참여코드 API (P14-17): 관리자만, 코드는 서버가 생성, 겹치면 다시, DB 오류 문구는 응답에 넣지 않음

const mocks = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  /** insert 결과를 차례로 */
  inserts: [] as { data: unknown; error: unknown }[],
  insertValues: [] as Record<string, unknown>[],
  update: { data: null as unknown, error: null as unknown },
  updateCalls: [] as { values: unknown; id: unknown }[],
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: mocks.user } }) },
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      insert: (values: Record<string, unknown>) => {
        mocks.insertValues.push(values);
        return {
          select: () => ({
            single: async () =>
              mocks.inserts.shift() ?? {
                data: { id: 'c1', code: values.code },
                error: null,
              },
          }),
        };
      },
      update: (values: unknown) => ({
        eq: (_col: string, id: unknown) => {
          mocks.updateCalls.push({ values, id });
          return { select: () => ({ maybeSingle: async () => mocks.update }) };
        },
      }),
    }),
  }),
}));

import { PATCH, POST } from '../route';

const ADMIN = { id: 'a1', app_metadata: { role: 'admin' } };
const STUDENT = {
  id: 's1',
  app_metadata: {},
  user_metadata: { role: 'admin' },
};
const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DB_SECRET =
  'duplicate key value violates unique constraint "access_codes_code_key"';

const req = (method: string, body: unknown) =>
  new Request('http://localhost/api/admin/codes', {
    method,
    body: JSON.stringify(body),
  });
const valid = () => ({
  label: '맘카페 12월',
  maxRedemptions: 30,
  durationDays: 14,
  redeemUntil: addKstDays(kstToday(), 10),
  code: 'AAAAAAAA',
});

beforeEach(() => {
  mocks.user = ADMIN;
  mocks.inserts = [];
  mocks.insertValues = [];
  mocks.update = { data: { id: ID, active: false }, error: null };
  mocks.updateCalls = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/admin/codes', () => {
  it('비로그인 401, 학생 403 (user_metadata 는 보지 않음), 쓰기 없음', async () => {
    mocks.user = null;
    expect((await POST(req('POST', valid()))).status).toBe(401);
    mocks.user = STUDENT;
    expect((await POST(req('POST', valid()))).status).toBe(403);
    expect(mocks.insertValues).toHaveLength(0);
  });

  it('관리자: 서버가 만든 코드로 넣음(본문 code 무시), 마감은 그날 23:59:59 KST', async () => {
    const body = valid();
    const res = await POST(req('POST', body));
    expect(res.status).toBe(201);
    const [values] = mocks.insertValues;
    expect(values.code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect(values.code).not.toBe('AAAAAAAA');
    expect(values).toMatchObject({
      label: '맘카페 12월',
      max_redemptions: 30,
      duration_days: 14,
    });
    expect(String(values.redeem_until)).toMatch(/T14:59:59\.000Z$/);
    expect(await res.json()).toEqual({ id: 'c1', code: values.code });
  });

  it('입력이 틀리면 400, 쓰기 없음', async () => {
    const res = await POST(req('POST', { ...valid(), maxRedemptions: 0 }));
    expect(res.status).toBe(400);
    expect(mocks.insertValues).toHaveLength(0);
  });

  it('코드가 겹치면(23505) 새 코드로 다시', async () => {
    mocks.inserts = [
      { data: null, error: { code: '23505', message: DB_SECRET } },
    ];
    const res = await POST(req('POST', valid()));
    expect(res.status).toBe(201);
    expect(mocks.insertValues).toHaveLength(2);
  });

  it('그 밖의 DB 오류는 500 + 일반 문구 (DB 문구 없음)', async () => {
    mocks.inserts = [
      { data: null, error: { code: '23514', message: DB_SECRET } },
    ];
    const res = await POST(req('POST', valid()));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('constraint');
    expect(mocks.insertValues).toHaveLength(1);
  });
});

describe('PATCH /api/admin/codes', () => {
  it('학생 403', async () => {
    mocks.user = STUDENT;
    expect((await PATCH(req('PATCH', { id: ID, active: false }))).status).toBe(
      403,
    );
    expect(mocks.updateCalls).toHaveLength(0);
  });

  it('관리자: active 만 바꿈', async () => {
    const res = await PATCH(
      req('PATCH', { id: ID, active: false, label: 'x' }),
    );
    expect(res.status).toBe(200);
    expect(mocks.updateCalls).toEqual([{ values: { active: false }, id: ID }]);
  });

  it('id 형식 400, 없는 코드 404', async () => {
    expect(
      (await PATCH(req('PATCH', { id: 'nope', active: true }))).status,
    ).toBe(400);
    mocks.update = { data: null, error: null };
    expect((await PATCH(req('PATCH', { id: ID, active: true }))).status).toBe(
      404,
    );
  });
});
