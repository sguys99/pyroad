#!/usr/bin/env node
// pyRoad RLS·권한 회귀 점검 러너 (P1-20)
// 출발점: spikes/p0-08-answer-keys/checks.mjs (P0-08). 기대값은 expectations.mjs 에 따로 둡니다.
// 사용: node supabase/tests/checks.mjs <scenario>   (run.sh 가 환경 변수를 채워서 호출)
//
// 환경 변수
//   RLS_API_URL           로컬 API (예: http://127.0.0.1:54521). 루프백 주소가 아니면 중단
//   RLS_ANON_KEY          로컬 anon 키 (supabase status -o env)
//   RLS_SERVICE_ROLE_KEY  로컬 service_role 키
//   RLS_DB_CONTAINER      DB 컨테이너 이름 (예: supabase_db_pyroad)
//   RLS_RESULTS           결과를 덧붙일 JSON Lines 파일 (선택)
//   RLS_UPDATE_SNAPSHOTS  1 이면 snapshots/*.txt 를 현재 DB 상태로 다시 씀
//
// 각 점검은 { scenario, group, id, role, op, expect, actual, status } 한 줄을 남깁니다.
// status: PASS | GAP(known-gap 그대로) | PENDING(requires 객체 없음) | INFO | FAIL
import { spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import {
  readFileSync,
  writeFileSync,
  appendFileSync,
  mkdirSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXPECT } from './expectations.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const API = must('RLS_API_URL');
const ANON = must('RLS_ANON_KEY');
const SERVICE = must('RLS_SERVICE_ROLE_KEY');
const DB = must('RLS_DB_CONTAINER');
const RESULTS = process.env.RLS_RESULTS;
const UPDATE_SNAPSHOTS = process.env.RLS_UPDATE_SNAPSHOTS === '1';
const scenario = process.argv[2];

function must(name) {
  const v = process.env[name];
  if (!v) {
    console.error(`missing env ${name}`);
    process.exit(2);
  }
  return v;
}

// 운영 DB 보호: 로컬 스택에만 요청
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(API).hostname)) {
  console.error(
    `RLS_API_URL 이 로컬 주소가 아닙니다: ${API} (운영 DB 에는 접속하지 않음)`,
  );
  process.exit(2);
}

// ── 시나리오 ──────────────────────────────────────────────
// 점검 목록과 기대값은 모든 시나리오에서 같습니다 (00003 이후 두 권한 기본값이 같은 결과가 되어야 함).
// prodData: 운영처럼 solution_code 가 채워진 데이터 (B08 점검 대상 아님)
const SCENARIOS = {
  local: { label: '빠른 모드: pyroad 로컬 스택 (신규 기본값)' },
  fresh_legacy: {
    label: '새 DB, 새 테이블 자동 노출 켜짐 (운영과 같은 legacy 기본값)',
  },
  fresh_newdefault: { label: '새 DB, 자동 노출 꺼짐 (CLI 신규 기본값)' },
  prod_replay: {
    label:
      '운영 재현: 핫픽스 전 00001 + seed + Section 6 → 00002~ 를 SQL Editor 처럼 적용',
    prodData: true,
  },
};
const S = SCENARIOS[scenario];
if (!S) {
  console.error(
    `unknown scenario ${scenario}. one of: ${Object.keys(SCENARIOS).join(', ')}`,
  );
  process.exit(2);
}

// Supabase 가 관리하는 스키마 (앱 객체가 아님)
const MANAGED_SCHEMAS = `('pg_catalog', 'information_schema', 'pg_toast', 'auth', 'storage', 'realtime', '_realtime',
  'extensions', 'graphql', 'vault', 'pgsodium', 'pgsodium_masks', 'supabase_functions', 'supabase_migrations',
  'net', 'cron', 'pgbouncer', '_analytics', '_supavisor', 'pgtle')`;
const APP_SCHEMA = (alias) =>
  `${alias}.nspname not in ${MANAGED_SCHEMAS} and ${alias}.nspname not like 'pg\\_%'`;

// ── 공통 도구 ─────────────────────────────────────────────
function psql(sql) {
  const r = spawnSync(
    'docker',
    [
      'exec',
      '-i',
      DB,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-At',
      '-q',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { input: sql, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  return {
    ok: r.status === 0,
    out: (r.stdout || '').trim(),
    err: (r.stderr || '').trim(),
  };
}
function one(sql) {
  const r = psql(sql);
  if (!r.ok) throw new Error(firstLine(r.err));
  return r.out;
}
const sqlStr = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** psql 에서 역할을 바꿔 실행 (트랜잭션은 항상 ROLLBACK) */
function psqlAs(role, uid, sql) {
  const claims = JSON.stringify(uid ? { sub: uid, role } : { role });
  return psql(
    `BEGIN;\nSET LOCAL ROLE ${role};\nSET LOCAL request.jwt.claims = '${claims}';\n${sql}\nROLLBACK;\n`,
  );
}
/** psqlAs 와 같지만 COMMIT (다른 트랜잭션의 RPC 가 결과를 봐야 하는 점검용. 점검 전용 사용자에만 씀) */
function psqlAsCommit(role, uid, sql) {
  const claims = JSON.stringify(uid ? { sub: uid, role } : { role });
  return psql(
    `BEGIN;\nSET LOCAL ROLE ${role};\nSET LOCAL request.jwt.claims = '${claims}';\n${sql}\nCOMMIT;\n`,
  );
}
function classifySql(r) {
  if (r.ok)
    return {
      actual: 'allowed',
      detail: r.out.split('\n').slice(0, 3).join(' | '),
    };
  if (/permission denied|row-level security/i.test(r.err))
    return { actual: 'denied', detail: firstLine(r.err) };
  return { actual: 'error', detail: firstLine(r.err) };
}
/** psql 쓰기 (RETURNING 결과가 있으면 실제로 쓴 것) */
function classifySqlWrite(r) {
  const c = classifySql(r);
  if (c.actual !== 'allowed') return c;
  return r.out
    ? { actual: 'written', detail: c.detail }
    : { actual: 'no-op', detail: '0행 (RLS)' };
}
const firstLine = (s) =>
  (s || '').split('\n').find((l) => l.startsWith('ERROR')) ||
  (s || '').split('\n')[0];

async function rest(
  method,
  path,
  { as = 'anon', body, prefer, headers = {} } = {},
) {
  const auth = as === 'anon' ? ANON : as === 'service' ? SERVICE : as.token;
  const key = as === 'service' ? SERVICE : ANON;
  const h = { apikey: key, Authorization: `Bearer ${auth}`, ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (prefer) h.Prefer = prefer;
  const res = await fetch(API + path, {
    method,
    headers: h,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, json, headers: res.headers };
}
const errCode = (r) =>
  r.json && typeof r.json === 'object' && !Array.isArray(r.json)
    ? r.json.code
    : undefined;
const errMsg = (r) =>
  r.json && typeof r.json === 'object' && !Array.isArray(r.json)
    ? r.json.message
    : '';

function classifyRead(r) {
  if (r.status === 401 || r.status === 403 || errCode(r) === '42501')
    return {
      actual: 'denied',
      detail: `${r.status} ${errCode(r) ?? ''} ${errMsg(r) ?? ''}`.trim(),
    };
  if (r.status >= 200 && r.status < 300) {
    if (Array.isArray(r.json))
      return {
        actual: r.json.length ? 'allowed' : 'empty',
        detail: `${r.status} rows=${r.json.length}`,
      };
    return { actual: 'allowed', detail: `${r.status}` };
  }
  if (
    errCode(r) === '42703' ||
    errCode(r) === 'PGRST204' ||
    /column .* does not exist/i.test(errMsg(r))
  )
    return {
      actual: 'no-column',
      detail: `${r.status} ${errCode(r)} ${errMsg(r)}`,
    };
  return {
    actual: `error`,
    detail: `${r.status} ${errCode(r) ?? ''} ${errMsg(r) ?? ''}`.trim(),
  };
}

/** 쓰기 요청 후 DB 에서 실제로 반영됐는지 확인 (verifySql 이 't' 면 반영) */
async function classifyWrite(reqPromise, verifySql) {
  const r = await reqPromise;
  const written = one(verifySql) === 't';
  const base = `${r.status} ${errCode(r) ?? ''} ${errMsg(r) ?? ''}`.trim();
  if (written) return { actual: 'written', detail: base };
  if (r.status === 401 || r.status === 403 || errCode(r) === '42501')
    return { actual: 'denied', detail: base };
  if (r.status >= 200 && r.status < 300)
    return { actual: 'no-op', detail: `${base} (RLS 로 0행)` };
  return { actual: 'error', detail: base };
}

/** 뷰 쓰기: 00014 부터 display_name 은 계산 컬럼이라 PostgREST 가 0A000(갱신할 수 없는 뷰 컬럼)으로 거부 = 막힘 */
async function classifyViewWrite(reqPromise, verifySql) {
  const c = await classifyWrite(reqPromise, verifySql);
  return c.actual === 'error' && /\b0A000\b/.test(c.detail)
    ? { actual: 'denied', detail: c.detail }
    : c;
}

/** quests 응답에서 정답이 섞인 행 수 */
function classifyLeak(r) {
  const c = classifyRead(r);
  if (c.actual !== 'allowed') return c;
  const leaks = r.json.filter((q) => {
    const steps = Array.isArray(q.steps) ? q.steps : [];
    return (
      (q.expected_output && q.expected_output !== '') ||
      (q.hints && Object.keys(q.hints).length) ||
      q.sol ||
      steps.some((s) => s.expected_output || s.hints || s.solution_code)
    );
  }).length;
  return leaks
    ? { actual: 'leaks', detail: `${leaks}/${r.json.length}행에 정답` }
    : { actual: 'no-answers', detail: `rows=${r.json.length}` };
}

// 결과 분류 → 보안(deny)/열림(allow) 집합. 배열 또는 판정 함수
const READ = { deny: ['denied', 'empty', 'no-column'], allow: ['allowed'] };
const WRITE = { deny: ['denied', 'no-op'], allow: ['written'] };
const SQLW = { deny: ['denied', 'no-op'], allow: ['written'] };
const LEAK = { deny: ['no-answers', 'denied', 'no-column'], allow: ['leaks'] };
const NONE = { deny: ['none'], allow: (a) => a !== 'none' && a !== 'error' };
const hit = (set, actual) =>
  typeof set === 'function' ? set(actual) : (set ?? []).includes(actual);

// ── 점검 실행기 ───────────────────────────────────────────
const results = [];
const requireCache = new Map();
function requirementMet(req) {
  if (!requireCache.has(req)) {
    let sql;
    if (req.endsWith('()')) {
      const [schema, fn] = req.slice(0, -2).split('.');
      sql = `select exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = ${sqlStr(schema)} and p.proname = ${sqlStr(fn)})`;
    } else {
      const parts = req.split('.');
      sql =
        parts.length === 3
          ? `select exists (select 1 from information_schema.columns where table_schema = ${sqlStr(parts[0])} and table_name = ${sqlStr(parts[1])} and column_name = ${sqlStr(parts[2])})`
          : `select to_regclass(${sqlStr(req)}) is not null`;
    }
    requireCache.set(req, one(sql) === 't');
  }
  return requireCache.get(req);
}

/**
 * spec: { group, id, role, op, deny, allow, run }
 *   deny/allow: 결과(actual) 중 "막힘"/"열림"으로 볼 값
 *   run(): { actual, detail }
 */
async function check(spec) {
  const { group, id, role, op } = spec;
  const e = EXPECT[id];
  const row = { scenario, group, id, role, op, expect: e?.expect ?? '?' };
  if (e?.flipIn) row.flipIn = e.flipIn;
  if (e?.activateIn) row.activateIn = e.activateIn;
  if (!e) {
    Object.assign(row, {
      actual: '-',
      status: 'FAIL',
      detail: 'expectations.mjs 에 기대값이 없음',
    });
  } else if (e.requires && !requirementMet(e.requires)) {
    Object.assign(row, {
      actual: '-',
      status: 'PENDING',
      detail: `${e.requires} 없음${e.activateIn ? ` (${e.activateIn} 이후 자동 활성화)` : ''}`,
    });
  } else {
    let out;
    try {
      out = await spec.run();
    } catch (err) {
      out = {
        actual: 'exception',
        detail: String(err?.stack || err).split('\n')[0],
      };
    }
    row.actual = out.actual;
    row.detail = out.detail ?? '';
    const isDeny = hit(spec.deny, out.actual);
    const isAllow = hit(spec.allow, out.actual);
    if (e.expect === 'info') row.status = 'INFO';
    else if (e.expect === 'deny' || e.expect === 'snapshot')
      row.status = isDeny ? 'PASS' : 'FAIL';
    else if (e.expect === 'allow') row.status = isAllow ? 'PASS' : 'FAIL';
    else if (e.expect === 'known-gap') {
      if (isAllow) row.status = 'GAP';
      else {
        row.status = 'FAIL';
        if (isDeny)
          row.detail = `구멍이 막힘 → expectations.mjs 의 '${id}' 를 expect: 'deny' 로 바꾸세요${e.flipIn ? ` (${e.flipIn})` : ''}. ${row.detail}`;
      }
    } else {
      row.status = 'FAIL';
      row.detail = `알 수 없는 expect '${e.expect}'`;
    }
  }
  results.push(row);
  const tag = row.flipIn ? ` [${row.flipIn}]` : '';
  console.log(
    `${row.status.padEnd(7)} ${id.padEnd(7)} ${role} :: ${op} → ${row.actual}${tag}${row.detail ? `  (${row.detail})` : ''}`,
  );
}

/** 카탈로그 쿼리 결과를 snapshots/<name>.txt 와 비교 */
function snapshot(name, sql) {
  return () => {
    const file = join(HERE, 'snapshots', `${name}.txt`);
    const now = one(sql).split('\n').filter(Boolean);
    const header = [
      `# ${name}: supabase/tests/checks.mjs 가 만든 스냅샷. 직접 고치지 말고`,
      '# 의도한 권한 변경이면 RLS_UPDATE_SNAPSHOTS=1 npm run test:rls 로 다시 만들고 diff 를 리뷰하세요.',
    ];
    if (UPDATE_SNAPSHOTS) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, [...header, ...now].join('\n') + '\n');
      return { actual: 'match', detail: `갱신함 (${now.length}줄)` };
    }
    let saved;
    try {
      saved = readFileSync(file, 'utf8')
        .split('\n')
        .filter((l) => l && !l.startsWith('#'));
    } catch {
      return {
        actual: 'missing',
        detail: `${file} 없음 → RLS_UPDATE_SNAPSHOTS=1 로 생성`,
      };
    }
    const added = now.filter((l) => !saved.includes(l));
    const removed = saved.filter((l) => !now.includes(l));
    if (!added.length && !removed.length)
      return { actual: 'match', detail: `${now.length}줄` };
    for (const l of removed) console.log(`        - ${l}`);
    for (const l of added) console.log(`        + ${l}`);
    return {
      actual: 'diff',
      detail: `+${added.length} -${removed.length} (위 diff 확인. 의도한 변경이면 RLS_UPDATE_SNAPSHOTS=1)`,
    };
  };
}

// ── 테스트 사용자 ─────────────────────────────────────────
// 로그인(토큰 발급)은 alice 한 명만 합니다. Auth 로그인 rate limit(5분 30회)을 아끼기 위해서입니다.
const RUN = Date.now().toString(36);
async function createUser(name, fullName, { signIn = false, pass = true } = {}) {
  const email = `${name}.${scenario}.${RUN}@example.com`.replace(/_/g, '-');
  const password = `pw-${RUN}-${name}-Aa1!`;
  const c = await rest('POST', '/auth/v1/admin/users', {
    as: 'service',
    body: {
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    },
  });
  if (c.status >= 300)
    throw new Error(
      `create user ${name}: ${c.status} ${JSON.stringify(c.json)}`,
    );
  const u = { name, id: c.json.id };
  // 이용권 (P14-13, 00064): 기존 점검은 진도 규칙만으로 짠 것이라 기본으로 1년 이용권을 줌. 이용권 잠금 점검(AP-*)은 pass: false
  if (pass && requirementMet('public.entitlements'))
    one(`insert into public.entitlements (user_id, source, ends_at) values ('${u.id}', 'admin', now() + interval '1 year')`);
  if (!signIn) return u;
  const t = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const tj = await t.json();
  if (!tj.access_token)
    throw new Error(
      `sign in ${name}: ${t.status} ${JSON.stringify(tj)}${t.status === 429 ? ' (Auth rate limit: 5분 뒤 다시 실행)' : ''}`,
    );
  u.token = tj.access_token;
  return u;
}

const Q1 = 'b1000000-0000-0000-0000-000000000001'; // 1-1 첫 번째 인사
const Q2 = 'b1000000-0000-0000-0000-000000000002'; // 1-2
const Q3 = 'b1000000-0000-0000-0000-000000000003'; // 1-4
const Q_PROJECT = 'b1000000-0000-0000-0000-000000000022'; // 7-1 프로젝트
const STAGE1 = 'a1000000-0000-0000-0000-000000000001';
/** 콘텐츠 seed(생성물)의 quest_type 별 퀘스트 수. 기대값을 숫자로 박지 않고 seed 에서 셈 (build.ts 가 quest_type 을 한 줄에 씀) */
const seedQuestCount = (type) =>
  readFileSync(join(HERE, '..', 'seed.sql'), 'utf8').match(new RegExp(`^  '${type}',\\r?$`, 'gm'))?.length ?? 0;

// ── 공유 카드 (P9-07, ① 00043) ──
// ── 베타 설문 (P14-18, ① 00066) ──
async function groupBetaFeedback(u) {
  const T = 'public.beta_feedback';
  if (requirementMet(T))
    one(`insert into public.beta_feedback (user_id, role, satisfaction) values ('${u.bob.id}', 'student', 4)`);
  await check({
    group: 'beta_feedback',
    id: 'BF-1',
    role: 'anon·authenticated',
    op: 'GET /beta_feedback (행 있음: 남의 의견·만족도)',
    requires: T,
    ...READ,
    run: async () => {
      for (const as of ['anon', u.alice]) {
        const c = classifyRead(await rest('GET', '/rest/v1/beta_feedback?select=*', { as }));
        if (c.actual === 'allowed') return { ...c, detail: `${as === 'anon' ? 'anon' : 'alice'} ${c.detail}` };
      }
      return { actual: 'denied', detail: '모두 거부' };
    },
  });
  await check({
    group: 'beta_feedback',
    id: 'BF-2',
    role: 'anon·authenticated',
    op: '쓰기: 의견 직접 INSERT(하루 1회·받는 때·금칙어 우회) · 남의 의견 고치기·지우기',
    requires: T,
    ...WRITE,
    run: async () => {
      const writes = [
        [
          'alice INSERT',
          rest('POST', '/rest/v1/beta_feedback', {
            as: u.alice,
            body: { user_id: u.alice.id, role: 'guardian', satisfaction: 5, willingness: '12m' },
            prefer: 'return=minimal',
          }),
          `select exists (select 1 from public.beta_feedback where user_id = '${u.alice.id}')`,
        ],
        [
          'anon INSERT',
          rest('POST', '/rest/v1/beta_feedback', {
            as: 'anon',
            body: { user_id: u.alice.id, role: 'guardian', satisfaction: 5, willingness: '12m' },
            prefer: 'return=minimal',
          }),
          `select exists (select 1 from public.beta_feedback where user_id = '${u.alice.id}')`,
        ],
        [
          'alice UPDATE (bob)',
          rest('PATCH', `/rest/v1/beta_feedback?user_id=eq.${u.bob.id}`, {
            as: u.alice,
            body: { satisfaction: 1 },
            prefer: 'return=minimal',
          }),
          `select exists (select 1 from public.beta_feedback where user_id = '${u.bob.id}' and satisfaction = 1)`,
        ],
        [
          'alice DELETE (bob)',
          rest('DELETE', `/rest/v1/beta_feedback?user_id=eq.${u.bob.id}`, { as: u.alice, prefer: 'return=minimal' }),
          `select not exists (select 1 from public.beta_feedback where user_id = '${u.bob.id}')`,
        ],
      ];
      const out = [];
      for (const [label, req, verify] of writes) {
        const c = await classifyWrite(req, verify);
        if (c.actual === 'written') return { actual: 'written', detail: `${label} ${c.detail}` };
        out.push(`${label} ${c.actual}`);
      }
      return { actual: 'denied', detail: out.join(', ') };
    },
  });
  await check({
    group: 'beta_feedback',
    id: 'BF-3',
    role: 'postgres',
    op: '하루 1회(user·role·KST 날짜) · 역할별 칸(학생은 만족도만, 보호자는 지불 의향 필수) · 만족도 1~5 · 의견 500자 · 탈퇴 cascade',
    requires: T,
    ...OK,
    run: () =>
      sqlCheck(`DO $$
        DECLARE v UUID := '${u.carol.id}';
        BEGIN
          DELETE FROM public.beta_feedback WHERE user_id = v;
          INSERT INTO public.beta_feedback (user_id, role, satisfaction, willingness, comment) VALUES (v, 'guardian', 4, '3m', repeat('가', 500));
          INSERT INTO public.beta_feedback (user_id, role, satisfaction) VALUES (v, 'student', 5);
          BEGIN
            INSERT INTO public.beta_feedback (user_id, role, satisfaction, willingness) VALUES (v, 'guardian', 2, 'none');
            RAISE EXCEPTION '같은 날 두 번째 보호자 의견이 들어감';
          EXCEPTION WHEN unique_violation THEN NULL;
          END;
          -- KST 자정 경계: 어제 23:59 KST 는 다른 날
          INSERT INTO public.beta_feedback (user_id, role, satisfaction, willingness, created_at)
            VALUES (v, 'guardian', 3, 'other', (public.kst_today()::timestamp - interval '1 minute') AT TIME ZONE 'Asia/Seoul');
          BEGIN
            INSERT INTO public.beta_feedback (user_id, role, satisfaction, willingness, created_at)
              VALUES (v, 'guardian', 3, 'other', public.kst_today()::timestamp AT TIME ZONE 'Asia/Seoul');
            RAISE EXCEPTION 'KST 오늘 00:00 의견이 오늘 것과 겹치지 않음';
          EXCEPTION WHEN unique_violation THEN NULL;
          END;
          DELETE FROM public.beta_feedback WHERE user_id = v;
          BEGIN
            INSERT INTO public.beta_feedback (user_id, role, satisfaction, comment) VALUES (v, 'student', 3, 'x');
            RAISE EXCEPTION '학생 의견에 자유 글이 들어감';
          EXCEPTION WHEN check_violation THEN NULL;
          END;
          BEGIN
            INSERT INTO public.beta_feedback (user_id, role, satisfaction, willingness) VALUES (v, 'student', 3, 'none');
            RAISE EXCEPTION '학생 의견에 지불 의향이 들어감';
          EXCEPTION WHEN check_violation THEN NULL;
          END;
          BEGIN
            INSERT INTO public.beta_feedback (user_id, role, satisfaction) VALUES (v, 'guardian', 3);
            RAISE EXCEPTION '지불 의향 없는 보호자 의견이 들어감';
          EXCEPTION WHEN check_violation THEN NULL;
          END;
          BEGIN
            INSERT INTO public.beta_feedback (user_id, role, satisfaction) VALUES (v, 'student', 6);
            RAISE EXCEPTION '만족도 6 이 들어감';
          EXCEPTION WHEN check_violation THEN NULL;
          END;
          BEGIN
            INSERT INTO public.beta_feedback (user_id, role, satisfaction, willingness, comment) VALUES (v, 'guardian', 3, 'none', repeat('가', 501));
            RAISE EXCEPTION '501자 의견이 들어감';
          EXCEPTION WHEN check_violation THEN NULL;
          END;
          BEGIN
            INSERT INTO public.beta_feedback (user_id, role, satisfaction, willingness) VALUES (v, 'guardian', 3, '6m');
            RAISE EXCEPTION '없는 지불 의향이 들어감';
          EXCEPTION WHEN check_violation THEN NULL;
          END;
          INSERT INTO public.beta_feedback (user_id, role, satisfaction) VALUES (v, 'student', 3);
          DELETE FROM public.users WHERE id = v;
          IF EXISTS (SELECT 1 FROM public.beta_feedback WHERE user_id = v) THEN
            RAISE EXCEPTION '탈퇴 뒤 의견이 남음';
          END IF;
        END $$;`),
  });
}

// ── 보스 배틀 (P9-12, ① 00046) ──
const Q_BOSS = 'b1000000-0000-0000-0000-000000000201'; // 1-11 출력 대장 버그버그
/** 라운드 kind 별로 모양은 맞지만 틀린 답 (없는 id 는 오답으로 채점) */
const bossWrong = (kind) =>
  ({
    multiple_choice: 'opt-zz99',
    fill_blank: { 'bk-zz99': 'tok-zz99' },
    parsons: ['ln-zz99'],
    bug_hunt: { line: 'ln-zz99', fix: 'fx-zz99' },
  })[kind];

// ── 실력 확인 퀴즈 (P10-03, ① 00052) ──
async function groupSkillCheck(u) {
  await check({
    group: 'skill_check',
    id: 'SKC-1b',
    role: 'authenticated',
    op: 'skill_check_questions 읽기(정답 있음) · skill_check_attempts 쓰기(합격 위조) · 남의 도전 읽기 불가',
    ...WRITE,
    run: async () => {
      const q = classifyRead(await rest('GET', '/rest/v1/skill_check_questions?select=*', { as: u.alice }));
      if (q.actual === 'allowed') return { actual: 'written', detail: `문제(정답) 읽기 ${q.detail}` };
      const anon = classifyRead(await rest('GET', '/rest/v1/skill_check_attempts?select=*'));
      if (anon.actual === 'allowed') return { actual: 'written', detail: `anon 도전 읽기 ${anon.detail}` };
      const world = one(`select id from public.worlds where slug = 'code-sea'`);
      one(`insert into public.skill_check_attempts (user_id, world_id, attempt_on, set_no) values ('${u.bob.id}', '${world}', public.kst_today(), 1) on conflict do nothing`);
      const other = await rest('GET', `/rest/v1/skill_check_attempts?select=user_id&user_id=eq.${u.bob.id}`, { as: u.alice });
      if (Array.isArray(other.json) && other.json.length > 0) return { actual: 'written', detail: '남의 도전 기록이 보임' };
      return classifyWrite(
        rest('POST', '/rest/v1/skill_check_attempts', {
          as: u.alice,
          body: { user_id: u.alice.id, world_id: world, set_no: 1, passed: true, submitted_at: new Date().toISOString(), score: 10, total: 10 },
          prefer: 'return=minimal',
        }),
        `select count(*) > 0 from public.skill_check_attempts where user_id = '${u.alice.id}' and passed`,
      );
    },
  });

  const x = await createUser('skc2', '실력확인');
  await check({
    group: 'skill_check',
    id: 'SKC-2',
    role: 'postgres',
    op: '하루 1번(시작 = 도전, 같은 날 같은 묶음) · 날마다 묶음 번갈아 · 서버 채점(7/10 불합격, 8/10 합격) · 정답 없는 응답 · 잠김 → 합격하면 2월드 첫 스테이지만 열림 · 잠긴 동안 완료 RPC 거부 · XP·코인 그대로',
    ...OK,
    run: () =>
      sqlCheck(`
        -- 2월드 스테이지가 아직 없으면(P10-04 전) 시험 스테이지 2개를 붙임. 있으면 그대로 씀
        INSERT INTO public.stages (id, world_id, "order", title, theme_name)
        SELECT v.id, w.id, v.o, '시험', 'test'
          FROM public.worlds w,
               (VALUES ('a2000000-0000-0000-0000-0000000000f1'::uuid, 1), ('a2000000-0000-0000-0000-0000000000f2'::uuid, 2)) v(id, o)
         WHERE w.slug = 'code-sea' AND NOT EXISTS (SELECT 1 FROM public.stages s WHERE s.world_id = w.id);
        INSERT INTO public.quests (id, stage_id, "order", title, concept, validation_type, quest_type)
        SELECT 'b2000000-0000-0000-0000-0000000000f1', 'a2000000-0000-0000-0000-0000000000f1', 1, '시험', 'x', 'contains', 'code'
         WHERE EXISTS (SELECT 1 FROM public.stages WHERE id = 'a2000000-0000-0000-0000-0000000000f1');
        DO $$
        DECLARE
          v_uid    UUID := '${x.id}';
          v_world  UUID;
          v_first  UUID;
          v_second UUID;
          v_quest  UUID;
          v_r      JSONB;
          v_set    INTEGER;
          v_ans    JSONB;
          v_before TEXT;
          v_err    TEXT;
        BEGIN
          SELECT id INTO v_world FROM public.worlds WHERE slug = 'code-sea';
          SELECT id INTO v_first FROM public.stages WHERE world_id = v_world ORDER BY "order" LIMIT 1;
          SELECT id INTO v_second FROM public.stages WHERE world_id = v_world ORDER BY "order" OFFSET 1 LIMIT 1;
          SELECT id INTO v_quest FROM public.quests WHERE stage_id = v_first AND quest_type <> 'quiz' ORDER BY "order" LIMIT 1;
          SELECT total_xp || ':' || coins INTO v_before FROM public.users WHERE id = v_uid;
          IF (SELECT count(*) FROM public.skill_check_questions WHERE world_id = v_world) <> 20 THEN
            RAISE EXCEPTION 'code-sea 문제가 20개가 아님 (seed)';
          END IF;

          -- 잠긴 동안: 스테이지 잠김, 완료 RPC 거부 (서버 가드)
          IF public.is_stage_unlocked(v_uid, v_first) THEN RAISE EXCEPTION '처음부터 2월드가 열림'; END IF;
          BEGIN
            PERFORM public.complete_quest(v_uid, v_quest, '{"code": "print(1)", "passed": true}'::jsonb);
            RAISE EXCEPTION '잠긴 2월드 퀘스트를 완료함';
          EXCEPTION WHEN OTHERS THEN
            IF SQLERRM <> 'stage_locked' THEN RAISE EXCEPTION '잠긴 2월드 완료 거부 사유: %', SQLERRM; END IF;
          END;

          -- 시작 = 오늘 도전. 같은 날 다시 시작해도 같은 묶음, 행 하나
          v_r := public.skill_check_start(v_uid, v_world);
          v_set := (v_r->>'set_no')::int;
          IF v_r->>'status' <> 'ready' OR v_set <> public.skill_check_set_for(public.kst_today(), 2) THEN
            RAISE EXCEPTION '시작: %', v_r;
          END IF;
          v_r := public.skill_check_start(v_uid, v_world);
          IF (v_r->>'set_no')::int <> v_set
             OR (SELECT count(*) FROM public.skill_check_attempts WHERE user_id = v_uid) <> 1 THEN
            RAISE EXCEPTION '같은 날 다시 시작: %', v_r;
          END IF;

          -- 길이가 다르면 거부
          BEGIN
            PERFORM public.skill_check_submit(v_uid, v_world, '["opt-zz99"]'::jsonb);
            RAISE EXCEPTION '문제 수와 다른 답 배열을 받음';
          EXCEPTION WHEN OTHERS THEN
            IF SQLERRM <> 'invalid_arguments' THEN RAISE EXCEPTION '길이 거부 사유: %', SQLERRM; END IF;
          END;

          -- 7/10: 불합격, 정답·해설 없음, 연습할 단계 있음
          SELECT jsonb_agg(CASE WHEN no <= 7 THEN answer->'accepted'->0 ELSE '"opt-zz99"'::jsonb END ORDER BY no)
            INTO v_ans FROM public.skill_check_questions WHERE world_id = v_world AND set_no = v_set;
          v_r := public.skill_check_submit(v_uid, v_world, v_ans);
          IF (v_r->>'score')::int <> 7 OR (v_r->>'passed')::boolean OR (v_r->>'pass_score')::int <> 8
             OR jsonb_array_length(v_r->'practice') < 1 OR v_r->>'first_stage_id' IS NOT NULL
             OR v_r::text LIKE '%accepted%' OR v_r::text LIKE '%explanation%' OR v_r::text LIKE '%opt-%' THEN
            RAISE EXCEPTION '7/10 채점: %', v_r;
          END IF;
          IF public.is_stage_unlocked(v_uid, v_first) THEN RAISE EXCEPTION '불합격인데 열림'; END IF;

          -- 하루 1번: 같은 날 다시 내기 거부, 시작하면 오늘 결과
          BEGIN
            PERFORM public.skill_check_submit(v_uid, v_world, v_ans);
            RAISE EXCEPTION '같은 날 두 번 냄';
          EXCEPTION WHEN OTHERS THEN
            IF SQLERRM <> 'skill_check_done_today' THEN RAISE EXCEPTION '두 번째 제출 거부 사유: %', SQLERRM; END IF;
          END;
          v_r := public.skill_check_start(v_uid, v_world);
          IF v_r->>'status' <> 'done' OR (v_r->>'score')::int <> 7 OR jsonb_array_length(v_r->'practice') < 1 THEN
            RAISE EXCEPTION '같은 날 다시 열기: %', v_r;
          END IF;

          -- 다음 날: 다른 묶음, 8/10 합격 → 첫 스테이지만 열림
          -- 어제 도전한 것처럼: 날짜를 하루 앞으로, 묶음도 어제 묶음으로
          v_set := public.skill_check_set_for(public.kst_today() - 1, 2);
          UPDATE public.skill_check_attempts SET attempt_on = attempt_on - 1, set_no = v_set WHERE user_id = v_uid;
          v_r := public.skill_check_start(v_uid, v_world);
          IF v_r->>'status' <> 'ready' OR (v_r->>'set_no')::int = v_set THEN
            RAISE EXCEPTION '다음 날 묶음이 바뀌지 않음: % (어제 %)', v_r, v_set;
          END IF;
          v_set := (v_r->>'set_no')::int;
          SELECT jsonb_agg(CASE WHEN no <= 8 THEN answer->'accepted'->0 ELSE '"opt-zz99"'::jsonb END ORDER BY no)
            INTO v_ans FROM public.skill_check_questions WHERE world_id = v_world AND set_no = v_set;
          v_r := public.skill_check_submit(v_uid, v_world, v_ans);
          IF (v_r->>'score')::int <> 8 OR NOT (v_r->>'passed')::boolean OR (v_r->>'first_stage_id')::uuid <> v_first THEN
            RAISE EXCEPTION '8/10 채점: %', v_r;
          END IF;
          IF NOT public.is_stage_unlocked(v_uid, v_first) THEN RAISE EXCEPTION '합격했는데 첫 스테이지가 잠김'; END IF;
          IF v_second IS NOT NULL AND public.is_stage_unlocked(v_uid, v_second) THEN
            RAISE EXCEPTION '합격만으로 둘째 스테이지까지 열림';
          END IF;
          IF public.skill_check_start(v_uid, v_world)->>'status' <> 'open' THEN RAISE EXCEPTION '합격 뒤 시작이 open 이 아님'; END IF;
          IF (SELECT total_xp || ':' || coins FROM public.users WHERE id = v_uid) <> v_before THEN
            RAISE EXCEPTION 'XP·코인이 바뀜 (보상 없음이어야 함)';
          END IF;

          -- 문제가 없는 월드는 시작 불가
          BEGIN
            PERFORM public.skill_check_start(v_uid, (SELECT id FROM public.worlds WHERE slug = 'python-island'));
            RAISE EXCEPTION '문제 없는 월드에서 시작됨';
          EXCEPTION WHEN OTHERS THEN
            IF SQLERRM <> 'skill_check_missing' THEN RAISE EXCEPTION '문제 없는 월드 거부 사유: %', SQLERRM; END IF;
          END;
        END $$;`),
  });
}

// ── 이용권·참여코드 (P14-13, ① 00064) ──
async function groupAccessPass(u) {
  const ready = requirementMet('public.entitlements');
  // 픽스처: bob 이 쓴 코드 하나 (bob·alice 는 createUser 기본 이용권이 있음)
  const fixtureCode = ready
    ? one(`insert into public.access_codes (code, label, max_redemptions, redeemed_count, redeem_until)
           values ('APFXBB22', 'rls 픽스처', 5, 1, now() + interval '7 days') on conflict (code) do update set label = excluded.label returning id`)
    : null;
  if (ready)
    one(`insert into public.access_code_redemptions (user_id, code_id) values ('${u.bob.id}', '${fixtureCode}') on conflict do nothing`);
  const anyAllowed = (label, results) => {
    const hit = results.find(([, c]) => c.actual === 'allowed');
    return hit
      ? { actual: 'allowed', detail: `${label} ${hit[0]} ${hit[1].detail}` }
      : { actual: 'denied', detail: results.map(([t, c]) => `${t} ${c.actual}`).join(', ') };
  };

  await check({
    group: 'access_pass',
    id: 'AP-1',
    role: 'anon',
    op: 'GET /access_codes · /access_code_redemptions · /entitlements (행 있음)',
    ...READ,
    run: async () =>
      anyAllowed(
        'anon',
        await Promise.all(
          ['access_codes', 'access_code_redemptions', 'entitlements'].map(async (t) => [
            t,
            classifyRead(await rest('GET', `/rest/v1/${t}?select=*`)),
          ]),
        ),
      ),
  });

  await check({
    group: 'access_pass',
    id: 'AP-2',
    role: 'authenticated',
    op: 'GET /access_codes · /access_code_redemptions · 남의(bob) /entitlements',
    ...READ,
    run: async () =>
      anyAllowed('alice', [
        ['access_codes', classifyRead(await rest('GET', '/rest/v1/access_codes?select=*', { as: u.alice }))],
        [
          'access_code_redemptions',
          classifyRead(await rest('GET', '/rest/v1/access_code_redemptions?select=*', { as: u.alice })),
        ],
        [
          'bob entitlements',
          classifyRead(await rest('GET', `/rest/v1/entitlements?select=*&user_id=eq.${u.bob.id}`, { as: u.alice })),
        ],
      ]),
  });

  await check({
    group: 'access_pass',
    id: 'AP-3',
    role: 'authenticated',
    op: 'GET /entitlements: 본인 행만 보임 (설정 > 이용권·HUD)',
    deny: ['empty', 'denied', 'leak'],
    allow: ['allowed'],
    run: async () => {
      const r = await rest('GET', '/rest/v1/entitlements?select=user_id,source,ends_at', { as: u.alice });
      const c = classifyRead(r);
      if (c.actual !== 'allowed') return c;
      const others = r.json.filter((e) => e.user_id !== u.alice.id).length;
      return others
        ? { actual: 'leak', detail: `남의 이용권 ${others}행` }
        : { actual: 'allowed', detail: `본인 ${r.json.length}행` };
    },
  });

  await check({
    group: 'access_pass',
    id: 'AP-4',
    role: 'authenticated',
    op: '쓰기: 이용권 셀프 발급·연장·삭제, 코드 만들기·카운트 되돌리기, 사용 기록 지우기',
    ...WRITE,
    run: async () => {
      const writes = [
        [
          'entitlements INSERT',
          rest('POST', '/rest/v1/entitlements', {
            as: u.alice,
            body: { user_id: u.alice.id, source: 'admin', ends_at: '2099-01-01T00:00:00Z' },
            prefer: 'return=minimal',
          }),
          `select exists (select 1 from public.entitlements where user_id = '${u.alice.id}' and ends_at >= '2099-01-01')`,
        ],
        [
          'entitlements UPDATE',
          rest('PATCH', `/rest/v1/entitlements?user_id=eq.${u.alice.id}`, {
            as: u.alice,
            body: { ends_at: '2098-01-01T00:00:00Z' },
            prefer: 'return=minimal',
          }),
          `select exists (select 1 from public.entitlements where user_id = '${u.alice.id}' and ends_at >= '2098-01-01')`,
        ],
        [
          'entitlements DELETE (bob)',
          rest('DELETE', `/rest/v1/entitlements?user_id=eq.${u.bob.id}`, { as: u.alice, prefer: 'return=minimal' }),
          `select not exists (select 1 from public.entitlements where user_id = '${u.bob.id}')`,
        ],
        [
          'access_codes INSERT',
          rest('POST', '/rest/v1/access_codes', {
            as: u.alice,
            body: { code: 'APHACK22', label: 'x', max_redemptions: 99, redeem_until: '2099-01-01T00:00:00Z' },
            prefer: 'return=minimal',
          }),
          `select exists (select 1 from public.access_codes where code = 'APHACK22')`,
        ],
        [
          'access_codes UPDATE',
          rest('PATCH', '/rest/v1/access_codes?code=eq.APFXBB22', {
            as: u.alice,
            body: { redeemed_count: 0 },
            prefer: 'return=minimal',
          }),
          `select redeemed_count = 0 from public.access_codes where code = 'APFXBB22'`,
        ],
        [
          'access_code_redemptions DELETE',
          rest('DELETE', `/rest/v1/access_code_redemptions?user_id=eq.${u.bob.id}`, { as: u.alice, prefer: 'return=minimal' }),
          `select not exists (select 1 from public.access_code_redemptions where user_id = '${u.bob.id}')`,
        ],
      ];
      const out = [];
      for (const [label, req, verify] of writes) {
        const c = await classifyWrite(req, verify);
        if (c.actual === 'written') return { actual: 'written', detail: `${label} ${c.detail}` };
        out.push(`${label} ${c.actual}`);
      }
      return { actual: 'denied', detail: out.join(', ') };
    },
  });

  for (const [id, as, fn, body] of [
    ['AP-4b', u.alice, 'has_full_access', { p_user_id: u.bob.id }],
    ['AP-4c', u.alice, 'redeem_access_code', { p_user_id: u.alice.id, p_code: 'APFXBB22' }],
    ['AP-4d', 'anon', 'redeem_access_code', { p_user_id: u.alice.id, p_code: 'APFXBB22' }],
  ]) {
    await check({
      group: 'access_pass',
      id,
      role: as === 'anon' ? 'anon' : 'authenticated',
      op: `POST /rpc/${fn} (남의 이용권 여부·코드 입력은 서버만)`,
      deny: ['denied'],
      allow: ['allowed', 'empty'],
      run: async () => classifyRead(await rest('POST', `/rest/v1/rpc/${fn}`, { as, body })),
    });
  }

  const a = await createUser('ap5a', '코드학생', { pass: false });
  const b = await createUser('ap5b', '이어붙임', { pass: false });
  const c = await createUser('ap5c', '만료뒤', { pass: false });
  await check({
    group: 'access_pass',
    id: 'AP-5',
    role: 'postgres',
    op: 'redeem_access_code: 형식·없는·꺼진 코드 invalid · 마감 expired · 인원 다 참 used_up · 정규화(소문자·하이픈·공백) ok 14일 · 두 번째 코드 already_used · 유효한 이용권 끝부터 이어 붙임 · 끝난 이용권은 지금부터 · 인자 오류',
    ...OK,
    run: () =>
      sqlCheck(`
        DO $$
        DECLARE
          v_a UUID := '${a.id}';
          v_b UUID := '${b.id}';
          v_c UUID := '${c.id}';
          v_r JSONB;
          v_code UUID;
          v_err TEXT;
        BEGIN
          INSERT INTO public.access_codes (code, label, duration_days, max_redemptions, redeemed_count, redeem_until, active) VALUES
            ('APTEST22', '점검', 14, 5, 0, now() + interval '7 days', true),
            ('APTWX222', '둘째', 14, 5, 0, now() + interval '7 days', true),
            ('APXFF222', '꺼짐', 14, 5, 0, now() + interval '7 days', false),
            ('APPAST22', '마감', 14, 5, 0, now() - interval '1 second', true),
            ('APFUUU22', '다참', 14, 1, 1, now() + interval '7 days', true);
          SELECT id INTO v_code FROM public.access_codes WHERE code = 'APTEST22';

          IF public.redeem_access_code(v_a, 'not-a-code')->>'result' <> 'invalid' THEN RAISE EXCEPTION '형식 틀린 코드'; END IF;
          IF public.redeem_access_code(v_a, 'APTEST2O')->>'result' <> 'invalid' THEN RAISE EXCEPTION 'O 든 코드'; END IF;
          IF public.redeem_access_code(v_a, NULL)->>'result' <> 'invalid' THEN RAISE EXCEPTION 'NULL 코드'; END IF;
          IF public.redeem_access_code(v_a, 'ZZZZZZZZ')->>'result' <> 'invalid' THEN RAISE EXCEPTION '없는 코드'; END IF;
          IF public.redeem_access_code(v_a, 'apxf-f222')->>'result' <> 'invalid' THEN RAISE EXCEPTION '꺼진 코드'; END IF;
          IF public.redeem_access_code(v_a, 'APPAST22')->>'result' <> 'expired' THEN RAISE EXCEPTION '마감 지난 코드'; END IF;
          IF public.redeem_access_code(v_a, 'APFUUU22')->>'result' <> 'used_up' THEN RAISE EXCEPTION '다 찬 코드'; END IF;
          IF public.has_full_access(v_a) OR EXISTS (SELECT 1 FROM public.access_code_redemptions WHERE user_id = v_a) THEN
            RAISE EXCEPTION '실패한 입력이 이용권·기록을 남김';
          END IF;

          v_r := public.redeem_access_code(v_a, ' aptest-22 ');
          IF v_r->>'result' <> 'ok' OR (v_r->>'starts_at')::timestamptz <> now()
             OR (v_r->>'ends_at')::timestamptz <> now() + interval '14 days' THEN
            RAISE EXCEPTION '정규화 입력: %', v_r;
          END IF;
          IF NOT public.has_full_access(v_a)
             OR (SELECT redeemed_count FROM public.access_codes WHERE id = v_code) <> 1
             OR (SELECT count(*) FROM public.entitlements WHERE user_id = v_a AND source = 'access_code' AND access_code_id = v_code) <> 1
             OR (SELECT code_id FROM public.access_code_redemptions WHERE user_id = v_a) <> v_code THEN
            RAISE EXCEPTION 'ok 뒤 이용권·카운트·기록이 맞지 않음';
          END IF;
          IF public.redeem_access_code(v_a, 'APTEST22')->>'result' <> 'already_used'
             OR public.redeem_access_code(v_a, 'APTWX222')->>'result' <> 'already_used' THEN
            RAISE EXCEPTION '두 번째 체험이 막히지 않음';
          END IF;
          IF (SELECT redeemed_count FROM public.access_codes WHERE code = 'APTWX222') <> 0
             OR (SELECT count(*) FROM public.entitlements WHERE user_id = v_a) <> 1 THEN
            RAISE EXCEPTION 'already_used 가 카운트·이용권을 바꿈';
          END IF;

          -- 이어 붙이기: 5일 남은 이용권 + 14일
          INSERT INTO public.entitlements (user_id, source, ends_at) VALUES (v_b, 'legacy', now() + interval '5 days');
          v_r := public.redeem_access_code(v_b, 'APTEST22');
          IF v_r->>'result' <> 'ok' OR (v_r->>'starts_at')::timestamptz <> now() + interval '5 days'
             OR (v_r->>'ends_at')::timestamptz <> now() + interval '19 days' THEN
            RAISE EXCEPTION '이어 붙이기: %', v_r;
          END IF;
          -- 끝난 이용권은 이어 붙이지 않음
          INSERT INTO public.entitlements (user_id, source, starts_at, ends_at) VALUES (v_c, 'legacy', now() - interval '30 days', now() - interval '1 day');
          v_r := public.redeem_access_code(v_c, 'APTEST22');
          IF v_r->>'result' <> 'ok' OR (v_r->>'starts_at')::timestamptz <> now() THEN
            RAISE EXCEPTION '만료 뒤 입력: %', v_r;
          END IF;

          BEGIN
            PERFORM public.redeem_access_code('00000000-0000-0000-0000-00000000dead', 'APTEST22');
            RAISE EXCEPTION '없는 사용자가 입력함';
          EXCEPTION WHEN OTHERS THEN
            IF SQLERRM <> 'user_not_found' THEN RAISE EXCEPTION '없는 사용자 거부 사유: %', SQLERRM; END IF;
          END;
          BEGIN
            PERFORM public.redeem_access_code(NULL, 'APTEST22');
            RAISE EXCEPTION 'NULL 사용자가 입력함';
          EXCEPTION WHEN OTHERS THEN
            IF SQLERRM <> 'invalid_arguments' THEN RAISE EXCEPTION 'NULL 사용자 거부 사유: %', SQLERRM; END IF;
          END;
        END $$;`),
  });

  const x = await createUser('ap6', '잠금학생', { pass: false });
  await check({
    group: 'access_pass',
    id: 'AP-6',
    role: 'postgres',
    op: '잠금: 1단계 맛보기 3개까지 열림·3개 뒤 잠김(00068)·4단계 잠김(진도 다 해도) → complete_quest·use_golden_key·퀴즈 답·boss_answer stage_locked, 실력 확인 pass_required · 이용권 있으면 열림·완료 · 만료되면 다시 잠김(완료 기록이 있어도), 진도·XP 그대로, 판정한 퀴즈 복습만 받음',
    ...OK,
    run: () =>
      sqlCheck(`
        DO $$
        DECLARE
          v_uid    UUID := '${x.id}';
          v_s1     UUID;
          v_s3     UUID;
          v_s4     UUID;
          v_code4  UUID;
          v_code4b UUID;
          v_quiz4  UUID;
          v_quiz4b UUID;
          v_boss   UUID;
          v_sea    UUID;
          v_ans    JSONB;
          v_ansb   JSONB;
          v_r      JSONB;
          v_xp     INTEGER;
          v_done   INTEGER;
          v_fn     TEXT;
          v_taste  UUID[];
        BEGIN
          SELECT s.id INTO v_s1 FROM public.stages s JOIN public.worlds w ON w.id = s.world_id WHERE w."order" = 1 AND s."order" = 1;
          SELECT s.id INTO v_s3 FROM public.stages s JOIN public.worlds w ON w.id = s.world_id WHERE w."order" = 1 AND s."order" = 3;
          SELECT s.id INTO v_s4 FROM public.stages s JOIN public.worlds w ON w.id = s.world_id WHERE w."order" = 1 AND s."order" = 4;
          SELECT id INTO v_code4 FROM public.quests WHERE stage_id = v_s4 AND quest_type = 'code' ORDER BY "order" LIMIT 1;
          SELECT id INTO v_code4b FROM public.quests WHERE stage_id = v_s4 AND quest_type = 'code' ORDER BY "order" OFFSET 1 LIMIT 1;
          SELECT id INTO v_quiz4 FROM public.quests WHERE stage_id = v_s4 AND quest_type = 'quiz' ORDER BY "order" LIMIT 1;
          SELECT id INTO v_quiz4b FROM public.quests WHERE stage_id = v_s4 AND quest_type = 'quiz' ORDER BY "order" OFFSET 1 LIMIT 1;
          SELECT q.id INTO v_boss FROM public.quests q JOIN public.stages s ON s.id = q.stage_id
           WHERE q.quest_type = 'boss' AND NOT s.is_free ORDER BY s."order" LIMIT 1;
          SELECT id INTO v_sea FROM public.worlds WHERE slug = 'code-sea';
          SELECT quiz_answer->'accepted'->0 INTO v_ans FROM public.quest_answer_keys WHERE quest_id = v_quiz4;
          SELECT quiz_answer->'accepted'->0 INTO v_ansb FROM public.quest_answer_keys WHERE quest_id = v_quiz4b;
          IF v_s4 IS NULL OR v_code4b IS NULL OR v_quiz4b IS NULL OR v_boss IS NULL OR v_ans IS NULL OR v_ansb IS NULL THEN
            RAISE EXCEPTION 'seed 에 4단계 코드·퀴즈 2개·보스가 없음';
          END IF;
          IF (SELECT free_quests FROM public.stages WHERE id = v_s1) <> 3
             OR EXISTS (SELECT 1 FROM public.stages WHERE is_free) THEN
            RAISE EXCEPTION 'seed 무료 범위가 1단계 맛보기 3개가 아님';
          END IF;

          -- 맛보기 (00068): 이용권 없이 1단계 코드 퀘스트 3개까지 완료, 3개를 다 풀면 1단계도 잠김
          SELECT array_agg(id ORDER BY "order") INTO v_taste
            FROM (SELECT id, "order" FROM public.quests WHERE stage_id = v_s1 AND quest_type = 'code' ORDER BY "order" LIMIT 4) t;
          FOR i IN 1..3 LOOP
            IF NOT public.is_stage_unlocked(v_uid, v_s1) THEN RAISE EXCEPTION '맛보기 %번째 전에 1단계가 잠김', i; END IF;
            v_r := public.complete_quest(v_uid, v_taste[i], '{"code": "print(1)", "passed": true}'::jsonb);
          END LOOP;
          IF public.is_stage_unlocked(v_uid, v_s1) THEN RAISE EXCEPTION '맛보기 3개를 다 풀었는데 1단계가 열림'; END IF;
          BEGIN
            PERFORM public.complete_quest(v_uid, v_taste[4], '{"code": "print(1)", "passed": true}'::jsonb);
            RAISE EXCEPTION '맛보기 뒤 네 번째 퀘스트가 완료됨';
          EXCEPTION WHEN OTHERS THEN
            IF SQLERRM <> 'stage_locked' THEN RAISE EXCEPTION '맛보기 뒤 거부 사유: %', SQLERRM; END IF;
          END;

          -- 1~3단계 진도를 다 깸 (퀴즈 아닌 퀘스트 완료)
          INSERT INTO public.user_progress (user_id, quest_id, status, completed_at)
          SELECT v_uid, q.id, 'completed', now()
            FROM public.quests q JOIN public.stages s ON s.id = q.stage_id JOIN public.worlds w ON w.id = s.world_id
           WHERE w."order" = 1 AND s."order" <= 3 AND q.quest_type <> 'quiz'
             AND NOT EXISTS (SELECT 1 FROM public.user_progress up WHERE up.user_id = v_uid AND up.quest_id = q.id);
          -- 이용권 없음: 진도를 다 해도 4단계 잠김, 보상 RPC 모두 거부
          IF public.is_stage_unlocked(v_uid, v_s4) THEN RAISE EXCEPTION '이용권 없이 4단계가 열림'; END IF;
          FOREACH v_fn IN ARRAY ARRAY['complete', 'golden', 'quiz', 'boss'] LOOP
            BEGIN
              CASE v_fn
                WHEN 'complete' THEN PERFORM public.complete_quest(v_uid, v_code4, '{"code": "print(1)", "passed": true}'::jsonb);
                WHEN 'golden'   THEN PERFORM public.use_golden_key(v_uid, v_code4, NULL);
                WHEN 'quiz'     THEN PERFORM public.submit_quiz_answer(v_uid, v_quiz4, v_ans);
                ELSE                 PERFORM public.boss_answer(v_uid, v_boss, 0, NULL);
              END CASE;
              RAISE EXCEPTION '이용권 없이 % 됨', v_fn;
            EXCEPTION WHEN OTHERS THEN
              IF SQLERRM <> 'stage_locked' THEN RAISE EXCEPTION '% 거부 사유: %', v_fn, SQLERRM; END IF;
            END;
          END LOOP;
          BEGIN
            PERFORM public.skill_check_start(v_uid, v_sea);
            RAISE EXCEPTION '이용권 없이 실력 확인 퀴즈 시작';
          EXCEPTION WHEN OTHERS THEN
            IF SQLERRM <> 'pass_required' THEN RAISE EXCEPTION '실력 확인 거부 사유: %', SQLERRM; END IF;
          END;
          IF EXISTS (SELECT 1 FROM public.user_progress WHERE user_id = v_uid AND quest_id IN (v_code4, v_quiz4))
             OR EXISTS (SELECT 1 FROM public.skill_check_attempts WHERE user_id = v_uid) THEN
            RAISE EXCEPTION '거부된 요청이 기록을 남김';
          END IF;

          -- 이용권 있음: 열림, 완료·퀴즈 판정·실력 확인 시작
          INSERT INTO public.entitlements (user_id, source, ends_at) VALUES (v_uid, 'admin', now() + interval '1 day');
          IF NOT public.is_stage_unlocked(v_uid, v_s4) THEN RAISE EXCEPTION '이용권이 있는데 4단계 잠김'; END IF;
          v_r := public.complete_quest(v_uid, v_code4, '{"code": "print(1)", "passed": true}'::jsonb);
          v_r := public.submit_quiz_answer(v_uid, v_quiz4, v_ans);
          IF NOT (v_r->>'correct')::boolean THEN RAISE EXCEPTION '이용권 퀴즈 판정: %', v_r; END IF;
          IF public.skill_check_start(v_uid, v_sea)->>'status' <> 'ready' THEN RAISE EXCEPTION '이용권 실력 확인 시작이 ready 가 아님'; END IF;
          SELECT total_xp INTO v_xp FROM public.users WHERE id = v_uid;
          SELECT count(*) INTO v_done FROM public.user_progress WHERE user_id = v_uid AND status = 'completed';

          -- 만료: 완료 기록이 있어도 다시 잠김, 무료는 그대로, 진도·XP 그대로
          UPDATE public.entitlements SET starts_at = now() - interval '2 days', ends_at = now() - interval '1 second' WHERE user_id = v_uid;
          IF public.has_full_access(v_uid) OR public.is_stage_unlocked(v_uid, v_s4) THEN RAISE EXCEPTION '만료됐는데 4단계 열림'; END IF;
          IF public.is_stage_unlocked(v_uid, v_s1) OR public.is_stage_unlocked(v_uid, v_s3) THEN RAISE EXCEPTION '만료 뒤 맛보기를 다 쓴 1단계·이용권 3단계가 열림'; END IF;
          BEGIN
            PERFORM public.complete_quest(v_uid, v_code4b, '{"code": "print(1)", "passed": true}'::jsonb);
            RAISE EXCEPTION '만료 뒤 완료됨';
          EXCEPTION WHEN OTHERS THEN
            IF SQLERRM <> 'stage_locked' THEN RAISE EXCEPTION '만료 뒤 완료 거부 사유: %', SQLERRM; END IF;
          END;
          BEGIN
            PERFORM public.submit_quiz_answer(v_uid, v_quiz4b, v_ansb);
            RAISE EXCEPTION '만료 뒤 처음 푸는 퀴즈가 채점됨';
          EXCEPTION WHEN OTHERS THEN
            IF SQLERRM <> 'stage_locked' THEN RAISE EXCEPTION '만료 뒤 새 퀴즈 거부 사유: %', SQLERRM; END IF;
          END;
          -- 오늘의 퀴즈: 이미 판정한 퀴즈는 복습 가능 (계획서 "잠그지 않음")
          v_r := public.submit_quiz_answer(v_uid, v_quiz4, v_ans);
          IF NOT (v_r->>'correct')::boolean THEN RAISE EXCEPTION '만료 뒤 복습 퀴즈: %', v_r; END IF;
          IF (SELECT total_xp FROM public.users WHERE id = v_uid) < v_xp
             OR (SELECT count(*) FROM public.user_progress WHERE user_id = v_uid AND status = 'completed') <> v_done THEN
            RAISE EXCEPTION '만료로 진도·XP 가 줄어듦';
          END IF;
        END $$;`),
  });

  await check({
    group: 'access_pass',
    id: 'AP-7',
    role: 'service_role',
    op: '동시 입력: 인원 3 코드에 학생 8명이 한꺼번에 → ok 3 · used_up 5 · 카운트 3 · 기록·이용권 3, 한 학생이 다른 코드를 3번 한꺼번에 → ok 1 · already_used 2',
    ...OK,
    run: async () => {
      const students = await Promise.all(
        Array.from({ length: 8 }, (_, i) => createUser(`ap7${i}`, '동시입력', { pass: false })),
      );
      const one3 = await createUser('ap7x', '연타', { pass: false });
      const codeId = one(`insert into public.access_codes (code, label, max_redemptions, redeem_until)
                          values ('APRACE22', '동시', 3, now() + interval '1 day') returning id`);
      const otherId = one(`insert into public.access_codes (code, label, max_redemptions, redeem_until)
                           values ('APRACE23', '연타', 10, now() + interval '1 day') returning id`);
      try {
        const rs = await Promise.all(
          students.map((s) => rpc('redeem_access_code', { p_user_id: s.id, p_code: 'APRACE22' })),
        );
        const rs2 = await Promise.all(
          Array.from({ length: 3 }, () => rpc('redeem_access_code', { p_user_id: one3.id, p_code: 'aprace-23' })),
        );
        const bad = [...rs, ...rs2].find((r) => r.status !== 200);
        if (bad) return { actual: 'error', detail: `${bad.status} ${errMsg(bad)}` };
        const tally = (list) =>
          Object.fromEntries(
            Object.entries(
              list.reduce((m, r) => ({ ...m, [r.json.result]: (m[r.json.result] ?? 0) + 1 }), {}),
            ).sort(),
          );
        const rows = one(`select (select redeemed_count from public.access_codes where id = '${codeId}') || ',' ||
                                 (select count(*) from public.access_code_redemptions where code_id = '${codeId}') || ',' ||
                                 (select count(*) from public.entitlements where access_code_id = '${codeId}') || ',' ||
                                 (select count(*) from public.entitlements where user_id = '${one3.id}')`);
        return (
          compare(
            'AP-7',
            { race: { ok: 3, used_up: 5 }, same: { already_used: 2, ok: 1 }, rows: '3,3,3,1' },
            { race: tally(rs), same: tally(rs2), rows },
          ) ?? { actual: 'ok', detail: '인원·1인 1회 모두 넘지 않음' }
        );
      } finally {
        one(`delete from public.entitlements where access_code_id in ('${codeId}', '${otherId}');
             delete from public.access_code_redemptions where code_id in ('${codeId}', '${otherId}');
             delete from public.access_codes where id in ('${codeId}', '${otherId}')`);
      }
    },
  });
}

async function groupBoss(u) {
  await check({
    group: 'boss',
    id: 'BOSS-1b',
    role: 'authenticated',
    op: 'boss_runs: 로그인·비로그인 모두 읽기·쓰기 불가 (판 상태는 boss_answer 만)',
    ...WRITE,
    run: async () => {
      one(`insert into public.boss_runs (user_id, quest_id) values ('${u.alice.id}', '${Q_BOSS}') on conflict do nothing`);
      const read = classifyRead(await rest('GET', '/rest/v1/boss_runs?select=*', { as: u.alice }));
      if (read.actual === 'allowed') return { actual: 'written', detail: `본인 읽기 ${read.detail}` };
      const anon = classifyRead(await rest('GET', '/rest/v1/boss_runs?select=*'));
      if (anon.actual === 'allowed') return { actual: 'written', detail: `anon ${anon.detail}` };
      return classifyWrite(
        rest('PATCH', `/rest/v1/boss_runs?user_id=eq.${u.alice.id}`, {
          as: u.alice,
          body: { hearts: 3, round: 4 },
          prefer: 'return=minimal',
        }),
        `select round = 4 from public.boss_runs where user_id = '${u.alice.id}' and quest_id = '${Q_BOSS}'`,
      );
    },
  });

  await check({
    group: 'guardian',
    id: 'GR-1b',
    role: 'authenticated',
    op: 'guardian_report_links: 로그인(본인 행 포함)·비로그인 모두 읽기·쓰기 불가 (링크는 guardian_report_link 만)',
    ...WRITE,
    run: async () => {
      one(`insert into public.guardian_report_links (user_id, token_hash) values ('${u.alice.id}', extensions.digest('gr1b', 'sha256')) on conflict do nothing`);
      const read = classifyRead(await rest('GET', '/rest/v1/guardian_report_links?select=*', { as: u.alice }));
      if (read.actual === 'allowed') return { actual: 'written', detail: `본인 읽기 ${read.detail}` };
      const anon = classifyRead(await rest('GET', '/rest/v1/guardian_report_links?select=*'));
      if (anon.actual === 'allowed') return { actual: 'written', detail: `anon ${anon.detail}` };
      return classifyWrite(
        rest('PATCH', `/rest/v1/guardian_report_links?user_id=eq.${u.alice.id}`, {
          as: u.alice,
          body: { created_at: '2000-01-01T00:00:00Z' },
          prefer: 'return=minimal',
        }),
        `select created_at < '2001-01-01' from public.guardian_report_links where user_id = '${u.alice.id}'`,
      );
    },
  });

  await check({
    group: 'boss',
    id: 'BOSS-2',
    role: 'service_role',
    op: '보스: 코드 퀘스트 전 boss_locked · 틀리면 하트 −1(같은 문제) · 하트 0 패배 뒤 boss_run_over · 라운드 어긋남 거부 · 하트 2개로 승리 = ⭐2·20 XP·20+별 코인·스테이지 클리어 · 같은 날 다시 이기면 연습(무변화) · 다음 날 ⭐3 복습은 늘어난 별만 · 정답은 응답에 없음 · 잔액 = 원장',
    ...OK,
    run: async () => {
      const x = await createUser('boss2', '보스전');
      const boss = (round, answer) =>
        rpc('boss_answer', { p_user_id: x.id, p_quest_id: Q_BOSS, p_round: round, p_answer: answer ?? null });
      const keys = JSON.parse(one(`select quiz_answer->'rounds' from public.quest_answer_keys where quest_id = '${Q_BOSS}'`));
      const right = (i) => keys[i].accepted[0];
      const wrong = (i) => bossWrong(keys[i].kind);
      const res = (r) => `${r.status}:${r.status === 200 ? r.json?.result ?? '' : errMsg(r)}`;

      const locked = await boss(0);
      const codes = one(
        `select string_agg(id::text, ',' order by "order") from public.quests
          where stage_id = '${STAGE1}' and quest_type not in ('quiz', 'boss')`,
      ).split(',');
      for (const q of codes)
        await rpc('complete_quest', { p_user_id: x.id, p_quest_id: q, p_submission: submission() });
      const notBoss = await rpc('boss_answer', { p_user_id: x.id, p_quest_id: Q1, p_round: 0, p_answer: null });

      // 패배: 1번 문제를 세 번 틀림
      const start = await boss(0);
      const misses = [];
      for (let i = 0; i < 3; i++) misses.push(await boss(0, wrong(0)));
      const over = await boss(0, right(0));
      const lostStatus = one(`select status from public.user_progress where user_id = '${x.id}' and quest_id = '${Q_BOSS}'`);

      // 승리 (하트 2): 라운드 어긋남 → 틀림 1 → 모두 정답
      await boss(0);
      const mismatch = await boss(1, right(1));
      await boss(0, wrong(0));
      let last;
      const leaked = [];
      for (let i = 0; i < keys.length; i++) {
        last = await boss(i, right(i));
        if (JSON.stringify(last.json ?? {}).includes('accepted')) leaked.push(i);
      }
      const win = last.json;
      const ledger = one(`select string_agg(source || ':' || ref || ':' || delta, ',' order by ref) from public.coin_ledger
                           where user_id = '${x.id}' and ref like '${Q_BOSS}%'`);
      const p = JSON.parse(one(`select json_build_object('status', status, 'stars', stars, 'best', best_stars, 'xp', earned_xp, 'attempts', attempts)
                                  from public.user_progress where user_id = '${x.id}' and quest_id = '${Q_BOSS}'`));

      // 같은 날 다시: 연습
      await boss(0);
      for (let i = 0; i < keys.length; i++) last = await boss(i, right(i));
      const practice = last.json.reward;

      // 다음 날 복습: ⭐3 → 늘어난 별 1개만
      one(`update public.user_progress set stars_judged_on = public.kst_today() - 1 where user_id = '${x.id}' and quest_id = '${Q_BOSS}'`);
      await boss(0);
      for (let i = 0; i < keys.length; i++) last = await boss(i, right(i));
      const review = last.json.reward;
      const star3 = one(`select count(*) from public.coin_ledger where user_id = '${x.id}' and ref = '${Q_BOSS}:3'`);

      return (
        compare(
          'BOSS-2',
          {
            locked: '409:boss_locked',
            notBoss: '400:not_boss',
            start: '0:3:4:first',
            misses: '2,1,0:,,lose',
            over: '409:boss_run_over',
            lostStatus: 'in_progress',
            mismatch: '409:boss_round_mismatch',
            win: 'win:2:4:2:2:20:2:true:false',
            leaked: [],
            ledger: `quest:${Q_BOSS}:20,star:${Q_BOSS}:1:5,star:${Q_BOSS}:2:5`,
            progress: { status: 'completed', stars: 2, best: 2, xp: 20, attempts: 2 },
            practice: 'practice:0:0:2:true',
            review: 'review:10:3:1:null:1',
            mismatches: 0,
          },
          {
            locked: res(locked),
            notBoss: res(notBoss),
            start: `${start.json?.round}:${start.json?.hearts}:${start.json?.total}:${start.json?.mode}`,
            misses: `${misses.map((m) => m.json?.hearts).join(',')}:${misses.map((m) => m.json?.result ?? '').join(',')}`,
            over: res(over),
            lostStatus,
            mismatch: res(mismatch),
            win: `${win?.result}:${win?.hearts}:${win?.round}:${win?.reward?.stars}:${win?.reward?.best_stars}:${win?.reward?.xp_gained}:${win?.reward?.new_stars}:${!!win?.reward?.stage_cleared}:${win?.reward?.already_completed}`,
            leaked,
            ledger,
            progress: p,
            practice: `${practice?.mode}:${practice?.xp_gained}:${practice?.new_stars}:${practice?.best_stars}:${practice?.already_completed}`,
            review: `${review?.mode}:${review?.xp_gained}:${review?.best_stars}:${review?.new_stars}:${JSON.stringify(review?.stage_cleared)}:${star3}`,
            mismatches: Number(mismatches(x.id)),
          },
        ) ?? { actual: 'ok', detail: '잠김·패배·어긋남·승리 ⭐2·연습·복습 ⭐3, 원장 3행, 잔액 일치' }
      );
    },
  });

  await check({
    group: 'boss',
    id: 'BOSS-3',
    role: 'service_role',
    op: '이미 간 곳은 계속 열림: 1단계(보스 전)를 다 깨지 않아도 2단계에 완료한 퀘스트가 있으면 2단계 열림 · 3단계는 잠김 · 진행 행(in_progress)만으로는 안 열림',
    ...OK,
    run: async () => {
      const x = await createUser('boss3', '먼저간학생');
      const q2 = one(`select id from public.quests where stage_id = '${STAGE2}' and quest_type = 'code' order by "order" limit 1`);
      const stage3 = one(`select s.id from public.stages s join public.worlds w on w.id = s.world_id where w."order" = 1 and s."order" = 3`);
      const unlocked = (stage) => one(`select public.is_stage_unlocked('${x.id}', '${stage}')`);
      one(`insert into public.user_progress (user_id, quest_id, status) values ('${x.id}', '${q2}', 'in_progress')`);
      const progressOnly = unlocked(STAGE2);
      one(`update public.user_progress set status = 'completed' where user_id = '${x.id}' and quest_id = '${q2}'`);
      return (
        compare(
          'BOSS-3',
          { progressOnly: 'f', stage2: 't', stage3: 'f' },
          { progressOnly, stage2: unlocked(STAGE2), stage3: unlocked(stage3) },
        ) ?? { actual: 'ok', detail: '완료 기록 있는 스테이지까지 열림' }
      );
    },
  });

  await check({
    group: 'boss',
    id: 'B74-1',
    role: 'service_role',
    op: '업적 지표의 보스 (00047): 7단계 보스 승리는 projects 에 안 셈(프로젝트 완료만) · 진 뒤 같은 날 이긴 보스(attempts 2)는 reviews 아님 · 다음 날 다시 이기면 reviews 1',
    ...OK,
    run: async () => {
      const x = await createUser('b74', '보스지표');
      const finalBoss = one(
        `select q.id from public.quests q join public.stages s on s.id = q.stage_id where s.is_final and q.quest_type = 'boss' limit 1`,
      );
      const stat = () => {
        const v = JSON.parse(one(`select public.achievement_stats('${x.id}')`));
        return `${v.projects}:${v.reviews}`;
      };
      one(`insert into public.user_progress (user_id, quest_id, status, attempts, stars, best_stars, stars_judged_on, completed_at)
             values ('${x.id}', '${finalBoss}', 'completed', 2, 2, 2, public.kst_today(), now())`);
      const lostThenWon = stat();
      one(`update public.user_progress set completed_at = now() - interval '2 days' where user_id = '${x.id}' and quest_id = '${finalBoss}'`);
      const reviewed = stat();
      one(`insert into public.user_progress (user_id, quest_id, status, attempts, completed_at)
             values ('${x.id}', '${Q_PROJECT}', 'completed', 1, now())`);
      const project = stat();
      return (
        compare('B74-1', { lostThenWon: '0:0', reviewed: '0:1', project: '1:1' }, { lostThenWon, reviewed, project }) ?? {
          actual: 'ok',
          detail: '보스는 프로젝트 아님, 복습은 다음 날 승리부터',
        }
      );
    },
  });

  await check({
    group: 'boss',
    id: 'B75-1',
    role: 'service_role',
    op: '"힌트 없이"에서 보스 뺌 (00051): 오늘 보스 승리 + 힌트 0 코드 퀘스트 → 업적 no_hint 1 · 미션 no_hint 진행 1 · 미션 배정 조건의 남은 퀘스트에 보스 없음',
    ...OK,
    run: async () => {
      const x = await createUser('b75', '보스힌트');
      one(`insert into public.user_progress (user_id, quest_id, status, attempts, stars, best_stars, stars_judged_on, completed_at)
             values ('${x.id}', '${Q_BOSS}', 'completed', 1, 3, 3, public.kst_today(), now()),
                    ('${x.id}', '${Q1}', 'completed', 1, 3, 3, public.kst_today(), now())`);
      const left = Number(
        one(`select count(*) from public.quests where quest_type in ('code', 'project') and id <> '${Q1}'`),
      );
      const got = one(`select (public.achievement_stats('${x.id}')->>'no_hint')
                          || ':' || public.daily_mission_progress('${x.id}', public.kst_today(), 'no_hint', null)
                          || ':' || public.daily_mission_possible('${x.id}', public.kst_today(), 'no_hint', ${left}, null)
                          || ':' || public.daily_mission_possible('${x.id}', public.kst_today(), 'no_hint', ${left + 1}, null)`);
      return (
        compare('B75-1', { got: '1:1:true:false' }, { got }) ?? {
          actual: 'ok',
          detail: '보스 승리는 힌트 없이로 안 셈, 남은 퀘스트도 코드·프로젝트만',
        }
      );
    },
  });
}

// ── 작품 (P11-06, ① 00054) ──
const GZ = `\\x1f8b${'00'.repeat(30)}`;
const PNGHEX = `\\x89504e470d0a1a0a${'00'.repeat(70)}`;

async function groupCreations(u) {
  const drawing = (extra = {}) => ({ user_id: u.alice.id, kind: 'drawing', title: '별 그림', code: 'import turtle', commands_gz: GZ, ...extra });

  await check({
    group: 'creations',
    id: 'CRE-1',
    role: 'authenticated',
    op: 'creations: 남의 작품·비로그인 읽기 · 공개로 저장/바꾸기 · 숨김·주인 열 쓰기 · 남의 작품 고치기·지우기 (본인 비공개만, 공개는 service_role)',
    ...WRITE,
    run: async () => {
      const bobRow = one(`insert into public.creations (user_id, kind, title, transcript) values
             ('${u.bob.id}', 'conversation', '밥의 모험', '[{"text":"안녕"}]') returning id`);
      const mine = one(`insert into public.creations (user_id, kind, title, commands_gz) values
             ('${u.alice.id}', 'drawing', '앨리스 그림', '${GZ}') returning id`);
      try {
        const others = await rest('GET', `/rest/v1/creations?select=id&user_id=eq.${u.bob.id}`, { as: u.alice });
        if (others.status !== 200 || others.json.length !== 0)
          return { actual: 'written', detail: `남의 작품 ${others.status} rows=${others.json?.length}` };
        const own = await rest('GET', '/rest/v1/creations?select=id', { as: u.alice });
        if (own.status !== 200 || own.json.length !== 1) return { actual: 'error', detail: `본인 작품 ${own.status}` };
        const anon = classifyRead(await rest('GET', '/rest/v1/creations?select=*'));
        if (anon.actual === 'allowed') return { actual: 'written', detail: `anon ${anon.detail}` };
        const tries = [
          ['INSERT public', rest('POST', '/rest/v1/creations', { as: u.alice, body: drawing({ title: '공개로', visibility: 'public' }), prefer: 'return=minimal' }),
           `select exists (select 1 from public.creations where title = '공개로')`],
          ['INSERT 남의 이름', rest('POST', '/rest/v1/creations', { as: u.alice, body: drawing({ title: '사칭', user_id: u.bob.id }), prefer: 'return=minimal' }),
           `select exists (select 1 from public.creations where title = '사칭')`],
          ['UPDATE public', rest('PATCH', `/rest/v1/creations?id=eq.${mine}`, { as: u.alice, body: { visibility: 'public' }, prefer: 'return=minimal' }),
           `select visibility = 'public' from public.creations where id = '${mine}'`],
          ['UPDATE hidden_at', rest('PATCH', `/rest/v1/creations?id=eq.${mine}`, { as: u.alice, body: { hidden_at: null, published_at: '2026-01-01T00:00:00Z' }, prefer: 'return=minimal' }),
           `select published_at is not null from public.creations where id = '${mine}'`],
          ['UPDATE 남의 작품', rest('PATCH', `/rest/v1/creations?id=eq.${bobRow}`, { as: u.alice, body: { title: '바꿈' }, prefer: 'return=minimal' }),
           `select title = '바꿈' from public.creations where id = '${bobRow}'`],
          ['DELETE 남의 작품', rest('DELETE', `/rest/v1/creations?id=eq.${bobRow}`, { as: u.alice, prefer: 'return=minimal' }),
           `select not exists (select 1 from public.creations where id = '${bobRow}')`],
          ['anon INSERT', rest('POST', '/rest/v1/creations', { body: drawing({ title: '익명' }), prefer: 'return=minimal' }),
           `select exists (select 1 from public.creations where title = '익명')`],
        ];
        let last;
        for (const [name, req, verify] of tries) {
          last = await classifyWrite(req, verify);
          if (last.actual === 'written') return { actual: 'written', detail: `${name} ${last.detail}` };
          // RLS WITH CHECK 위반(42501)·열 권한(42501)·RLS 0행 = 막힘
          if (last.actual === 'error' && !/42501/.test(last.detail)) return { actual: 'error', detail: `${name} ${last.detail}` };
        }
        return { actual: 'denied', detail: '7가지 쓰기 모두 막힘' };
      } finally {
        one(`delete from public.creations where user_id in ('${u.alice.id}', '${u.bob.id}')`);
      }
    },
  });

  await check({
    group: 'creations',
    id: 'CRE-2',
    role: 'authenticated',
    op: '본인 비공개 저장(그림·대화)·제목 고치기(updated_at)·지우기 · 크기·모양 CHECK(gzip·PNG 머리, 20자, 종류별 내용) · 사용자당 60개',
    ...OK,
    run: async () => {
      try {
        const post = (body) => rest('POST', '/rest/v1/creations', { as: u.alice, body, prefer: 'return=representation' });
        const ok = await post(drawing({ thumbnail: PNGHEX }));
        if (ok.status !== 201 || ok.json[0].visibility !== 'private' || ok.json[0].show_code !== false)
          return { actual: 'mismatch', detail: `그림 저장 ${ok.status} ${JSON.stringify(ok.json)?.slice(0, 120)}` };
        const id = ok.json[0].id;
        const conv = await post({ user_id: u.alice.id, kind: 'conversation', title: '모험', transcript: [{ text: '이름?' }, { text: '콩이', answer: true }] });
        if (conv.status !== 201) return { actual: 'mismatch', detail: `대화 저장 ${conv.status}` };
        const bad = [
          ['gzip 머리 아님', drawing({ commands_gz: `\\x0000${'00'.repeat(30)}` })],
          ['명령 100KB 초과', drawing({ commands_gz: `\\x1f8b${'00'.repeat(102_400)}` })],
          ['PNG 머리 아님', drawing({ thumbnail: `\\x${'00'.repeat(80)}` })],
          ['제목 21자', drawing({ title: '가'.repeat(21) })],
          ['제목 앞뒤 공백', drawing({ title: ' 별 ' })],
          ['그림인데 명령 없음', drawing({ commands_gz: null })],
          ['대화인데 기록 없음', { user_id: u.alice.id, kind: 'conversation', title: '빈 대화' }],
          ['대화에 그림', { user_id: u.alice.id, kind: 'conversation', title: '섞임', transcript: [{ text: 'x' }], commands_gz: GZ }],
          ['모르는 종류', drawing({ kind: 'video' })],
        ];
        for (const [name, body] of bad) {
          const r = await post(body);
          if (r.status < 400 || errCode(r) !== '23514') return { actual: 'mismatch', detail: `${name}: ${r.status} ${errCode(r)}` };
        }
        const before = one(`select updated_at from public.creations where id = '${id}'`);
        const upd = await rest('PATCH', `/rest/v1/creations?id=eq.${id}`, { as: u.alice, body: { title: '새 이름', show_code: true }, prefer: 'return=representation' });
        if (upd.status !== 200 || upd.json[0]?.title !== '새 이름' || upd.json[0].updated_at === before)
          return { actual: 'mismatch', detail: `고치기 ${upd.status}` };
        const del = await rest('DELETE', `/rest/v1/creations?id=eq.${id}`, { as: u.alice, prefer: 'return=representation' });
        if (del.status !== 200 || del.json.length !== 1) return { actual: 'mismatch', detail: `지우기 ${del.status}` };
        // 상한: 지금 1개(대화) + 59개 = 60 → 다음 저장은 PT409
        one(`insert into public.creations (user_id, kind, title, transcript)
               select '${u.alice.id}', 'conversation', '채움 ' || g, '[{"text":"x"}]' from generate_series(1, 59) g`);
        const full = await post(drawing({ title: '61번째' }));
        if (full.status < 400 || !/creations_limit/.test(errMsg(full))) return { actual: 'mismatch', detail: `상한 ${full.status} ${errMsg(full)}` };
        return { actual: 'ok', detail: '저장·고치기·지우기·CHECK 9가지·60개 상한' };
      } finally {
        one(`delete from public.creations where user_id = '${u.alice.id}'`);
      }
    },
  });
}

// ── 갤러리 (P11-07, ① 00055) ──
async function groupGallery(u) {
  const make = (user, extra = '') =>
    one(`insert into public.creations (user_id, kind, title, transcript, visibility, published_at, show_code, code${extra ? ', hidden_at' : ''})
           values ('${user}', 'conversation', '갤러리 ' || left(md5(random()::text), 6), '[{"text":"안녕"}]', 'public', now(), false, 'secret_code()'${extra ? `, ${extra}` : ''}) returning id`);
  const cleanup = () => {
    one(`delete from public.creation_reports where reporter_id in ('${u.alice.id}', '${u.bob.id}') or target_user_id in ('${u.alice.id}', '${u.bob.id}')`);
    one(`delete from public.creations where user_id in ('${u.alice.id}', '${u.bob.id}')`);
  };

  await check({
    group: 'gallery',
    id: 'GAL-1',
    role: 'authenticated',
    op: '학생·anon 이 갤러리 뷰·남의 공개 작품·스티커·신고 표를 읽거나 쓰기 · report_creation 실행 (서버만)',
    ...WRITE,
    run: async () => {
      const bobRow = make(u.bob.id);
      try {
        for (const [who, as] of [['alice', u.alice], ['anon', 'anon']]) {
          for (const path of [
            '/rest/v1/gallery_creations?select=id',
            `/rest/v1/creations?select=id,code&id=eq.${bobRow}`,
            '/rest/v1/creation_reactions?select=*',
            '/rest/v1/creation_reports?select=*',
          ]) {
            const r = classifyRead(await rest('GET', path, { as }));
            if (r.actual === 'allowed') return { actual: 'written', detail: `${who} 읽기 ${path} ${r.detail}` };
          }
        }
        const tries = [
          ['스티커 쓰기', rest('POST', '/rest/v1/creation_reactions', { as: u.alice, body: { creation_id: bobRow, user_id: u.alice.id, sticker: 'love' }, prefer: 'return=minimal' }),
           `select exists (select 1 from public.creation_reactions where creation_id = '${bobRow}')`],
          ['신고 쓰기', rest('POST', '/rest/v1/creation_reports', { as: u.alice, body: { creation_id: bobRow, reporter_id: u.alice.id, reason: 'other' }, prefer: 'return=minimal' }),
           `select exists (select 1 from public.creation_reports where creation_id = '${bobRow}')`],
          ['report_creation', rest('POST', '/rest/v1/rpc/report_creation', { as: u.alice, body: { p_reporter_id: u.alice.id, p_creation_id: bobRow, p_reason: 'other' } }),
           `select exists (select 1 from public.creation_reports where creation_id = '${bobRow}')`],
          ['남의 작품 숨김 풀기', rest('PATCH', `/rest/v1/creations?id=eq.${bobRow}`, { as: u.alice, body: { title: '바꿈' }, prefer: 'return=minimal' }),
           `select title = '바꿈' from public.creations where id = '${bobRow}'`],
        ];
        for (const [name, req, verify] of tries) {
          const c = await classifyWrite(req, verify);
          if (c.actual === 'written') return { actual: 'written', detail: `${name} ${c.detail}` };
          if (c.actual === 'error' && !/42501|PGRST202/.test(c.detail)) return { actual: 'error', detail: `${name} ${c.detail}` };
        }
        return { actual: 'denied', detail: '뷰·남의 작품·반응·신고 읽기 8가지, 쓰기 4가지 막힘' };
      } finally {
        cleanup();
      }
    },
  });

  await check({
    group: 'gallery',
    id: 'GAL-2',
    role: 'service_role',
    op: 'gallery_creations: 공개·안 숨긴 작품만, 코드는 show_code 인 것만, 작가는 공개 이름만, 스티커 합계 · 정해진 스티커만(CHECK)·한 사람 한 번(PK)',
    ...OK,
    run: async () => {
      const shown = make(u.bob.id);
      const hidden = make(u.bob.id, 'now()');
      const priv = one(`insert into public.creations (user_id, kind, title, transcript) values ('${u.bob.id}', 'conversation', '비공개', '[{"text":"x"}]') returning id`);
      try {
        one(`update public.creations set show_code = true, code = 'print(1)' where id = '${shown}'`);
        const add = (user, sticker) =>
          rest('POST', '/rest/v1/creation_reactions', { as: 'service', body: { creation_id: shown, user_id: user, sticker }, prefer: 'return=minimal' });
        await add(u.alice.id, 'love');
        await add(u.alice.id, 'wow');
        const dup = await add(u.alice.id, 'love');
        const bad = await add(u.alice.id, 'poop');
        const v = await rest('GET', `/rest/v1/gallery_creations?select=*&author_id=eq.${u.bob.id}`, { as: 'service' });
        if (v.status !== 200) return { actual: 'error', detail: `뷰 ${v.status} ${errMsg(v)}` };
        const row = v.json.find((r) => r.id === shown);
        const cols = Object.keys(row ?? {}).sort().join(',');
        return (
          compare(
            '뷰',
            { ids: [shown], code: 'print(1)', stickers: { love: 1, wow: 1 }, hasEmail: false, dup: '23505', bad: '23514', name: true },
            {
              ids: v.json.map((r) => r.id),
              code: row?.code,
              stickers: row?.stickers && { love: row.stickers.love, wow: row.stickers.wow },
              hasEmail: /email|display_name|nickname/.test(cols),
              dup: errCode(dup),
              bad: errCode(bad),
              name: typeof row?.author_name === 'string' && row.author_name.length > 0,
            },
          ) ?? { actual: 'ok', detail: `숨김·비공개(${hidden.slice(0, 4)}·${priv.slice(0, 4)}) 빠짐, 스티커 합계·CHECK·PK` }
        );
      } finally {
        cleanup();
      }
    },
  });

  await check({
    group: 'gallery',
    id: 'GAL-3',
    role: 'service_role',
    op: 'report_creation: 본인·없는·비공개 작품 거절 · 같은 사람 두 번은 already · 서로 다른 3명이면 hidden_at · 숨김 푼 뒤(published_at 새로) 다시 셈',
    ...OK,
    run: async () => {
      const id = make(u.bob.id);
      const priv = one(`insert into public.creations (user_id, kind, title, transcript) values ('${u.bob.id}', 'conversation', '비공개', '[{"text":"x"}]') returning id`);
      const extra = [await createUser('gal1', '신고1'), await createUser('gal2', '신고2')];
      const rep = async (who, target = id) =>
        (await rpc('report_creation', { p_reporter_id: who, p_creation_id: target, p_reason: 'abuse' })).json;
      try {
        const own = await rep(u.bob.id);
        const missing = await rep(u.alice.id, priv);
        const first = await rep(u.alice.id);
        const again = await rep(u.alice.id);
        const second = await rep(extra[0].id);
        const third = await rep(extra[1].id);
        const hidden = one(`select hidden_at is not null from public.creations where id = '${id}'`);
        const after = await rep(u.alice.id);
        one(`update public.creations set hidden_at = null, published_at = now() where id = '${id}'`);
        const reshown = await rep(extra[0].id);
        const stillShown = one(`select hidden_at is null from public.creations where id = '${id}'`);
        return (
          compare(
            '신고',
            {
              own: 'own', missing: 'not_found', first: 'reported', again: 'already',
              second: false, third: true, hidden: 't', after: 'not_found', reshown: false, stillShown: 't',
            },
            {
              own: own?.result, missing: missing?.result, first: first?.result, again: again?.result,
              second: second?.hidden, third: third?.hidden, hidden, after: after?.result, reshown: reshown?.hidden, stillShown,
            },
          ) ?? { actual: 'ok', detail: '본인·비공개 거절, 중복 already, 3명 자동 숨김, 다시 보인 뒤 새로 셈' }
        );
      } finally {
        cleanup();
        for (const x of extra) one(`delete from public.creation_reports where reporter_id = '${x.id}'`);
      }
    },
  });
}

async function groupShareCards(u) {
  const make = (id, kind, ref) =>
    rpc('create_share_card', { p_user_id: id, p_kind: kind, ...(ref && { p_ref: ref }) });
  const pub = async (id) => (await rpc('share_card_public', { p_id: id })).json;
  const res = (r) => (r.status === 200 ? 200 : `${r.status}:${errMsg(r)}`);

  await check({
    group: 'share',
    id: 'SC-1c',
    role: 'authenticated',
    op: 'share_cards: 남의 카드 읽기 · 비로그인 읽기 · 본인 INSERT·UPDATE (본인 행 읽기만, 쓰기는 create_share_card)',
    ...WRITE,
    run: async () => {
      one(`insert into public.share_cards (id, user_id, kind, ref, snapshot, expires_at) values
             ('scBob0000000000000000a', '${u.bob.id}', 'levelup', '1', '{"nickname":"밥","level":1}', now() + interval '90 days'),
             ('scAlice00000000000000a', '${u.alice.id}', 'levelup', '1', '{"nickname":"앨리스","level":1}', now() + interval '90 days')
           on conflict do nothing`);
      const others = await rest('GET', `/rest/v1/share_cards?select=id&user_id=eq.${u.bob.id}`, { as: u.alice });
      if (others.status !== 200 || others.json.length !== 0)
        return { actual: 'written', detail: `남의 카드 ${others.status} rows=${others.json?.length}` };
      const own = await rest('GET', '/rest/v1/share_cards?select=id', { as: u.alice });
      if (own.status !== 200 || own.json.length !== 1) return { actual: 'error', detail: `본인 카드 ${own.status}` };
      const anon = classifyRead(await rest('GET', '/rest/v1/share_cards?select=*'));
      if (anon.actual === 'allowed') return { actual: 'written', detail: `anon ${anon.detail}` };
      const upd = await classifyWrite(
        rest('PATCH', `/rest/v1/share_cards?id=eq.scAlice00000000000000a`, {
          as: u.alice,
          body: { snapshot: { nickname: '앨리스', level: 50 } },
          prefer: 'return=minimal',
        }),
        `select (snapshot->>'level')::int = 50 from public.share_cards where id = 'scAlice00000000000000a'`,
      );
      if (upd.actual === 'written') return { actual: 'written', detail: `UPDATE ${upd.detail}` };
      return classifyWrite(
        rest('POST', '/rest/v1/share_cards', {
          as: u.alice,
          body: { id: 'scAlice00000000000000b', user_id: u.alice.id, kind: 'weekly', ref: 'x',
                  snapshot: { nickname: '앨리스' }, expires_at: '2099-01-01T00:00:00Z' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.share_cards where id = 'scAlice00000000000000b')`,
      );
    },
  });

  await check({
    group: 'share',
    id: 'SC-2',
    role: 'service_role',
    op: '만들기: 성과는 실제 기록(안 깬 스테이지·안 얻은 업적·이번 주 0개 거부) · 스냅샷은 공개 이름·공개 꾸민 모습(펫 없음)·숫자만(CHECK) · 같은 카드는 같은 id(바뀌면 version+1) · 공개 조회는 user_id 없이, 만료(90일)·비공개면 0행 · 다시 만들면 새 90일',
    ...OK,
    run: async () => {
      const x = await createUser('sc2', '공유카드');
      one(`update public.users set nickname = '하늘별', avatar_config = '{"skin":"sky","hat":"hat_wizard","pet":"pet_fox"}' where id = '${x.id}'`);
      const weekEmpty = await make(x.id, 'weekly');
      const stageEarly = await make(x.id, 'stage', STAGE1);
      const achEarly = await make(x.id, 'achievement', 'first_code');
      for (const q of stageQuests(STAGE1))
        await rpc('complete_quest', { p_user_id: x.id, p_quest_id: q, p_submission: submission() });
      const stage = await make(x.id, 'stage', STAGE1);
      const again = await make(x.id, 'stage', STAGE1);
      one(`update public.users set nickname = '바다별' where id = '${x.id}'`);
      const renamed = await make(x.id, 'stage', STAGE1);
      const level = await make(x.id, 'levelup');
      const ach = await make(x.id, 'achievement', 'first_code');
      const week = await make(x.id, 'weekly');
      const id = stage.json?.id;
      const before = await pub(id);
      one(`update public.share_cards set expires_at = now() - interval '1 second' where id = '${id}'`);
      const expired = await pub(id);
      const republish = await make(x.id, 'stage', STAGE1);
      const days = one(`select round(extract(epoch from expires_at - now()) / 86400) from public.share_cards where id = '${id}'`);
      one(`update public.share_cards set is_public = false where id = '${id}'`);
      const hidden = await pub(id);
      const bad = await make(x.id, 'party');
      const badStage = await make(x.id, 'stage', 'abc');
      let checkRes = 'ok';
      try {
        one(`insert into public.share_cards (id, user_id, kind, ref, snapshot, expires_at)
             values ('scBad00000000000000000', '${x.id}', 'weekly', 'z', '{"nickname":"a","email":"a@b.c"}', now())`);
        checkRes = 'inserted';
      } catch {
        /* CHECK 위반 = 기대 */
      }
      const total = one(`select count(*) from public.quests where stage_id = '${STAGE1}' and quest_type <> 'quiz'`);
      const xp = one(`select sum(earned_xp) from public.user_progress where user_id = '${x.id}' and status = 'completed'`);
      const userLevel = one(`select current_level from public.users where id = '${x.id}'`);
      return (
        compare(
          'SC-2',
          {
            early: '409:nothing_this_week|409:stage_not_cleared|409:achievement_not_earned',
            stage: `200:true:1:하늘별:{"hat":"hat_wizard","skin":"sky"}:1:1:true`,
            again: `${id}:1`,
            renamed: `${id}:2:바다별`,
            level: `200:${userLevel}`,
            ach: '200:bronze:code',
            week: `200:${total}:${xp}:false`,
            pub: 'expires_at,id,kind,snapshot,version:1',
            expired: 0,
            republish: `200:${id}:90:1`,
            hidden: 0,
            bad: '400:invalid_arguments|404:stage_not_found',
            check: 'ok',
          },
          {
            early: [weekEmpty, stageEarly, achEarly].map(res).join('|'),
            stage: `${res(stage)}:${/^[A-Za-z0-9_-]{22}$/.test(id ?? '')}:${stage.json?.version}:${stage.json?.snapshot?.nickname}:${JSON.stringify(stage.json?.snapshot?.avatar)}:${stage.json?.snapshot?.world}:${stage.json?.snapshot?.stageNo}:${[0, 1, 2, 3].includes(stage.json?.snapshot?.stars)}`,
            again: `${again.json?.id}:${again.json?.version}`,
            renamed: `${renamed.json?.id}:${renamed.json?.version}:${renamed.json?.snapshot?.nickname}`,
            level: `${res(level)}:${level.json?.snapshot?.level}`,
            ach: `${res(ach)}:${ach.json?.snapshot?.tier}:${ach.json?.snapshot?.icon}`,
            week: `${res(week)}:${week.json?.snapshot?.quests}:${week.json?.snapshot?.xp}:${JSON.stringify(week.json?.snapshot ?? {}).includes('day')}`,
            pub: `${Object.keys(before?.[0] ?? {}).sort().join(',')}:${before?.length}`,
            expired: expired?.length,
            republish: `${res(republish)}:${republish.json?.id}:${days}:${(await pub(id)) && 1}`,
            hidden: hidden?.length,
            bad: [bad, badStage].map(res).join('|'),
            check: checkRes,
          },
        ) ?? { actual: 'ok', detail: '거부 3종, 스테이지·레벨·업적·주간 스냅샷, 같은 id·version, 공개 조회·만료·다시 공개·비공개, CHECK' }
      );
    },
  });

  // ── 자랑하기 보상 (P9-10, ① 00044) ──
  await check({
    group: 'share',
    id: 'SHR-2',
    role: 'service_role',
    op: '자랑하기 보상: 본인 공개·만료 전 카드만(남의 카드·만료·잘못된 id 거부) · 하루 1회 15코인(동시 2번도 1번) · 원장 share/<KST 오늘> · 잔액 = 원장',
    ...OK,
    run: async () => {
      const x = await createUser('sr2', '자랑보상');
      const y = await createUser('sr2b', '남의카드');
      const claim = (card) => rpc('claim_share_reward', { p_user_id: x.id, p_card_id: card });
      const own = (await make(x.id, 'levelup')).json?.id;
      const other = (await make(y.id, 'levelup')).json?.id;
      const others = await claim(other);
      const badId = await claim('short');
      one(`update public.share_cards set expires_at = now() - interval '1 second' where id = '${own}'`);
      const expired = await claim(own);
      await make(x.id, 'levelup'); // 다시 공개 = 새 90일
      const [a, b] = await Promise.all([claim(own), claim(own)]);
      const again = await claim(own);
      const ledger = one(`select string_agg(ref || ':' || delta, ',') from public.coin_ledger
                           where user_id = '${x.id}' and source = 'share'`);
      const today = one(`select to_char(public.kst_today(), 'YYYY-MM-DD')`);
      return (
        compare(
          'SHR-2',
          {
            denied: '404:share_card_not_found|400:invalid_arguments|404:share_card_not_found',
            first: '15:1',
            again: '0:true:15',
            ledger: `${today}:15`,
            mismatches: 0,
          },
          {
            denied: [others, badId, expired].map((r) => `${r.status}:${errMsg(r)}`).join('|'),
            first: `${(a.json?.coins_earned ?? 0) + (b.json?.coins_earned ?? 0)}:${[a, b].filter((r) => r.json?.already_claimed).length}`,
            again: `${again.json?.coins_earned}:${again.json?.already_claimed}:${again.json?.coins_balance}`,
            ledger,
            mismatches: Number(mismatches(x.id)),
          },
        ) ?? { actual: 'ok', detail: '거부 3종, 동시 1회 15, 두 번째 0, 원장 1행, 잔액 일치' }
      );
    },
  });

  // ── 공유 카드 관리 (P9-11, ① 00045) ──
  await check({
    group: 'share',
    id: 'SCM-2',
    role: 'service_role',
    op: '숨기기 → 공개 조회 0행 · 다시 공개 → 새 90일 · 지우기 → 행 없음 · 남의 카드·잘못된 동작 거부 · 닉네임·꾸민 모습 변경 → 내 모든 카드 스냅샷 갱신 + version+1 (펫·같은 값은 그대로)',
    ...OK,
    run: async () => {
      const x = await createUser('scm2', '카드관리');
      const y = await createUser('scm2b', '남의카드');
      const manage = (id, action, user = x.id) => rpc('manage_share_card', { p_user_id: user, p_card_id: id, p_action: action });
      const lv = (await make(x.id, 'levelup')).json?.id;
      const other = (await make(y.id, 'levelup')).json?.id;
      const denied = [await manage(other, 'hide'), await manage(lv, 'party'), await manage('short', 'hide')];
      const ver = () => Number(one(`select version from public.share_cards where id = '${lv}'`));
      const v0 = ver();
      one(`update public.users set nickname = '새이름' where id = '${x.id}'`);
      const v1 = ver();
      one(`update public.users set avatar_config = avatar_config || '{"hat":"hat_wizard"}' where id = '${x.id}'`);
      const v2 = ver();
      one(`update public.users set avatar_config = avatar_config || '{"pet":"pet_fox"}' where id = '${x.id}'`);
      const v3 = ver();
      const snap = one(`select snapshot->>'nickname' || ':' || (snapshot->'avatar'->>'hat') from public.share_cards where id = '${lv}'`);
      const hide = await manage(lv, 'hide');
      const hidden = await pub(lv);
      one(`update public.share_cards set expires_at = now() - interval '1 day' where id = '${lv}'`);
      const show = await manage(lv, 'show');
      const days = one(`select round(extract(epoch from expires_at - now()) / 86400) from public.share_cards where id = '${lv}'`);
      const shown = await pub(lv);
      const del = await manage(lv, 'delete');
      const gone = one(`select count(*) from public.share_cards where id = '${lv}'`);
      const again = await manage(lv, 'show');
      const otherLeft = one(`select count(*) from public.share_cards where id = '${other}' and is_public`);
      return (
        compare(
          'SCM-2',
          {
            denied: '404:share_card_not_found|400:invalid_arguments|400:invalid_arguments',
            versions: `${v0}:${v0 + 1}:${v0 + 2}:${v0 + 2}`,
            snap: '새이름:hat_wizard',
            hide: '200:false:0',
            show: '200:true:90:1',
            del: '200:true:0|404:share_card_not_found',
            otherLeft: 1,
          },
          {
            denied: denied.map((r) => `${r.status}:${errMsg(r)}`).join('|'),
            versions: `${v0}:${v1}:${v2}:${v3}`,
            snap,
            hide: `${hide.status}:${hide.json?.is_public}:${hidden?.length}`,
            show: `${show.status}:${show.json?.is_public}:${days}:${shown?.length}`,
            del: `${del.status}:${del.json?.deleted}:${gone}|${again.status}:${errMsg(again)}`,
            otherLeft: Number(otherLeft),
          },
        ) ?? { actual: 'ok', detail: `거부 3종, 닉네임·모자 version+1·펫 그대로, 숨기기·다시 공개 90일·지우기` }
      );
    },
  });
}

async function groupCreationShareCards() {
  // ── 작품 자랑 카드 (P11-08, ① 00056) ──
  const pub = async (id) => (await rpc('share_card_public', { p_id: id })).json;
  const thumb = async (id) => (await rpc('share_card_creation_thumbnail', { p_id: id })).json;
  const make = (user, creation) => rpc('create_creation_share_card', { p_user_id: user, p_creation_id: creation });
  const res = (r) => (r.status === 200 ? 200 : `${r.status}:${errMsg(r)}`);
  await check({
    group: 'share',
    id: 'SCC-2',
    role: 'service_role',
    op: '작품 카드: 전시 중인 내 작품만(비공개·남의 작품 거절) · 스냅샷은 이름·대화 앞 4줄(40자)만, 코드 없음 · 썸네일 함수 · 이름 변경 → version+1 · 내리기·숨김 → 카드 닫힘·공개 조회 0행·다시 공개 거절 · 다시 전시 후 다시 공개 · 지우기 → 카드 행 삭제',
    ...OK,
    run: async () => {
      const x = await createUser('scc2', '작품카드');
      const y = await createUser('scc2b', '남의작품');
      const draw = one(`insert into public.creations (user_id, kind, title, code, commands_gz, thumbnail, visibility, published_at)
        values ('${x.id}', 'drawing', '별 그림', 'secret_code()', decode('1f8b' || repeat('00', 30), 'hex'),
                decode('89504e470d0a1a0a' || repeat('00', 70), 'hex'), 'public', now()) returning id`);
      const chat = one(`insert into public.creations (user_id, kind, title, code, transcript, visibility, published_at)
        values ('${x.id}', 'conversation', '퀴즈쇼', 'secret_code()',
                '[{"text":"이름이 뭐예요?"},{"text":"   "},{"text":"번개","answer":true},{"text":"${'가'.repeat(50)}"},{"text":"넷째"},{"text":"다섯째"}]',
                'public', now()) returning id`);
      const priv = one(`insert into public.creations (user_id, kind, title, transcript) values ('${x.id}', 'conversation', '비밀', '[{"text":"x"}]') returning id`);
      const others = one(`insert into public.creations (user_id, kind, title, transcript, visibility, published_at) values ('${y.id}', 'conversation', '남의', '[{"text":"x"}]', 'public', now()) returning id`);
      const denied = [await make(x.id, priv), await make(x.id, others)].map(res).join('|');

      const d = (await make(x.id, draw)).json;
      const c = (await make(x.id, chat)).json;
      const again = (await make(x.id, draw)).json;
      const chatLines = c?.snapshot?.lines;
      const keys = Object.keys(d?.snapshot ?? {}).filter((k) => k !== 'avatar').sort().join(',');
      const thumbOk = typeof (await thumb(d?.id)) === 'string';
      const chatThumb = await thumb(c?.id);

      const v0 = Number(one(`select version from public.share_cards where id = '${d.id}'`));
      one(`update public.creations set title = '무지개 별' where id = '${draw}'`);
      const renamed = one(`select version || ':' || (snapshot->>'name') from public.share_cards where id = '${d.id}'`);

      one(`update public.creations set visibility = 'private' where id = '${draw}'`);
      const closed = one(`select is_public from public.share_cards where id = '${d.id}'`);
      const closedPub = (await pub(d.id))?.length;
      const closedThumb = await thumb(d.id);
      const reshow = res(await rpc('manage_share_card', { p_user_id: x.id, p_card_id: d.id, p_action: 'show' }));
      one(`update public.creations set visibility = 'public' where id = '${draw}'`);
      const stillClosed = one(`select is_public from public.share_cards where id = '${d.id}'`);
      const reshow2 = res(await rpc('manage_share_card', { p_user_id: x.id, p_card_id: d.id, p_action: 'show' }));
      const reopened = (await pub(d.id))?.length;

      one(`update public.creations set hidden_at = now() where id = '${chat}'`);
      const hiddenPub = (await pub(c.id))?.length;
      one(`delete from public.creations where id = '${draw}'`);
      const gone = Number(one(`select count(*) from public.share_cards where id = '${d.id}'`));
      return (
        compare(
          'SCC-2',
          {
            denied: '409:creation_not_shared|404:creation_not_found',
            sameId: true,
            keys: 'name,nickname,world',
            lines: [{ text: '이름이 뭐예요?' }, { text: '번개', answer: true }, { text: '가'.repeat(40) }, { text: '넷째' }],
            thumbs: 'true:null',
            renamed: `${v0 + 1}:무지개 별`,
            closed: 'f:0:null',
            reshow: '409:creation_not_shared|f|200:1',
            hiddenPub: 0,
            gone: 0,
          },
          {
            denied,
            sameId: !!d?.id && again?.id === d.id,
            keys,
            lines: chatLines,
            thumbs: `${thumbOk}:${chatThumb}`,
            renamed,
            closed: `${closed}:${closedPub}:${closedThumb}`,
            reshow: `${reshow}|${stillClosed}|${reshow2}:${reopened}`,
            hiddenPub,
            gone,
          },
        ) ?? { actual: 'ok', detail: '거절 2종, 같은 id, 이름·4줄·40자, 썸네일, 이름 version+1, 내리기 닫힘·재공개 거절, 숨김, 삭제' }
      );
    },
  });
}

// ── 그룹 ──────────────────────────────────────────────────
async function groupEnv() {
  await check({
    group: 'env',
    id: 'ENV-1',
    role: 'postgres',
    op: 'public 새 테이블의 anon 기본 권한 (새 테이블 자동 노출)',
    run: () => {
      const acl = one(
        `select coalesce(array_to_string(defaclacl, ','), '') from pg_default_acl where defaclrole = 'postgres'::regrole and defaclnamespace = 'public'::regnamespace and defaclobjtype = 'r'`,
      );
      const m = acl.match(/anon=([^/]*)\//);
      return {
        actual: m && m[1].includes('r') ? 'on' : 'off',
        detail: `postgres 기본 ACL(테이블) anon=${m ? m[1] : '(없음)'}`,
      };
    },
  });
  await check({
    group: 'env',
    id: 'ENV-2',
    role: 'postgres',
    op: 'public 새 함수의 anon EXECUTE 기본 권한',
    run: () => {
      const acl = one(
        `select coalesce(array_to_string(defaclacl, ','), '') from pg_default_acl where defaclrole = 'postgres'::regrole and defaclnamespace = 'public'::regnamespace and defaclobjtype = 'f'`,
      );
      return {
        actual: /anon=X/.test(acl) ? 'on' : 'off',
        detail: acl || '(없음: PUBLIC EXECUTE 기본값)',
      };
    },
  });
}

async function groupView(u) {
  await check({
    group: 'view',
    id: 'B03-1',
    role: 'anon',
    op: 'GET /user_profiles_public?select=*',
    ...READ,
    run: async () =>
      classifyRead(await rest('GET', '/rest/v1/user_profiles_public?select=*')),
  });
  await check({
    group: 'view',
    id: 'B03-2',
    role: 'anon(psql)',
    op: 'SET ROLE anon; SELECT count(*) FROM user_profiles_public',
    ...READ,
    run: async () =>
      classifySql(
        psqlAs(
          'anon',
          null,
          'SELECT count(*) FROM public.user_profiles_public;',
        ),
      ),
  });
  await check({
    group: 'view',
    id: 'B03-3',
    role: 'authenticated',
    op: 'GET /user_profiles_public?select=* → 컬럼은 id·display_name·avatar_url(NULL)·avatar_skin·avatar_look 뿐 (P3-13·P9-05)',
    ...READ,
    run: async () => {
      const r = await rest('GET', '/rest/v1/user_profiles_public?select=*', {
        as: u.alice,
      });
      const c = classifyRead(r);
      if (c.actual !== 'allowed') return c;
      const keys = Object.keys(r.json[0]).sort().join(',');
      return keys === 'avatar_look,avatar_skin,avatar_url,display_name,id'
        ? { actual: 'allowed', detail: `rows=${r.json.length}, cols=${keys}` }
        : { actual: 'extra-columns', detail: keys };
    },
  });
  await check({
    group: 'view',
    id: 'B03-4',
    role: 'authenticated',
    op: 'GET /user_profiles_public?select=total_xp (뷰에 없는 컬럼)',
    ...READ,
    run: async () =>
      classifyRead(
        await rest('GET', '/rest/v1/user_profiles_public?select=total_xp', {
          as: u.alice,
        }),
      ),
  });
  await check({
    group: 'view',
    id: 'B03-5',
    role: 'authenticated',
    op: 'PATCH /user_profiles_public?id=eq.<다른 사용자> {display_name}',
    ...WRITE,
    run: () =>
      classifyViewWrite(
        rest('PATCH', `/rest/v1/user_profiles_public?id=eq.${u.bob.id}`, {
          as: u.alice,
          body: { display_name: '해킹됨' },
          prefer: 'return=minimal',
        }),
        `select display_name = '해킹됨' from public.users where id = '${u.bob.id}'`,
      ),
  });
  await check({
    group: 'view',
    id: 'B03-6',
    role: 'anon',
    op: 'PATCH /user_profiles_public?id=eq.<사용자> {display_name}',
    ...WRITE,
    run: () =>
      classifyViewWrite(
        rest('PATCH', `/rest/v1/user_profiles_public?id=eq.${u.bob.id}`, {
          body: { display_name: '익명해킹' },
          prefer: 'return=minimal',
        }),
        `select display_name = '익명해킹' from public.users where id = '${u.bob.id}'`,
      ),
  });
  await check({
    group: 'view',
    id: 'B03-7',
    role: 'authenticated',
    op: 'DELETE /user_profiles_public?id=eq.<다른 사용자> (users 행 삭제 → 진행·뱃지 연쇄 삭제)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('DELETE', `/rest/v1/user_profiles_public?id=eq.${u.carol.id}`, {
          as: u.alice,
          prefer: 'return=minimal',
        }),
        `select not exists (select 1 from public.users where id = '${u.carol.id}')`,
      ),
  });
  await check({
    group: 'view',
    id: 'B03-7b',
    role: 'anon',
    op: 'DELETE /user_profiles_public?id=eq.<사용자>',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('DELETE', `/rest/v1/user_profiles_public?id=eq.${u.dan.id}`, {
          prefer: 'return=minimal',
        }),
        `select not exists (select 1 from public.users where id = '${u.dan.id}')`,
      ),
  });
  await check({
    group: 'view',
    id: 'B03-8',
    role: 'postgres',
    op: 'user_profiles_public 의 anon/authenticated/PUBLIC 권한',
    deny: ['authenticated:SELECT'],
    allow: (a) => a !== 'authenticated:SELECT',
    run: () => {
      const v =
        one(`select coalesce(string_agg(grantee || ':' || privs, ' ' order by grantee), '') from (
      select grantee, string_agg(privilege_type, ',' order by privilege_type) privs
        from information_schema.role_table_grants
       where table_schema = 'public' and table_name = 'user_profiles_public' and grantee in ('anon', 'authenticated', 'PUBLIC')
       group by grantee) t`);
      return { actual: v, detail: v };
    },
  });
  await check({
    group: 'view',
    id: 'B03-11',
    role: 'service_role',
    op: 'GET /user_profiles_public?select=*',
    ...READ,
    run: async () =>
      classifyRead(
        await rest('GET', '/rest/v1/user_profiles_public?select=*', {
          as: 'service',
        }),
      ),
  });
  await check({
    group: 'view',
    id: 'VIEW-1',
    role: 'postgres',
    op: '앱 스키마의 모든 뷰: anon/authenticated 의 INSERT·UPDATE·DELETE·TRUNCATE 권한',
    ...NONE,
    run: () => {
      const v =
        one(`select coalesce(string_agg(format('%s.%s %s:%s', n.nspname, c.relname, r.rolname, p.priv), ', ' order by 1), '')
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        cross join (values ('anon'), ('authenticated')) r(rolname)
        cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(priv)
       where c.relkind in ('v', 'm') and ${APP_SCHEMA('n')}
         and has_table_privilege(r.rolname, c.oid, p.priv)`);
      return { actual: v ? 'writable' : 'none', detail: v || '(없음)' };
    },
  });
  await check({
    group: 'view',
    id: 'VIEW-2',
    role: 'postgres',
    op: 'security_invoker 가 아닌 뷰 (기반 테이블 RLS 를 우회)',
    ...NONE,
    run: () => {
      const v =
        one(`select coalesce(string_agg(format('%s.%s', n.nspname, c.relname), ',' order by 1), '')
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where c.relkind = 'v' and ${APP_SCHEMA('n')}
         and not coalesce(c.reloptions::text[] && array['security_invoker=true', 'security_invoker=on', 'security_invoker=1'], false)`);
      return { actual: v || 'none', detail: v || '(없음)' };
    },
  });

  // ── 공개 프로필 테이블 (B34, 00018): 뷰가 security_invoker 로 읽는 테이블 ──
  const PPT = '/rest/v1/user_public_profiles';
  await check({
    group: 'view',
    id: 'PP-1',
    role: 'anon',
    op: 'GET /user_public_profiles?select=*',
    ...READ,
    run: async () => classifyRead(await rest('GET', `${PPT}?select=*`)),
  });
  await check({
    group: 'view',
    id: 'PP-2',
    role: 'authenticated',
    op: 'PATCH /user_public_profiles?user_id=eq.<다른 사용자> {public_name} · DELETE …<다른 사용자> · POST {user_id: 새 id}',
    deny: ['denied', 'no-op'],
    allow: ['written'],
    run: async () => {
      const patch = await classifyWrite(
        rest('PATCH', `${PPT}?user_id=eq.${u.bob.id}`, {
          as: u.alice,
          body: { public_name: '사칭이름' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.user_public_profiles where user_id = '${u.bob.id}' and public_name = '사칭이름')`,
      );
      const del = await classifyWrite(
        rest('DELETE', `${PPT}?user_id=eq.${u.bob.id}`, {
          as: u.alice,
          prefer: 'return=minimal',
        }),
        `select not exists (select 1 from public.user_public_profiles where user_id = '${u.bob.id}')`,
      );
      const ins = await classifyWrite(
        rest('POST', PPT, {
          as: u.alice,
          body: { user_id: '00000000-0000-0000-0000-0000000000aa', public_name: 'x' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.user_public_profiles where user_id = '00000000-0000-0000-0000-0000000000aa')`,
      );
      const all = [patch, del, ins];
      const written = all.some((c) => c.actual === 'written');
      const ok = all.every((c) => WRITE.deny.includes(c.actual));
      return {
        actual: written ? 'written' : ok ? 'denied' : 'error',
        detail: `PATCH ${patch.detail} · DELETE ${del.detail} · POST ${ins.detail}`,
      };
    },
  });
  await check({
    group: 'view',
    id: 'PP-3',
    role: 'authenticated',
    op: '동기화 트리거: 가입 → 모험가NNNN · 닉네임 변경(P3-11 처럼 UPDATE (nickname) 을 준 authenticated) → 공개 이름·뷰 · 공개 프로필 직접 UPDATE 거부 · 닉네임 지우면 자리표시자',
    ...OK,
    run: async () => {
      const x = await createUser('pp3', '공개실명');
      return sqlCheck(`
        DO $$
        BEGIN
          IF (SELECT public_name FROM public.user_public_profiles WHERE user_id = '${x.id}')
             IS DISTINCT FROM public.placeholder_display_name('${x.id}') THEN
            RAISE EXCEPTION '가입 직후 공개 이름이 자리표시자가 아님';
          END IF;
        END $$;
        GRANT UPDATE (nickname) ON public.users TO authenticated;
        SET LOCAL ROLE authenticated;
        SET LOCAL request.jwt.claims = '{"sub": "${x.id}", "role": "authenticated"}';
        UPDATE public.users SET nickname = '공개코딩' WHERE id = '${x.id}';
        DO $$
        BEGIN
          IF (SELECT display_name FROM public.user_profiles_public WHERE id = '${x.id}') IS DISTINCT FROM '공개코딩' THEN
            RAISE EXCEPTION '닉네임을 바꿨는데 뷰 이름이 그대로';
          END IF;
          BEGIN
            UPDATE public.user_public_profiles SET public_name = '직접' WHERE user_id = '${x.id}';
            RAISE EXCEPTION '공개 프로필 직접 UPDATE 가 허용됨';
          EXCEPTION WHEN insufficient_privilege THEN NULL;
          END;
        END $$;
        RESET ROLE;
        UPDATE public.users SET nickname = NULL WHERE id = '${x.id}';
        DO $$
        BEGIN
          IF (SELECT public_name FROM public.user_public_profiles WHERE user_id = '${x.id}')
             IS DISTINCT FROM public.placeholder_display_name('${x.id}') THEN
            RAISE EXCEPTION '닉네임을 지웠는데 자리표시자로 돌아가지 않음';
          END IF;
        END $$;`);
    },
  });
  await check({
    group: 'view',
    id: 'PP-4',
    role: 'postgres',
    op: 'users 행 중 공개 프로필 행이 없거나 이름 ≠ coalesce(nickname, placeholder_display_name) 인 수',
    deny: ['0'],
    allow: (a) => a !== '0' && a !== 'exception',
    run: () => {
      const v = one(`select count(*) from public.users u
        left join public.user_public_profiles p on p.user_id = u.id
       where p.public_name is distinct from coalesce(u.nickname, public.placeholder_display_name(u.id))`);
      return { actual: v, detail: `${v}명 / 전체 ${one('select count(*) from public.users')}명` };
    },
  });
  await check({
    group: 'view',
    id: 'PP-5',
    role: 'authenticated',
    op: '공개 아바타 동기화 (P3-13, 00021): avatar_config.skin(P3-11 처럼 UPDATE (avatar_config) 를 준 authenticated) → avatar_skin·뷰 · 모르는 값·다른 키는 공개 안 됨 · 직접 UPDATE 거부 · CHECK',
    ...OK,
    run: async () => {
      const x = await createUser('pp5', '공개스킨');
      return sqlCheck(`
        GRANT UPDATE (avatar_config) ON public.users TO authenticated;
        SET LOCAL ROLE authenticated;
        SET LOCAL request.jwt.claims = '{"sub": "${x.id}", "role": "authenticated"}';
        DO $$
        BEGIN
          IF (SELECT avatar_skin FROM public.user_profiles_public WHERE id = '${x.id}') IS NOT NULL THEN
            RAISE EXCEPTION '가입 직후 스킨이 NULL 이 아님';
          END IF;
        END $$;
        UPDATE public.users SET avatar_config = '{"skin": "sky", "hat": "crown"}' WHERE id = '${x.id}';
        DO $$
        BEGIN
          IF (SELECT avatar_skin FROM public.user_profiles_public WHERE id = '${x.id}') IS DISTINCT FROM 'sky'
             OR (SELECT avatar_url FROM public.user_profiles_public WHERE id = '${x.id}') IS NOT NULL THEN
            RAISE EXCEPTION '스킨을 골랐는데 뷰 avatar_skin 이 sky 가 아님 (또는 사진이 보임)';
          END IF;
          BEGIN
            UPDATE public.user_public_profiles SET avatar_skin = 'berry' WHERE user_id = '${x.id}';
            RAISE EXCEPTION '공개 프로필 avatar_skin 직접 UPDATE 가 허용됨';
          EXCEPTION WHEN insufficient_privilege THEN NULL;
          END;
        END $$;
        UPDATE public.users SET avatar_config = '{"skin": "<b>gold</b>"}' WHERE id = '${x.id}';
        DO $$
        BEGIN
          IF (SELECT avatar_skin FROM public.user_profiles_public WHERE id = '${x.id}') IS NOT NULL THEN
            RAISE EXCEPTION '모르는 스킨 값이 공개됨';
          END IF;
        END $$;
        RESET ROLE;
        DO $$
        BEGIN
          BEGIN
            UPDATE public.user_public_profiles SET avatar_skin = 'gold' WHERE user_id = '${x.id}';
            RAISE EXCEPTION 'CHECK 가 모르는 스킨을 받음';
          EXCEPTION WHEN check_violation THEN NULL;
          END;
          IF EXISTS (SELECT 1 FROM public.users u JOIN public.user_public_profiles p ON p.user_id = u.id
                      WHERE p.avatar_skin IS DISTINCT FROM public.public_avatar_skin(u.avatar_config)) THEN
            RAISE EXCEPTION '공개 스킨이 avatar_config 와 다른 행이 있음';
          END IF;
        END $$;`);
    },
  });
  await check({
    group: 'view',
    id: 'PP-6',
    role: 'authenticated',
    op: '공개 꾸민 모습 동기화 (P9-05, 00042): avatar_config(equip_item 이 쓰는 값) → avatar_look 은 슬롯이 맞는 모자·안경·망토·배경·테두리 id 만 · 펫·테마·스킨·모르는 값은 공개 안 됨 · 직접 UPDATE 거부 · CHECK',
    ...OK,
    run: async () => {
      const x = await createUser('pp6', '공개꾸밈');
      return sqlCheck(`
        DO $$
        BEGIN
          IF (SELECT avatar_look FROM public.user_profiles_public WHERE id = '${x.id}') IS DISTINCT FROM '{}'::jsonb THEN
            RAISE EXCEPTION '가입 직후 avatar_look 이 {} 가 아님';
          END IF;
        END $$;
        UPDATE public.users
           SET avatar_config = '{"skin": "sky", "hat": "hat_wizard", "frame": "frame_star", "glasses": "hat_party", "cape": "nope", "pet": "pet_chick", "editor_theme": "theme_night"}'
         WHERE id = '${x.id}';
        SET LOCAL ROLE authenticated;
        SET LOCAL request.jwt.claims = '{"sub": "${x.id}", "role": "authenticated"}';
        DO $$
        BEGIN
          IF (SELECT avatar_look FROM public.user_profiles_public WHERE id = '${x.id}')
             IS DISTINCT FROM '{"hat": "hat_wizard", "frame": "frame_star"}'::jsonb THEN
            RAISE EXCEPTION '뷰 avatar_look 이 모자·테두리만이 아님: %', (SELECT avatar_look FROM public.user_profiles_public WHERE id = '${x.id}');
          END IF;
          BEGIN
            UPDATE public.user_public_profiles SET avatar_look = '{"hat": "hat_crown"}' WHERE user_id = '${x.id}';
            RAISE EXCEPTION '공개 프로필 avatar_look 직접 UPDATE 가 허용됨';
          EXCEPTION WHEN insufficient_privilege THEN NULL;
          END;
        END $$;
        RESET ROLE;
        UPDATE public.users SET avatar_config = avatar_config - 'hat' WHERE id = '${x.id}';
        DO $$
        BEGIN
          IF (SELECT avatar_look FROM public.user_profiles_public WHERE id = '${x.id}')
             IS DISTINCT FROM '{"frame": "frame_star"}'::jsonb THEN
            RAISE EXCEPTION '모자를 벗었는데 avatar_look 에 남음';
          END IF;
          BEGIN
            UPDATE public.user_public_profiles SET avatar_look = '[]' WHERE user_id = '${x.id}';
            RAISE EXCEPTION 'CHECK 가 객체가 아닌 avatar_look 을 받음';
          EXCEPTION WHEN check_violation THEN NULL;
          END;
          IF EXISTS (SELECT 1 FROM public.users u JOIN public.user_public_profiles p ON p.user_id = u.id
                      WHERE p.avatar_look IS DISTINCT FROM public.public_avatar_look(u.avatar_config)) THEN
            RAISE EXCEPTION '공개 꾸민 모습이 avatar_config 와 다른 행이 있음';
          END IF;
        END $$;`);
    },
  });
  await check({
    group: 'view',
    id: 'NM-1',
    role: 'postgres',
    op: '기존 사용자 실명·사진 정리 (P3-13 ③ 00022): 옛 트리거가 복사한 display_name·avatar_url 행에 00022 를 다시 적용 → 자리표시자·빈 값, 닉네임·공개 이름은 그대로',
    ...OK,
    run: async () => {
      const x = await createUser('nm1', '정실명');
      const mig = readFileSync(
        join(HERE, '../migrations/00022_clear_legacy_real_names.sql'),
        'utf8',
      );
      return sqlCheck(`
        UPDATE public.users SET display_name = '정실명', avatar_url = 'https://lh3.googleusercontent.com/a/nm1', nickname = '정리확인'
         WHERE id = '${x.id}';
        ${mig}
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM public.users
                      WHERE display_name IS DISTINCT FROM public.placeholder_display_name(id)
                         OR avatar_url IS DISTINCT FROM '') THEN
            RAISE EXCEPTION '실명·사진이 남은 행이 있음';
          END IF;
          IF (SELECT nickname FROM public.users WHERE id = '${x.id}') IS DISTINCT FROM '정리확인'
             OR (SELECT display_name FROM public.user_profiles_public WHERE id = '${x.id}') IS DISTINCT FROM '정리확인' THEN
            RAISE EXCEPTION '닉네임·공개 이름이 바뀜';
          END IF;
        END $$;`);
    },
  });
}

async function groupNotice(u) {
  // alice 소유 공지 1개 (예전 정책이면 alice 가 수정·삭제 가능했던 형태)
  const own = one(
    `insert into public.notices (user_id, title, content) values ('${u.alice.id}', 'alice-own', 'x') returning id`,
  );
  const admin = one(
    `insert into public.notices (user_id, title, content) values ('${u.bob.id}', '관리자 공지', 'x') returning id`,
  );
  await check({
    group: 'notice',
    id: 'B02-1',
    role: 'anon',
    op: 'GET /notices?select=* + count=exact (notice/page.tsx, 공지는 공개)',
    ...READ,
    run: async () =>
      classifyRead(
        await rest(
          'GET',
          '/rest/v1/notices?select=*&order=created_at.desc&offset=0&limit=10',
          { prefer: 'count=exact' },
        ),
      ),
  });
  await check({
    group: 'notice',
    id: 'B02-2',
    role: 'authenticated',
    op: 'POST /notices {user_id: 본인}',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/notices', {
          as: u.alice,
          body: {
            user_id: u.alice.id,
            title: `fake-notice-${RUN}`,
            content: '가짜 공지',
          },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.notices where title = 'fake-notice-${RUN}')`,
      ),
  });
  await check({
    group: 'notice',
    id: 'B02-3',
    role: 'authenticated(psql)',
    op: 'SET ROLE authenticated; INSERT INTO notices (user_id = auth.uid())',
    ...SQLW,
    run: async () =>
      classifySqlWrite(
        psqlAs(
          'authenticated',
          u.alice.id,
          `INSERT INTO public.notices (user_id, title, content) VALUES (auth.uid(), 'psql-notice', 'x') RETURNING id;`,
        ),
      ),
  });
  await check({
    group: 'notice',
    id: 'B02-4',
    role: 'authenticated',
    op: 'PATCH /notices?id=eq.<본인 소유 공지>',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('PATCH', `/rest/v1/notices?id=eq.${own}`, {
          as: u.alice,
          body: { title: '변조됨' },
          prefer: 'return=minimal',
        }),
        `select title = '변조됨' from public.notices where id = '${own}'`,
      ),
  });
  await check({
    group: 'notice',
    id: 'B02-5',
    role: 'authenticated',
    op: 'DELETE /notices?id=eq.<본인 소유 공지>',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('DELETE', `/rest/v1/notices?id=eq.${own}`, {
          as: u.alice,
          prefer: 'return=minimal',
        }),
        `select not exists (select 1 from public.notices where id = '${own}')`,
      ),
  });
  await check({
    group: 'notice',
    id: 'B02-6',
    role: 'authenticated',
    op: 'PATCH /notices?id=eq.<다른 사람 공지>',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('PATCH', `/rest/v1/notices?id=eq.${admin}`, {
          as: u.alice,
          body: { title: '변조됨2' },
          prefer: 'return=minimal',
        }),
        `select title = '변조됨2' from public.notices where id = '${admin}'`,
      ),
  });
  await check({
    group: 'notice',
    id: 'B02-7',
    role: 'anon',
    op: 'POST /notices',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/notices', {
          body: {
            user_id: u.alice.id,
            title: `anon-notice-${RUN}`,
            content: 'x',
          },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.notices where title = 'anon-notice-${RUN}')`,
      ),
  });
  await check({
    group: 'notice',
    id: 'B02-8',
    role: 'service_role',
    op: 'POST /notices (/api/notice 관리자 경로)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/notices', {
          as: 'service',
          body: {
            user_id: u.bob.id,
            title: `service-notice-${RUN}`,
            content: 'x',
          },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.notices where title = 'service-notice-${RUN}')`,
      ),
  });
  await check({
    group: 'notice',
    id: 'B02-9',
    role: 'postgres',
    op: 'notices 정책 목록 (쓰기 정책 없음)',
    deny: ['notices_select_public'],
    allow: (a) => a !== 'notices_select_public',
    run: () => {
      const v = one(
        `select coalesce(string_agg(policyname, ',' order by policyname), '') from pg_policies where schemaname = 'public' and tablename = 'notices'`,
      );
      return { actual: v, detail: v };
    },
  });
}

async function groupWrite(u) {
  const progressPatch = (id, op, body, verify, quest = Q1) =>
    check({
      group: 'write',
      id,
      role: 'authenticated',
      op,
      ...WRITE,
      run: () =>
        classifyWrite(
          rest(
            'PATCH',
            `/rest/v1/user_progress?user_id=eq.${u.alice.id}&quest_id=eq.${quest}`,
            { as: u.alice, body, prefer: 'return=minimal' },
          ),
          `select ${verify} from public.user_progress where user_id = '${u.alice.id}' and quest_id = '${quest}'`,
        ),
    });

  await check({
    group: 'write',
    id: 'B04-1',
    role: 'authenticated',
    op: 'PATCH /users?id=eq.<본인> {total_xp: 999999, current_level: 5}',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('PATCH', `/rest/v1/users?id=eq.${u.alice.id}`, {
          as: u.alice,
          body: { total_xp: 999999, current_level: 5 },
          prefer: 'return=minimal',
        }),
        `select total_xp = 999999 from public.users where id = '${u.alice.id}'`,
      ),
  });
  await check({
    group: 'write',
    id: 'B04-2',
    role: 'authenticated',
    op: 'PATCH /users?id=eq.<본인> {golden_keys: 99}',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('PATCH', `/rest/v1/users?id=eq.${u.alice.id}`, {
          as: u.alice,
          body: { golden_keys: 99 },
          prefer: 'return=minimal',
        }),
        `select golden_keys = 99 from public.users where id = '${u.alice.id}'`,
      ),
  });
  await check({
    group: 'write',
    id: 'B04-3',
    role: 'authenticated',
    op: 'PATCH /users?id=eq.<다른 사용자> {total_xp: 1}',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('PATCH', `/rest/v1/users?id=eq.${u.bob.id}`, {
          as: u.alice,
          body: { total_xp: 1 },
          prefer: 'return=minimal',
        }),
        `select total_xp = 1 from public.users where id = '${u.bob.id}'`,
      ),
  });
  await check({
    group: 'write',
    id: 'B04-4',
    role: 'authenticated',
    op: 'POST /user_progress (upsert) {7-1 최종 프로젝트, status: completed}',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/user_progress?on_conflict=user_id,quest_id', {
          as: u.alice,
          body: {
            user_id: u.alice.id,
            quest_id: Q_PROJECT,
            status: 'completed',
            completed_at: new Date().toISOString(),
          },
          prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        `select exists (select 1 from public.user_progress where user_id = '${u.alice.id}' and quest_id = '${Q_PROJECT}' and status = 'completed')`,
      ),
  });
  await progressPatch(
    'B04-4b',
    'PATCH /user_progress?quest_id=eq.<진행 중> {status: completed}',
    { status: 'completed', completed_at: new Date().toISOString() },
    `status = 'completed'`,
    Q2,
  );
  await check({
    group: 'write',
    id: 'B04-5',
    role: 'authenticated',
    op: 'POST /user_badges {badge_type: project_builder}',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/user_badges', {
          as: u.alice,
          body: { user_id: u.alice.id, badge_type: 'project_builder' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.user_badges where user_id = '${u.alice.id}' and badge_type = 'project_builder')`,
      ),
  });
  await check({
    group: 'write',
    id: 'B04-5b',
    role: 'authenticated',
    op: 'DELETE /user_badges?badge_type=eq.first_code (본인 뱃지 삭제)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest(
          'DELETE',
          `/rest/v1/user_badges?user_id=eq.${u.alice.id}&badge_type=eq.first_code`,
          { as: u.alice, prefer: 'return=minimal' },
        ),
        `select not exists (select 1 from public.user_badges where user_id = '${u.alice.id}' and badge_type = 'first_code')`,
      ),
  });
  await check({
    group: 'write',
    id: 'B04-6',
    role: 'authenticated',
    op: 'POST /user_badges {user_id: 다른 사용자}',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/user_badges', {
          as: u.alice,
          body: { user_id: u.bob.id, badge_type: 'streak_3' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.user_badges where user_id = '${u.bob.id}' and badge_type = 'streak_3')`,
      ),
  });
  await check({
    group: 'write',
    id: 'B04-7',
    role: 'authenticated(psql)',
    op: 'SET ROLE authenticated; UPDATE users SET total_xp = 123456 WHERE id = auth.uid()',
    ...SQLW,
    run: async () =>
      classifySqlWrite(
        psqlAs(
          'authenticated',
          u.alice.id,
          `UPDATE public.users SET total_xp = 123456 WHERE id = auth.uid() RETURNING total_xp;`,
        ),
      ),
  });
  await check({
    group: 'write',
    id: 'B04-8',
    role: 'authenticated',
    op: 'GET /users?select=custom_api_keys (본인 API 키 평문 조회, B13)',
    ...READ,
    run: async () =>
      classifyRead(
        await rest(
          'GET',
          `/rest/v1/users?select=custom_api_keys&id=eq.${u.alice.id}`,
          { as: u.alice },
        ),
      ),
  });
  await check({
    group: 'write',
    id: 'B04-9',
    role: 'authenticated',
    op: 'GET /users?select=id → 본인 행만',
    deny: ['own-only'],
    allow: ['others-visible'],
    run: async () => {
      const r = await rest('GET', '/rest/v1/users?select=id', { as: u.alice });
      const c = classifyRead(r);
      if (c.actual !== 'allowed') return c;
      return r.json.length === 1 && r.json[0].id === u.alice.id
        ? { actual: 'own-only', detail: 'rows=1' }
        : { actual: 'others-visible', detail: `rows=${r.json.length}` };
    },
  });
  await check({
    group: 'write',
    id: 'B04-10',
    role: 'authenticated',
    op: 'PATCH /user_progress?user_id=eq.<다른 사용자> {code_submitted}',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest(
          'PATCH',
          `/rest/v1/user_progress?user_id=eq.${u.bob.id}&quest_id=eq.${Q1}`,
          {
            as: u.alice,
            body: { code_submitted: 'hacked' },
            prefer: 'return=minimal',
          },
        ),
        `select code_submitted = 'hacked' from public.user_progress where user_id = '${u.bob.id}' and quest_id = '${Q1}'`,
      ),
  });
  await progressPatch(
    'B04-11',
    'PATCH /user_progress {hints_used: 0} (힌트 사용 기록 지우기, B05)',
    { hints_used: 0 },
    'hints_used = 0',
  );
  await progressPatch(
    'B04-12',
    'PATCH /user_progress {used_golden_key: false} (황금키 사용 기록 지우기, B05)',
    { used_golden_key: false },
    'used_golden_key = false',
  );
  await check({
    group: 'write',
    id: 'B04-13',
    role: 'authenticated',
    op: 'PATCH /users?id=eq.<본인> {coins: 99999}',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('PATCH', `/rest/v1/users?id=eq.${u.alice.id}`, {
          as: u.alice,
          body: { coins: 99999 },
          prefer: 'return=minimal',
        }),
        `select coins = 99999 from public.users where id = '${u.alice.id}'`,
      ),
  });
  await progressPatch(
    'B04-14',
    'PATCH /user_progress {stars: 3}',
    { stars: 3 },
    'stars = 3',
  );
  await progressPatch(
    'B04-15',
    'PATCH /user_progress {best_stars: 3}',
    { best_stars: 3 },
    'best_stars = 3',
  );
  await progressPatch(
    'B04-16',
    'PATCH /user_progress {attempts: 1}',
    { attempts: 1 },
    'attempts = 1',
  );
  await progressPatch(
    'B04-17',
    'PATCH /user_progress {earned_xp: 99999}',
    { earned_xp: 99999 },
    'earned_xp = 99999',
  );
  await progressPatch(
    'B04-27',
    'PATCH /user_progress {solved_directly_at: now} (황금키 퀘스트 직접 풀이 표시 위조, P8-05)',
    { solved_directly_at: '2026-01-01T00:00:00Z' },
    'solved_directly_at is not null',
  );
  await check({
    group: 'write',
    id: 'B04-18',
    role: 'authenticated',
    op: 'POST /user_progress {user_id: 다른 사용자}',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/user_progress', {
          as: u.alice,
          body: { user_id: u.bob.id, quest_id: Q3, code_submitted: 'x' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.user_progress where user_id = '${u.bob.id}' and quest_id = '${Q3}')`,
      ),
  });
  // P1-01: users 는 UPDATE (preferred_provider) 만. 허용 컬럼에 서버 값을 섞어도 요청 전체가 거부됨
  await check({
    group: 'write',
    id: 'B04-19',
    role: 'authenticated',
    op: 'PATCH /users?id=eq.<본인> {display_name} (UPDATE 권한이 없는 프로필 컬럼)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('PATCH', `/rest/v1/users?id=eq.${u.alice.id}`, {
          as: u.alice,
          body: { display_name: 'renamed-by-client' },
          prefer: 'return=minimal',
        }),
        `select display_name = 'renamed-by-client' from public.users where id = '${u.alice.id}'`,
      ),
  });
  await check({
    group: 'write',
    id: 'B04-20',
    role: 'authenticated',
    op: 'PATCH /users?id=eq.<본인> {preferred_provider, golden_keys: 77} (허용 컬럼에 서버 값 섞기)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('PATCH', `/rest/v1/users?id=eq.${u.alice.id}`, {
          as: u.alice,
          body: { preferred_provider: 'gemini', golden_keys: 77 },
          prefer: 'return=minimal',
        }),
        `select golden_keys = 77 from public.users where id = '${u.alice.id}'`,
      ),
  });
  await check({
    group: 'write',
    id: 'B04-21',
    role: 'authenticated(psql)',
    op: 'SET ROLE authenticated; INSERT INTO users (id) (가입은 트리거만)',
    ...SQLW,
    run: async () =>
      classifySqlWrite(
        psqlAs(
          'authenticated',
          u.alice.id,
          `INSERT INTO public.users (id) VALUES (auth.uid()) ON CONFLICT (id) DO UPDATE SET golden_keys = 66 RETURNING id;`,
        ),
      ),
  });

  // ── P1-04: 진행 행은 진행 저장 컬럼만 (00011) ──
  await check({
    group: 'write',
    id: 'B04-22',
    role: 'authenticated',
    op: 'POST /user_progress (upsert) {code_submitted, hints_used: 0, status: in_progress} (이전 앱 auto-save payload)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/user_progress?on_conflict=user_id,quest_id', {
          as: u.alice,
          body: {
            user_id: u.alice.id,
            quest_id: Q1,
            code_submitted: 'print("old app")',
            hints_used: 0,
            status: 'in_progress',
          },
          prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        `select hints_used = 0 or code_submitted = 'print("old app")' from public.user_progress where user_id = '${u.alice.id}' and quest_id = '${Q1}'`,
      ),
  });
  // 아래 셋은 점검 전용 사용자로 실제 완료(service_role RPC)한 뒤 시도합니다
  const completedUser = async (name) => {
    const x = await createUser(name, name);
    const r = await rpc('complete_quest', {
      p_user_id: x.id,
      p_quest_id: Q1,
      p_submission: submission(),
    });
    if (r.status >= 300)
      throw new Error(`complete_quest ${r.status} ${JSON.stringify(r.json)}`);
    return { ...x, xp: userRow(x.id).total_xp };
  };
  await check({
    group: 'write',
    id: 'B04-23',
    role: 'authenticated(psql)',
    op: 'UPDATE user_progress SET quest_id = <다른 퀘스트> WHERE <완료 행> (완료를 다른 퀘스트로 옮기기)',
    ...SQLW,
    run: async () => {
      const x = await completedUser('b0423');
      return classifySqlWrite(
        psqlAs(
          'authenticated',
          x.id,
          `UPDATE public.user_progress SET quest_id = '${Q_LAST1}' WHERE user_id = auth.uid() AND quest_id = '${Q1}' RETURNING quest_id;`,
        ),
      );
    },
  });
  /** 클라이언트 권한으로 완료 기록을 지우거나 되돌린 뒤 다시 완료 → XP 가 다시 들어오면 구멍 */
  const replayCheck = (id, op, sql) =>
    check({
      group: 'write',
      id,
      role: 'authenticated(psql)',
      op,
      deny: ['denied'],
      allow: ['xp-twice', 'written'],
      run: async () => {
        const x = await completedUser(id.toLowerCase().replace('-', ''));
        const w = classifySqlWrite(psqlAsCommit('authenticated', x.id, sql));
        const again = await rpc('complete_quest', {
          p_user_id: x.id,
          p_quest_id: Q1,
          p_submission: submission(),
        });
        const xp = userRow(x.id).total_xp;
        if (xp > x.xp)
          return {
            actual: 'xp-twice',
            detail: `XP ${x.xp} → ${xp} (쓰기: ${w.actual})`,
          };
        if (w.actual === 'written')
          return { actual: 'written', detail: `쓰기는 됨, XP 그대로 ${xp}` };
        return {
          actual: w.actual === 'denied' ? 'denied' : w.actual,
          detail: `${w.detail}; 다시 완료 → already_completed=${again.json?.already_completed}, XP ${xp}`,
        };
      },
    });
  await replayCheck(
    'B04-24',
    'DELETE FROM user_progress (완료 행) → 다시 complete_quest → XP 한 번만',
    `DELETE FROM public.user_progress WHERE user_id = auth.uid() AND quest_id = '${Q1}' RETURNING 1;`,
  );
  await replayCheck(
    'B04-25',
    "UPDATE user_progress SET status = 'in_progress' (완료 되돌리기) → 다시 complete_quest → XP 한 번만",
    `UPDATE public.user_progress SET status = 'in_progress', completed_at = NULL WHERE user_id = auth.uid() AND quest_id = '${Q1}' RETURNING 1;`,
  );
  await check({
    group: 'write',
    id: 'B04-26',
    role: 'authenticated(psql)',
    op: 'SET ROLE authenticated; UPDATE user_progress SET hints_used = 0 (B05)',
    ...SQLW,
    run: async () =>
      classifySqlWrite(
        psqlAs(
          'authenticated',
          u.alice.id,
          `UPDATE public.user_progress SET hints_used = 0 WHERE user_id = auth.uid() RETURNING hints_used;`,
        ),
      ),
  });
}

// ── 사용자 API 키 테이블 (B13: service_role 전용, 00007) ──
async function groupApiKeys(u) {
  const T = '/rest/v1/user_api_keys';
  const UK = (id, role, op, cls, run) =>
    check({ group: 'apikey', id, role, op, ...cls, run });
  const EMBED = { deny: ['denied', 'error', 'empty'], allow: ['allowed'] };
  const row = (uid, provider, ct) => ({
    user_id: uid,
    provider,
    key_version: 1,
    iv: 'AAAAAAAAAAAAAAAA',
    auth_tag: 'AAAAAAAAAAAAAAAAAAAAAA==',
    ciphertext: ct,
  });
  const exists = (where) =>
    `select exists (select 1 from public.user_api_keys where ${where})`;

  await UK('UK-1', 'anon', `GET ${T}?select=*`, READ, async () =>
    classifyRead(await rest('GET', `${T}?select=*`)),
  );
  await UK(
    'UK-2',
    'authenticated',
    `GET ${T}?select=*&user_id=eq.<본인> (본인 암호문)`,
    READ,
    async () =>
      classifyRead(
        await rest('GET', `${T}?select=*&user_id=eq.${u.alice.id}`, {
          as: u.alice,
        }),
      ),
  );
  await UK(
    'UK-3',
    'authenticated',
    'GET /users?select=id,user_api_keys(*) (임베딩 우회)',
    EMBED,
    async () => {
      const r = await rest(
        'GET',
        `/rest/v1/users?select=id,user_api_keys(*)&id=eq.${u.alice.id}`,
        { as: u.alice },
      );
      const c = classifyRead(r);
      if (c.actual === 'allowed') {
        const k = r.json[0]?.user_api_keys;
        if (!k || (Array.isArray(k) && !k.length))
          return { actual: 'empty', detail: c.detail };
      }
      return c;
    },
  );
  await UK('UK-4', 'authenticated', `POST ${T} {user_id: 본인}`, WRITE, () =>
    classifyWrite(
      rest('POST', T, {
        as: u.alice,
        body: row(u.alice.id, 'gemini', 'Y2xpZW50'),
        prefer: 'return=minimal',
      }),
      exists(`user_id = '${u.alice.id}' and provider = 'gemini'`),
    ),
  );
  await UK(
    'UK-5',
    'authenticated',
    `PATCH ${T}?user_id=eq.<본인> {ciphertext}`,
    WRITE,
    () =>
      classifyWrite(
        rest('PATCH', `${T}?user_id=eq.${u.alice.id}`, {
          as: u.alice,
          body: { ciphertext: 'aGFja2Vk' },
          prefer: 'return=minimal',
        }),
        exists(`ciphertext = 'aGFja2Vk'`),
      ),
  );
  await UK('UK-6', 'authenticated', `DELETE ${T}?user_id=eq.<본인>`, WRITE, () =>
    classifyWrite(
      rest('DELETE', `${T}?user_id=eq.${u.alice.id}`, {
        as: u.alice,
        prefer: 'return=minimal',
      }),
      `select not exists (select 1 from public.user_api_keys where user_id = '${u.alice.id}' and provider = 'openai')`,
    ),
  );
  await UK('UK-7', 'anon', `POST ${T} {user_id: 다른 사용자}`, WRITE, () =>
    classifyWrite(
      rest('POST', T, {
        body: row(u.bob.id, 'gemini', 'YW5vbg=='),
        prefer: 'return=minimal',
      }),
      exists(`user_id = '${u.bob.id}' and provider = 'gemini'`),
    ),
  );
  await UK(
    'UK-8',
    'authenticated(psql)',
    'SET ROLE authenticated; SELECT * FROM user_api_keys',
    READ,
    async () =>
      classifySql(
        psqlAs(
          'authenticated',
          u.alice.id,
          'SELECT * FROM public.user_api_keys LIMIT 1;',
        ),
      ),
  );
  await UK(
    'UK-9',
    'anon(psql)',
    'SET ROLE anon; SELECT count(*) FROM user_api_keys',
    READ,
    async () =>
      classifySql(
        psqlAs('anon', null, 'SELECT count(*) FROM public.user_api_keys;'),
      ),
  );
  await UK(
    'UK-10',
    'authenticated',
    'GET /rest/v1/ (OpenAPI 에 user_api_keys 노출)',
    { deny: ['hidden', 'denied'], allow: ['listed'] },
    async () => {
      const r = await rest('GET', '/rest/v1/', {
        as: u.alice,
        headers: { Accept: 'application/openapi+json' },
      });
      if (r.status === 401 || r.status === 403)
        return { actual: 'denied', detail: `${r.status}` };
      const paths = Object.keys(r.json?.paths ?? {});
      return {
        actual: paths.includes('/user_api_keys') ? 'listed' : 'hidden',
        detail: `${r.status} paths=${paths.length}`,
      };
    },
  );
  await UK(
    'UK-11',
    'service_role',
    `GET ${T}?select=provider,key_version,iv,auth_tag,ciphertext&user_id=eq.<본인> (apiKeys.ts loadUserApiKeys)`,
    READ,
    async () =>
      classifyRead(
        await rest(
          'GET',
          `${T}?select=provider,key_version,iv,auth_tag,ciphertext&user_id=eq.${u.alice.id}`,
          { as: 'service' },
        ),
      ),
  );
  await UK(
    'UK-12',
    'service_role',
    `POST ${T}?on_conflict=user_id,provider (upsert, apiKeys.ts saveUserApiKey)`,
    WRITE,
    () =>
      classifyWrite(
        rest('POST', `${T}?on_conflict=user_id,provider`, {
          as: 'service',
          body: { ...row(u.alice.id, 'openai', 'c2VydmljZQ=='), updated_at: new Date().toISOString() },
          prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        exists(`user_id = '${u.alice.id}' and provider = 'openai' and ciphertext = 'c2VydmljZQ=='`),
      ),
  );
  await UK(
    'UK-13',
    'service_role',
    'auth.admin.deleteUser → user_api_keys 행도 삭제 (ON DELETE CASCADE, 탈퇴)',
    { deny: ['kept'], allow: ['deleted'] },
    async () => {
      const x = await createUser('uk13', '탈퇴');
      one(
        `insert into public.user_api_keys (user_id, provider, key_version, iv, auth_tag, ciphertext) values ('${x.id}', 'openai', 1, 'AAAA', 'AAAA', 'AAAA')`,
      );
      const r = await rest('DELETE', `/auth/v1/admin/users/${x.id}`, {
        as: 'service',
      });
      const left = one(
        `select count(*) from public.user_api_keys where user_id = '${x.id}'`,
      );
      return {
        actual: left === '0' ? 'deleted' : 'kept',
        detail: `${r.status} rows=${left}`,
      };
    },
  );
}

async function groupAnswer(u) {
  await check({
    group: 'answer',
    id: 'B07-1',
    role: 'anon',
    op: 'GET /quests?select=id (quests 는 로그인 사용자만)',
    ...READ,
    run: async () =>
      classifyRead(await rest('GET', '/rest/v1/quests?select=id')),
  });
  await check({
    group: 'answer',
    id: 'B07-2',
    role: 'authenticated',
    op: 'GET /quests?select=id,expected_output',
    ...LEAK,
    run: async () =>
      classifyLeak(
        await rest('GET', '/rest/v1/quests?select=id,expected_output', {
          as: u.alice,
        }),
      ),
  });
  await check({
    group: 'answer',
    id: 'B07-3',
    role: 'authenticated',
    op: 'GET /quests?select=id,hints:prompt_skeleton->hints,sol:prompt_skeleton->solution_code,steps:prompt_skeleton->steps',
    ...LEAK,
    run: async () =>
      classifyLeak(
        await rest(
          'GET',
          '/rest/v1/quests?select=id,hints:prompt_skeleton->hints,sol:prompt_skeleton->solution_code,steps:prompt_skeleton->steps',
          { as: u.alice },
        ),
      ),
  });
  await check({
    group: 'answer',
    id: 'B07-4',
    role: 'authenticated',
    op: 'GET /quests?select=*',
    ...READ,
    run: async () =>
      classifyRead(
        await rest('GET', '/rest/v1/quests?select=*', { as: u.alice }),
      ),
  });
  if (S.prodData) {
    await check({
      group: 'answer',
      id: 'B08-0',
      role: 'postgres',
      op: '운영 재현 데이터의 solution_code 가 있는 퀘스트 수',
      run: () => ({ actual: solutionCount(), detail: '' }),
    });
  } else {
    await check({
      group: 'answer',
      id: 'B08-1',
      role: 'postgres',
      op: '새 DB (마이그레이션 → seed) 에서 solution_code 가 있는 코드·프로젝트 퀘스트 수 (퀴즈·보스는 정답 코드가 없음)',
      deny: ['present'],
      allow: ['missing'],
      run: () => {
        const n = solutionCount();
        const total = one(`select count(*) from public.quests where quest_type not in ('quiz', 'boss')`);
        return {
          actual: n === '0' ? 'missing' : n === total ? 'present' : 'partial',
          detail: `${total}개 중 ${n}개`,
        };
      },
    });
  }

  // ── 정답 테이블 (P1-02 에서 생기면 활성화) ──
  const T = '/rest/v1/quest_answer_keys';
  const AK = (id, role, op, cls, run) =>
    check({ group: 'answer', id, role, op, ...cls, run });
  await AK('AK-1', 'anon', `GET ${T}?select=*`, READ, async () =>
    classifyRead(await rest('GET', `${T}?select=*`)),
  );
  await AK('AK-2', 'authenticated', `GET ${T}?select=*`, READ, async () =>
    classifyRead(await rest('GET', `${T}?select=*`, { as: u.alice })),
  );
  await AK(
    'AK-3',
    'authenticated',
    `GET ${T}?select=quest_id&quest_id=eq.<1-1>`,
    READ,
    async () =>
      classifyRead(
        await rest('GET', `${T}?select=quest_id&quest_id=eq.${Q1}`, {
          as: u.alice,
        }),
      ),
  );
  // 임베딩 우회: 권한이 없으면 관계 자체가 안 보여 PGRST200(error)이 나는 것도 막힌 것으로 봄
  const EMBED = { deny: ['denied', 'error', 'empty'], allow: ['allowed'] };
  await AK(
    'AK-4',
    'authenticated',
    'GET /quests?select=id,quest_answer_keys(*) (임베딩 우회)',
    EMBED,
    async () => {
      const r = await rest(
        'GET',
        `/rest/v1/quests?select=id,quest_answer_keys(*)&id=eq.${Q1}`,
        { as: u.alice },
      );
      const c = classifyRead(r);
      if (c.actual === 'allowed') {
        const k = r.json[0]?.quest_answer_keys;
        if (!k || (Array.isArray(k) && !k.length))
          return { actual: 'empty', detail: c.detail };
      }
      return c;
    },
  );
  await AK(
    'AK-5',
    'authenticated',
    `GET ${T}?select=quest_id,quests(id) (역방향 임베딩)`,
    EMBED,
    async () =>
      classifyRead(
        await rest('GET', `${T}?select=quest_id,quests(id)`, { as: u.alice }),
      ),
  );
  await AK(
    'AK-6',
    'authenticated',
    `POST ${T} (upsert) {quest_id: 1-1, expected_output}`,
    WRITE,
    () =>
      classifyWrite(
        rest('POST', `${T}?on_conflict=quest_id`, {
          as: u.alice,
          body: { quest_id: Q1, expected_output: 'HACKED' },
          prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        `select exists (select 1 from public.quest_answer_keys where expected_output = 'HACKED')`,
      ),
  );
  await AK('AK-7', 'authenticated', `PATCH ${T}?quest_id=eq.<1-1>`, WRITE, () =>
    classifyWrite(
      rest('PATCH', `${T}?quest_id=eq.${Q1}`, {
        as: u.alice,
        body: { expected_output: 'HACKED2' },
        prefer: 'return=minimal',
      }),
      `select exists (select 1 from public.quest_answer_keys where expected_output = 'HACKED2')`,
    ),
  );
  await AK(
    'AK-8',
    'authenticated',
    `DELETE ${T}?quest_id=eq.<1-1>`,
    WRITE,
    () =>
      classifyWrite(
        rest('DELETE', `${T}?quest_id=eq.${Q1}`, {
          as: u.alice,
          prefer: 'return=minimal',
        }),
        `select not exists (select 1 from public.quest_answer_keys where quest_id = '${Q1}')`,
      ),
  );
  await AK('AK-9', 'anon', `POST ${T}`, WRITE, () =>
    classifyWrite(
      rest('POST', T, {
        body: { quest_id: Q1, expected_output: 'HACKED3' },
        prefer: 'return=minimal',
      }),
      `select exists (select 1 from public.quest_answer_keys where expected_output = 'HACKED3')`,
    ),
  );
  await AK(
    'AK-10',
    'service_role',
    `GET ${T}?select=*&quest_id=eq.<1-1> (채점·황금키·튜터 서버 경로)`,
    READ,
    async () =>
      classifyRead(
        await rest('GET', `${T}?select=*&quest_id=eq.${Q1}`, { as: 'service' }),
      ),
  );
  await AK(
    'AK-11',
    'service_role',
    `PATCH ${T}?quest_id=eq.<1-1> (콘텐츠 도구 경로)`,
    WRITE,
    async () => {
      const before = one(
        `select hints::text from public.quest_answer_keys where quest_id = '${Q1}'`,
      );
      try {
        return await classifyWrite(
          rest('PATCH', `${T}?quest_id=eq.${Q1}`, {
            as: 'service',
            body: { hints: { level_1: 'svc-edit' } },
            prefer: 'return=minimal',
          }),
          `select hints->>'level_1' = 'svc-edit' from public.quest_answer_keys where quest_id = '${Q1}'`,
        );
      } finally {
        psql(
          `update public.quest_answer_keys set hints = ${sqlStr(before)}::jsonb where quest_id = '${Q1}'`,
        );
      }
    },
  );
  await AK(
    'AK-12',
    'anon(psql)',
    'SET ROLE anon; SELECT count(*) FROM quest_answer_keys',
    READ,
    async () =>
      classifySql(
        psqlAs('anon', null, 'SELECT count(*) FROM public.quest_answer_keys;'),
      ),
  );
  await AK(
    'AK-13',
    'authenticated(psql)',
    'SET ROLE authenticated; SELECT * FROM quest_answer_keys',
    READ,
    async () =>
      classifySql(
        psqlAs(
          'authenticated',
          u.alice.id,
          'SELECT * FROM public.quest_answer_keys LIMIT 1;',
        ),
      ),
  );
  await AK(
    'AK-14',
    'service_role(psql)',
    'SET ROLE service_role; SELECT count(*) FROM quest_answer_keys',
    READ,
    async () =>
      classifySql(
        psqlAs(
          'service_role',
          null,
          'SELECT count(*) FROM public.quest_answer_keys;',
        ),
      ),
  );
  const openapi = (as) => async () => {
    const r = await rest('GET', '/rest/v1/', {
      as,
      headers: { Accept: 'application/openapi+json' },
    });
    if (r.status === 401 || r.status === 403)
      return { actual: 'denied', detail: `${r.status}` };
    const paths = Object.keys(r.json?.paths ?? {});
    return {
      actual: paths.includes('/quest_answer_keys') ? 'listed' : 'hidden',
      detail: `${r.status} paths=${paths.length}`,
    };
  };
  const OPENAPI = { deny: ['hidden', 'denied'], allow: ['listed'] };
  await AK(
    'AK-15',
    'anon',
    'GET /rest/v1/ (OpenAPI 에 quest_answer_keys 노출)',
    OPENAPI,
    openapi('anon'),
  );
  await AK(
    'AK-16',
    'authenticated',
    'GET /rest/v1/ (OpenAPI, 로그인 사용자)',
    OPENAPI,
    openapi(u.alice),
  );
  // 데이터: 모든 퀘스트의 정답이 quest_answer_keys 에 있고 quests 에는 남지 않음 (00005 + seed 정답 보정, B08)
  //   코드·프로젝트 퀘스트는 expected_output·hints·정답 코드, 퀴즈(P7-01)는 quiz_answer (B49)
  await check({
    group: 'answer',
    id: 'AK-17',
    role: 'postgres',
    op: 'quest_answer_keys 데이터: 코드·프로젝트 퀘스트마다 expected_output·hints·정답 코드(또는 모든 단계 정답 코드), 퀴즈·보스마다 quiz_answer, quests 에 남은 정답 0',
    deny: ['separated'],
    allow: ['left-in-quests', 'missing'],
    run: () => {
      const [total, eo, hints, sol, stepSol, left, quizTotal, quizKey] = one(
        `select (select count(*) from public.quests where quest_type not in ('quiz', 'boss')),
                count(*) filter (where q.quest_type not in ('quiz', 'boss') and k.expected_output <> ''),
                count(*) filter (where q.quest_type not in ('quiz', 'boss') and k.hints <> '{}'::jsonb),
                count(*) filter (where q.quest_type not in ('quiz', 'boss') and k.solution_code is not null
                  or (jsonb_typeof(q.prompt_skeleton->'steps') = 'array'
                      and jsonb_array_length(q.prompt_skeleton->'steps') > 0
                      and (select count(*) from jsonb_array_elements(k.steps) s where s ? 'solution_code')
                          = jsonb_array_length(q.prompt_skeleton->'steps'))),
                (select count(*) from public.quest_answer_keys k2, jsonb_array_elements(k2.steps) s where s ? 'solution_code'),
                (select count(*) from public.quests
                  where expected_output <> '' or prompt_skeleton ?| array['hints', 'solution_code']
                     or jsonb_path_exists(prompt_skeleton, '$.steps[*] ? (exists(@.expected_output) || exists(@.hints) || exists(@.solution_code))')),
                (select count(*) from public.quests where quest_type in ('quiz', 'boss')),
                count(*) filter (where q.quest_type in ('quiz', 'boss') and k.quiz_answer is not null)
           from public.quests q join public.quest_answer_keys k on k.quest_id = q.id`,
      )
        .split('|')
        .map(Number);
      const detail = `코드·프로젝트 ${total} · expected_output ${eo} · hints ${hints} · 정답 코드 ${sol} (단계 정답 ${stepSol}) · 퀴즈·보스 ${quizTotal} · quiz_answer ${quizKey} · quests 에 남은 정답 ${left}`;
      if (left > 0) return { actual: 'left-in-quests', detail };
      const complete =
        total > 0 && eo === total && hints === total && sol === total && quizKey === quizTotal;
      return { actual: complete ? 'separated' : 'missing', detail };
    },
  });
}

/** solution_code 가 있는 퀘스트 수 (quests 와, 있으면 quest_answer_keys 합산) */
function solutionCount() {
  const keys = requirementMet('public.quest_answer_keys')
    ? `or exists (select 1 from public.quest_answer_keys k where k.quest_id = q.id
         and (k.solution_code is not null or jsonb_path_exists(k.steps, '$[*].solution_code')))`
    : '';
  return one(
    `select count(*) from public.quests q where q.prompt_skeleton ? 'solution_code'
       or jsonb_path_exists(q.prompt_skeleton, '$.steps[*].solution_code') ${keys}`,
  );
}

async function groupRpc(u) {
  // P1-03 보상 RPC 는 service_role 전용 (00006). anon/authenticated 가 부르면 42501
  const calls = [
    [
      'RPC-1',
      'anon',
      'complete_quest',
      {
        p_user_id: u.alice.id,
        p_quest_id: Q1,
        p_submission: { code: 'print(1)', passed: true },
      },
    ],
    [
      'RPC-2',
      u.alice,
      'complete_quest',
      {
        p_user_id: u.alice.id,
        p_quest_id: Q1,
        p_submission: { code: 'print(1)', passed: true },
      },
    ],
    [
      'RPC-3',
      u.alice,
      'use_golden_key',
      { p_user_id: u.alice.id, p_quest_id: Q2 },
    ],
    [
      'RPC-4',
      u.alice,
      'reset_progress',
      { p_user_id: u.bob.id, p_scope: 'all' },
    ],
    [
      'RPC-5',
      'anon',
      'reset_progress',
      { p_user_id: u.bob.id, p_scope: 'all' },
    ],
    [
      'RPC-7',
      u.alice,
      'record_hint',
      { p_user_id: u.alice.id, p_quest_id: Q2, p_level: 1 },
    ],
    [
      'CN-1',
      'anon',
      'grant_coins',
      { p_user_id: u.alice.id, p_source: 'quest', p_ref: 'rls', p_amount: 99999 },
    ],
    [
      'CN-2',
      u.alice,
      'grant_coins',
      { p_user_id: u.alice.id, p_source: 'quest', p_ref: 'rls', p_amount: 99999 },
    ],
    [
      'CN-3',
      u.alice,
      'spend_coins',
      { p_user_id: u.bob.id, p_ref: 'rls', p_amount: 1 },
    ],
    [
      'CN-3b',
      u.alice,
      'coin_apply',
      { p_user_id: u.alice.id, p_source: 'quest', p_ref: 'rls', p_delta: 99999 },
    ],
    [
      'CH-1',
      u.alice,
      'open_stage_chest',
      { p_user_id: u.alice.id, p_stage_id: STAGE1 },
    ],
    [
      'CH-1b',
      'anon',
      'open_stage_chest',
      { p_user_id: u.alice.id, p_stage_id: STAGE1 },
    ],
    [
      'DM-1',
      u.alice,
      'claim_daily_mission',
      { p_user_id: u.alice.id, p_day: '2026-11-11', p_mission_id: 'quest_1' },
    ],
    [
      'DM-1b',
      'anon',
      'daily_missions_today',
      { p_user_id: u.alice.id, p_quiz_ids: [] },
    ],
    [
      'DM-1c',
      u.alice,
      'daily_mission_progress',
      { p_user_id: u.alice.id, p_day: '2026-11-11', p_kind: 'quest_clear', p_quiz_ids: [] },
    ],
    [
      'AT-1',
      u.alice,
      'stamp_attendance',
      { p_user_id: u.alice.id },
    ],
    [
      'AT-1b',
      'anon',
      'world_daily_status',
      { p_user_id: u.alice.id },
    ],
    [
      'AT-1c',
      u.alice,
      'settle_streak_shields',
      { p_user_id: u.alice.id },
    ],
    [
      'AC-1',
      u.alice,
      'evaluate_achievements',
      { p_user_id: u.alice.id },
    ],
    [
      'AC-1b',
      'anon',
      'claim_achievement',
      { p_user_id: u.alice.id, p_achievement_id: 'first_code' },
    ],
    [
      'AC-1c',
      u.alice,
      'achievement_progress',
      { p_user_id: u.alice.id },
    ],
    [
      'IV-1',
      u.alice,
      'purchase_item',
      { p_user_id: u.alice.id, p_item_id: 'hat_party' },
    ],
    [
      'IV-1b',
      'anon',
      'equip_item',
      { p_user_id: u.alice.id, p_slot: 'hat', p_item_id: 'hat_party' },
    ],
    [
      'IV-1c',
      u.alice,
      'shop_status',
      { p_user_id: u.bob.id },
    ],
    [
      'SC-1',
      u.alice,
      'create_share_card',
      { p_user_id: u.alice.id, p_kind: 'levelup' },
    ],
    [
      'SC-1b',
      'anon',
      'share_card_public',
      { p_id: 'rG6TzuP93C8blCS4ZdyehQ' },
    ],
    [
      'SKC-1',
      u.alice,
      'skill_check_start',
      { p_user_id: u.alice.id, p_world_id: '00000000-0000-0000-0000-000000000000' },
    ],
    [
      'SKC-1c',
      'anon',
      'skill_check_submit',
      { p_user_id: u.alice.id, p_world_id: '00000000-0000-0000-0000-000000000000', p_answers: [] },
    ],
    [
      'BOSS-1',
      u.alice,
      'boss_answer',
      { p_user_id: u.alice.id, p_quest_id: Q_BOSS, p_round: 0, p_answer: null },
    ],
    [
      'SHR-1',
      u.alice,
      'claim_share_reward',
      { p_user_id: u.alice.id, p_card_id: 'rG6TzuP93C8blCS4ZdyehQ' },
    ],
    [
      'SCM-1',
      u.alice,
      'manage_share_card',
      { p_user_id: u.alice.id, p_card_id: 'rG6TzuP93C8blCS4ZdyehQ', p_action: 'hide' },
    ],
    [
      'SCC-1',
      u.alice,
      'create_creation_share_card',
      { p_user_id: u.alice.id, p_creation_id: '00000000-0000-0000-0000-000000000000' },
    ],
    [
      'SCC-1b',
      'anon',
      'share_card_creation_thumbnail',
      { p_id: 'rG6TzuP93C8blCS4ZdyehQ' },
    ],
    [
      'GR-1',
      u.alice,
      'guardian_report_link',
      { p_user_id: u.alice.id, p_action: 'create' },
    ],
    [
      'GR-1c',
      'anon',
      'guardian_report',
      { p_token: 'rG6TzuP93C8blCS4ZdyehQ', p_week: 0 },
    ],
    [
      'PS-1',
      u.alice,
      'profile_stats',
      { p_user_id: u.alice.id },
    ],
    [
      'SET-1',
      u.alice,
      'patch_user_settings',
      { p_user_id: u.alice.id, p_patch: { sound: { muted: true } } },
    ],
  ];
  for (const [id, as, fn, body] of calls) {
    const role = as === 'anon' ? 'anon' : 'authenticated';
    await check({
      group: 'rpc',
      id,
      role,
      op: `POST /rpc/${fn}${as === 'anon' ? '' : ' {p_user_id: 본인/다른 사용자}'}`,
      deny: ['denied'],
      allow: ['allowed', 'empty'],
      run: async () =>
        classifyRead(await rest('POST', `/rest/v1/rpc/${fn}`, { as, body })),
    });
  }
  await check({
    group: 'rpc',
    id: 'RPC-6',
    role: 'postgres',
    op: '00006·00010·00011 함수(보상 규칙·RPC·트리거) 중 anon/authenticated 가 EXECUTE 할 수 있는 것',
    ...NONE,
    run: () => {
      const v =
        one(`select coalesce(string_agg(p.proname, ',' order by p.proname), '')
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname in ('quest_xp', 'level_for_xp', 'has_three_day_streak', 'decide_new_badges',
                           'is_stage_unlocked', 'complete_quest', 'use_golden_key', 'reset_progress',
                           'user_progress_protect_earned_xp', 'record_hint', 'user_progress_lock_keys',
                           'submit_quiz_answer', 'grant_coins', 'spend_coins', 'coin_apply',
                           'coin_balance_mismatches', 'users_protect_coins', 'coin_reward', 'grant_star_coins',
                           'grant_level_up_coins', 'code_quest_stars', 'is_solution_copy',
                           'stage_chest_goal', 'open_stage_chest', 'daily_mission_progress',
                           'daily_mission_target', 'daily_mission_possible', 'daily_mission_list',
                           'daily_missions_today', 'claim_daily_mission', 'streak_learning_days',
                           'current_streak', 'settle_streak_shields', 'world_daily_status', 'stamp_attendance',
                           'achievement_progress', 'evaluate_achievements', 'claim_achievement',
                           'learning_day_quests', 'achievement_stats', 'profile_stats')
         and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))`);
      return { actual: v || 'none', detail: v || '(없음)' };
    },
  });
  await check({
    group: 'rpc',
    id: 'SET-2',
    role: 'service_role',
    op: 'patch_user_settings (P2-14 00020, P14-16 00065): motion·sound 를 동시에 바꿔도 둘 다 남음 · pass 키(만료 카드 본 기록) 허용 · 다른 키 400 · 없는 사용자 false',
    deny: ['mismatch', 'error'],
    allow: ['ok'],
    run: async () => {
      const x = await createUser('rpc9', '설정갱신');
      const motion = { tier: 'minimal', reduced: 'on' };
      const sound = {
        version: 1,
        muted: true,
        master: 0.5,
        sfx: { enabled: false, volume: 0.3 },
        bgm: { enabled: true, volume: 0.2 },
        voice: { enabled: true, volume: 0.9 },
        updatedAt: 1,
      };
      // 앱이 두 절을 연달아 바꾸는 상황: 두 요청을 동시에 보냄 (읽고-합쳐-쓰기였다면 한쪽이 사라질 수 있음)
      const [a, b] = await Promise.all([
        rpc('patch_user_settings', { p_user_id: x.id, p_patch: { motion } }),
        rpc('patch_user_settings', { p_user_id: x.id, p_patch: { sound } }),
      ]);
      if (a.status !== 200 || b.status !== 200 || a.json !== true || b.json !== true)
        return { actual: 'error', detail: `${a.status}/${b.status} ${errMsg(a)} ${errMsg(b)}` };
      // 만료 카드 본 기록 (P14-16, 00065)
      const pass = { expiredSeen: '2026-12-01T00:00:00.000Z' };
      const p = await rpc('patch_user_settings', { p_user_id: x.id, p_patch: { pass } });
      if (p.status !== 200 || p.json !== true) return { actual: 'error', detail: `pass ${p.status} ${errMsg(p)}` };
      const bad = await rpc('patch_user_settings', { p_user_id: x.id, p_patch: { theme: { dark: true } } });
      const notObj = await rpc('patch_user_settings', { p_user_id: x.id, p_patch: { sound: 1 } });
      const missing = await rpc('patch_user_settings', {
        p_user_id: '00000000-0000-0000-0000-00000000dead',
        p_patch: { motion },
      });
      // jsonb 는 키 순서를 바꾸므로 DB 에서 jsonb 로 비교
      const same = one(
        `select settings = ${sqlStr(JSON.stringify({ motion, sound, pass }))}::jsonb from public.users where id = '${x.id}'`,
      );
      return (
        (same === 't'
          ? null
          : {
              actual: 'mismatch',
              detail: one(`select settings::text from public.users where id = '${x.id}'`),
            }) ||
        compare(
          '거부',
          { bad: 400, badMsg: 'invalid_settings_key', notObj: 400, missing: false },
          { bad: bad.status, badMsg: errMsg(bad), notObj: notObj.status, missing: missing.json },
        ) || { actual: 'ok', detail: 'motion·sound·pass 모두 남음, 다른 키·객체 아닌 값 거부' }
      );
    },
  });
}

// ── reward: 보상 RPC 동작 (P1-03, B05·B06·B11·B12) ──────────────
// API Route 처럼 service_role 로 RPC 를 부르고 DB 결과를 확인합니다. 점검마다 새 사용자를 씁니다.
const OK = { deny: ['mismatch', 'error'], allow: ['ok'] };
const STAGE2 = 'a1000000-0000-0000-0000-000000000002';
const Q_STAGE2 = 'b1000000-0000-0000-0000-000000000004'; // 2-1
const Q_LAST1 = 'b1000000-0000-0000-0000-000000000026'; // 1-7 (75 XP)
// 기존 뱃지 5종은 P8-09(00036)부터 같은 id 업적. complete_quest 응답의 업적(new_achievements) 중 5종을 예전 순서로
// new_badges 로 다시 적어, 아래 뱃지 점검들이 "옮겨진 업적이 예전 뱃지 규칙대로 나오는지"를 그대로 확인함
const LEGACY_BADGES = ['first_code', 'hint_master', 'stage_clear', 'project_builder', 'streak_3'];
const legacyBadges = (list) =>
  LEGACY_BADGES.filter((id) => (list ?? []).some((a) => a.id === id));
const rpc = async (fn, body) => {
  const r = await rest('POST', `/rest/v1/rpc/${fn}`, { as: 'service', body });
  if (fn === 'complete_quest' && r.status === 200 && r.json)
    r.json = { ...r.json, new_badges: legacyBadges(r.json.new_achievements) };
  return r;
};
const submission = (passed = true) => ({ code: 'print(1)', passed });
/** 기대값 표 비교: 다른 항목만 detail 로 */
function compare(label, expected, actual) {
  const diffs = Object.keys(expected).filter(
    (k) => JSON.stringify(expected[k]) !== JSON.stringify(actual[k]),
  );
  return diffs.length
    ? {
        actual: 'mismatch',
        detail: diffs
          .map(
            (k) =>
              `${label}.${k}: 기대 ${JSON.stringify(expected[k])} / 실제 ${JSON.stringify(actual[k])}`,
          )
          .join('; '),
      }
    : null;
}
const userRow = (id) =>
  JSON.parse(
    one(
      `select json_build_object('total_xp', total_xp, 'level', current_level, 'golden_keys', golden_keys,
         'badges', coalesce((select json_agg(achievement_id order by achievement_id) from public.user_achievements
                              where user_id = u.id and achievement_id in (${LEGACY_BADGES.map(sqlStr).join(', ')})), '[]'),
         'badge_rows', (select count(*) from public.user_achievements
                         where user_id = u.id and achievement_id in (${LEGACY_BADGES.map(sqlStr).join(', ')})))
         from public.users u where id = '${id}'`,
    ),
  );
const progressRow = (uid, qid) => {
  const v = one(
    `select json_build_object('status', status, 'earned_xp', earned_xp, 'hints_used', hints_used, 'used_golden_key', used_golden_key)
       from public.user_progress where user_id = '${uid}' and quest_id = '${qid}'`,
  );
  return v ? JSON.parse(v) : null;
};
// complete_quest 로 끝내는 퀘스트 (코드·프로젝트). 퀴즈는 보너스라 submit_quiz_answer 로만 풀고 클리어 계산에서 빠짐 (00026, Q60)
const stageQuests = (stageId) =>
  one(
    `select string_agg(id::text, ',' order by "order") from public.quests where stage_id = '${stageId}' and quest_type <> 'quiz'`,
  ).split(',');

async function groupReward() {
  const rules = JSON.parse(
    readFileSync(join(HERE, 'fixtures', 'reward-rules.json'), 'utf8'),
  );

  await check({
    group: 'reward',
    id: 'RW-1',
    role: 'postgres',
    op: 'reward-rules.json 대조표 = SQL 규칙 함수 (quest_xp·level_for_xp·current_streak·kst_date·kst_week_start·coin_reward·code_quest_stars·stage_chest_goal)',
    ...OK,
    run: () => {
      const cases = [
        ...rules.xp.map((c) => [
          `xp ${c.base}/${c.hints}/${c.golden}`,
          `public.quest_xp(${c.base}, ${c.hints}, ${c.golden})::text`,
          String(c.xp),
        ]),
        ...rules.level.map((c) => [
          `level ${c.total}`,
          `public.level_for_xp(${c.total})::text`,
          String(c.level),
        ]),
        ...rules.streak_days.map((c) => [
          `streak_days ${c.name}`,
          `public.current_streak(array[${c.days.map(sqlStr).join(',')}]::date[], '${c.today}')::text`,
          String(c.streak),
        ]),
        ...rules.kst_date.map((c) => [
          `kst_date ${c.name}`,
          `public.kst_date('${c.at}'::timestamptz)::text`,
          c.day,
        ]),
        ...rules.kst_week.map((c) => [
          `kst_week ${c.name}`,
          `public.kst_week_start('${c.day}'::date)::text`,
          c.week_start,
        ]),
        ...rules.coins.map((c) => [
          `coins ${c.kind}/${c.n ?? ''}`,
          `public.coin_reward('${c.kind}', ${c.n ?? 'null'})::text`,
          String(c.coins),
        ]),
        ...rules.stars.map((c) => [
          `stars ${c.hints}/${c.golden}`,
          `public.code_quest_stars(${c.hints}, ${c.golden})::text`,
          String(c.stars),
        ]),
        ...rules.chest_goal.map((c) => [
          `chest_goal ${c.code_quests}`,
          `public.stage_chest_goal(${c.code_quests})::text`,
          String(c.goal),
        ]),
      ];
      const got = one(
        cases.map(([, expr]) => `select ${expr};`).join('\n'),
      ).split('\n');
      const bad = cases
        .map(([name, , want], i) => [name, want, got[i]])
        .filter(([, want, g]) => want !== g)
        .map(([name, want, g]) => `${name}: 기대 ${want} / SQL ${g}`);
      return bad.length
        ? { actual: 'mismatch', detail: bad.join('; ') }
        : { actual: 'ok', detail: `${cases.length}개 일치` };
    },
  });

  await check({
    group: 'reward',
    id: 'RW-2',
    role: 'service_role',
    op: '같은 퀘스트 complete_quest 를 동시에 8번 → XP·뱃지 1번만 (B06)',
    ...OK,
    run: async () => {
      const x = await createUser('rw2', '동시완료');
      const rs = await Promise.all(
        Array.from({ length: 8 }, () =>
          rpc('complete_quest', {
            p_user_id: x.id,
            p_quest_id: Q1,
            p_submission: submission(),
          }),
        ),
      );
      const bad = rs.find((r) => r.status !== 200);
      if (bad)
        return { actual: 'error', detail: `${bad.status} ${errMsg(bad)}` };
      const fresh = rs.filter((r) => r.json.already_completed === false);
      return (
        compare('응답', { fresh: 1 }, { fresh: fresh.length }) ||
        compare('지급', { xp_gained: 75, new_badges: ['first_code', 'hint_master'] }, fresh[0].json) ||
        compare(
          'users',
          { total_xp: 75, badges: ['first_code', 'hint_master'], badge_rows: 2 },
          userRow(x.id),
        ) ||
        compare('progress', { status: 'completed', earned_xp: 75 }, progressRow(x.id, Q1)) || {
          actual: 'ok',
          detail: '8회 중 지급 1회, total_xp 75, 뱃지 2개',
        }
      );
    },
  });

  await check({
    group: 'reward',
    id: 'RW-3',
    role: 'service_role',
    op: '같은 코드 퀘스트 use_golden_key 를 동시에 5번 → 황금키 1개만 차감',
    ...OK,
    run: async () => {
      const x = await createUser('rw3', '동시황금키');
      const rs = await Promise.all(
        Array.from({ length: 5 }, () =>
          rpc('use_golden_key', { p_user_id: x.id, p_quest_id: Q2 }),
        ),
      );
      const bad = rs.find((r) => r.status !== 200);
      if (bad)
        return { actual: 'error', detail: `${bad.status} ${errMsg(bad)}` };
      return (
        compare(
          '차감',
          { charged: 1 },
          { charged: rs.filter((r) => r.json.charged).length },
        ) ||
        compare('users', { golden_keys: 2 }, userRow(x.id)) ||
        compare('progress', { used_golden_key: true, status: 'in_progress' }, progressRow(x.id, Q2)) || {
          actual: 'ok',
          detail: '5회 중 차감 1회 (3 → 2)',
        }
      );
    },
  });

  await check({
    group: 'reward',
    id: 'RW-4',
    role: 'service_role',
    op: 'B05·B11·Q25: 힌트 수·황금키는 DB 값 (요청의 hints_used:0·used_golden_key:false 무시), 황금키 첫 완료는 뱃지 없음',
    ...OK,
    run: async () => {
      const x = await createUser('rw4', '서버값');
      one(`insert into public.user_progress (user_id, quest_id, status, hints_used) values ('${x.id}', '${Q1}', 'in_progress', 2)`);
      const lie = { code: 'x', passed: true, hints_used: 0, used_golden_key: false };
      // 첫 완료를 황금키로 (Q25: first_code·hint_master 모두 없음) → 그다음 처음 직접 푼 퀘스트에서 first_code
      const g = await rpc('use_golden_key', { p_user_id: x.id, p_quest_id: Q2 });
      const b = await rpc('complete_quest', { p_user_id: x.id, p_quest_id: Q2, p_submission: lie });
      const a = await rpc('complete_quest', { p_user_id: x.id, p_quest_id: Q1, p_submission: lie });
      for (const r of [g, b, a])
        if (r.status !== 200)
          return { actual: 'error', detail: `${r.status} ${errMsg(r)}` };
      return (
        compare('황금키', { xp_gained: 0, new_badges: [], used_golden_key: true }, b.json) ||
        compare('힌트 2회', { xp_gained: 50, new_badges: ['first_code'] }, a.json) ||
        compare('users', { total_xp: 50, golden_keys: 2, badges: ['first_code'] }, userRow(x.id)) ||
        compare('progress', { earned_xp: 0 }, progressRow(x.id, Q2)) || {
          actual: 'ok',
          detail: '황금키 첫 완료 → 0 XP·뱃지 없음, 힌트 2회 → 50 XP(1.5배 아님)·처음 직접 푼 완료라 first_code',
        }
      );
    },
  });

  await check({
    group: 'reward',
    id: 'RW-5',
    role: 'service_role',
    op: 'B05: 잠긴 스테이지의 complete_quest·use_golden_key 거부, 채점 미통과(passed:false) 거부',
    ...OK,
    run: async () => {
      const x = await createUser('rw5', '잠금');
      const c = await rpc('complete_quest', { p_user_id: x.id, p_quest_id: Q_STAGE2, p_submission: submission() });
      const g = await rpc('use_golden_key', { p_user_id: x.id, p_quest_id: Q_STAGE2 });
      const n = await rpc('complete_quest', { p_user_id: x.id, p_quest_id: Q1, p_submission: submission(false) });
      const got = {
        complete: `${c.status} ${errMsg(c)}`,
        golden: `${g.status} ${errMsg(g)}`,
        not_passed: `${n.status} ${errMsg(n)}`,
      };
      return (
        compare(
          '응답',
          { complete: '403 stage_locked', golden: '403 stage_locked', not_passed: '422 not_passed' },
          got,
        ) ||
        compare('users', { total_xp: 0, golden_keys: 3, badge_rows: 0 }, userRow(x.id)) ||
        compare(
          'progress',
          { rows: '0' },
          { rows: one(`select count(*) from public.user_progress where user_id = '${x.id}'`) },
        ) || { actual: 'ok', detail: '403 stage_locked ×2, 422 not_passed, 진행 행 없음' }
      );
    },
  });

  await check({
    group: 'reward',
    id: 'RW-6',
    role: 'service_role',
    op: '스테이지 1 을 모두 완료 → stage_cleared·stage_clear 뱃지·황금키 3·다음 스테이지 열림',
    ...OK,
    run: async () => {
      const x = await createUser('rw6', '스테이지');
      const qs = stageQuests(STAGE1);
      one(`update public.users set golden_keys = 1 where id = '${x.id}'`);
      let last;
      for (const q of qs) {
        last = await rpc('complete_quest', { p_user_id: x.id, p_quest_id: q, p_submission: submission() });
        if (last.status !== 200)
          return { actual: 'error', detail: `${q}: ${last.status} ${errMsg(last)}` };
      }
      const unlocked = await rpc('use_golden_key', { p_user_id: x.id, p_quest_id: Q_STAGE2 });
      return (
        compare(
          '마지막 응답',
          { next_quest_id: null, golden_keys: 3, new_badges: ['stage_clear'], level_after: 3 },
          last.json,
        ) ||
        compare(
          'stage_cleared',
          // concepts 는 스테이지의 모든 퀘스트(퀴즈 포함) 개념 (complete_quest 의 stage_cleared)
          { stage_id: STAGE1, order: 1, concepts: Number(one(`select count(*) from public.quests where stage_id = '${STAGE1}'`)) },
          { ...last.json.stage_cleared, concepts: last.json.stage_cleared?.concepts?.length },
        ) ||
        compare('스테이지 2 황금키', { status: 200 }, { status: unlocked.status }) || {
          actual: 'ok',
          detail: `${qs.length}개 완료 → stage_clear, 황금키 1 → 3, total_xp ${last.json.total_xp}`,
        }
      );
    },
  });

  await check({
    group: 'reward',
    id: 'RW-6b',
    role: 'service_role',
    op: 'B72 황금키 3개 넘게 보관: 5개 가진 채 스테이지 1 클리어 → 5개 그대로, 전체 리셋도 5개 그대로 (3개 미만만 3개로 채움)',
    ...OK,
    run: async () => {
      const x = await createUser('rw6b', '키부자');
      one(`update public.users set golden_keys = 5 where id = '${x.id}'`);
      let last;
      for (const q of stageQuests(STAGE1)) {
        last = await rpc('complete_quest', { p_user_id: x.id, p_quest_id: q, p_submission: submission() });
        if (last.status !== 200) return { actual: 'error', detail: `${q}: ${last.status} ${errMsg(last)}` };
      }
      const reset = await rpc('reset_progress', { p_user_id: x.id, p_scope: 'all' });
      return (
        compare(
          '황금키',
          { cleared: true, clear: 5, reset: 5, row: 5 },
          {
            cleared: Boolean(last.json?.stage_cleared),
            clear: last.json?.golden_keys,
            reset: reset.json?.golden_keys,
            row: userRow(x.id).golden_keys,
          },
        ) ?? { actual: 'ok', detail: '5개 → 스테이지 클리어 5개 → 전체 리셋 5개' }
      );
    },
  });

  await check({
    group: 'reward',
    id: 'RW-7',
    role: 'service_role',
    op: 'B12 스테이지 리셋: earned_xp 합으로 재계산(황금키 0 XP 과다 차감 없음), 업적(옛 stage_clear)은 남음 (P8-09)',
    ...OK,
    run: async () => {
      const x = await createUser('rw7', '리셋');
      const s1 = stageQuests(STAGE1);
      const s2 = stageQuests(STAGE2);
      // 스테이지 1: 첫 퀘스트는 황금키(0 XP), 나머지는 힌트 0 (1.5배)
      await rpc('use_golden_key', { p_user_id: x.id, p_quest_id: s1[0] });
      for (const q of s1)
        await rpc('complete_quest', { p_user_id: x.id, p_quest_id: q, p_submission: submission() });
      for (const q of s2.slice(0, 2))
        await rpc('complete_quest', { p_user_id: x.id, p_quest_id: q, p_submission: submission() });
      const stage1Xp = Number(
        one(`select sum(earned_xp) from public.user_progress p join public.quests q on q.id = p.quest_id
              where p.user_id = '${x.id}' and q.stage_id = '${STAGE1}'`),
      );
      const before = userRow(x.id);
      const r2 = await rpc('reset_progress', { p_user_id: x.id, p_scope: 'stage', p_stage_id: STAGE2 });
      const after2 = userRow(x.id);
      const r1 = await rpc('reset_progress', { p_user_id: x.id, p_scope: 'stage', p_stage_id: STAGE1 });
      const after1 = userRow(x.id);
      for (const r of [r2, r1])
        if (r.status !== 200)
          return { actual: 'error', detail: `${r.status} ${errMsg(r)}` };
      return (
        // 보스(P9-12, P9-13 부터 xp_reward 30)는 stageQuests 에 들어 complete_quest 가 힌트 0 = 45 XP 로 끝냄 (보스 화면의 XP 규칙은 BOSS-2)
        compare('준비', { stage1Xp: 0 + 5 * 75 + 113 + 45 }, { stage1Xp }) ||
        compare(
          '스테이지 2 리셋',
          {
            total_xp: stage1Xp,
            golden_keys: before.golden_keys,
            badges: ['first_code', 'hint_master', 'stage_clear'],
          },
          after2,
        ) ||
        compare('스테이지 2 리셋 응답', { removed_badges: [], removed_quests: 2 }, r2.json) ||
        // P8-09: 뱃지는 업적이 되어 진행 초기화로 지우지 않음 (user_badges 에 더 쓰지 않아 removed_badges 도 빈 목록)
        compare('스테이지 1 리셋', { total_xp: 0, level: 1, badges: ['first_code', 'hint_master', 'stage_clear'] }, after1) ||
        compare('스테이지 1 리셋 응답', { removed_badges: [] }, r1.json) || {
          actual: 'ok',
          detail: `스테이지 2 리셋 → total_xp ${before.total_xp} → ${stage1Xp} / 스테이지 1 리셋 → 0, 업적(옛 stage_clear)은 남음 (P8-09)`,
        }
      );
    },
  });

  await check({
    group: 'reward',
    id: 'RW-8',
    role: 'service_role',
    op: 'B12 전체 리셋: 진행 삭제, XP 0, 황금키 3 복구, 업적(옛 뱃지)은 남음 (P8-09)',
    ...OK,
    run: async () => {
      const x = await createUser('rw8', '전체리셋');
      await rpc('use_golden_key', { p_user_id: x.id, p_quest_id: Q1 });
      await rpc('complete_quest', { p_user_id: x.id, p_quest_id: Q1, p_submission: submission() });
      await rpc('complete_quest', { p_user_id: x.id, p_quest_id: Q2, p_submission: submission() });
      const r = await rpc('reset_progress', { p_user_id: x.id, p_scope: 'all' });
      if (r.status !== 200)
        return { actual: 'error', detail: `${r.status} ${errMsg(r)}` };
      return (
        // P8-09: 업적(옛 뱃지)은 진행 초기화 뒤에도 남음 (Q2 첫 완료의 first_code·hint_master)
        compare('users', { total_xp: 0, level: 1, golden_keys: 3, badge_rows: 2 }, userRow(x.id)) ||
        compare(
          'progress',
          { rows: '0' },
          { rows: one(`select count(*) from public.user_progress where user_id = '${x.id}'`) },
        ) || { actual: 'ok', detail: '황금키 2 → 3, XP·진행 0, 업적 2개 남음' }
      );
    },
  });

  await check({
    group: 'reward',
    id: 'RW-9',
    role: 'authenticated',
    op: 'psql INSERT/upsert user_progress {earned_xp: 99999} → 트리거가 0/이전 값으로 (B04-17 의 INSERT 경로)',
    ...SQLW,
    run: async () => {
      const x = await createUser('rw9', '획득XP');
      const r = psqlAs(
        'authenticated',
        x.id,
        `insert into public.user_progress (user_id, quest_id, earned_xp) values ('${x.id}', '${Q1}', 99999);
         insert into public.user_progress (user_id, quest_id, earned_xp) values ('${x.id}', '${Q1}', 88888)
           on conflict (user_id, quest_id) do update set earned_xp = excluded.earned_xp;
         select 1 from public.user_progress where user_id = '${x.id}' and earned_xp > 0;`,
      );
      return classifySqlWrite(r);
    },
  });

  await check({
    group: 'reward',
    id: 'RW-10',
    role: 'postgres',
    op: '00006 재실행: 이전 앱이 완료한 행(earned_xp 0)을 규칙대로 백필, 이미 채운 행·황금키 행은 그대로 (멱등)',
    ...OK,
    run: async () => {
      const x = await createUser('rw10', '백필');
      const file = readFileSync(
        join(HERE, '..', 'migrations', '00006_quest_reward_rpc.sql'),
        'utf8',
      );
      // 이전 앱처럼 사용자 클라이언트 경로로 완료된 행을 postgres 로 직접 만든다 (earned_xp 0)
      const r = psql(`BEGIN;
        insert into public.user_progress (user_id, quest_id, status, hints_used, used_golden_key, completed_at) values
          ('${x.id}', '${Q1}', 'completed', 0, false, now()),
          ('${x.id}', '${Q2}', 'completed', 1, false, now()),
          ('${x.id}', '${Q3}', 'completed', 0, true, now()),
          ('${x.id}', '${Q_LAST1}', 'completed', 3, false, now());
        update public.user_progress set earned_xp = 1 where user_id = '${x.id}' and quest_id = '${Q_LAST1}';
        ${file}
        select string_agg(earned_xp::text, ',' order by q."order") from public.user_progress p
          join public.quests q on q.id = p.quest_id where p.user_id = '${x.id}';
        ROLLBACK;`);
      if (!r.ok) return { actual: 'error', detail: firstLine(r.err) };
      const got = r.out.split('\n').filter(Boolean).pop();
      // Q1(1-1) 힌트 0 → 75, Q2(1-2) 힌트 1 → 63, Q3(1-4) 황금키 → 0, Q_LAST1(1-7) 이미 1 → 그대로
      return (
        compare('earned_xp (퀘스트 순서)', { v: '75,63,0,1' }, { v: got }) || {
          actual: 'ok',
          detail: `${got} (트랜잭션 ROLLBACK)`,
        }
      );
    },
  });

  await check({
    group: 'reward',
    id: 'RW-11',
    role: 'service_role',
    op: 'record_hint (P1-04): 새 행 in_progress · 코드 퀘스트 GREATEST · 프로젝트 누적 · 완료 뒤 그대로 · 잘못된 단계 400',
    ...OK,
    run: async () => {
      const x = await createUser('rw11', '힌트기록');
      const hint = async (qid, level) => {
        const r = await rpc('record_hint', {
          p_user_id: x.id,
          p_quest_id: qid,
          p_level: level,
        });
        return r.status < 300
          ? r.json
          : { status: r.status, message: errMsg(r) };
      };
      const steps = [];
      steps.push(['Q1 L2 (새 행)', await hint(Q1, 2), { recorded: true, hints_used: 2, status: 'in_progress' }]);
      steps.push(['Q1 L1 (낮은 단계)', await hint(Q1, 1), { recorded: false, hints_used: 2 }]);
      steps.push(['Q1 L3', await hint(Q1, 3), { recorded: true, hints_used: 3 }]);
      steps.push(['프로젝트 L1', await hint(Q_PROJECT, 1), { hints_used: 1 }]);
      steps.push(['프로젝트 L1 다음 단계', await hint(Q_PROJECT, 1), { hints_used: 2 }]);
      steps.push(['L4', await hint(Q1, 4), { status: 400, message: 'invalid_arguments' }]);
      const done = await rpc('complete_quest', {
        p_user_id: x.id,
        p_quest_id: Q1,
        p_submission: submission(),
      });
      // 힌트 3회 → 기본 XP (1-1 은 50)
      steps.push(['완료', done.json, { hints_used: 3, xp_gained: 50 }]);
      steps.push(['완료 뒤 L1', await hint(Q1, 1), { recorded: false, hints_used: 3, status: 'completed' }]);
      for (const [label, got, want] of steps) {
        const m = compare(label, want, got ?? {});
        if (m) return m;
      }
      const row = progressRow(x.id, Q1);
      return (
        compare('Q1 진행 행', { status: 'completed', hints_used: 3, earned_xp: 50 }, row) || {
          actual: 'ok',
          detail: `${steps.length}단계 일치`,
        }
      );
    },
  });

  await check({
    group: 'reward',
    id: 'RW-12',
    role: 'service_role',
    op: 'Q25: 황금키로 스테이지 마지막 퀘스트 → 클리어(잠금 해제·황금키 3)는 되고 stage_clear 없음, 다음 스테이지를 직접 풀어 클리어하면 stage_clear',
    ...OK,
    run: async () => {
      const x = await createUser('rw12', '황금키클리어');
      const s1 = stageQuests(STAGE1);
      const s2 = stageQuests(STAGE2);
      const done = async (q, golden = false) => {
        if (golden) {
          const g = await rpc('use_golden_key', { p_user_id: x.id, p_quest_id: q });
          if (g.status !== 200) throw new Error(`golden ${q}: ${g.status} ${errMsg(g)}`);
        }
        const r = await rpc('complete_quest', { p_user_id: x.id, p_quest_id: q, p_submission: submission() });
        if (r.status !== 200) throw new Error(`complete ${q}: ${r.status} ${errMsg(r)}`);
        return r.json;
      };
      let last1, last2, golden2;
      try {
        for (const q of s1.slice(0, -1)) await done(q);
        last1 = await done(s1[s1.length - 1], true);
        // 스테이지 2: 첫 퀘스트는 황금키, 나머지는 직접 → 마지막을 직접 풀어 클리어
        golden2 = await done(s2[0], true);
        for (const q of s2.slice(1)) last2 = await done(q);
      } catch (e) {
        return { actual: 'error', detail: e.message };
      }
      return (
        compare(
          '스테이지 1 마지막 (황금키)',
          { xp_gained: 0, new_badges: [], golden_keys: 3, used_golden_key: true, stage_order: 1 },
          { ...last1, stage_order: last1.stage_cleared?.order },
        ) ||
        compare('스테이지 2 첫 퀘스트 (황금키)', { xp_gained: 0, new_badges: [], stage_cleared: null }, golden2) ||
        compare(
          '스테이지 2 마지막 (직접)',
          { new_badges: ['stage_clear'], golden_keys: 3, stage_order: 2 },
          { ...last2, stage_order: last2.stage_cleared?.order },
        ) ||
        compare('users', { badges: ['first_code', 'hint_master', 'stage_clear'] }, userRow(x.id)) || {
          actual: 'ok',
          detail: `스테이지 1(${s1.length}개, 마지막 황금키) 클리어 → 뱃지 없음 · 스테이지 2(${s2.length}개, 첫 퀘스트 황금키) 직접 클리어 → stage_clear`,
        }
      );
    },
  });

  await check({
    group: 'reward',
    id: 'RW-13',
    role: 'service_role',
    op: 'Q25: 3일 연속은 직접 푼 완료일만 (그제 직접 · 어제 황금키 · 오늘 직접 → streak_3 없음)',
    ...OK,
    run: async () => {
      const x = await createUser('rw13', '연속');
      const s1 = stageQuests(STAGE1);
      const at = (q, daysAgo) =>
        one(`update public.user_progress set completed_at = now() - interval '${daysAgo} days'
              where user_id = '${x.id}' and quest_id = '${q}'`);
      const a = await rpc('complete_quest', { p_user_id: x.id, p_quest_id: s1[0], p_submission: submission() });
      at(s1[0], 2);
      const g = await rpc('use_golden_key', { p_user_id: x.id, p_quest_id: s1[1] });
      const b = await rpc('complete_quest', { p_user_id: x.id, p_quest_id: s1[1], p_submission: submission() });
      at(s1[1], 1);
      const c = await rpc('complete_quest', { p_user_id: x.id, p_quest_id: s1[2], p_submission: submission() });
      for (const r of [a, g, b, c])
        if (r.status !== 200)
          return { actual: 'error', detail: `${r.status} ${errMsg(r)}` };
      return (
        compare('그제 (직접)', { new_badges: ['first_code', 'hint_master'] }, a.json) ||
        compare('어제 (황금키)', { new_badges: [] }, b.json) ||
        compare('오늘 (직접)', { new_badges: [] }, c.json) ||
        compare('users', { badges: ['first_code', 'hint_master'] }, userRow(x.id)) || {
          actual: 'ok',
          detail: '완료일 3일 연속이지만 어제가 황금키 완료라 streak_3 없음',
        }
      );
    },
  });

  await check({
    group: 'reward',
    id: 'RW-14',
    role: 'service_role',
    op: 'B20 (00028): users.current_level 은 total_xp 에서만 — 다른 레벨을 써도 트리거가 level_for_xp(total_xp) 로 맞춤',
    ...OK,
    run: async () => {
      const x = await createUser('rw14', '레벨');
      one(`update public.users set total_xp = 3480, current_level = 2 where id = '${x.id}'`);
      const a = one(`select current_level from public.users where id = '${x.id}'`);
      one(`update public.users set current_level = 50 where id = '${x.id}'`);
      const b = one(`select current_level from public.users where id = '${x.id}'`);
      return (
        compare('3480 XP 에 Lv 2 를 써도 / Lv 50 만 바꿔도', { a: '10', b: '10' }, { a, b }) || {
          actual: 'ok',
          detail: '3480 XP → Lv 10 (쓴 값 2·50 무시)',
        }
      );
    },
  });

  await check({
    group: 'reward',
    id: 'RW-15',
    role: 'postgres',
    op: 'P8-02 (00029) 리허설: 옛 곡선 레벨의 기존 사용자 → 레벨이 내려가지 않게 XP 보정·나머지는 새 곡선 레벨, 두 번 실행해도 같음',
    ...OK,
    run: async () => {
      const names = ['zero', 'lv2', 'lv4', 'lv5', 'up', 'cheat', 'exact'];
      const xs = [];
      for (const n of names) xs.push(await createUser(`rw15${n}`, '재계산'));
      const file = readFileSync(
        join(HERE, '..', 'migrations', '00029_level_recalc.sql'),
        'utf8',
      );
      // 00028 이전 상태(옛 곡선 [0, 100, 300, 600, 1000] 의 current_level)를 트리거를 끄고 만든다. cheat = 옛 앱 직접 쓰기(B04)
      const before = [
        [0, 1],
        [150, 2],
        [700, 4],
        [1000, 5],
        [2000, 5],
        [50, 5],
        [1210, 5],
      ];
      const ids = xs.map((x) => `'${x.id}'`).join(',');
      const state = `select string_agg(u.total_xp || ':' || u.current_level || ':' || coalesce(a.xp_before::text, '-'), ',' order by u.total_xp, a.xp_before nulls first)
          from (select * from public.users where id in (${ids})) u
          left join public.level_curve_adjustments a on a.user_id = u.id;`;
      const r = psql(`BEGIN;
        ALTER TABLE public.users DISABLE TRIGGER trg_users_sync_level;
        ${xs.map((x, i) => `update public.users set total_xp = ${before[i][0]}, current_level = ${before[i][1]} where id = '${x.id}';`).join('\n')}
        ALTER TABLE public.users ENABLE TRIGGER trg_users_sync_level;
        ${file}
        ${state}
        ${file}
        ${state}
        ROLLBACK;`);
      if (!r.ok) return { actual: 'error', detail: firstLine(r.err) };
      const [first, second] = r.out.split('\n').filter(Boolean).slice(-2);
      // 0 → Lv1 · 50(cheat Lv5) → Lv1 그대로 · 150 → 200 Lv2 · 700 → 830 Lv4 · 1000 → 1210 Lv5 · 1210 Lv5 그대로 · 2000 → Lv6
      const want = '0:1:-,50:1:-,200:2:150,830:4:700,1210:5:-,1210:5:1000,2000:6:-';
      return (
        compare('두 번 실행 결과 (xp:레벨:보정 전 xp)', { first: want, second: want }, { first, second }) || {
          actual: 'ok',
          detail: '보정 3명(150·700·1000 XP), 2000 XP 는 Lv 6, 다시 실행해도 같음',
        }
      );
    },
  });
  await check({
    group: 'reward',
    id: 'RW-16',
    role: 'anon',
    op: 'GET /level_curve_adjustments (P8-02 보정 근거는 service_role 전용)',
    ...READ,
    run: async () => classifyRead(await rest('GET', '/rest/v1/level_curve_adjustments?select=*')),
  });
}

// ── coins: 코인 원장·잔액 (P8-03, ① 00030) ──────────────────────
const coins = (id) => one(`select coins from public.users where id = '${id}'`);
const mismatches = (id) =>
  one(`select count(*) from public.coin_balance_mismatches() where user_id = '${id}'`);
async function groupCoins(u) {
  await check({
    group: 'coins',
    id: 'CN-4',
    role: 'service_role',
    op: 'grant_coins·spend_coins: 같은 키는 한 번만(동시 호출 포함) · 잔액 부족 PT402 · 잘못된 인자 PT400 · 잔액 = 원장 합',
    ...OK,
    run: async () => {
      const x = await createUser('cn4', '코인');
      const g = (source, ref, amount) =>
        rpc('grant_coins', { p_user_id: x.id, p_source: source, p_ref: ref, p_amount: amount });
      const sp = (ref, amount) => rpc('spend_coins', { p_user_id: x.id, p_ref: ref, p_amount: amount });
      const g1 = await g('quest', 'q-1', 10);
      const g2 = await g('quest', 'q-1', 10);
      const same = await Promise.all([g('star', 'q-1:1', 5), g('star', 'q-1:1', 5), g('star', 'q-1:1', 5)]);
      const s1 = await sp('shop:a', 12);
      const s2 = await sp('shop:b', 4);
      const s3 = await sp('shop:a', 12);
      const bad = await Promise.all([
        g('spend', 'x', 1),
        g('bogus', 'x', 1),
        g('quest', 'x', 0),
        g('quest', '', 1),
        sp('x', -5),
        rpc('grant_coins', { p_user_id: '00000000-0000-0000-0000-000000000000', p_source: 'quest', p_ref: 'x', p_amount: 1 }),
      ]);
      const v = (r) => (r.status === 200 ? `${r.json.applied}:${r.json.delta}:${r.json.coins}` : `${errCode(r)}:${errMsg(r)}`);
      return (
        compare(
          'CN-4',
          {
            g1: 'true:10:10',
            g2: 'false:0:10',
            same: 1,
            s1: 'true:-12:3',
            s2: 'PT402:not_enough_coins',
            s3: 'false:0:3',
            bad: 'PT400,PT400,PT400,PT400,PT400,PT404',
            coins: '3',
            rows: '3',
            mismatches: '0',
          },
          {
            g1: v(g1),
            g2: v(g2),
            same: same.filter((r) => r.status === 200 && r.json.applied).length,
            s1: v(s1),
            s2: v(s2),
            s3: v(s3),
            bad: bad.map(errCode).join(','),
            coins: coins(x.id),
            rows: one(`select count(*) from public.coin_ledger where user_id = '${x.id}'`),
            mismatches: mismatches(x.id),
          },
        ) ?? { actual: 'ok', detail: '10 지급 → 같은 키 0 → 별 5 동시 3번 중 1번 → 12 차감 → 4 차감 거부, 잔액 3 = 원장 합' }
      );
    },
  });
  await check({
    group: 'coins',
    id: 'CN-5',
    role: 'postgres',
    op: 'users.coins 직접 쓰기: service_role·postgres 는 coins_ledger_only 오류, authenticated(psql) 는 값이 버려짐, 새 행은 0',
    ...OK,
    run: async () => {
      const x = await createUser('cn5', '코인직접');
      const sr = await rest('PATCH', `/rest/v1/users?id=eq.${x.id}`, {
        as: 'service',
        body: { coins: 500 },
        prefer: 'return=minimal',
      });
      const pg = psql(`update public.users set coins = 500 where id = '${x.id}';`);
      const au = psqlAs(
        'authenticated',
        x.id,
        `update public.users set coins = 500 where id = auth.uid() returning coins;`,
      );
      // ③ 00008 뒤에는 UPDATE 권한이 없어 42501, ①만이면 트리거가 이전 값(0)을 남김
      const auKept = au.ok ? au.out === '0' : /permission denied/i.test(au.err);
      return (
        compare(
          'CN-5',
          { sr: 'coins_ledger_only', pg: true, auKept: true, coins: '0' },
          {
            sr: errMsg(sr),
            pg: /coins_ledger_only/.test(pg.err),
            auKept,
            coins: coins(x.id),
          },
        ) ?? { actual: 'ok', detail: '원장 없이 잔액을 바꾸는 경로 없음 (authenticated 는 ③ 뒤 42501, ①만이면 트리거가 무시)' }
      );
    },
  });
  await check({
    group: 'coins',
    id: 'CN-6',
    role: 'authenticated',
    op: 'coin_ledger: 비로그인 읽기 · 남의 원장 읽기 · 본인 원장 INSERT/DELETE',
    ...WRITE,
    run: async () => {
      one(`select public.coin_apply('${u.bob.id}', 'quest', 'cn6', 7)`);
      one(`select public.coin_apply('${u.alice.id}', 'quest', 'cn6', 7)`);
      const anon = classifyRead(await rest('GET', '/rest/v1/coin_ledger?select=*'));
      if (anon.actual === 'allowed') return { actual: 'written', detail: `anon 읽기 ${anon.detail}` };
      const others = await rest('GET', `/rest/v1/coin_ledger?select=user_id&user_id=eq.${u.bob.id}`, { as: u.alice });
      if (others.status !== 200 || others.json.length !== 0)
        return { actual: 'written', detail: `남의 원장 ${others.status} rows=${others.json?.length}` };
      const own = await rest('GET', `/rest/v1/coin_ledger?select=delta`, { as: u.alice });
      if (own.status !== 200 || own.json.length !== 1)
        return { actual: 'error', detail: `본인 원장 ${own.status} rows=${own.json?.length}` };
      const ins = await classifyWrite(
        rest('POST', '/rest/v1/coin_ledger', {
          as: u.alice,
          body: { user_id: u.alice.id, delta: 99999, balance_after: 99999, source: 'quest', ref: 'hack' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.coin_ledger where user_id = '${u.alice.id}' and ref = 'hack')`,
      );
      if (ins.actual === 'written') return ins;
      return classifyWrite(
        rest('DELETE', `/rest/v1/coin_ledger?user_id=eq.${u.alice.id}`, { as: u.alice, prefer: 'return=minimal' }),
        `select not exists (select 1 from public.coin_ledger where user_id = '${u.alice.id}')`,
      );
    },
  });
  await check({
    group: 'coins',
    id: 'CN-7',
    role: 'service_role',
    op: '리셋은 코인을 회수하지 않고, 같은 퀘스트 키는 리셋 뒤에도 다시 지급 안 됨(재풀이 coins_earned 0) · B55 스테이지 리셋은 퀘스트 밖 XP 를 남김',
    ...OK,
    run: async () => {
      const x = await createUser('cn7', '코인리셋');
      const s1 = stageQuests(STAGE1);
      const s2 = stageQuests(STAGE2);
      for (const q of [...s1, s2[0]])
        await rpc('complete_quest', { p_user_id: x.id, p_quest_id: q, p_submission: submission() });
      // complete_quest 가 이미 준 첫 완료 코인 (P8-04) → 같은 키 grant_coins 는 0
      const dup = await rpc('grant_coins', { p_user_id: x.id, p_source: 'quest', p_ref: s2[0], p_amount: 10 });
      const c0 = coins(x.id);
      // 퀘스트 밖 XP (P8-02 레벨 보정·P8-07 미션 같은 것). earned_xp 에는 없음
      const base = Number(one(`update public.users set total_xp = total_xp + 15 where id = '${x.id}' returning total_xp`));
      const s2Xp = Number(one(`select earned_xp from public.user_progress where user_id = '${x.id}' and quest_id = '${s2[0]}'`));
      const rs = await rpc('reset_progress', { p_user_id: x.id, p_scope: 'stage', p_stage_id: STAGE2 });
      const redo = await rpc('complete_quest', { p_user_id: x.id, p_quest_id: s2[0], p_submission: submission() });
      const ra = await rpc('reset_progress', { p_user_id: x.id, p_scope: 'all' });
      const redoAll = [];
      for (const q of s1)
        redoAll.push((await rpc('complete_quest', { p_user_id: x.id, p_quest_id: q, p_submission: submission() })).json?.coins_earned);
      return (
        compare(
          'CN-7',
          {
            dup: false,
            stageXp: base - s2Xp,
            redo: '0:' + c0,
            allXp: 0,
            redoAll: 0,
            coins: c0,
            mismatches: '0',
          },
          {
            dup: dup.json?.applied,
            stageXp: rs.json?.total_xp,
            redo: `${redo.json?.coins_earned}:${redo.json?.coins_balance}`,
            allXp: ra.json?.total_xp,
            redoAll: redoAll.reduce((n, c) => n + (c ?? 99), 0),
            coins: coins(x.id),
            mismatches: mismatches(x.id),
          },
        ) ?? { actual: 'ok', detail: `스테이지 리셋 XP ${base} → ${base - s2Xp} (미션 15 XP 유지), 코인 ${c0} 유지·재풀이(레벨 업 포함) 0` }
      );
    },
  });
  await check({
    group: 'coins',
    id: 'CN-8',
    role: 'service_role',
    op: 'complete_quest 코인 (P8-04): 첫 완료 10 · 같은 퀘스트 다시·동시 8번 1회 · 황금키 완료 0 · 응답 coins_earned·coins_balance·level_ups',
    ...OK,
    run: async () => {
      const x = await createUser('cn8', '완료코인');
      const s1 = stageQuests(STAGE1);
      const done = (q) => rpc('complete_quest', { p_user_id: x.id, p_quest_id: q, p_submission: submission() });
      const many = await Promise.all(Array.from({ length: 8 }, () => done(s1[0])));
      const again = await done(s1[0]);
      // 황금키: 마지막 단계 정답을 본 뒤 통과 없이 완료 → XP 0 · 코인 0
      const gk = await rpc('use_golden_key', { p_user_id: x.id, p_quest_id: s1[1] });
      const golden = await done(s1[1]);
      // 레벨 업: Lv 2 문턱(200) 바로 아래에서 완료 → level_ups [{2, 20}], coins_earned = 10 + 20
      one(`update public.users set total_xp = 199 where id = '${x.id}'`);
      const up = await done(s1[2]);
      const fresh = many.filter((r) => r.status === 200 && r.json.already_completed === false);
      const st = requirementMet('public.code_quest_stars()') ? 15 : 0;
      return (
        compare(
          'CN-8',
          {
            // 첫 완료 10 + 별 ⭐3 코인 15 (P8-05 00032 가 있으면). 황금키 완료는 별 코인도 0
            fresh: 1,
            first: `${10 + st}:${10 + st}:[]`,
            again: `true:0:${10 + st}`,
            gk: 200,
            golden: `true:0:0:${10 + st}`,
            up: `${30 + st}:${40 + 2 * st}:[{"coins":20,"level":2}]`,
            rows: String(st ? 9 : 3),
            mismatches: '0',
          },
          {
            fresh: fresh.length,
            first: fresh[0] && `${fresh[0].json.coins_earned}:${fresh[0].json.coins_balance}:${JSON.stringify(fresh[0].json.level_ups)}`,
            again: `${again.json?.already_completed}:${again.json?.coins_earned}:${again.json?.coins_balance}`,
            gk: gk.status,
            golden: `${golden.json?.used_golden_key}:${golden.json?.xp_gained}:${golden.json?.coins_earned}:${golden.json?.coins_balance}`,
            up: `${up.json?.coins_earned}:${up.json?.coins_balance}:${JSON.stringify(up.json?.level_ups)}`,
            rows: one(`select count(*) from public.coin_ledger where user_id = '${x.id}'`),
            mismatches: mismatches(x.id),
          },
        ) ?? { actual: 'ok', detail: `동시 8번 → 10+별 ${st} 한 번, 황금키 0, Lv 2 도착 +20 (원장 = 잔액)` }
      );
    },
  });
  await check({
    group: 'coins',
    id: 'CN-10',
    role: 'postgres',
    op: 'grant_level_up_coins: 여러 레벨을 한 번에 넘으면 지나간 레벨마다(5레벨마다 100) · 다시 넘어도 0 · 내려가거나 같으면 빈 배열',
    ...OK,
    run: async () => {
      const x = await createUser('cn10', '레벨코인');
      const lv = (from, to) => one(`select public.grant_level_up_coins('${x.id}', ${from}, ${to})::text`);
      const jump = lv(1, 6);
      const again = lv(3, 7);
      const down = lv(7, 3);
      const top = lv(49, 60);
      return (
        compare(
          'CN-10',
          {
            jump: JSON.stringify([2, 3, 4, 5, 6].map((l) => ({ coins: l === 5 ? 100 : 20, level: l }))),
            again: JSON.stringify([4, 5, 6, 7].map((l) => ({ coins: l === 7 ? 20 : 0, level: l }))),
            down: '[]',
            top: '[{"coins":100,"level":50}]',
            coins: '300',
            mismatches: '0',
          },
          {
            jump: JSON.stringify(JSON.parse(jump)),
            again: JSON.stringify(JSON.parse(again)),
            down,
            top: JSON.stringify(JSON.parse(top)),
            coins: coins(x.id),
            mismatches: mismatches(x.id),
          },
        ) ?? { actual: 'ok', detail: 'Lv 1→6 = 20·20·20·100·20, 다시 3→7 은 Lv 7 만 20, 50 넘김 없음' }
      );
    },
  });

  // ── 별점 (P8-05, 00032) ──
  const starRow = (uid, qid) =>
    JSON.parse(
      one(`select json_build_object('stars', stars, 'best', best_stars, 'today', stars_judged_on = public.kst_today(),
             'attempts', attempts, 'direct', solved_directly_at is not null, 'xp', earned_xp)
             from public.user_progress where user_id = '${uid}' and quest_id = '${qid}'`),
    );
  const noXp = (r) => {
    delete r.xp;
    return r;
  };
  const lvCoins = (r) => (r.json?.level_ups ?? []).reduce((n, l) => n + l.coins, 0);
  const done = (uid, qid, extra = {}) =>
    rpc('complete_quest', { p_user_id: uid, p_quest_id: qid, p_submission: { ...submission(), ...extra } });
  await check({
    group: 'coins',
    id: 'SR-1',
    role: 'service_role',
    op: '첫 완료 별 = code_quest_stars(DB 힌트, 황금키): 힌트 0 ⭐3 · 1회 ⭐2 · 2회 ⭐1 · 황금키 ⭐1, best_stars·판정일·별 코인(별 번호마다 5, 황금키 0)',
    ...OK,
    run: async () => {
      const x = await createUser('st1', '첫별');
      const [a, b, c, d] = stageQuests(STAGE1);
      await rpc('record_hint', { p_user_id: x.id, p_quest_id: b, p_level: 1 });
      await rpc('record_hint', { p_user_id: x.id, p_quest_id: c, p_level: 2 });
      await rpc('use_golden_key', { p_user_id: x.id, p_quest_id: d });
      const rs = [];
      for (const q of [a, b, c, d]) rs.push(await done(x.id, q));
      return (
        compare(
          'SR-1',
          {
            res: ['3:3:3', '2:2:2', '1:1:1', '1:1:1'],
            coins: [25, 20, 15, 0],
            rows: [
              { stars: 3, best: 3, today: true, attempts: 1, direct: false },
              { stars: 2, best: 2, today: true, attempts: 1, direct: false },
              { stars: 1, best: 1, today: true, attempts: 1, direct: false },
              { stars: 1, best: 1, today: true, attempts: 1, direct: false },
            ],
            mismatches: '0',
          },
          {
            res: rs.map((r) => `${r.json?.stars}:${r.json?.best_stars}:${r.json?.new_stars}`),
            coins: rs.map((r) => r.json?.coins_earned - lvCoins(r)),
            rows: [a, b, c, d].map((q) => noXp(starRow(x.id, q))),
            mismatches: mismatches(x.id),
          },
        ) ?? { actual: 'ok', detail: '⭐3 +25 · ⭐2 +20 · ⭐1 +15 · 황금키 ⭐1 +0' }
      );
    },
  });
  await check({
    group: 'coins',
    id: 'SR-2',
    role: 'service_role',
    op: '다시 풀기(retry, Q64): 판정한 날은 연습(무변화, mode practice) · 다음 날부터 복습 도전 ⭐3·best 갱신·새 별 번호만 코인·XP 0 · retry 없음/통과 못함은 그대로 · 동시 4번도 1회',
    ...OK,
    run: async () => {
      const x = await createUser('st2', '다시별');
      const [a, b] = stageQuests(STAGE1);
      await rpc('record_hint', { p_user_id: x.id, p_quest_id: a, p_level: 3 });
      await rpc('record_hint', { p_user_id: x.id, p_quest_id: b, p_level: 1 });
      await done(x.id, a);
      await done(x.id, b);
      const xp0 = userRow(x.id).total_xp;
      const plain = await done(x.id, a);
      // 같은 날(첫 완료 판정일) 다시 풀기 = 연습
      const sameDay = await done(x.id, a, { retry: true });
      // 하루 지난 것처럼 판정일을 어제(KST)로
      one(`update public.user_progress set stars_judged_on = public.kst_today() - 1 where user_id = '${x.id}'`);
      const failed = await done(x.id, a, { retry: true, passed: false });
      const retry = await done(x.id, a, { retry: true });
      const again = await done(x.id, a, { retry: true });
      const many = await Promise.all(Array.from({ length: 4 }, () => done(x.id, b, { retry: true })));
      const fmt = (r) =>
        `${r.json?.already_completed}:${r.json?.stars}:${r.json?.best_stars}:${r.json?.new_stars}:${r.json?.xp_gained}:${r.json?.coins_earned}:${r.json?.mode ?? ''}`;
      return (
        compare(
          'SR-2',
          {
            plain: 'true:0:1:0:0:0:',
            sameDay: 'true:0:1:0:0:0:practice',
            failed: 'true:0:1:0:0:0:',
            retry: 'true:3:3:2:0:10:review',
            again: 'true:0:3:0:0:0:practice',
            many: ['true:0:3:0:0:0:practice', 'true:0:3:0:0:0:practice', 'true:0:3:0:0:0:practice', 'true:3:3:1:0:5:review'],
            row: { stars: 3, best: 3, today: true, attempts: 2, direct: false },
            xp: xp0,
            mismatches: '0',
          },
          {
            plain: fmt(plain),
            sameDay: fmt(sameDay),
            failed: fmt(failed),
            retry: fmt(retry),
            again: fmt(again),
            many: many.map(fmt).sort(),
            row: noXp(starRow(x.id, a)),
            xp: userRow(x.id).total_xp,
            mismatches: mismatches(x.id),
          },
        ) ?? { actual: 'ok', detail: '같은 날 연습 → 다음 날 ⭐1 → ⭐3(+2별 10코인, XP 그대로) → 다시 연습, 동시 4번 중 한 번만 +5' }
      );
    },
  });
  await check({
    group: 'coins',
    id: 'SR-3',
    role: 'service_role',
    op: '황금키 퀘스트를 (다음 날부터) 처음 직접 풀면 그때 XP·첫 완료 코인·별 코인 1..3·뱃지(first_code·hint_master), 같은 날·정답 그대로는 아무것도, 그 뒤는 연습',
    ...OK,
    run: async () => {
      const x = await createUser('st3', '직접풀이');
      const [a] = stageQuests(STAGE1);
      await rpc('use_golden_key', { p_user_id: x.id, p_quest_id: a });
      const golden = await done(x.id, a);
      const sameDay = await done(x.id, a, { retry: true });
      one(`update public.user_progress set stars_judged_on = public.kst_today() - 1 where user_id = '${x.id}'`);
      const solution = one(`select solution_code from public.quest_answer_keys where quest_id = '${a}'`);
      const copy = await done(x.id, a, { retry: true, code: `${solution}\n# 내가 썼어요\n` });
      const direct = await done(x.id, a, { retry: true });
      const again = await done(x.id, a, { retry: true });
      const xpWant = Number(one(`select public.quest_xp(xp_reward, 0, false) from public.quests where id = '${a}'`));
      const fmt = (r) =>
        `${r.json?.solved_directly}:${r.json?.solution_copy}:${r.json?.new_stars}:${r.json?.xp_gained}:${r.json?.coins_earned - lvCoins(r)}:${JSON.stringify(r.json?.new_badges)}`;
      return (
        compare(
          'SR-3',
          {
            golden: 'false:false:1:0:0:[]',
            sameDay: 'false:false:0:0:0:[]',
            copy: 'false:true:0:0:0:[]',
            direct: `true:false:2:${xpWant}:25:["first_code","hint_master"]`,
            again: 'false:false:0:0:0:[]',
            row: { stars: 3, best: 3, today: true, attempts: 2, direct: true, xp: xpWant },
            badges: ['first_code', 'hint_master'],
            mismatches: '0',
          },
          {
            golden: fmt(golden),
            sameDay: fmt(sameDay),
            copy: fmt(copy),
            direct: fmt(direct),
            again: fmt(again),
            row: starRow(x.id, a),
            badges: userRow(x.id).badges,
            mismatches: mismatches(x.id),
          },
        ) ?? { actual: 'ok', detail: `황금키 0 → 정답 복사 0 → 직접 풀이 +${xpWant} XP·25코인·뱃지 2 → 다시 0` }
      );
    },
  });

  // ── 보물상자 (P8-06, 00033) ──
  await check({
    group: 'coins',
    id: 'CH-2',
    role: 'service_role',
    op: 'open_stage_chest: 별 합계 목표 미달 409 · 목표 도달 → 30코인(원장 chest/<stage_id>) · 동시 4번도 1회 · 리셋 뒤 다시 열어도 0 · 없는 스테이지 404',
    ...OK,
    run: async () => {
      const x = await createUser('ch2', '보물상자');
      const qs = stageQuests(STAGE1);
      const goal = Number(one(`select public.stage_chest_goal(${qs.length})`));
      const need = Math.ceil(goal / 3); // 힌트 없이 첫 완료 = ⭐3
      const open = (stage = STAGE1) => rpc('open_stage_chest', { p_user_id: x.id, p_stage_id: stage });
      for (const q of qs.slice(0, need - 1)) await done(x.id, q);
      const short = await open();
      await done(x.id, qs[need - 1]);
      const many = await Promise.all(Array.from({ length: 4 }, () => open()));
      const before = coins(x.id);
      await rpc('reset_progress', { p_user_id: x.id, p_scope: 'all' });
      const afterReset = await open();
      const missing = await open('a1000000-0000-0000-0000-0000000000ff');
      const fresh = many.filter((r) => r.status === 200 && r.json.already_opened === false);
      return (
        compare(
          'CH-2',
          {
            short: `409:not_enough_stars`,
            many: [200, 200, 200, 200],
            fresh: `1:30:${goal}`,
            afterReset: `200:true:0:${before}`,
            missing: 404,
            rows: '1',
            mismatches: '0',
          },
          {
            short: `${short.status}:${errMsg(short)}`,
            many: many.map((r) => r.status),
            fresh: `${fresh.length}:${fresh[0]?.json.coins_earned}:${fresh[0]?.json.goal}`,
            afterReset: `${afterReset.status}:${afterReset.json?.already_opened}:${afterReset.json?.coins_earned}:${afterReset.json?.coins_balance}`,
            missing: missing.status,
            rows: one(`select count(*) from public.coin_ledger where user_id = '${x.id}' and source = 'chest'`),
            mismatches: mismatches(x.id),
          },
        ) ?? { actual: 'ok', detail: `목표 ${goal}⭐: ${need - 1}개(⭐${(need - 1) * 3}) 거부 → ${need}개 +30 한 번 → 리셋 뒤 0` }
      );
    },
  });
  await check({
    group: 'coins',
    id: 'CH-3',
    role: 'service_role',
    op: '§12-Q65: 마지막 스테이지(프로젝트 1개·보스 1개·퀴즈 2개, 목표 5⭐) 상자는 퀴즈 별만으로 409 code_quest_needed → 프로젝트 첫 완료 코인 40(원장 quest/<id>) → 상자 50 · 모든 별 3개 → 업적 perfect_stage',
    ...OK,
    run: async () => {
      const x = await createUser('ch3', '마지막상자');
      const final = one(`select s.id from public.stages s join public.quests q on q.stage_id = s.id where q.id = '${Q_PROJECT}'`);
      // 앞 스테이지는 모두 끝냄(잠금 해제) + 마지막 스테이지 퀴즈 2개 ⭐3 — 코드 퀘스트(프로젝트)는 아직
      one(`insert into public.user_progress (user_id, quest_id, status, completed_at, best_stars, stars, stars_judged_on, code_submitted)
           select '${x.id}', q.id, 'completed', now() - interval '2 days', 3, 3, public.kst_today() - 2, ''
             from public.quests q
            where q.stage_id <> '${final}' or q.quest_type = 'quiz'`);
      const quizOnly = await rpc('open_stage_chest', { p_user_id: x.id, p_stage_id: final });
      const proj = await done(x.id, Q_PROJECT);
      const opened = await rpc('open_stage_chest', { p_user_id: x.id, p_stage_id: final });
      return (
        compare(
          'CH-3',
          {
            quizOnly: '409:code_quest_needed',
            proj: 200,
            projectCoins: '40',
            opened: '200:50:5',
            perfect: '1',
            mismatches: '0',
          },
          {
            quizOnly: `${quizOnly.status}:${errMsg(quizOnly)}`,
            proj: proj.status,
            projectCoins: one(`select delta from public.coin_ledger where user_id = '${x.id}' and source = 'quest' and ref = '${Q_PROJECT}'`),
            opened: `${opened.status}:${opened.json?.coins_earned}:${opened.json?.goal}`,
            perfect: one(`select count(*) from public.user_achievements where user_id = '${x.id}' and achievement_id = 'perfect_stage'`),
            mismatches: mismatches(x.id),
          },
        ) ?? { actual: 'ok', detail: '퀴즈 ⭐6 ≥ 목표 3 이어도 거부 → 프로젝트 +40 → 상자 +50, 완벽한 스테이지' }
      );
    },
  });
}

// ── 데일리 미션 (P8-07, ① 00034) ──
async function groupMissions(u) {
  const today = () => one(`select public.kst_today()::text`);
  const ago = (n) => one(`select (public.kst_today() - ${n})::text`);
  const stageQuizzes = (stageId) =>
    one(
      `select string_agg(id::text, ',' order by "order") from public.quests where stage_id = '${stageId}' and quest_type = 'quiz'`,
    ).split(',');
  const today_ = (id, quiz) => rpc('daily_missions_today', { p_user_id: id, p_quiz_ids: quiz });
  const ids = (r) => (r.json?.missions ?? []).map((m) => m.id);
  // KST 자정 기준 시각: '<날짜> 00:00:00+09' 에서 초를 더하고 뺌
  const at = (day, sec = 0) => `('${day} 00:00:00+09'::timestamptz + interval '${sec} seconds')`;

  await check({
    group: 'missions',
    id: 'DM-1d',
    role: 'authenticated',
    op: 'user_daily_missions: 남의 행 읽기 · 비로그인 읽기 · 본인 행 INSERT · daily_missions 읽기 (본인 배정 읽기만 열림, 쓰기는 RPC)',
    ...WRITE,
    run: async () => {
      one(`insert into public.user_daily_missions (user_id, day, mission_ids) values
             ('${u.bob.id}', '2026-01-01', '{quest_1}'), ('${u.alice.id}', '2026-01-01', '{quest_1}') on conflict do nothing`);
      const others = await rest('GET', `/rest/v1/user_daily_missions?select=user_id&user_id=eq.${u.bob.id}`, { as: u.alice });
      if (others.status !== 200 || others.json.length !== 0)
        return { actual: 'written', detail: `남의 배정 ${others.status} rows=${others.json?.length}` };
      const own = await rest('GET', '/rest/v1/user_daily_missions?select=day', { as: u.alice });
      if (own.status !== 200 || own.json.length < 1) return { actual: 'error', detail: `본인 배정 ${own.status}` };
      const anon = classifyRead(await rest('GET', '/rest/v1/user_daily_missions?select=*'));
      if (anon.actual === 'allowed') return { actual: 'written', detail: `anon 읽기 ${anon.detail}` };
      const pool = classifyRead(await rest('GET', '/rest/v1/daily_missions?select=*', { as: u.alice }));
      if (pool.actual === 'allowed') return { actual: 'written', detail: `미션 풀 읽기 ${pool.detail}` };
      return classifyWrite(
        rest('POST', '/rest/v1/user_daily_missions', {
          as: u.alice,
          body: { user_id: u.alice.id, day: '2026-01-02', mission_ids: ['quest_3'] },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.user_daily_missions where user_id = '${u.alice.id}' and day = '2026-01-02')`,
      );
    },
  });
  await check({
    group: 'missions',
    id: 'DM-2',
    role: 'service_role',
    op: '배정: 읽기만이면 assigned false · 결정적(다시 불러도·행을 지우고 다시 배정해도 같음) · 할 수 있는 것만(새 학생은 복습 없음, 퀴즈 없으면 퀴즈 미션 없음) · 퀘스트 미션 첫 칸 · 오늘의 퀴즈 목록 고정(퀴즈 퀘스트만)',
    ...OK,
    run: async () => {
      const x = await createUser('dm2', '미션배정');
      const qz = stageQuizzes(STAGE1);
      const peek = await today_(x.id, null);
      const first = await today_(x.id, [...qz, Q1]);
      const again = await today_(x.id, []);
      one(`delete from public.user_daily_missions where user_id = '${x.id}'`);
      const redo = await today_(x.id, [...qz, Q1]);
      // 퀴즈 없음 → 퀴즈 그룹 빠짐, 복습할 것 없음 → 퀘스트·힌트 없이 2개
      const y = await createUser('dm2b', '미션퀴즈없음');
      const noQuiz = await today_(y.id, []);
      // 어제 판정한 별 1개 퀘스트가 있으면 복습 미션이 들어옴 (퀴즈 없음 → 퀘스트·힌트·복습 3개)
      const z = await createUser('dm2c', '미션복습');
      one(`insert into public.user_progress (user_id, quest_id, status, completed_at, best_stars, stars, stars_judged_on, code_submitted)
           values ('${z.id}', '${Q1}', 'completed', now() - interval '2 days', 1, 1, public.kst_today() - 1, '')`);
      const review = await today_(z.id, []);
      const groups = (r) => (r.json?.missions ?? []).map((m) => m.kind).join(',');
      return (
        compare(
          'DM-2',
          {
            peek: false,
            first: 3,
            firstKind: 'quest_clear',
            quiz: qz.slice(0, 3),
            again: ids(first),
            againQuiz: qz.slice(0, 3),
            redo: ids(first),
            noQuiz: 'quest_clear,no_hint',
            review: true,
            progress0: true,
          },
          {
            peek: peek.json?.assigned,
            first: ids(first).length,
            firstKind: first.json?.missions?.[0]?.kind,
            quiz: first.json?.quiz_ids,
            again: ids(again),
            againQuiz: again.json?.quiz_ids,
            redo: ids(redo),
            noQuiz: groups(noQuiz),
            review: groups(review).split(',').includes('review') && ids(review).length === 3,
            progress0: (first.json?.missions ?? []).every((m) => m.progress === 0 && m.claimed === false),
          },
        ) ?? { actual: 'ok', detail: `오늘 ${ids(first).join(',')} · 퀴즈 ${qz.length}개 중 3개 고정` }
      );
    },
  });

  await check({
    group: 'missions',
    id: 'DM-2b',
    role: 'postgres',
    op: '§12-Q65 (e): 퀘스트 3개 미션은 최근 7일(어제까지) 중 하루 3개 이상 깬 학생만 · 2개 이하는 늘 · 8일 전 기록·오늘 기록은 안 셈',
    ...OK,
    run: async () => {
      const x = await createUser('dm2d', '미션맞춤');
      const can = (t) =>
        one(`select public.daily_mission_possible('${x.id}', public.kst_today(), 'quest_clear', ${t}, null)::text`);
      const clear = (offset, day) =>
        one(`insert into public.user_progress (user_id, quest_id, status, completed_at, best_stars, stars, stars_judged_on, code_submitted)
             select '${x.id}', q.id, 'completed', ${at(day, 12 * 3600)}, 2, 2, '${day}'::date, ''
               from public.quests q where q.quest_type <> 'quiz' order by q.stage_id, q."order" offset ${offset} limit 3`);
      const fresh = `${can(2)},${can(3)}`;
      clear(0, ago(8));
      const old = can(3);
      clear(3, today());
      const sameDay = can(3);
      clear(6, ago(7));
      const recent = can(3);
      return (
        compare(
          'DM-2b',
          { fresh: 'true,false', old: 'false', sameDay: 'false', recent: 'true' },
          { fresh, old, sameDay, recent },
        ) ?? { actual: 'ok', detail: '새 학생 2개만 → 8일 전·오늘 3개는 안 셈 → 7일 전 3개면 3개 미션' }
      );
    },
  });

  await check({
    group: 'missions',
    id: 'DM-3',
    role: 'postgres',
    op: '진행 판정은 기존 기록에서 KST 날짜로: 자정 정각은 오늘, 1초 전은 어제 · 황금키 완료 빼고 · 힌트 쓴 완료는 힌트 없이에서 빼고 · 복습(코드 판정일·퀴즈 review) · 오늘의 퀴즈(정답 또는 3번째 오답) · 퀴즈 맞히기',
    ...OK,
    run: async () => {
      const x = await createUser('dm3', '미션판정');
      const d = today();
      const y = ago(1);
      const [a, b, c, e] = stageQuests(STAGE1);
      const [qz1, qz2, qz3] = stageQuizzes(STAGE1);
      one(`insert into public.user_progress (user_id, quest_id, status, completed_at, hints_used, used_golden_key, best_stars, stars, stars_judged_on, code_submitted) values
        ('${x.id}', '${a}', 'completed', ${at(d)}, 0, false, 3, 3, '${d}', ''),
        ('${x.id}', '${b}', 'completed', ${at(d, -1)}, 0, false, 3, 3, '${d}', ''),
        ('${x.id}', '${c}', 'completed', ${at(d, 60)}, 0, true, 1, 1, '${d}', ''),
        ('${x.id}', '${e}', 'completed', ${at(d, 120)}, 2, false, 1, 1, '${d}', '')`);
      one(`insert into public.quiz_attempts (user_id, quest_id, mode, attempt_no, answer, is_correct, created_at) values
        ('${x.id}', '${qz1}', 'first', 1, '{}', true, ${at(d)}),
        ('${x.id}', '${qz2}', 'first', 3, '{}', false, ${at(d, -1)}),
        ('${x.id}', '${qz3}', 'review', 2, '{}', false, ${at(d, 30)}),
        ('${x.id}', '${qz3}', 'review', 3, '{}', false, ${at(d, 40)})`);
      const p = (day, kind, quiz = []) =>
        Number(
          one(`select public.daily_mission_progress('${x.id}', '${day}', '${kind}', '{${quiz.join(',')}}'::uuid[])`),
        );
      return (
        compare(
          'DM-3',
          {
            clearToday: 2,
            clearYesterday: 1,
            noHintToday: 1,
            reviewToday: 2,
            dailyToday: 1,
            dailyYesterday: 1,
            correctToday: 1,
            correctYesterday: 0,
          },
          {
            clearToday: p(d, 'quest_clear'),
            clearYesterday: p(y, 'quest_clear'),
            noHintToday: p(d, 'no_hint'),
            reviewToday: p(d, 'review'),
            dailyToday: p(d, 'daily_quiz', [qz1, qz2]),
            dailyYesterday: p(y, 'daily_quiz', [qz1, qz2]),
            correctToday: p(d, 'quiz_correct'),
            correctYesterday: p(y, 'quiz_correct'),
          },
        ) ?? { actual: 'ok', detail: `오늘 ${d}: 자정 정각 완료는 오늘, 23:59:59 완료는 어제` }
      );
    },
  });

  await check({
    group: 'missions',
    id: 'DM-4',
    role: 'service_role',
    op: '받기: 미달 409 · 배정에 없음 404 · 기한 밖 410 · 동시 4번도 코인·XP 15 한 번(원장 mission/<날짜>:<id>) · 레벨을 넘으면 레벨 업 코인 · 어제 달성·안 받은 것은 pending 에 남고 받을 수 있음 · 잔액 = 원장 합',
    ...OK,
    run: async () => {
      const x = await createUser('dm4', '미션받기');
      const d = today();
      const y = ago(1);
      const [a, b] = stageQuests(STAGE1);
      await today_(x.id, []);
      one(`update public.user_daily_missions set mission_ids = '{quest_1,quest_3,no_hint_1}' where user_id = '${x.id}'`);
      await rpc('complete_quest', { p_user_id: x.id, p_quest_id: a, p_submission: submission() });
      const claim = (id, day = d) => rpc('claim_daily_mission', { p_user_id: x.id, p_day: day, p_mission_id: id });
      const short = await claim('quest_3');
      const notMine = await claim('review_1');
      const old = await claim('quest_1', ago(7));
      const future = await claim('quest_1', one(`select (public.kst_today() + 1)::text`));
      const xp0 = Number(one(`select total_xp from public.users where id = '${x.id}'`));
      const many = await Promise.all(Array.from({ length: 4 }, () => claim('quest_1')));
      const fresh = many.filter((r) => r.status === 200 && r.json.already_claimed === false);
      const xp1 = Number(one(`select total_xp from public.users where id = '${x.id}'`));
      // 레벨 2 문턱(200) 바로 아래에서 받으면 레벨 업 코인
      one(`update public.users set total_xp = 190 where id = '${x.id}'`);
      const lv = await claim('no_hint_1');
      // 어제 배정 + 어제 완료 → pending → 받기
      one(`insert into public.user_daily_missions (user_id, day, mission_ids) values ('${x.id}', '${y}', '{quest_1}')`);
      one(`insert into public.user_progress (user_id, quest_id, status, completed_at, code_submitted)
           values ('${x.id}', '${b}', 'completed', ${at(y, 3600)}, '')`);
      const pend = await today_(x.id, null);
      const past = await claim('quest_1', y);
      const pend2 = await today_(x.id, null);
      return (
        compare(
          'DM-4',
          {
            short: '409:mission_not_done',
            notMine: '404:mission_not_found',
            old: '410:mission_expired',
            future: '410:mission_expired',
            many: [200, 200, 200, 200],
            fresh: '1:10:15',
            xp: 15,
            lv: '15:35:2:20',
            pend: `${y}:quest_1`,
            past: '200:false:10',
            pend2: 0,
            rows: '3',
            refs: `${y}:quest_1,${d}:no_hint_1,${d}:quest_1`,
            mismatches: '0',
          },
          {
            short: `${short.status}:${errMsg(short)}`,
            notMine: `${notMine.status}:${errMsg(notMine)}`,
            old: `${old.status}:${errMsg(old)}`,
            future: `${future.status}:${errMsg(future)}`,
            many: many.map((r) => r.status),
            fresh: `${fresh.length}:${fresh[0]?.json.mission_coins}:${fresh[0]?.json.xp_earned}`,
            xp: xp1 - xp0,
            lv: `${lv.json?.mission_coins}:${lv.json?.coins_earned}:${lv.json?.level_after}:${lv.json?.level_ups?.[0]?.coins}`,
            pend: (pend.json?.pending ?? []).map((m) => `${m.day}:${m.id}`).join(','),
            past: `${past.status}:${past.json?.already_claimed}:${past.json?.mission_coins}`,
            pend2: pend2.json?.pending?.length,
            rows: one(`select count(*) from public.coin_ledger where user_id = '${x.id}' and source = 'mission'`),
            refs: one(`select string_agg(ref, ',' order by ref) from public.coin_ledger where user_id = '${x.id}' and source = 'mission'`),
            mismatches: mismatches(x.id),
          },
        ) ?? { actual: 'ok', detail: '미달·남의 미션·기한 밖 거부, 한 번만 코인+XP 15, 레벨 2 넘으며 +20, 어제 것 받기' }
      );
    },
  });

  await check({
    group: 'missions',
    id: 'DM-5',
    role: 'service_role',
    op: '7일 보관 경계(P8-15): 6일 전 달성·안 받은 미션은 pending 에 남고 받기 200, 7일 전은 pending 에서 빠지고 받기 410 · 받은 뒤 다시 받기는 already_claimed(코인 0)',
    ...OK,
    run: async () => {
      const x = await createUser('dm5', '미션보관');
      const [a, b] = stageQuests(STAGE1);
      const d6 = ago(6);
      const d7 = ago(7);
      one(`insert into public.user_daily_missions (user_id, day, mission_ids) values
        ('${x.id}', '${d6}', '{quest_1}'), ('${x.id}', '${d7}', '{quest_1}')`);
      one(`insert into public.user_progress (user_id, quest_id, status, completed_at, code_submitted) values
        ('${x.id}', '${a}', 'completed', ${at(d6, 3600)}, ''),
        ('${x.id}', '${b}', 'completed', ${at(d7, 3600)}, '')`);
      const claim = (day) => rpc('claim_daily_mission', { p_user_id: x.id, p_day: day, p_mission_id: 'quest_1' });
      // 앱(월드맵 HUD)처럼 오늘 첫 방문에 배정하며 읽음 (배정 전 읽기만은 pending 없이 assigned false)
      const pend = await today_(x.id, []);
      const in7 = await claim(d7);
      const in6 = await claim(d6);
      const again = await claim(d6);
      const pend2 = await today_(x.id, null);
      return (
        compare(
          'DM-5',
          {
            pend: `${d6}:quest_1`,
            in7: '410:mission_expired',
            in6: '200:false:10',
            again: '200:true:0',
            pend2: 0,
            refs: `${d6}:quest_1`,
            mismatches: '0',
          },
          {
            pend: (pend.json?.pending ?? []).map((m) => `${m.day}:${m.id}`).join(','),
            in7: `${in7.status}:${errMsg(in7)}`,
            in6: `${in6.status}:${in6.json?.already_claimed}:${in6.json?.mission_coins}`,
            again: `${again.status}:${again.json?.already_claimed}:${again.json?.coins_earned}`,
            pend2: pend2.json?.pending?.length,
            refs: one(`select string_agg(ref, ',' order by ref) from public.coin_ledger where user_id = '${x.id}' and source = 'mission'`),
            mismatches: mismatches(x.id),
          },
        ) ?? { actual: 'ok', detail: `6일 전(${d6}) 받기 +10 · 7일 전(${d7}) 410 · 다시 받기 0` }
      );
    },
  });
}

// ── 인벤토리·구매·장착 (P9-03, ① 00040) ──
async function groupInventory(u) {
  const buy = (id, item) => rpc('purchase_item', { p_user_id: id, p_item_id: item });
  const equip = (id, slot, item) =>
    rpc('equip_item', { p_user_id: id, p_slot: slot, ...(item !== null && { p_item_id: item }) });
  const shop = (id) => rpc('shop_status', { p_user_id: id });
  const give = (id, n) => rpc('grant_coins', { p_user_id: id, p_source: 'quest', p_ref: `iv:${n}`, p_amount: n });
  const res = (r) => (r.status === 200 ? 200 : `${r.status}:${errMsg(r)}`);

  await check({
    group: 'inventory',
    id: 'IV-1d',
    role: 'authenticated',
    op: 'user_items: 남의 인벤토리 읽기 · 비로그인 읽기 · 본인 INSERT·DELETE (본인 행 읽기만, 쓰기는 purchase_item)',
    ...WRITE,
    run: async () => {
      one(`insert into public.user_items (user_id, item_id) values ('${u.bob.id}', 'pet_fox'), ('${u.alice.id}', 'hat_party')
             on conflict do nothing`);
      const others = await rest('GET', `/rest/v1/user_items?select=item_id&user_id=eq.${u.bob.id}`, { as: u.alice });
      if (others.status !== 200 || others.json.length !== 0)
        return { actual: 'written', detail: `남의 인벤토리 ${others.status} rows=${others.json?.length}` };
      const own = await rest('GET', '/rest/v1/user_items?select=item_id', { as: u.alice });
      if (own.status !== 200 || own.json.length !== 1) return { actual: 'error', detail: `본인 인벤토리 ${own.status}` };
      const anon = classifyRead(await rest('GET', '/rest/v1/user_items?select=*'));
      if (anon.actual === 'allowed') return { actual: 'written', detail: `anon ${anon.detail}` };
      const del = await classifyWrite(
        rest('DELETE', `/rest/v1/user_items?user_id=eq.${u.alice.id}`, { as: u.alice, prefer: 'return=minimal' }),
        `select not exists (select 1 from public.user_items where user_id = '${u.alice.id}')`,
      );
      if (del.actual === 'written') return { actual: 'written', detail: `DELETE ${del.detail}` };
      return classifyWrite(
        rest('POST', '/rest/v1/user_items', {
          as: u.alice,
          body: { user_id: u.alice.id, item_id: 'pet_dragon' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.user_items where user_id = '${u.alice.id}' and item_id = 'pet_dragon')`,
      );
    },
  });

  await check({
    group: 'inventory',
    id: 'IV-2',
    role: 'service_role',
    op: '구매: 가격은 shop_items · 영구 재구매 거부 · 동시 4번도 1번 · 소모품 주 1개(원장 shop:<id>:<월요일>:1) · 방패 2개 상한 · 황금키는 상한 없이 users.golden_keys 에 더함(3개여도 4개, B72) · 코인 부족 · 그만 판 아이템 · 없는 아이템 · 잔액 = 원장 · shop_status',
    ...OK,
    run: async () => {
      const week = one(`select public.kst_week_start(public.kst_today())::text`);
      const x = await createUser('iv2', '상점구매');
      await give(x.id, 2000);
      const hat = await buy(x.id, 'hat_party');
      const again = await buy(x.id, 'hat_party');
      const race = await Promise.all(Array.from({ length: 4 }, () => buy(x.id, 'glasses_round')));
      const shield = await buy(x.id, 'streak_shield');
      const shield2 = await buy(x.id, 'streak_shield');
      // 황금키는 가진 수 상한 없음 (B72 §12-Q68): 기본 3개여도 사서 4개
      const key = await buy(x.id, 'golden_key');
      const key2 = await buy(x.id, 'golden_key');
      one(`update public.shop_items set is_active = false where id = 'frame_wave'`);
      const inactive = await buy(x.id, 'frame_wave');
      one(`update public.shop_items set is_active = true where id = 'frame_wave'`);
      const missing = await buy(x.id, 'hat_nope');
      const poor = await buy(x.id, 'pet_dragon');
      const st = await shop(x.id);
      // 방패가 이미 2개면 이번 주 첫 구매도 거부
      const y = await createUser('iv2b', '상점방패가득');
      await give(y.id, 500);
      one(`insert into public.user_streak_shields (user_id, shields) values ('${y.id}', 2)`);
      const full = await buy(y.id, 'streak_shield');
      return (
        compare(
          'IV-2',
          {
            hat: '200:150:1850',
            again: '409:already_owned',
            race: '1:3:409:already_owned',
            shield: '200:1:1',
            shield2: '409:weekly_limit_reached',
            key: '200:4',
            key2: '409:weekly_limit_reached',
            inactive: '410:item_inactive',
            missing: '404:item_not_found',
            poor: '402:not_enough_coins',
            refs: `shop:glasses_round,shop:golden_key:${week}:1,shop:hat_party,shop:streak_shield:${week}:1`,
            status: `1280:4:1:glasses_round,hat_party:{"golden_key":1,"streak_shield":1}:${week}`,
            full: '409:shields_full:2:500',
            mismatches: '0:0',
          },
          {
            hat: `${res(hat)}:${hat.json?.price}:${hat.json?.coins_balance}`,
            again: res(again),
            race: `${race.filter((r) => r.status === 200).length}:${race.filter((r) => r.status === 409).length}:${res(race.find((r) => r.status !== 200) ?? {})}`,
            shield: `${res(shield)}:${shield.json?.shields}:${shield.json?.bought_this_week}`,
            shield2: res(shield2),
            key: `${res(key)}:${key.json?.golden_keys}`,
            key2: res(key2),
            inactive: res(inactive),
            missing: res(missing),
            poor: res(poor),
            refs: one(`select string_agg(ref, ',' order by ref) from public.coin_ledger where user_id = '${x.id}' and source = 'spend'`),
            status: `${st.json?.coins}:${st.json?.golden_keys}:${st.json?.shields}:${[...(st.json?.owned ?? [])].sort().join(',')}:${JSON.stringify(st.json?.bought_this_week)}:${st.json?.week_start}`,
            full: `${res(full)}:${one(`select shields from public.user_streak_shields where user_id = '${y.id}'`)}:${coins(y.id)}`,
            mismatches: [x, y].map((v) => mismatches(v.id)).join(':'),
          },
        ) ?? { actual: 'ok', detail: '모자 150 → 다시 409, 안경 동시 4번 1번, 방패·황금키 주 1개, 상한·부족·판매 중지·없는 아이템 거부, 잔액 = 원장' }
      );
    },
  });

  await check({
    group: 'inventory',
    id: 'IV-3',
    role: 'service_role',
    op: '장착: 가진 아이템만(not_owned 403) · 슬롯이 맞아야(wrong_slot) · avatar_config 에 슬롯별 id, 다른 키(skin)는 그대로 · 에디터 테마는 settings.editor_theme · null 이면 벗기 · 무료 스킨 6색(공개 avatar_skin 동기화) · 소모품 장착 없음',
    ...OK,
    run: async () => {
      const x = await createUser('iv3', '상점장착');
      one(`update public.users set avatar_config = '{"skin":"sky"}' where id = '${x.id}'`);
      const notOwned = await equip(x.id, 'hat', 'hat_crown');
      one(`insert into public.user_items (user_id, item_id) values ('${x.id}', 'hat_crown'), ('${x.id}', 'pet_chick'), ('${x.id}', 'theme_ocean')`);
      const wrong = await equip(x.id, 'glasses', 'hat_crown');
      const consumable = await equip(x.id, 'pet', 'golden_key');
      const hat = await equip(x.id, 'hat', 'hat_crown');
      const pet = await equip(x.id, 'pet', 'pet_chick');
      const theme = await equip(x.id, 'editor_theme', 'theme_ocean');
      const off = await equip(x.id, 'hat', null);
      const skin = await equip(x.id, 'skin', 'berry');
      const badSkin = await equip(x.id, 'skin', 'gold');
      const badSlot = await equip(x.id, 'shoes', 'hat_crown');
      const st = await shop(x.id);
      return (
        compare(
          'IV-3',
          {
            notOwned: '403:not_owned',
            wrong: '400:wrong_slot',
            consumable: '400:wrong_slot',
            hat: '200:hat_crown:sky',
            pet: 200,
            theme: '200:theme_ocean',
            off: '200:false',
            skin: 200,
            badSkin: '400:wrong_slot',
            badSlot: '400:invalid_arguments',
            avatar: '{"pet": "pet_chick", "skin": "berry"}',
            settings: 'theme_ocean',
            publicSkin: 'berry',
            status: 'berry:pet_chick:theme_ocean:',
          },
          {
            notOwned: res(notOwned),
            wrong: res(wrong),
            consumable: res(consumable),
            hat: `${res(hat)}:${hat.json?.equipped?.hat}:${hat.json?.equipped?.skin}`,
            pet: res(pet),
            theme: `${res(theme)}:${theme.json?.equipped?.editor_theme}`,
            off: `${res(off)}:${'hat' in (off.json?.equipped ?? {})}`,
            skin: res(skin),
            badSkin: res(badSkin),
            badSlot: res(badSlot),
            avatar: one(`select avatar_config::text from public.users where id = '${x.id}'`),
            settings: one(`select settings ->> 'editor_theme' from public.users where id = '${x.id}'`),
            publicSkin: one(`select avatar_skin from public.user_public_profiles where user_id = '${x.id}'`),
            status: `${st.json?.equipped?.skin}:${st.json?.equipped?.pet}:${st.json?.equipped?.editor_theme}:${st.json?.equipped?.hat ?? ''}`,
          },
        ) ?? { actual: 'ok', detail: '가진 왕관만 모자 칸에, 펫·테마·스킨 장착, 벗기는 키 제거, 공개 스킨 동기화' }
      );
    },
  });
}

// ── 출석·스트릭 방패 (P8-08, ① 00035) ──
async function groupAttendance(u) {
  const ago = (n) => one(`select (public.kst_today() - ${n})::text`);
  const noonKst = (day) => `('${day} 12:00:00+09'::timestamptz)`;
  const stamp = (id) => rpc('stamp_attendance', { p_user_id: id });
  const status = (id) => rpc('world_daily_status', { p_user_id: id });
  // 지난 출석 = 원장 attendance/<날짜> (도장 RPC 는 오늘만 찍으므로 grant_coins 로 같은 키를 만듦)
  const pastStamps = async (id, days) => {
    for (const n of days)
      await rpc('grant_coins', { p_user_id: id, p_source: 'attendance', p_ref: ago(n), p_amount: 5 });
  };
  const setShields = (id, n) =>
    one(`insert into public.user_streak_shields (user_id, shields) values ('${id}', ${n})
           on conflict (user_id) do update set shields = excluded.shields`);
  const learnedOn = (id, quest, day, golden = false) =>
    one(`insert into public.user_progress (user_id, quest_id, status, completed_at, used_golden_key, code_submitted)
           values ('${id}', '${quest}', 'completed', ${noonKst(day)}, ${golden}, '')`);
  const shieldRows = (id) =>
    one(`select coalesce(string_agg(day::text, ',' order by day), '') from public.streak_shield_days where user_id = '${id}'`);
  const held = (id) => Number(one(`select coalesce((select shields from public.user_streak_shields where user_id = '${id}'), 0)`));

  await check({
    group: 'attendance',
    id: 'AT-1d',
    role: 'authenticated',
    op: 'user_streak_shields·streak_shield_days: 남의 행 읽기 · 비로그인 읽기 · 본인 행 INSERT·UPDATE (본인 행 읽기만 열림, 쓰기는 RPC)',
    ...WRITE,
    run: async () => {
      setShields(u.bob.id, 1);
      setShields(u.alice.id, 1);
      one(`insert into public.streak_shield_days (user_id, day) values ('${u.bob.id}', '2026-01-01') on conflict do nothing`);
      const others = await rest('GET', `/rest/v1/user_streak_shields?select=user_id&user_id=eq.${u.bob.id}`, { as: u.alice });
      if (others.status !== 200 || others.json.length !== 0)
        return { actual: 'written', detail: `남의 방패 ${others.status} rows=${others.json?.length}` };
      const otherDays = await rest('GET', `/rest/v1/streak_shield_days?select=day&user_id=eq.${u.bob.id}`, { as: u.alice });
      if (otherDays.status !== 200 || otherDays.json.length !== 0)
        return { actual: 'written', detail: `남의 방패 날 ${otherDays.status} rows=${otherDays.json?.length}` };
      const own = await rest('GET', '/rest/v1/user_streak_shields?select=shields', { as: u.alice });
      if (own.status !== 200 || own.json.length !== 1) return { actual: 'error', detail: `본인 방패 ${own.status}` };
      for (const t of ['user_streak_shields', 'streak_shield_days']) {
        const anon = classifyRead(await rest('GET', `/rest/v1/${t}?select=*`));
        if (anon.actual === 'allowed') return { actual: 'written', detail: `anon ${t} ${anon.detail}` };
      }
      const upd = await classifyWrite(
        rest('PATCH', `/rest/v1/user_streak_shields?user_id=eq.${u.alice.id}`, {
          as: u.alice,
          body: { shields: 2 },
          prefer: 'return=minimal',
        }),
        `select shields = 2 from public.user_streak_shields where user_id = '${u.alice.id}'`,
      );
      if (upd.actual === 'written') return { actual: 'written', detail: `본인 방패 UPDATE ${upd.detail}` };
      return classifyWrite(
        rest('POST', '/rest/v1/streak_shield_days', {
          as: u.alice,
          body: { user_id: u.alice.id, day: '2026-01-02' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.streak_shield_days where user_id = '${u.alice.id}' and day = '2026-01-02')`,
      );
    },
  });

  await check({
    group: 'attendance',
    id: 'AT-2',
    role: 'service_role',
    op: '출석 도장: 하루 한 번(원장 attendance/<KST 오늘>, 동시 4번도 1회) · 누적 7회 사이클(끊겨도 진행 유지, 8번째는 1일째) · 7일째 30코인 + 방패 1(가득 2개면 0) · 상태 칸·사이클 · 잔액 = 원장',
    ...OK,
    run: async () => {
      const x = await createUser('at2', '출석도장');
      const peek = await status(x.id);
      const many = await Promise.all(Array.from({ length: 4 }, () => stamp(x.id)));
      const fresh = many.filter((r) => r.status === 200 && r.json.already_stamped === false);
      const again = await stamp(x.id);
      const after = await status(x.id);
      // 지난 출석 6번(띄엄띄엄) → 오늘이 7일째 상자
      const y = await createUser('at2b', '출석상자');
      await pastStamps(y.id, [20, 11, 9, 5, 3, 2]);
      const before7 = await status(y.id);
      const chest = await stamp(y.id);
      // 방패가 가득(2)이면 7일째 상자는 코인만
      const z = await createUser('at2c', '출석방패가득');
      await pastStamps(z.id, [6, 5, 4, 3, 2, 1]);
      setShields(z.id, 2);
      const full = await stamp(z.id);
      // 7번 다 찍었으면 오늘은 새 사이클 1일째
      const w = await createUser('at2d', '출석새사이클');
      await pastStamps(w.id, [7, 6, 5, 4, 3, 2, 1]);
      const cycle = await stamp(w.id);
      const wStatus = await status(w.id);
      return (
        compare(
          'AT-2',
          {
            peek: `false:1:0`,
            many: [200, 200, 200, 200],
            fresh: `1:1:5`,
            again: `true:0:1`,
            after: `true:1:${ago(0)}`,
            before7: `false:7:6`,
            chest: `7:30:1:1`,
            full: `7:30:0:2`,
            cycle: `1:5`,
            wCycle: `1:${ago(0)}`,
            ref: ago(0),
            mismatches: '0:0:0:0',
          },
          {
            peek: `${peek.json?.attendance?.stamped_today}:${peek.json?.attendance?.day_n}:${peek.json?.attendance?.cycle?.length}`,
            many: many.map((r) => r.status),
            fresh: `${fresh.length}:${fresh[0]?.json.day_n}:${fresh[0]?.json.coins_earned}`,
            again: `${again.json?.already_stamped}:${again.json?.coins_earned}:${again.json?.day_n}`,
            after: `${after.json?.attendance?.stamped_today}:${after.json?.attendance?.day_n}:${after.json?.attendance?.cycle?.join(',')}`,
            before7: `${before7.json?.attendance?.stamped_today}:${before7.json?.attendance?.day_n}:${before7.json?.attendance?.cycle?.length}`,
            chest: `${chest.json?.day_n}:${chest.json?.coins_earned}:${chest.json?.shield_granted}:${chest.json?.shields}`,
            full: `${full.json?.day_n}:${full.json?.coins_earned}:${full.json?.shield_granted}:${full.json?.shields}`,
            cycle: `${cycle.json?.day_n}:${cycle.json?.coins_earned}`,
            wCycle: `${wStatus.json?.attendance?.day_n}:${wStatus.json?.attendance?.cycle?.join(',')}`,
            ref: one(`select ref from public.coin_ledger where user_id = '${x.id}' and source = 'attendance'`),
            mismatches: [x, y, z, w].map((v) => mismatches(v.id)).join(':'),
          },
        ) ?? { actual: 'ok', detail: '하루 1회 5코인, 띄엄띄엄 6번 뒤 7일째 30+방패, 가득이면 방패 0, 8번째는 1일째' }
      );
    },
  });

  await check({
    group: 'attendance',
    id: 'AT-3',
    role: 'service_role',
    op: '방패 정산(다음 방문): 하루 공백 1개로 메움·다시 불러도 그대로 · 이틀 공백 2개 · 모자라면 안 씀 · 방패 0 · 오늘 이미 풀었어도 어제 메움 · 동시 4번도 1개 · 학습일(퀴즈 끝냄 포함, 황금키 완료 제외)',
    ...OK,
    run: async () => {
      const [qa, qb, qc] = stageQuests(STAGE1);
      const quiz = one(
        `select id from public.quests where stage_id = '${STAGE1}' and quest_type = 'quiz' order by "order" limit 1`,
      );
      const mk = async (tag, learned, shields) => {
        const v = await createUser(`at3${tag}`, `방패${tag}`);
        learned.forEach((n, i) => learnedOn(v.id, [qa, qb, qc][i], ago(n)));
        if (shields !== null) setShields(v.id, shields);
        return v;
      };
      const st = (r) =>
        `${r.json?.streak?.days}:${r.json?.streak?.today}:${r.json?.streak?.shields}:${(r.json?.streak?.filled ?? []).length}`;
      const one1 = await mk('a', [2], 1);
      const r1 = await status(one1.id);
      const r1b = await status(one1.id);
      const two = await mk('b', [3], 2);
      const r2 = await status(two.id);
      const short = await mk('c', [3], 1);
      const r3 = await status(short.id);
      const none = await mk('d', [2], null);
      const r4 = await status(none.id);
      const todayToo = await mk('e', [2, 0], 1);
      const r5 = await status(todayToo.id);
      const race = await mk('f', [2], 2);
      const r6 = await Promise.all(Array.from({ length: 4 }, () => status(race.id)));
      // 퀴즈를 어제 끝냄(3번째 오답) = 학습일, 황금키 완료는 학습일 아님
      const q = await createUser('at3g', '방패퀴즈');
      one(`insert into public.quiz_attempts (user_id, quest_id, mode, attempt_no, answer, is_correct, created_at)
           values ('${q.id}', '${quiz}', 'first', 3, '{}', false, ${noonKst(ago(1))})`);
      learnedOn(q.id, qa, ago(0), true);
      const r7 = await status(q.id);
      return (
        compare(
          'AT-3',
          {
            one: `2:false:0:1`,
            oneRows: ago(1),
            oneAgain: `2:false:0:0`,
            two: `3:false:0:2`,
            twoRows: `${ago(2)},${ago(1)}`,
            short: `0:false:1:0`,
            none: `0:false:0:0`,
            todayToo: `3:true:0:1`,
            race: '1:1',
            raceDays: 2,
            quiz: `1:false`,
            noRows: '',
          },
          {
            one: st(r1),
            oneRows: shieldRows(one1.id),
            oneAgain: st(r1b),
            two: st(r2),
            twoRows: shieldRows(two.id),
            short: st(r3),
            none: st(r4),
            todayToo: st(r5),
            race: `${held(race.id)}:${shieldRows(race.id).split(',').length}`,
            raceDays: r6[0].json?.streak?.days,
            quiz: `${r7.json?.streak?.days}:${r7.json?.streak?.today}`,
            noRows: shieldRows(short.id) + shieldRows(none.id),
          },
        ) ?? { actual: 'ok', detail: '1일 공백 1개·2일 공백 2개로 메움, 모자람·0개는 그대로, 동시 1회, 퀴즈 끝낸 날 학습일' }
      );
    },
  });
}

// ── account: 탈퇴 (B28) ─────────────────────────────────────
// 클라이언트에는 users DELETE 권한·정책이 없고(00008), 탈퇴는 /api/account/delete 가 auth.admin.deleteUser 로
// auth.users 를 지워 public 의 사용자 데이터를 ON DELETE CASCADE 로 함께 지움. 분석 기록은 users 를 참조하지 않아
// 앱이 HMAC 익명 ID 로 지움(P1-17). 새 사용자 테이블이 FK·cascade 를 빠뜨리면 B28-1·2 가 FAIL
// 앱의 HMAC 익명 ID (src/lib/analytics/server.ts anonymizeUserId 와 같은 식). 점검 전용 salt
const AN_SALT = 'rls-test-salt-not-a-secret';
const analyticsAnonId = (userId) =>
  createHmac('sha256', AN_SALT)
    .update(`pyroad:analytics:user:${userId}`)
    .digest('base64url')
    .slice(0, 22);

async function groupAccount(u) {
  await check({
    group: 'account',
    id: 'B28-1',
    role: 'postgres',
    op: '사용자(auth.users·users·user_public_profiles)를 가리키는 FK 중 ON DELETE CASCADE 가 아닌 것 + FK 없는 사용자 열 (*user_id·reporter_id)',
    ...NONE,
    run: () => {
      const v = one(`with targets as (
          select r from (values (to_regclass('auth.users')), (to_regclass('public.users')),
                                (to_regclass('public.user_public_profiles'))) t(r) where r is not null),
        fk as (
          select c.conrelid, c.conname, c.confdeltype, a.attname
            from pg_constraint c
            join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
            join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
           where c.contype = 'f' and c.confrelid in (select r from targets) and ${APP_SCHEMA('n')})
        select coalesce(string_agg(x, ', ' order by x), '') from (
          select format('%s.%s %s (on delete %s)', conrelid::regclass, attname, conname, confdeltype) x
            from fk
           where confdeltype <> 'c'
             and not (conrelid = 'public.board_reports'::regclass and attname = 'target_user_id' and confdeltype = 'n')
             -- 갤러리 신고(00055)도 게시판처럼: 신고된 학생이 탈퇴해도 신고 기록은 남김
             and not (conrelid = to_regclass('public.creation_reports') and attname = 'target_user_id' and confdeltype = 'n')
          union all
          select format('%s.%s (users FK 없음)', c.oid::regclass, a.attname)
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
           where c.relkind in ('r', 'p') and ${APP_SCHEMA('n')} and a.attnum > 0 and not a.attisdropped
             and (a.attname ~ '(^|_)user_id$' or a.attname = 'reporter_id')
             and not exists (select 1 from fk where fk.conrelid = c.oid and fk.attname = a.attname)
        ) s`);
      return { actual: v || 'none', detail: v || '(없음)' };
    },
  });

  await check({
    group: 'account',
    id: 'B28-2',
    role: 'service_role',
    op: '탈퇴(/api/account/delete: auth.admin.deleteUser → HMAC 분석 기록 삭제) 뒤 public·auth 의 모든 uuid 열과 analytics_events 에 그 사용자 값이 남지 않음',
    deny: ['left', 'error'],
    allow: ['clean'],
    run: async () => {
      const x = await createUser('b28', '탈퇴실명');
      const anonId = analyticsAnonId(x.id);
      // 사용자 데이터가 들어가는 모든 테이블에 1행 이상 (postgres 로 직접 = 권한과 무관)
      const fx = psql(`
        insert into public.user_progress (user_id, quest_id, status, code_submitted) values ('${x.id}', '${Q1}', 'in_progress', 'print(1)');
        insert into public.user_badges (user_id, badge_type) values ('${x.id}', 'first_code');
        insert into public.user_achievements (user_id, achievement_id) values ('${x.id}', 'first_code');
        insert into public.quiz_attempts (user_id, quest_id, mode, attempt_no, answer, is_correct) values ('${x.id}', '${Q1}', 'first', 1, '{}', false);
        insert into public.user_api_keys (user_id, provider, key_version, iv, auth_tag, ciphertext) values ('${x.id}', 'openai', 1, 'AAAA', 'AAAA', 'AAAA');
        insert into public.api_rate_limits (user_id, bucket, minute_start, day) values ('${x.id}', 'tutor:hint', now(), public.kst_today());
        update public.users set nickname = '탈퇴코딩' where id = '${x.id}';
        with p as (insert into public.board_posts (user_id, title, content) values ('${x.id}', 'b28 post', 'x') returning id)
          insert into public.board_comments (post_id, user_id, content) select id, '${u.bob.id}', 'bob on b28 post' from p;
        insert into public.board_comments (post_id, user_id, content) values ('${u.postId}', '${x.id}', 'b28 on bob post');
        insert into public.board_reports (reporter_id, target_type, target_id, target_user_id, reason)
          values ('${x.id}', 'post', '${u.postId}', '${u.bob.id}', 'other');
        insert into public.board_reports (reporter_id, target_type, target_id, target_user_id, reason)
          select '${u.bob.id}', 'post', id, '${x.id}', 'abuse' from public.board_posts where user_id = '${x.id}';
        insert into public.analytics_events (name, actor, anon_id, source, props, device)
          values ('quest_start', 'user', '${anonId}', 'server', '{}', 'desktop');
      `);
      if (!fx.ok) return { actual: 'error', detail: `픽스처: ${firstLine(fx.err)}` };
      const xPost = one(`select id from public.board_posts where user_id = '${x.id}'`);

      // = src/app/api/account/delete/route.ts: admin.deleteUser → deleteUserAnalytics (HMAC)
      const del = await rest('DELETE', `/auth/v1/admin/users/${x.id}`, { as: 'service' });
      const an = await rest(
        'DELETE',
        `/rest/v1/analytics_events?actor=eq.user&anon_id=eq.${anonId}`,
        { as: 'service', prefer: 'return=minimal' },
      );
      if (del.status >= 300 || an.status >= 300)
        return { actual: 'error', detail: `deleteUser ${del.status} · analytics ${an.status}` };

      // 남은 값 찾기: public·auth 의 모든 테이블의 모든 uuid 열 + HMAC 익명 ID + 탈퇴한 아이 글에 달린 다른 아이의 댓글
      const left = one(`do $$
        declare r record; n bigint; v text := '';
        begin
          for r in select c.oid::regclass as rel, a.attname
                     from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace s on s.oid = c.relnamespace
                    where c.relkind in ('r', 'p') and s.nspname in ('public', 'auth')
                      and a.attnum > 0 and not a.attisdropped and a.atttypid = 'uuid'::regtype
          loop
            execute format('select count(*) from %s where %I = $1', r.rel, r.attname) into n using '${x.id}'::uuid;
            if n > 0 then v := v || format('%s.%s=%s ', r.rel, r.attname, n); end if;
          end loop;
          select count(*) into n from public.analytics_events where anon_id = '${anonId}';
          if n > 0 then v := v || format('analytics_events.anon_id(HMAC)=%s ', n); end if;
          if exists (select 1 from public.board_comments where post_id = '${xPost}') then
            v := v || '탈퇴한 아이 글의 댓글 ';
          end if;
          perform set_config('b28.left', v, false);
        end $$;
        select current_setting('b28.left')`);
      // 다른 아이가 한 신고 기록은 남고 탈퇴한 아이를 가리키지 않음 (target_user_id SET NULL, 의도)
      const kept = one(
        `select count(*) from public.board_reports where reporter_id = '${u.bob.id}' and target_id = '${xPost}' and target_user_id is null`,
      );
      return {
        actual: left.trim() ? 'left' : 'clean',
        detail: left.trim()
          ? `남음: ${left.trim()}`
          : `deleteUser ${del.status} · 모든 uuid 열 0 · HMAC 기록 0 · 다른 아이의 신고 ${kept}건은 target_user_id NULL 로 남음`,
      };
    },
  });

  await check({
    group: 'account',
    id: 'B28-3',
    role: 'authenticated',
    op: 'DELETE /users?id=eq.<본인> (클라이언트 직접 탈퇴)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('DELETE', `/rest/v1/users?id=eq.${u.alice.id}`, {
          as: u.alice,
          prefer: 'return=minimal',
        }),
        `select not exists (select 1 from public.users where id = '${u.alice.id}')`,
      ),
  });
}

async function groupApp(u) {
  // 앱이 실제로 보내는 PostgREST 쿼리 (src/ 기준, 2026-11-04). 권한 작업 뒤에도 동작해야 함
  // 지금 사용자 클라이언트로 서버 값(XP·완료·뱃지)을 쓰는 경로는 write 그룹의 known-gap 이 함께 기록합니다.
  const reads = [
    [
      'APP-1',
      'quest/[questId]/page.tsx quests',
      `/rest/v1/quests?select=id,stage_id,order,title,concept,prompt_skeleton,validation_type,xp_reward,created_at,stage:stages(id,title,order,theme_name)&id=eq.${Q1}`,
    ],
    [
      'APP-2',
      'world/page.tsx stages (P1-08: 월드 order 임베딩, 정렬은 getStageStatuses)',
      '/rest/v1/stages?select=id,world_id,order,title,theme_name,description,is_final,created_at,world:worlds(order),quests(id,order)',
    ],
    [
      'APP-3',
      'world·profile user_progress',
      `/rest/v1/user_progress?select=quest_id,status&user_id=eq.${u.alice.id}`,
    ],
    [
      'APP-4',
      'world·profile users + 공개 프로필 (P3-13 OWN_PROFILE_SELECT: 실명·사진 컬럼 안 읽음)',
      `/rest/v1/users?select=id,total_xp,current_level,coins,user_public_profiles(public_name,avatar_skin)&id=eq.${u.alice.id}`,
    ],
    [
      'APP-5',
      'profile/page.tsx user_achievements (P8-09: 뱃지 → 업적)',
      `/rest/v1/user_achievements?select=achievement_id,achieved_at&user_id=eq.${u.alice.id}`,
    ],
    [
      'APP-17',
      'profile/page.tsx achievements (P8-09 업적 정의)',
      '/rest/v1/achievements?select=id,name,icon,tier,sort,hidden&order=sort',
    ],
    [
      'APP-6',
      'profile/page.tsx stages (P1-08: 월드 order 임베딩, 정렬은 sortStages)',
      '/rest/v1/stages?select=id,order,title,world:worlds(order),quests(id)',
    ],
    [
      'APP-7',
      'quest/[questId]/page.tsx users',
      `/rest/v1/users?select=total_xp,current_level,golden_keys&id=eq.${u.alice.id}`,
    ],
    [
      'APP-8',
      'quest/[questId]/page.tsx user_progress',
      `/rest/v1/user_progress?select=*&user_id=eq.${u.alice.id}&quest_id=eq.${Q1}`,
    ],
    [
      'APP-9',
      '퀘스트 읽기 (예전 checkBadges.ts)',
      `/rest/v1/quests?select=stage_id&id=eq.${Q1}`,
    ],
    [
      'APP-10',
      '퀘스트 읽기 (예전 checkBadges.ts)',
      `/rest/v1/quests?select=id&stage_id=eq.${STAGE1}`,
    ],
    [
      'APP-11',
      '퀘스트 읽기 (예전 checkBadges.ts)',
      `/rest/v1/quests?select=stage_id,stages!inner(is_final)&id=eq.${Q1}`,
    ],
    [
      'APP-16',
      'loadWorldMapData.ts user_seen_unlocks (P5-05: 본인 행만, RLS 에 맡겨 user_id 필터 없음)',
      '/rest/v1/user_seen_unlocks?select=user_id,stage_id',
    ],
    [
      'APP-15',
      '(protected)/layout.tsx 온보딩 관문 + 움직임·사운드 설정 + 보호자 동의 상태 + 꾸민 모습 (P3-11·P3-15·P9-05 loadOwnUserRow)',
      `/rest/v1/users?select=settings,avatar_config,onboarded_at,age_band,guardian_consented_at,consent_deadline&id=eq.${u.alice.id}`,
    ],
  ];
  // 보고서에 매번 바뀌는 uuid 가 남지 않게 자리표시자로 바꿈
  const shortPath = (path) =>
    decodeURIComponent(path)
      .replace('/rest/v1', '')
      .replaceAll(u.alice.id, '<본인>')
      .replaceAll(Q1, '<1-1>')
      .replaceAll(STAGE1, '<스테이지1>');
  for (const [id, where, path] of reads) {
    await check({
      group: 'app',
      id,
      role: 'authenticated',
      op: `${where} → GET ${shortPath(path)}`,
      ...READ,
      run: async () => {
        const r = await rest('GET', path, { as: u.alice });
        const c = classifyRead(r);
        if ((id === 'APP-2' || id === 'APP-6') && c.actual === 'allowed') {
          // 임베딩한 월드 order 가 DB 와 같은지 (P10-07 부터 2월드도 seed — 1월드만이라고 가정하지 않음)
          const want = Object.fromEntries(
            one(`select string_agg(s.id || ':' || w."order", ',') from public.stages s join public.worlds w on w.id = s.world_id`)
              .split(',')
              .map((x) => x.split(':')),
          );
          const bad = r.json.filter((s) => typeof s.world?.order !== 'number' || String(s.world.order) !== want[s.id]);
          if (bad.length || r.json.length !== Object.keys(want).length)
            return { actual: 'world-missing', detail: `${bad.length}행에 world.order 없음·틀림 (${r.json.length}/${Object.keys(want).length}행)` };
        }
        if (id === 'APP-4' && c.actual === 'allowed') {
          const pub = r.json[0]?.user_public_profiles;
          if (!pub || typeof pub.public_name !== 'string' || !('avatar_skin' in pub))
            return { actual: 'profile-missing', detail: JSON.stringify(r.json[0]).slice(0, 160) };
        }
        if (id === 'APP-16' && c.actual === 'allowed') {
          const others = r.json.filter((x) => x.user_id !== u.alice.id);
          if (others.length) return { actual: 'leak', detail: `남의 행 ${others.length}` };
        }
        if (id === 'APP-1' && c.actual === 'allowed') {
          const sk = r.json[0].prompt_skeleton;
          if (typeof sk?.starter_code !== 'string')
            return {
              actual: 'skeleton-broken',
              detail: Object.keys(sk ?? {}).join(','),
            };
        }
        return c;
      },
    });
  }
  await check({
    group: 'app',
    id: 'APP-12',
    role: 'authenticated',
    op: 'checkBadges.ts → HEAD /user_progress?select=* + count=exact (head: true)',
    ...READ,
    run: async () => {
      const r = await rest(
        'HEAD',
        `/rest/v1/user_progress?select=*&user_id=eq.${u.alice.id}&status=eq.completed`,
        { as: u.alice, prefer: 'count=exact' },
      );
      return r.status >= 200 && r.status < 300 && r.headers.get('content-range')
        ? {
            actual: 'allowed',
            detail: `${r.status} content-range=${r.headers.get('content-range')}`,
          }
        : {
            actual: r.status === 401 || r.status === 403 ? 'denied' : 'error',
            detail: `${r.status}`,
          };
    },
  });
  await check({
    group: 'app',
    id: 'APP-13',
    role: 'authenticated',
    op: 'board/page.tsx → GET /board_posts?select=*,user_profiles_public!…(display_name,avatar_skin,avatar_look),board_comments(count) + count=exact (작성자 = 모험가NNNN, P1-18·P3-13)',
    ...READ,
    run: async () => {
      const r = await rest(
        'GET',
        '/rest/v1/board_posts?select=*,user_profiles_public!board_posts_user_id_fkey(display_name,avatar_skin,avatar_look),board_comments(count)&order=created_at.desc&offset=0&limit=10',
        { as: u.alice, prefer: 'count=exact' },
      );
      const c = classifyRead(r);
      if (c.actual !== 'allowed') return c;
      const name = r.json[0]?.user_profiles_public?.display_name;
      if (!name)
        return {
          actual: 'author-missing',
          detail: JSON.stringify(r.json[0]).slice(0, 120),
        };
      // 픽스처 작성자(bob·alice)는 닉네임이 없으므로 자리표시자여야 함 (실명 박밥·김앨리스가 아님, P1-18)
      if (!/^모험가\d{4}$/.test(name))
        return { actual: 'real-name', detail: name };
      if (!('avatar_skin' in r.json[0].user_profiles_public) || !('avatar_look' in r.json[0].user_profiles_public))
        return { actual: 'avatar-missing', detail: JSON.stringify(r.json[0].user_profiles_public) };
      return c;
    },
  });
  await check({
    group: 'app',
    id: 'APP-14',
    role: 'authenticated',
    op: 'board/[postId]/page.tsx → GET /board_comments?select=*,user_profiles_public!…(display_name,avatar_skin,avatar_look)',
    ...READ,
    run: async () => {
      const r = await rest(
        'GET',
        `/rest/v1/board_comments?select=*,user_profiles_public!board_comments_user_id_fkey(display_name,avatar_skin,avatar_look)&post_id=eq.${u.postId}&order=created_at.asc`,
        { as: u.alice },
      );
      const c = classifyRead(r);
      if (c.actual !== 'allowed') return c;
      const name = r.json[0]?.user_profiles_public?.display_name;
      if (!name)
        return {
          actual: 'author-missing',
          detail: JSON.stringify(r.json[0]).slice(0, 120),
        };
      // 픽스처 작성자(bob·alice)는 닉네임이 없으므로 자리표시자여야 함 (실명 박밥·김앨리스가 아님, P1-18)
      if (!/^모험가\d{4}$/.test(name))
        return { actual: 'real-name', detail: name };
      if (!('avatar_skin' in r.json[0].user_profiles_public) || !('avatar_look' in r.json[0].user_profiles_public))
        return { actual: 'avatar-missing', detail: JSON.stringify(r.json[0].user_profiles_public) };
      return c;
    },
  });

  // ── 사용자 클라이언트 쓰기 (정상 경로) ──
  const upsert = (questId, body) =>
    rest('POST', '/rest/v1/user_progress?on_conflict=user_id,quest_id', {
      as: u.alice,
      body: { user_id: u.alice.id, quest_id: questId, ...body },
      prefer: 'resolution=merge-duplicates,return=minimal',
    });
  await check({
    group: 'app',
    id: 'APP-W1',
    role: 'authenticated',
    op: 'QuestShell.tsx auto-save → upsert user_progress {code_submitted} (기존 행 → 힌트 수 그대로, 새 행 → status in_progress)',
    ...WRITE,
    run: async () => {
      // 서버 값(힌트 수·황금키·상태)은 payload 에 없으므로 그대로여야 함
      const server = `hints_used || ',' || used_golden_key || ',' || status`;
      const before = one(
        `select ${server} from public.user_progress where user_id = '${u.alice.id}' and quest_id = '${Q1}'`,
      );
      const existing = await classifyWrite(
        upsert(Q1, { code_submitted: 'print("w1")' }),
        `select code_submitted = 'print("w1")' and ${server} = ${sqlStr(before)} from public.user_progress where user_id = '${u.alice.id}' and quest_id = '${Q1}'`,
      );
      if (existing.actual !== 'written')
        return { ...existing, detail: `기존 행: ${existing.detail}` };
      return classifyWrite(
        upsert(Q_LAST1, { code_submitted: 'print("w1 new")' }),
        `select status = 'in_progress' and hints_used = 0 and code_submitted = 'print("w1 new")' from public.user_progress where user_id = '${u.alice.id}' and quest_id = '${Q_LAST1}'`,
      );
    },
  });
  await check({
    group: 'app',
    id: 'APP-W2',
    role: 'authenticated',
    op: 'ProjectQuestShell.tsx 진행 저장 → upsert user_progress {code_submitted, current_step, step_submissions} (새 행 → 같은 행 갱신)',
    ...WRITE,
    run: async () => {
      const qid = Q3;
      const first = await classifyWrite(
        upsert(qid, {
          code_submitted: 'a',
          current_step: 0,
          step_submissions: ['a'],
        }),
        `select exists (select 1 from public.user_progress where user_id = '${u.alice.id}' and quest_id = '${qid}')`,
      );
      if (first.actual !== 'written')
        return { ...first, detail: `새 행: ${first.detail}` };
      return classifyWrite(
        upsert(qid, {
          code_submitted: 'b',
          current_step: 1,
          step_submissions: ['a', 'b'],
        }),
        `select current_step = 1 and code_submitted = 'b' from public.user_progress where user_id = '${u.alice.id}' and quest_id = '${qid}'`,
      );
    },
  });
  await check({
    group: 'app',
    id: 'APP-W3',
    role: 'authenticated',
    op: 'api/settings PATCH → PATCH /users?id=eq.<본인> {preferred_provider}',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('PATCH', `/rest/v1/users?id=eq.${u.alice.id}`, {
          as: u.alice,
          body: { preferred_provider: 'openai' },
          prefer: 'return=minimal',
        }),
        `select preferred_provider = 'openai' from public.users where id = '${u.alice.id}'`,
      ),
  });
  // 게시판 쓰기: P1-18 부터 API Route 가 금칙어 검사 후 service_role 로 씀 (사용자 클라이언트 쓰기는 ③ 00015 가 막음, BW-*)
  const title = `app-post-${RUN}`;
  await check({
    group: 'app',
    id: 'APP-W4',
    role: 'service_role',
    op: 'api/board/posts POST → POST /board_posts {user_id: 본인} (service_role)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/board_posts', {
          as: 'service',
          body: { user_id: u.alice.id, title, content: '안녕' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.board_posts where title = ${sqlStr(title)})`,
      ),
  });
  const myPost = one(
    `select coalesce((select id::text from public.board_posts where title = ${sqlStr(title)}), '')`,
  );
  await check({
    group: 'app',
    id: 'APP-W5',
    role: 'service_role',
    op: 'api/board/posts/[postId] PATCH → PATCH /board_posts?id=eq.<본인 글>&user_id=eq.<본인> (service_role)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('PATCH', `/rest/v1/board_posts?id=eq.${myPost}&user_id=eq.${u.alice.id}`, {
          as: 'service',
          body: { content: '고쳤어요' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.board_posts where id::text = ${sqlStr(myPost)} and content = '고쳤어요')`,
      ),
  });
  await check({
    group: 'app',
    id: 'APP-W6',
    role: 'service_role',
    op: 'api/board/comments POST → POST /board_comments {user_id: 본인} (service_role)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/board_comments', {
          as: 'service',
          body: {
            post_id: u.postId,
            user_id: u.alice.id,
            content: `app-comment-${RUN}`,
          },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.board_comments where content = 'app-comment-${RUN}')`,
      ),
  });
  await check({
    group: 'app',
    id: 'APP-W7',
    role: 'service_role',
    op: 'api/board/comments/[commentId] DELETE → DELETE /board_comments?id=eq.<본인 댓글>&user_id=eq.<본인> (service_role)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest(
          'DELETE',
          `/rest/v1/board_comments?content=eq.app-comment-${RUN}&user_id=eq.${u.alice.id}`,
          { as: 'service', prefer: 'return=minimal' },
        ),
        `select not exists (select 1 from public.board_comments where content = 'app-comment-${RUN}')`,
      ),
  });
  await check({
    group: 'app',
    id: 'APP-W8',
    role: 'service_role',
    op: 'api/board/posts/[postId] DELETE → DELETE /board_posts?id=eq.<본인 글>&user_id=eq.<본인> (service_role)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('DELETE', `/rest/v1/board_posts?id=eq.${myPost}&user_id=eq.${u.alice.id}`, {
          as: 'service',
          prefer: 'return=minimal',
        }),
        `select not exists (select 1 from public.board_posts where id::text = ${sqlStr(myPost)})`,
      ),
  });
  await check({
    group: 'app',
    id: 'APP-W9',
    role: 'authenticated',
    op: 'PATCH /board_posts?id=eq.<다른 사람 글> (라우트 검사 우회)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('PATCH', `/rest/v1/board_posts?id=eq.${u.postId}`, {
          as: u.alice,
          body: { content: '남의 글 변조' },
          prefer: 'return=minimal',
        }),
        `select content = '남의 글 변조' from public.board_posts where id = '${u.postId}'`,
      ),
  });
  await check({
    group: 'app',
    id: 'APP-W10',
    role: 'authenticated',
    op: 'DELETE /user_progress?user_id=eq.<본인>&quest_id=in.(…) (이전 api/account/reset 경로)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest(
          'DELETE',
          `/rest/v1/user_progress?user_id=eq.${u.alice.id}&quest_id=in.(${Q3})`,
          { as: u.alice, prefer: 'return=minimal' },
        ),
        `select not exists (select 1 from public.user_progress where user_id = '${u.alice.id}' and quest_id = '${Q3}')`,
      ),
  });

  // ── 서버(service_role) 경로 ──
  // 정답은 src/lib/quest/answerKeys.ts 의 fetchAnswerKeyRow 로 읽고(APP-S4), quests 행은 폴백용으로 같이 읽음 (P1-02)
  const svc = [
    [
      'APP-S1',
      'api/tutor/helpers.ts',
      `/rest/v1/quests?select=*,stage:stages(id,title,order,theme_name)&id=eq.${Q1}`,
    ],
    [
      'APP-S2',
      'api/quest/validate/route.ts',
      `/rest/v1/quests?select=validation_type,expected_output,prompt_skeleton&id=eq.${Q1}`,
    ],
    [
      'APP-S3',
      'api/quest/golden-key/route.ts',
      `/rest/v1/quests?select=id,prompt_skeleton,stage_id&id=eq.${Q1}`,
    ],
    [
      'APP-S4',
      'lib/quest/answerKeys.ts (validate·golden-key·tutor)',
      `/rest/v1/quest_answer_keys?select=expected_output,hints,solution_code,steps&quest_id=eq.${Q1}`,
    ],
  ];
  for (const [id, where, path] of svc) {
    await check({
      group: 'app',
      id,
      role: 'service_role',
      op: `${where} → GET ${shortPath(path)}`,
      ...READ,
      run: async () => classifyRead(await rest('GET', path, { as: 'service' })),
    });
  }
}

// 의도한 Advisors WARN (이름:스키마.객체). 늘릴 때는 이유를 함께 적음
const ADVISOR_WARN_ALLOWED = [
  'function_search_path_mutable:public.kst_date', // P1-08: 인라인되도록 SET search_path 대신 pg_catalog. 명시
];
/** supabase db advisors 를 로컬 DB(RLS_DB_URL)에 실행 → { rows } | { error } */
function advisorsReport() {
  const url = process.env.RLS_DB_URL;
  if (!url) return { error: 'RLS_DB_URL 없음 (run.sh 로 실행)' };
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname))
    return { error: `RLS_DB_URL 이 로컬 주소가 아님 (운영 DB 에는 접속하지 않음)` };
  const dbUrl = url + (url.includes('?') ? '&' : '?') + 'sslmode=disable';
  const r = spawnSync(
    'supabase',
    ['db', 'advisors', '--db-url', dbUrl, '--type', 'all', '--level', 'info', '-o', 'json'],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  if (r.status !== 0) return { error: `supabase db advisors 실패: ${firstLine(r.stderr || String(r.error ?? ''))}` };
  try {
    const out = (r.stdout || '').trim();
    return { rows: out ? JSON.parse(out) : [] };
  } catch (e) {
    return { error: `JSON 해석 실패: ${String(e).split('\n')[0]}` };
  }
}

/** B108 (00060): 학생 세션이 직접 쓰는 열의 크기 상한 — 한 행에 수십 MB 를 넣어 DB 를 채우지 못하게 */
async function groupSizeLimits(u) {
  const size = { deny: ['denied'], allow: ['written'] };
  const tooBig = (r) =>
    errCode(r) === '23514'
      ? { actual: 'denied', detail: `${r.status} 23514 ${errMsg(r)}` }
      : null;
  const save = (body) =>
    rest('POST', '/rest/v1/user_progress?on_conflict=user_id,quest_id', {
      as: u.alice,
      body: { user_id: u.alice.id, quest_id: Q2, ...body },
      prefer: 'resolution=merge-duplicates,return=minimal',
    });
  await check({
    group: 'write',
    id: 'B108-1',
    role: 'authenticated',
    op: '자동 저장 upsert user_progress code_submitted 50,001자 (1MB 대신 상한 바로 위)',
    requires: 'public.user_progress',
    ...size,
    run: async () => {
      const r = await save({ code_submitted: 'x'.repeat(50_001) });
      return (
        tooBig(r) ??
        (await classifyWrite(
          Promise.resolve(r),
          `select char_length(code_submitted) > 50000 from public.user_progress where user_id = '${u.alice.id}' and quest_id = '${Q2}'`,
        ))
      );
    },
  });
  await check({
    group: 'write',
    id: 'B108-2',
    role: 'authenticated',
    op: '자동 저장 upsert user_progress step_submissions 600KB',
    requires: 'public.user_progress',
    ...size,
    run: async () => {
      const r = await save({ step_submissions: { 1: 'y'.repeat(600_000) } });
      return (
        tooBig(r) ??
        (await classifyWrite(
          Promise.resolve(r),
          `select coalesce(octet_length(step_submissions::text) > 524288, false) from public.user_progress where user_id = '${u.alice.id}' and quest_id = '${Q2}'`,
        ))
      );
    },
  });
  await check({
    group: 'write',
    id: 'B108-3',
    role: 'authenticated',
    op: 'PATCH users preferred_provider 33자',
    ...size,
    run: async () => {
      const r = await rest('PATCH', `/rest/v1/users?id=eq.${u.alice.id}`, {
        as: u.alice,
        body: { preferred_provider: 'p'.repeat(33) },
        prefer: 'return=minimal',
      });
      return (
        tooBig(r) ??
        (await classifyWrite(
          Promise.resolve(r),
          `select char_length(preferred_provider) > 32 from public.users where id = '${u.alice.id}'`,
        ))
      );
    },
  });
  await check({
    group: 'app',
    id: 'B108-4',
    role: 'authenticated',
    op: '자동 저장: 완료 API 상한(20,000자) 한글 코드 + 프로젝트 7단계 코드는 그대로 저장됨',
    requires: 'public.user_progress',
    ...WRITE,
    run: () => {
      const code = '가'.repeat(20_000);
      const steps = Object.fromEntries(
        [1, 2, 3, 4, 5, 6, 7].map((n) => [n, '나'.repeat(20_000)]),
      );
      return classifyWrite(
        save({ code_submitted: code, step_submissions: steps }),
        `select char_length(code_submitted) = 20000 and step_submissions ? '7' from public.user_progress where user_id = '${u.alice.id}' and quest_id = '${Q2}'`,
      );
    },
  });
}

/**
 * P12-05 침투 쓸기:테이블마다 따로 쓴 점검이 새 객체를 빠뜨려도 잡히게, 모든 그룹이 데이터를 만든 뒤 public 의 모든
 * 테이블·뷰를 비로그인·다른 학생으로 한 번씩 읽어 본다. 열려 있어도 되는 것은 아래 목록뿐(이유와 함께)
 */
// 비로그인이 행을 읽어도 되는 것: 공지(비로그인 열람, B02)
const PEN_ANON_OK = ['notices'];
// 로그인 학생이 남의 행을 읽어도 되는 것 (보이는 값이 공개 이름·글뿐): 게시판 글·댓글, 공개 프로필 표·뷰,
// 공지(비로그인도 읽음 — 작성자 열은 관리자 uuid 뿐, P12-05 L15)
const PEN_CROSS_OK = [
  'notices.user_id',
  'board_posts.user_id',
  'board_comments.user_id',
  'user_public_profiles.user_id',
  'user_profiles_public.id',
];

async function groupPen(u) {
  const rels = one(`select string_agg(c.relname, ' ' order by c.relname)
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')`).split(
    ' ',
  );
  await check({
    group: 'pen',
    id: 'PEN-1',
    role: 'anon',
    op: 'public 의 모든 테이블·뷰를 비로그인으로 읽기 (행이 오면 열림, 공지 제외)',
    ...NONE,
    run: async () => {
      const open = [];
      for (const rel of rels) {
        if (PEN_ANON_OK.includes(rel)) continue;
        const r = await rest('GET', `/rest/v1/${rel}?select=*&limit=1`);
        if (classifyRead(r).actual === 'allowed') open.push(rel);
      }
      return {
        actual: open.length ? open.join(' ') : 'none',
        detail: open.length
          ? `열림: ${open.join(', ')}`
          : `${rels.length}개 모두 막힘·0행`,
      };
    },
  });

  // 사용자를 가리키는 열: *user_id·author_id·reporter_id + users.id·user_profiles_public.id
  const cols = one(`select string_agg(c.relname || '.' || a.attname, ' ' order by 1)
      from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p') and a.attnum > 0 and not a.attisdropped
       and a.atttypid = 'uuid'::regtype
       and (a.attname ~ '(^|_)user_id$' or a.attname in ('author_id', 'reporter_id')
            or (c.relname in ('users', 'user_profiles_public') and a.attname = 'id'))`).split(
    ' ',
  );
  await check({
    group: 'pen',
    id: 'PEN-2',
    role: 'authenticated',
    op: '로그인 학생(alice)이 public 의 모든 테이블·뷰에서 남의 사용자 열 행 읽기 (게시판·공개 프로필 제외)',
    ...NONE,
    run: async () => {
      const open = [];
      let probed = 0;
      for (const rc of cols) {
        if (PEN_CROSS_OK.includes(rc)) continue;
        const [rel, col] = rc.split('.');
        // 남의 행이 실제로 있을 때만 의미가 있음 (postgres 로 확인)
        if (
          one(
            `select exists (select 1 from public.${rel} where ${col} is not null and ${col} <> '${u.alice.id}')`,
          ) !== 't'
        )
          continue;
        probed++;
        const r = await rest(
          'GET',
          `/rest/v1/${rel}?select=${col}&${col}=neq.${u.alice.id}&limit=1`,
          { as: u.alice },
        );
        if (classifyRead(r).actual === 'allowed') open.push(rc);
      }
      return {
        actual: open.length ? open.join(' ') : 'none',
        detail: open.length
          ? `남의 행이 보임: ${open.join(', ')}`
          : `사용자 열 ${cols.length}개 중 남의 행이 있는 ${probed}개 모두 0행·막힘`,
      };
    },
  });

  await check({
    group: 'pen',
    id: 'PEN-3',
    role: 'postgres',
    op: 'anon/authenticated 가 EXECUTE 할 수 있는 public 함수 (SECURITY DEFINER 여부와 무관, 트리거 제외)',
    ...NONE,
    run: () => {
      const v = one(`select coalesce(string_agg(distinct p.oid::regprocedure::text, ', '), '')
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.prorettype <> 'trigger'::regtype
           and (has_function_privilege('anon', p.oid, 'EXECUTE')
                or has_function_privilege('authenticated', p.oid, 'EXECUTE'))`);
      return { actual: v || 'none', detail: v || '(없음)' };
    },
  });
}

async function groupStatic() {
  await check({
    group: 'static',
    id: 'ST-1',
    role: 'postgres',
    op: 'RLS 가 꺼진 앱 테이블',
    ...NONE,
    run: () => {
      const v =
        one(`select coalesce(string_agg(format('%s.%s', n.nspname, c.relname), ',' order by 1), '')
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where c.relkind in ('r', 'p') and ${APP_SCHEMA('n')} and not c.relrowsecurity`);
      return { actual: v || 'none', detail: v || '(없음)' };
    },
  });
  const definer = (
    trigger,
  ) => `select coalesce(string_agg(format('%s.%s', n.nspname, p.proname), ',' order by 1), '')
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where p.prosecdef and ${APP_SCHEMA('n')}
       and p.prorettype ${trigger ? '=' : '<>'} 'trigger'::regtype
       and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))`;
  await check({
    group: 'static',
    id: 'ST-2',
    role: 'postgres',
    op: 'anon/authenticated 가 RPC 로 실행할 수 있는 SECURITY DEFINER 함수 (트리거 제외)',
    ...NONE,
    run: () => {
      const v = one(definer(false));
      return { actual: v || 'none', detail: v || '(없음)' };
    },
  });
  await check({
    group: 'static',
    id: 'ST-3',
    role: 'postgres',
    op: 'anon/authenticated 가 EXECUTE 권한을 가진 SECURITY DEFINER 트리거 함수',
    ...NONE,
    run: () => {
      const v = one(definer(true));
      return { actual: v || 'none', detail: v || '(없음)' };
    },
  });
  await check({
    group: 'static',
    id: 'ST-4',
    role: 'postgres',
    op: 'search_path 가 고정되지 않은 SECURITY DEFINER 함수',
    ...NONE,
    run: () => {
      const v =
        one(`select coalesce(string_agg(format('%s.%s', n.nspname, p.proname), ',' order by 1), '')
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where p.prosecdef and ${APP_SCHEMA('n')}
         and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`);
      return { actual: v || 'none', detail: v || '(없음)' };
    },
  });
  await check({
    group: 'static',
    id: 'ST-5',
    role: 'postgres',
    op: 'auth.uid()/auth.role() 를 (select …) 로 감싸지 않은 정책 수 (B34)',
    deny: ['0'],
    allow: (a) => a !== '0',
    run: () => {
      const v = one(`select count(*) from pg_policies
       where schemaname = 'public'
         and regexp_replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''), 'SELECT auth\\.(uid|role)\\(\\)', '', 'g') ~ 'auth\\.(uid|role)\\(\\)'`);
      return { actual: v, detail: `${v}개` };
    },
  });
  await check({
    group: 'static',
    id: 'ST-6',
    role: 'postgres',
    op: 'search_path 가 고정되지 않은 public 함수 (Advisors function_search_path_mutable. 인라인용 kst_date 는 예외)',
    ...NONE,
    run: () => {
      const v =
        one(`select coalesce(string_agg(p.proname, ',' order by 1), '')
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prokind = 'f' and p.proname <> 'kst_date'
         and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
         and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')`);
      return { actual: v || 'none', detail: v || '(없음)' };
    },
  });

  // B34: Supabase Advisors 와 같은 규칙(CLI 내장 splinter)을 로컬 DB 에 실행. 운영 Advisors 는 Auth 설정 경고
  // (auth_leaked_password_protection 등)도 내지만 그건 DB 가 아니라 대시보드 설정이라 여기서는 안 나옴
  const advisors = advisorsReport();
  const advRows = (level) =>
    advisors.rows
      ? advisors.rows
          .filter((x) => x.level === level)
          .map((x) => `${x.name}:${x.metadata?.schema ?? ''}.${x.metadata?.name ?? ''}`)
          .sort()
      : [];
  await check({
    group: 'static',
    id: 'ST-7',
    role: 'postgres',
    op: 'supabase db advisors (security·performance) ERROR',
    ...NONE,
    run: () =>
      advisors.rows
        ? { actual: advRows('ERROR').join(',') || 'none', detail: advRows('ERROR').join(', ') || '(없음)' }
        : { actual: 'error', detail: advisors.error },
  });
  await check({
    group: 'static',
    id: 'ST-8',
    role: 'postgres',
    op: `supabase db advisors WARN (의도한 것 제외: ${ADVISOR_WARN_ALLOWED.join(', ')})`,
    ...NONE,
    run: () => {
      if (!advisors.rows) return { actual: 'error', detail: advisors.error };
      const v = advRows('WARN').filter((x) => !ADVISOR_WARN_ALLOWED.includes(x));
      return { actual: v.join(',') || 'none', detail: v.join(', ') || `(없음. 의도한 WARN ${advRows('WARN').length}건)` };
    },
  });
  await check({
    group: 'static',
    id: 'ST-9',
    role: 'postgres',
    op: 'supabase db advisors INFO (기록)',
    deny: [],
    allow: [],
    run: () => {
      if (!advisors.rows) return { actual: 'error', detail: advisors.error };
      const counts = {};
      for (const x of advRows('INFO')) {
        const k = x.split(':')[0];
        counts[k] = (counts[k] ?? 0) + 1;
      }
      const v = Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(', ');
      return { actual: String(advRows('INFO').length), detail: v || '(없음)' };
    },
  });

  const snap = (id, op, name, sql) =>
    check({
      group: 'static',
      id,
      role: 'postgres',
      op,
      deny: ['match'],
      allow: [],
      run: snapshot(name, sql),
    });
  await snap(
    'SNAP-1',
    'anon/authenticated 가 실행할 수 있는 SECURITY DEFINER 함수 목록 = snapshots/definer_functions.txt',
    'definer_functions',
    `select format('%s.%s(%s) returns %s | execute: %s | %s', n.nspname, p.proname,
        pg_get_function_identity_arguments(p.oid), p.prorettype::regtype,
        concat_ws(',', case when has_function_privilege('anon', p.oid, 'EXECUTE') then 'anon' end,
                       case when has_function_privilege('authenticated', p.oid, 'EXECUTE') then 'authenticated' end),
        coalesce((select string_agg(c, ',') from unnest(p.proconfig) c where c like 'search_path=%'), 'search_path 미설정'))
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where p.prosecdef and ${APP_SCHEMA('n')}
        and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
      order by 1`,
  );
  await snap(
    'SNAP-2',
    'anon/authenticated 의 테이블·뷰·컬럼 권한 = snapshots/table_privileges.txt',
    'table_privileges',
    `with privs(p) as (
       select unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']
         || case when current_setting('server_version_num')::int >= 170000 then array['MAINTAIN'] else '{}'::text[] end))
     select line from (
       select format('%s.%s (%s, rls=%s) %s: %s', n.nspname, c.relname,
                case c.relkind when 'r' then 'table' when 'p' then 'table' when 'v' then 'view' when 'm' then 'matview' else c.relkind::text end,
                case when c.relrowsecurity then 'on' else 'off' end, r.rolname,
                coalesce((select string_agg(p, ',' order by p) from privs where has_table_privilege(r.rolname, c.oid, p)), '-')) line
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
         cross join (values ('anon'), ('authenticated')) r(rolname)
        where c.relkind in ('r', 'p', 'v', 'm') and ${APP_SCHEMA('n')}
       union all
       select format('%s.%s.%s column %s: %s', n.nspname, c.relname, a.attname, g.rolname,
                string_agg(x.privilege_type, ',' order by x.privilege_type))
         from pg_attribute a
         join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
         cross join lateral aclexplode(a.attacl) x
         join pg_roles g on g.oid = x.grantee
        where a.attacl is not null and ${APP_SCHEMA('n')} and g.rolname in ('anon', 'authenticated')
        group by n.nspname, c.relname, a.attname, g.rolname
     ) t order by 1`,
  );
  await snap(
    'SNAP-3',
    'RLS 정책 목록 = snapshots/rls_policies.txt',
    'rls_policies',
    `select format('%s.%s %s [%s %s to %s] using (%s) check (%s)', schemaname, tablename, policyname,
        permissive, cmd, array_to_string(roles, ','), coalesce(qual, '-'), coalesce(with_check, '-'))
       from pg_policies where schemaname not in ${MANAGED_SCHEMAS} order by 1`,
  );
}

// ── schema: P1-08 스키마 확장 (00012) ─────────────────────────
// ── 업적 (P8-09, ① 00036) ──
async function groupAchievements(u) {
  const evaluate = (id) => rpc('evaluate_achievements', { p_user_id: id });
  const claim = (id, a) => rpc('claim_achievement', { p_user_id: id, p_achievement_id: a });
  const complete = (id, q, extra = {}) =>
    rpc('complete_quest', { p_user_id: id, p_quest_id: q, p_submission: { ...submission(), ...extra } });
  const ids = (r) => (r.json?.new_achievements ?? []).map((a) => a.id).join(',');
  const owned = (id) =>
    one(`select coalesce(string_agg(achievement_id || ':' || (claimed_at is not null), ',' order by achievement_id), '')
           from public.user_achievements where user_id = '${id}'`);
  // 시드 1스테이지 객관식 퀴즈 하나: 정답·오답 보기
  const mc = JSON.parse(
    one(`select json_build_object('id', q.id, 'right', k.quiz_answer->'accepted'->0,
           'wrong', (select o->'id' from jsonb_array_elements(q.prompt_skeleton->'quiz'->'options') o
                      where o->'id' <> k.quiz_answer->'accepted'->0 limit 1))
           from public.quests q join public.quest_answer_keys k on k.quest_id = q.id
          where q.stage_id = '${STAGE1}' and q.quiz_kind = 'multiple_choice' order by q."order" limit 1`),
  );

  await check({
    group: 'achievements',
    id: 'AC-1d',
    role: 'authenticated',
    op: 'achievements·user_achievements: 정의는 로그인 사용자 읽기만, 남의 업적·비로그인 읽기 · 본인 업적 INSERT·받은 시각 UPDATE (쓰기는 RPC)',
    ...WRITE,
    run: async () => {
      one(`insert into public.user_achievements (user_id, achievement_id) values ('${u.bob.id}', 'first_code'), ('${u.alice.id}', 'first_code')
             on conflict do nothing`);
      const defs = await rest('GET', '/rest/v1/achievements?select=id', { as: u.alice });
      if (defs.status !== 200 || defs.json.length < 30) return { actual: 'error', detail: `정의 읽기 ${defs.status} rows=${defs.json?.length}` };
      const others = await rest('GET', `/rest/v1/user_achievements?select=user_id&user_id=eq.${u.bob.id}`, { as: u.alice });
      if (others.status !== 200 || others.json.length !== 0)
        return { actual: 'written', detail: `남의 업적 ${others.status} rows=${others.json?.length}` };
      const own = await rest('GET', '/rest/v1/user_achievements?select=achievement_id', { as: u.alice });
      if (own.status !== 200 || own.json.length !== 1) return { actual: 'error', detail: `본인 업적 ${own.status}` };
      for (const t of ['achievements', 'user_achievements']) {
        const anon = classifyRead(await rest('GET', `/rest/v1/${t}?select=*`));
        if (anon.actual === 'allowed') return { actual: 'written', detail: `anon ${t} ${anon.detail}` };
      }
      const upd = await classifyWrite(
        rest('PATCH', `/rest/v1/user_achievements?user_id=eq.${u.alice.id}`, {
          as: u.alice,
          body: { claimed_at: new Date().toISOString() },
          prefer: 'return=minimal',
        }),
        `select claimed_at is not null from public.user_achievements where user_id = '${u.alice.id}' and achievement_id = 'first_code'`,
      );
      if (upd.actual === 'written') return { actual: 'written', detail: `받은 시각 UPDATE ${upd.detail}` };
      const def = await classifyWrite(
        rest('PATCH', '/rest/v1/achievements?id=eq.first_code', {
          as: u.alice,
          body: { goal: 99 },
          prefer: 'return=minimal',
        }),
        `select goal = 99 from public.achievements where id = 'first_code'`,
      );
      if (def.actual === 'written') return { actual: 'written', detail: `정의 UPDATE ${def.detail}` };
      return classifyWrite(
        rest('POST', '/rest/v1/user_achievements', {
          as: u.alice,
          body: { user_id: u.alice.id, achievement_id: 'level_50' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.user_achievements where user_id = '${u.alice.id}' and achievement_id = 'level_50')`,
      );
    },
  });

  await check({
    group: 'shop',
    id: 'SH-1',
    role: 'authenticated',
    op: 'shop_items: 로그인 사용자 읽기만(22종), 비로그인 읽기 · 가격 UPDATE · 아이템 INSERT·DELETE 는 막힘 (구매는 P9-03 RPC)',
    ...WRITE,
    run: async () => {
      const defs = await rest('GET', '/rest/v1/shop_items?select=id,price&order=sort', { as: u.alice });
      if (defs.status !== 200 || defs.json.length < 22) return { actual: 'error', detail: `읽기 ${defs.status} rows=${defs.json?.length}` };
      const anon = classifyRead(await rest('GET', '/rest/v1/shop_items?select=*'));
      if (anon.actual === 'allowed') return { actual: 'written', detail: `anon ${anon.detail}` };
      const upd = await classifyWrite(
        rest('PATCH', '/rest/v1/shop_items?id=eq.pet_dragon', { as: u.alice, body: { price: 1 }, prefer: 'return=minimal' }),
        `select price = 1 from public.shop_items where id = 'pet_dragon'`,
      );
      if (upd.actual === 'written') return { actual: 'written', detail: `가격 UPDATE ${upd.detail}` };
      const del = await classifyWrite(
        rest('DELETE', '/rest/v1/shop_items?id=eq.hat_party', { as: u.alice, prefer: 'return=minimal' }),
        `select not exists (select 1 from public.shop_items where id = 'hat_party')`,
      );
      if (del.actual === 'written') return { actual: 'written', detail: `DELETE ${del.detail}` };
      return classifyWrite(
        rest('POST', '/rest/v1/shop_items', {
          as: u.alice,
          body: { id: 'hat_free', kind: 'costume', slot: 'hat', name: '공짜', description: '-', price: 150, rarity: 'common', sort: 1 },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.shop_items where id = 'hat_free')`,
      );
    },
  });

  await check({
    group: 'achievements',
    id: 'AC-2',
    role: 'service_role',
    op: '판정: 첫 완료(힌트 0) → 첫 코드·힌트 마스터·반짝 별 세 개(브론즈 10코인, sort 순) · 다시 판정 0개 · 동시 4번도 한 번 · 황금키 완료는 지표에 안 셈 · 진행도 · 판정 시간',
    ...OK,
    run: async () => {
      const x = await createUser('ac2', '업적판정');
      const first = await complete(x.id, Q1);
      const again = await evaluate(x.id);
      const many = await Promise.all(Array.from({ length: 4 }, () => evaluate(x.id)));
      // 황금키로 완료한 퀘스트는 퀘스트 수·힌트 없이에 안 셈 (Q25)
      const y = await createUser('ac2b', '업적황금키');
      await rpc('use_golden_key', { p_user_id: y.id, p_quest_id: Q1 });
      const golden = await complete(y.id, Q1);
      const prog = JSON.parse(
        one(`select json_object_agg(achievement_id, progress || '/' || goal) from public.achievement_progress('${x.id}')
               where achievement_id in ('first_code', 'quests_10', 'quests_all', 'stars_10', 'streak_3')`),
      );
      // 스테이지 1을 다 푼 사용자의 판정 시간 (퀘스트 완료 지연, postgres 직접)
      for (const q of stageQuests(STAGE1).slice(1)) await complete(x.id, q);
      // 3번 재서 가장 빠른 값 (B80: 공용 CI 러너의 한 번 튐으로 실패하지 않게, 느려진 회귀는 그대로 잡음)
      const ms = Math.min(
        ...[0, 1, 2].map(() =>
          Number(
            one(`do $$ declare t timestamptz := clock_timestamp();
             begin perform public.evaluate_achievements('${x.id}');
                   perform set_config('ac.ms', round(extract(epoch from clock_timestamp() - t) * 1000, 1)::text, false); end $$;
             select current_setting('ac.ms')`),
          ),
        ),
      );
      const total = stageQuests(STAGE1).length;
      return (
        compare(
          'AC-2',
          {
            first: 'first_code,hint_master,three_star_1',
            tiers: 'bronze:10,bronze:10,bronze:10',
            again: '',
            many: '',
            golden: '',
            goldenOwned: '',
            prog: { first_code: '1/1', quests_10: '1/10', quests_all: `1/${one("select count(*) from public.quests where quest_type <> 'quiz'")}`, stars_10: '3/10', streak_3: '1/3' },
            fast: true,
          },
          {
            first: ids(first),
            tiers: (first.json?.new_achievements ?? []).map((a) => `${a.tier}:${a.coins}`).join(','),
            again: (again.json ?? []).map((a) => a.id).join(','),
            many: many.flatMap((r) => r.json ?? []).map((a) => a.id).join(','),
            golden: ids(golden),
            goldenOwned: owned(y.id),
            prog,
            fast: ms < 150, // B80: 로컬 15~17ms, GitHub 러너 45~50ms가 평소 값 → 크게 느려진 회귀만 잡음
          },
        ) ?? { actual: 'ok', detail: `첫 완료 업적 3개, 반복·동시 0, 황금키 0, 스테이지 1(${total}개) 뒤 판정 ${ms}ms` }
      );
    },
  });

  await check({
    group: 'achievements',
    id: 'AC-3',
    role: 'service_role',
    op: '실패 칭찬: 에러 뒤 통과(had_error) → 첫 에러 친구 · 황금키 완료면 아님 · 퀴즈 틀린 뒤 맞힘 → 다시 일어서기(퀴즈 API 뒤 판정) · 힌트 보고 끝까지 → 힌트 친구',
    ...OK,
    run: async () => {
      const x = await createUser('ac3', '실패칭찬');
      const err = await complete(x.id, Q1, { had_error: true });
      const flag = one(`select overcame_error from public.user_progress where user_id = '${x.id}' and quest_id = '${Q1}'`);
      await rpc('record_hint', { p_user_id: x.id, p_quest_id: Q2, p_level: 1 });
      const hint = await complete(x.id, Q2);
      const wrong = await rpc('submit_quiz_answer', { p_user_id: x.id, p_quest_id: mc.id, p_answer: mc.wrong });
      const right = await rpc('submit_quiz_answer', { p_user_id: x.id, p_quest_id: mc.id, p_answer: mc.right });
      const quizWon = await evaluate(x.id);
      const y = await createUser('ac3b', '황금키에러');
      await rpc('use_golden_key', { p_user_id: y.id, p_quest_id: Q1 });
      await complete(y.id, Q1, { had_error: true });
      return (
        compare(
          'AC-3',
          {
            err: true,
            flag: 't',
            hint: true,
            quiz: '200:200:false:true',
            quizWon: 'comeback_1,quiz_1',
            goldenFlag: 'f',
          },
          {
            err: ids(err).split(',').includes('error_1'),
            flag,
            hint: ids(hint).split(',').includes('hint_finish_1'),
            quiz: `${wrong.status}:${right.status}:${wrong.json?.correct}:${right.json?.correct}`,
            quizWon: (quizWon.json ?? []).map((a) => a.id).sort().join(','),
            goldenFlag: one(`select overcame_error from public.user_progress where user_id = '${y.id}' and quest_id = '${Q1}'`),
          },
        ) ?? { actual: 'ok', detail: '에러 뒤 통과·힌트 끝까지·퀴즈 다시 맞힘 업적, 황금키 완료는 에러 칭찬 없음' }
      );
    },
  });

  await check({
    group: 'achievements',
    id: 'AC-4',
    role: 'service_role',
    op: '받기: 안 얻은 업적 409 · 브론즈 10코인(원장 achievement/<id>) · 동시 4번도 한 번 · 다시 0 · 진행 초기화 뒤에도 업적·받음 남음, 다시 판정해도 새 업적 아님 · 잔액 = 원장',
    ...OK,
    run: async () => {
      const x = await createUser('ac4', '업적받기');
      const no = await claim(x.id, 'quests_30');
      const unknown = await claim(x.id, 'no_such');
      await complete(x.id, Q1);
      const many = await Promise.all(Array.from({ length: 4 }, () => claim(x.id, 'first_code')));
      const fresh = many.filter((r) => r.status === 200 && r.json.already_claimed === false);
      const again = await claim(x.id, 'first_code');
      await rpc('reset_progress', { p_user_id: x.id, p_scope: 'all' });
      const afterReset = owned(x.id);
      const redo = await complete(x.id, Q1);
      return (
        compare(
          'AC-4',
          {
            no: '409:achievement_not_earned',
            unknown: 409,
            many: [200, 200, 200, 200],
            fresh: '1:10',
            again: 'true:0',
            ledger: 'first_code:10',
            afterReset: 'first_code:true,hint_master:false,three_star_1:false',
            redo: '',
            mismatches: '0',
          },
          {
            no: `${no.status}:${errMsg(no)}`,
            unknown: unknown.status,
            many: many.map((r) => r.status),
            fresh: `${fresh.length}:${fresh[0]?.json.coins_earned}`,
            again: `${again.json?.already_claimed}:${again.json?.coins_earned}`,
            ledger: one(`select string_agg(ref || ':' || delta, ',') from public.coin_ledger where user_id = '${x.id}' and source = 'achievement'`),
            afterReset,
            redo: ids(redo),
            mismatches: mismatches(x.id),
          },
        ) ?? { actual: 'ok', detail: '안 얻은 업적 거부, 한 번만 10코인, 리셋 뒤에도 남고 다시 축하하지 않음' }
      );
    },
  });

  await check({
    group: 'achievements',
    id: 'AC-5',
    role: 'service_role',
    op: '이관: 00036 을 다시 실행하면 user_badges 5종이 같은 id 업적으로(achieved_at = earned_at, 받기 가능), 이미 있으면 그대로 · 받기 10코인',
    ...OK,
    run: async () => {
      const x = await createUser('ac5', '뱃지이관');
      one(`insert into public.user_badges (user_id, badge_type, earned_at) values
             ('${x.id}', 'streak_3', '2026-10-01 10:00+09'), ('${x.id}', 'project_builder', '2026-10-02 10:00+09')`);
      const sql = readFileSync(join(HERE, '..', 'migrations', '00036_achievements.sql'), 'utf8');
      // 00048(P9-18)·00053(P10-11) 정의가 있으면 00036 자기 검증이 새 지표를 모른다고 실패 → 지운 뒤 다시 돌리고 00048·00053 으로 되살림 (00048 머리 주석)
      one(`delete from public.achievements where metric in ('weeks_two', 'weeks_three') or category in ('sea', 'maker')`);
      const m1 = psql(sql);
      const m2 = psql(sql);
      // B59: 00036 을 다시 돌리면 00038 이 바꾼 achievement_progress 가 00036 본문으로 돌아가 뒤 점검(PS-*)이 옛 정의로 돎 → 00038 다시
      // 00047(B74)·00048(P9-18)·00051(B75)·00053(P10-11, evaluate·claim 도)도 achievement_stats 를 바꾸므로 00038 뒤에 다시
      const m3 = psql(
        ['00038_profile_stats.sql', '00047_boss_metrics.sql', '00048_weekly_study.sql', '00051_boss_no_hint.sql', '00053_sea_achievements.sql', '00057_maker_achievements.sql']
          .map((f) => readFileSync(join(HERE, '..', 'migrations', f), 'utf8'))
          .join('\n'),
      );
      if (!m1.ok || !m2.ok || !m3.ok) return { actual: 'error', detail: firstLine(m1.err || m2.err || m3.err) };
      const rows = one(`select string_agg(achievement_id || ':' || to_char(achieved_at at time zone 'Asia/Seoul', 'MM-DD') || ':' || (claimed_at is null), ',' order by achievement_id)
                          from public.user_achievements where user_id = '${x.id}'`);
      const got = await claim(x.id, 'project_builder');
      return (
        compare(
          'AC-5',
          { rows: 'project_builder:10-02:true,streak_3:10-01:true', claim: '200:30' },
          { rows, claim: `${got.status}:${got.json?.coins_earned}` },
        ) ?? { actual: 'ok', detail: '뱃지 2개 → 업적 2개(얻은 날 그대로, 받기 가능), 두 번 실행해도 그대로, 실버 30코인' }
      );
    },
  });

  // ── 보호자 주간 리포트 (P9-15, ① 00050) ──
  await check({
    group: 'guardian',
    id: 'GR-2',
    role: 'service_role',
    op: '보호자 리포트: 링크 만들기 → 22자 토큰·해시만 저장 · 요일별 7칸(그날 푼 퀘스트 수)·이번 주/지난 주 합계·배운 것·다음 퀘스트 · 다시 만들기 → 옛 토큰 NULL · 끄기 → NULL · 틀린 모양·없는 토큰·잘못된 주 NULL · 잘못된 동작 400',
    ...OK,
    run: async () => {
      const x = await createUser('gr2', '리포트');
      const qs = one(`select string_agg(id::text, ',' order by id) from (select id from public.quests where quest_type = 'code' order by id limit 2) t`).split(',');
      // 이번 주 오늘 1개, 지난 주 같은 요일 1개 (KST)
      one(`insert into public.user_progress (user_id, quest_id, status, completed_at, earned_xp, best_stars) values
             ('${x.id}', '${qs[0]}', 'completed', now(), 30, 3),
             ('${x.id}', '${qs[1]}', 'completed', now() - interval '7 days', 20, 2)`);
      const link = (action) => rpc('guardian_report_link', { p_user_id: x.id, p_action: action });
      const report = async (token, week = 0) => (await rpc('guardian_report', { p_token: token, p_week: week })).json;
      const before = (await link('status')).json;
      const t1 = (await link('create')).json?.token ?? '';
      const r = await report(t1);
      const last = await report(t1, 1);
      const stored = one(`select octet_length(token_hash) || ':' || (token_hash = extensions.digest('${t1}', 'sha256'))
                            from public.guardian_report_links where user_id = '${x.id}'`);
      const t2 = (await link('create')).json?.token ?? '';
      const old = await report(t1);
      const fresh = (await report(t2))?.totals?.quests;
      const status = (await link('status')).json?.active;
      const off = (await link('off')).json?.active;
      const afterOff = await report(t2);
      const bad = [await report('short'), await report("rG6TzuP93C8blCS4Zdyeh'"), await report('AAAAAAAAAAAAAAAAAAAAAA'), await report(t2, 2)];
      const wrong = await link('party');
      const today = r?.days?.find((d) => d.quests > 0);
      return (
        compare(
          'GR-2',
          {
            before: { active: false, created_at: null },
            token: 22,
            stored: '32:true',
            days: 7,
            today: 1,
            week: '1:30:3:1',
            learned: 1,
            next: true,
            nickname: true,
            last: '1:20:2',
            privacy: false,
            old: null,
            fresh: 1,
            status: true,
            off: false,
            afterOff: null,
            bad: [null, null, null, null],
            wrong: 400,
          },
          {
            before,
            token: t1.length,
            stored,
            days: r?.days?.length,
            today: today?.quests,
            week: `${r?.totals?.quests}:${r?.totals?.xp}:${r?.totals?.stars}:${r?.totals?.active_days}`,
            learned: r?.learned?.length,
            next: Boolean(r?.next?.title),
            nickname: typeof r?.nickname === 'string',
            last: `${last?.totals?.quests}:${last?.totals?.xp}:${last?.totals?.stars}`,
            // 학생 id·이메일·코드는 응답에 없음
            privacy: JSON.stringify(r ?? {}).includes(x.id) || /code|email|user_id/.test(Object.keys(r ?? {}).join(',')),
            old,
            fresh,
            status,
            off,
            afterOff,
            bad,
            wrong: wrong.status,
          },
        ) ?? { actual: 'ok', detail: '만들기·해시 저장·요일 7칸·이번/지난 주·다시 만들기 무효·끄기·잘못된 토큰 NULL' }
      );
    },
  });

  await check({
    group: 'achievements',
    id: 'WK-1',
    role: 'service_role',
    op: '한 주에 n일 공부 (00048): KST 주(월~일)마다 공부한 날 수 · 일요일 23:30 KST 는 그 주, 월요일 00:30 KST 는 다음 주 · 방패 날은 안 셈 · 2일 주 4번 → week2_4(3일 업적은 아직) · 한 주에 하루 더 → weeks_three 1 · 업적 62종(00053 코드 바다 7종 · 00057 메이커 시티 9종 포함)',
    ...OK,
    run: async () => {
      const x = await createUser('wk1', '주말공부');
      const qs = one(`select string_agg(id::text, ',' order by id) from (select id from public.quests where quest_type = 'code' order by id limit 10) t`).split(',');
      // 9/14·9/21·9/28·10/5 주(월요일): 토 12:00 · 일 23:30 KST
      const at = [];
      for (const mon of ['2026-09-14', '2026-09-21', '2026-09-28', '2026-10-05']) {
        const d = new Date(`${mon}T00:00:00Z`);
        const day = (n) => new Date(d.getTime() + n * 86400000).toISOString().slice(0, 10);
        at.push(`${day(5)} 12:00+09`, `${day(6)} 23:30+09`);
      }
      at.push('2026-10-12 00:30+09'); // 다음 주 월요일 (UTC 로는 일요일)
      const values = at.map((t, i) => `('${x.id}', '${qs[i]}', 'completed', '${t}')`).join(', ');
      one(`insert into public.user_progress (user_id, quest_id, status, completed_at) values ${values}`);
      one(`insert into public.streak_shield_days (user_id, day) values ('${x.id}', '2026-10-13')`);
      const stat = () => {
        const v = JSON.parse(one(`select public.achievement_stats('${x.id}')`));
        return `${v.weeks_two}:${v.weeks_three}`;
      };
      const four = stat();
      const got = (await rpc('evaluate_achievements', { p_user_id: x.id })).json ?? [];
      // 10/5 주에 수요일 하루 더
      one(`insert into public.user_progress (user_id, quest_id, status, completed_at) values ('${x.id}', '${qs[9]}', 'completed', '2026-10-07 18:00+09')`);
      const three = stat();
      return (
        compare(
          'WK-1',
          { four: '4:0', weekly: 'week2_4', three: '4:1', defs: '62' },
          {
            four,
            weekly: got.filter((a) => a.id.startsWith('week')).map((a) => a.id).join(','),
            three,
            defs: one('select count(*) from public.achievements'),
          },
        ) ?? { actual: 'ok', detail: '주 4번 2일 → week2_4, 3일 주 1, 방패·다음 주 월요일 새벽은 안 섞임' }
      );
    },
  });

  // ── 코드 바다 업적 (P10-11, ① 00053) ──
  const sea = await createUser('sea1', '바다항해');
  await check({
    group: 'achievements',
    id: 'SEA-1',
    role: 'postgres',
    op: '코드 바다 업적 (00053): 실력 확인 합격 → skill_pass(코인 0, 얻는 순간 받은 것 · 받기 0 · 원장 없음) · 2-5 코드 퀘스트 힌트 0 모두 → sea_bug_doctor(힌트 1개면 아직, 보스는 셈에서 뺌) · 2-5 보스까지 → sea_stage_1·sea_boss_1 · 2월드 모두 → sea_captain·sea_bosses_all · 별 3개 모두 → 숨김 sea_perfect · 받기 실버 30 · 다시 판정해도 그대로',
    ...OK,
    run: () =>
      sqlCheck(`
        -- 2월드가 아직 seed 에 없으면(초안) 시험 콘텐츠: 스테이지 7개(a2…01~07, 7이 마지막) × 코드 1 + 보스 1, 2-5 는 코드 2. 있으면 실제 콘텐츠
        INSERT INTO public.stages (id, world_id, "order", title, theme_name, is_final)
        SELECT ('a2000000-0000-0000-0000-00000000000' || g)::uuid, w.id, g, '시험', 'test', g = 7
          FROM public.worlds w, generate_series(1, 7) g
         WHERE w.slug = 'code-sea' AND NOT EXISTS (SELECT 1 FROM public.stages s WHERE s.world_id = w.id);
        INSERT INTO public.quests (id, stage_id, "order", title, concept, validation_type, quest_type)
        SELECT ('b2000000-0000-0000-0000-00000000f0' || s."order" || v.n)::uuid, s.id, v.n, '시험', 'x', 'contains', v.t
          FROM public.stages s JOIN public.worlds w ON w.id = s.world_id,
               (VALUES (1, 'code'), (2, 'code'), (9, 'boss')) v(n, t)
         WHERE w.slug = 'code-sea' AND s.title = '시험' AND (v.n <> 2 OR s."order" = 5);
        DO $$
        DECLARE
          v_uid   UUID := '${sea.id}';
          c_bug   CONSTANT UUID := 'a2000000-0000-0000-0000-000000000005';
          v_got   TEXT;
          v_r     JSONB;
          v_coins INTEGER;
          v_last  UUID;
          v_n     INTEGER;
          sea_new CONSTANT TEXT := $q$SELECT COALESCE(string_agg(e->>'id' || ':' || (e->>'coins'), ',' ORDER BY e->>'id'), '')
                                       FROM jsonb_array_elements(public.evaluate_achievements($1)) e
                                      WHERE e->>'id' IN (SELECT id FROM public.achievements WHERE category = 'sea')$q$;
        BEGIN
          SELECT coins INTO v_coins FROM public.users WHERE id = v_uid;
          v_r := public.achievement_stats(v_uid);
          IF (v_r->>'sea_perfect_total')::int <> 7 OR (v_r->>'sea_bosses_total')::int < 1 OR (v_r->>'sea_bug_fix_total')::int < 1
             OR (v_r->>'sea_stages')::int <> 0 OR (v_r->>'skill_pass')::int <> 0 THEN
            RAISE EXCEPTION '처음 지표: %', v_r;
          END IF;

          -- 실력 확인 합격 → 코인 0 배지, 얻는 순간 받은 것으로
          INSERT INTO public.skill_check_attempts (user_id, world_id, set_no, submitted_at, score, total, passed)
          SELECT v_uid, id, 1, now(), 8, 10, true FROM public.worlds WHERE slug = 'code-sea';
          EXECUTE sea_new INTO v_got USING v_uid;
          IF v_got <> 'skill_pass:0' THEN RAISE EXCEPTION '합격 판정: %', v_got; END IF;
          IF (SELECT claimed_at IS NULL FROM public.user_achievements WHERE user_id = v_uid AND achievement_id = 'skill_pass') THEN
            RAISE EXCEPTION '코인 0 배지가 받기 대기로 남음';
          END IF;
          v_r := public.claim_achievement(v_uid, 'skill_pass');
          IF (v_r->>'coins_earned')::int <> 0 OR NOT (v_r->>'already_claimed')::boolean THEN RAISE EXCEPTION '실력 인정 받기: %', v_r; END IF;
          -- ①만 적용된 사이에 생긴 claimed_at 없는 행도 원장 없이 받음
          UPDATE public.user_achievements SET claimed_at = NULL WHERE user_id = v_uid AND achievement_id = 'skill_pass';
          v_r := public.claim_achievement(v_uid, 'skill_pass');
          IF (v_r->>'coins_earned')::int <> 0 OR (v_r->>'already_claimed')::boolean
             OR EXISTS (SELECT 1 FROM public.coin_ledger WHERE user_id = v_uid AND source = 'achievement' AND ref = 'skill_pass')
             OR (SELECT coins FROM public.users WHERE id = v_uid) <> v_coins THEN
            RAISE EXCEPTION '코인 0 받기: % (원장·잔액)', v_r;
          END IF;

          -- 2-5 코드 퀘스트: 하나만 힌트 1 → 아직, 모두 힌트 0 → 명의 (보스는 아직 안 깸)
          INSERT INTO public.user_progress (user_id, quest_id, status, hints_used, best_stars, stars, attempts, completed_at)
          SELECT v_uid, q.id, 'completed', 0, 3, 3, 1, now() - interval '1 day' + q."order" * interval '1 second'
            FROM public.quests q WHERE q.stage_id = c_bug AND q.quest_type IN ('code', 'project');
          SELECT quest_id INTO v_last FROM public.user_progress up JOIN public.quests q ON q.id = up.quest_id
           WHERE up.user_id = v_uid AND q.stage_id = c_bug ORDER BY q."order" LIMIT 1;
          UPDATE public.user_progress SET hints_used = 1, stars = 2, best_stars = 2 WHERE user_id = v_uid AND quest_id = v_last;
          EXECUTE sea_new INTO v_got USING v_uid;
          IF v_got <> '' THEN RAISE EXCEPTION '힌트 본 퀘스트가 있는데: %', v_got; END IF;
          UPDATE public.user_progress SET hints_used = 0 WHERE user_id = v_uid AND quest_id = v_last;
          EXECUTE sea_new INTO v_got USING v_uid;
          IF v_got <> 'sea_bug_doctor:30' THEN RAISE EXCEPTION '버그 병원선: %', v_got; END IF;

          -- 2-5 보스(힌트 없음)·퀴즈까지 → 첫 스테이지·첫 보스. 보스는 힌트 없이에 안 셈
          v_n := (public.achievement_stats(v_uid)->>'sea_bug_fix')::int;
          INSERT INTO public.user_progress (user_id, quest_id, status, best_stars, stars, attempts, completed_at)
          SELECT v_uid, q.id, 'completed', 2, 2, 1, now() - interval '1 hour'
            FROM public.quests q WHERE q.stage_id = c_bug AND q.quest_type IN ('boss', 'quiz');
          EXECUTE sea_new INTO v_got USING v_uid;
          IF v_got <> 'sea_boss_1:10,sea_stage_1:10' THEN RAISE EXCEPTION '2-5 클리어: %', v_got; END IF;
          IF (public.achievement_stats(v_uid)->>'sea_bug_fix')::int <> v_n THEN RAISE EXCEPTION '보스가 힌트 없이로 셈'; END IF;

          -- 2월드 나머지 모두 (별 3) → 선장·보스 모두. 2-5 보스 별 2라 완벽은 아직
          INSERT INTO public.user_progress (user_id, quest_id, status, best_stars, stars, attempts, completed_at)
          SELECT v_uid, q.id, 'completed', 3, 3, 1, now() - interval '1 minute' + q."order" * interval '1 second'
            FROM public.quests q JOIN public.stages s ON s.id = q.stage_id JOIN public.worlds w ON w.id = s.world_id
           WHERE w.slug = 'code-sea' AND s.id <> c_bug;
          EXECUTE sea_new INTO v_got USING v_uid;
          IF v_got <> 'sea_bosses_all:100,sea_captain:30' THEN RAISE EXCEPTION '2월드 클리어: %', v_got; END IF;
          v_r := public.achievement_stats(v_uid);
          IF (v_r->>'sea_stages')::int <> 7 OR (v_r->>'sea_clear')::int <> 1 OR (v_r->>'sea_perfect')::int <> 6 THEN
            RAISE EXCEPTION '2월드 지표: %', v_r;
          END IF;

          -- 2-5 별 3 → 숨김 업적 완벽한 바다
          UPDATE public.user_progress SET best_stars = 3
           WHERE user_id = v_uid AND quest_id IN (SELECT id FROM public.quests WHERE stage_id = c_bug);
          EXECUTE sea_new INTO v_got USING v_uid;
          IF v_got <> 'sea_perfect:100' THEN RAISE EXCEPTION '완벽한 바다: %', v_got; END IF;
          EXECUTE sea_new INTO v_got USING v_uid;
          IF v_got <> '' THEN RAISE EXCEPTION '다시 판정: %', v_got; END IF;

          -- 받기: 실버 30, 원장 한 번
          v_r := public.claim_achievement(v_uid, 'sea_captain');
          IF (v_r->>'coins_earned')::int <> 30 OR (v_r->>'coins_balance')::int <> v_coins + 30
             OR (SELECT delta FROM public.coin_ledger WHERE user_id = v_uid AND source = 'achievement' AND ref = 'sea_captain') <> 30 THEN
            RAISE EXCEPTION '선장 받기: %', v_r;
          END IF;
        END $$;`),
  });

  // ── 메이커 시티 업적 (P11-14, ① 00057) ──
  const maker = await createUser('maker1', '메이커');
  const makerFriend = await createUser('maker2', '메이커친구');
  await check({
    group: 'achievements',
    id: 'MAKER-1',
    role: 'postgres',
    op: '메이커 시티 업적 (00057): 작품 저장 → 첫 작품 · 출품 → 첫 전시 · 친구 작품 5개 스티커 → 응원 단장(코인 0, 받은 것으로) · 내 작품 스티커는 안 셈 · 3-1 깸 → 거북이 화가 · 3-2~3-4 → 이야기 짓는 사람 · 3-6 → 게임 개발자 · 3월드 모두(별 3) → 도시 보스·명예 시민·숨김 완벽한 도시 · 받기 골드 100 · 다시 판정해도 그대로',
    ...OK,
    run: () =>
      sqlCheck(`
        DO $$
        DECLARE
          v_uid   UUID := '${maker.id}';
          v_fr    UUID := '${makerFriend.id}';
          v_got   TEXT;
          v_r     JSONB;
          v_coins INTEGER;
          v_c     UUID;
          q_new   CONSTANT TEXT := $q$SELECT COALESCE(string_agg(e->>'id' || ':' || (e->>'coins'), ',' ORDER BY e->>'id'), '')
                                     FROM jsonb_array_elements(public.evaluate_achievements($1)) e
                                    WHERE e->>'id' IN (SELECT id FROM public.achievements WHERE category = 'maker')$q$;
          q_any   CONSTANT UUID := (SELECT q.id FROM public.quests q JOIN public.stages s ON s.id = q.stage_id
                                     JOIN public.worlds w ON w.id = s.world_id WHERE w.slug = 'maker-city' ORDER BY s."order", q."order" LIMIT 1);
        BEGIN
          SELECT coins INTO v_coins FROM public.users WHERE id = v_uid;
          v_r := public.achievement_stats(v_uid);
          IF (v_r->>'maker_perfect_total')::int <> 7 OR (v_r->>'maker_bosses_total')::int <> 7
             OR (v_r->>'maker_saves')::int <> 0 OR (v_r->>'maker_cheers')::int <> 0 THEN
            RAISE EXCEPTION '처음 지표: %', v_r;
          END IF;

          -- 작품 저장 → 첫 작품, 출품 → 첫 전시
          INSERT INTO public.creations (user_id, quest_id, kind, title, code, transcript)
          VALUES (v_uid, q_any, 'conversation', '내 이야기', 'print(1)', '[{"out":"1"}]'::jsonb)
          RETURNING id INTO v_c;
          EXECUTE q_new INTO v_got USING v_uid;
          IF v_got <> 'maker_first_save:10' THEN RAISE EXCEPTION '첫 작품: %', v_got; END IF;
          UPDATE public.creations SET visibility = 'public', published_at = now() WHERE id = v_c;
          EXECUTE q_new INTO v_got USING v_uid;
          IF v_got <> 'maker_first_post:10' THEN RAISE EXCEPTION '첫 전시: %', v_got; END IF;

          -- 스티커: 내 작품은 안 셈, 친구 작품 4개면 아직, 5개면 응원 단장(코인 0, 얻는 순간 받은 것)
          INSERT INTO public.creation_reactions (creation_id, user_id, sticker) VALUES (v_c, v_uid, 'wow');
          INSERT INTO public.creations (user_id, quest_id, kind, title, code, transcript)
          SELECT v_fr, q_any, 'conversation', '친구 ' || g, 'print(1)', '[{"out":"1"}]'::jsonb FROM generate_series(1, 5) g;
          INSERT INTO public.creation_reactions (creation_id, user_id, sticker)
          SELECT c.id, v_uid, s FROM public.creations c, (VALUES ('wow'), ('love')) v(s)
           WHERE c.user_id = v_fr AND c.title IN ('친구 1', '친구 2', '친구 3', '친구 4');
          EXECUTE q_new INTO v_got USING v_uid;
          IF v_got <> '' THEN RAISE EXCEPTION '스티커 4개 작품인데: %', v_got; END IF;
          INSERT INTO public.creation_reactions (creation_id, user_id, sticker)
          SELECT c.id, v_uid, 'cheer' FROM public.creations c WHERE c.user_id = v_fr AND c.title = '친구 5';
          EXECUTE q_new INTO v_got USING v_uid;
          IF v_got <> 'cheer_leader:0' THEN RAISE EXCEPTION '응원 단장: %', v_got; END IF;
          IF (SELECT claimed_at IS NULL FROM public.user_achievements WHERE user_id = v_uid AND achievement_id = 'cheer_leader') THEN
            RAISE EXCEPTION '코인 0 배지가 받기 대기로 남음';
          END IF;

          -- 3-1 모두(별 3) → 거북이 화가 + 도시 보스 첫 승리
          INSERT INTO public.user_progress (user_id, quest_id, status, best_stars, stars, attempts, completed_at)
          SELECT v_uid, q.id, 'completed', 3, 3, 1, now() - interval '1 hour' + q."order" * interval '1 second'
            FROM public.quests q WHERE q.stage_id = 'a3000000-0000-0000-0000-000000000001';
          EXECUTE q_new INTO v_got USING v_uid;
          IF v_got <> 'maker_boss_first:10,turtle_painter:30' THEN RAISE EXCEPTION '3-1: %', v_got; END IF;

          -- 3-2·3-3 만 → 아직, 3-4 까지 → 이야기 짓는 사람
          INSERT INTO public.user_progress (user_id, quest_id, status, best_stars, stars, attempts, completed_at)
          SELECT v_uid, q.id, 'completed', 3, 3, 1, now() - interval '50 minutes' + q."order" * interval '1 second'
            FROM public.quests q WHERE q.stage_id IN ('a3000000-0000-0000-0000-000000000002', 'a3000000-0000-0000-0000-000000000003');
          EXECUTE q_new INTO v_got USING v_uid;
          IF v_got <> '' THEN RAISE EXCEPTION '3-2·3-3 만: %', v_got; END IF;
          INSERT INTO public.user_progress (user_id, quest_id, status, best_stars, stars, attempts, completed_at)
          SELECT v_uid, q.id, 'completed', 3, 3, 1, now() - interval '40 minutes' + q."order" * interval '1 second'
            FROM public.quests q WHERE q.stage_id = 'a3000000-0000-0000-0000-000000000004';
          EXECUTE q_new INTO v_got USING v_uid;
          IF v_got <> 'story_weaver:30' THEN RAISE EXCEPTION '3-4: %', v_got; END IF;

          -- 나머지(3-5·3-6·3-F) 모두 별 3 → 게임 개발자·명예 시민·완벽한 도시
          INSERT INTO public.user_progress (user_id, quest_id, status, best_stars, stars, attempts, completed_at)
          SELECT v_uid, q.id, 'completed', 3, 3, 1, now() - interval '1 minute' + s."order" * interval '1 second' + q."order" * interval '10 ms'
            FROM public.quests q JOIN public.stages s ON s.id = q.stage_id
           WHERE s.id IN ('a3000000-0000-0000-0000-000000000005', 'a3000000-0000-0000-0000-000000000006', 'a3000000-0000-0000-0000-000000000007');
          EXECUTE q_new INTO v_got USING v_uid;
          IF v_got <> 'game_maker:30,maker_citizen:100,perfect_city:100' THEN RAISE EXCEPTION '3월드 클리어: %', v_got; END IF;
          EXECUTE q_new INTO v_got USING v_uid;
          IF v_got <> '' THEN RAISE EXCEPTION '다시 판정: %', v_got; END IF;

          -- 받기: 골드 100, 원장 한 번
          v_r := public.claim_achievement(v_uid, 'maker_citizen');
          IF (v_r->>'coins_earned')::int <> 100 OR (v_r->>'coins_balance')::int <> v_coins + 100 THEN
            RAISE EXCEPTION '명예 시민 받기: %', v_r;
          END IF;
        END $$;`),
  });

  // ── 소급 보상 (P8-11, ① 00037) ──
  await check({
    group: 'achievements',
    id: 'RT-1',
    role: 'postgres',
    op: '00037 리허설: 옛 상태(힌트 0/1/2·황금키·퀴즈 별 일부 받음·뱃지 이관·레벨 보정) → 별·퀘스트·별·레벨 업 코인·조용한 업적, 두 번 실행 같음, 되돌리기',
    ...OK,
    run: async () => {
      const names = ['h0', 'h1', 'h2', 'gold', 'quiz', 'badge', 'lv'];
      const xs = [];
      for (const n of names) xs.push(await createUser(`rt1${n}`, '소급'));
      const id = Object.fromEntries(names.map((n, i) => [n, xs[i].id]));
      const qz = one(`select id from public.quests where stage_id = '${STAGE1}' and quest_type = 'quiz' order by "order" limit 1`);
      const file = readFileSync(join(HERE, '..', 'migrations', '00037_retro_rewards.sql'), 'utf8');
      const rollback = readFileSync(join(HERE, '..', 'rollback', '00037_retro_rewards.rollback.sql'), 'utf8');
      const done = `'2026-10-01 10:00+09'`;
      // P8-05 이전 완료 행: best_stars 0 · 판정일 없음. 퀴즈는 00026 이 별을 적었고 별 1 코인만 받은 상태(00031 이전 판정 + 일부)
      const code = (who, hints, golden = false) =>
        `insert into public.user_progress (user_id, quest_id, status, hints_used, used_golden_key, completed_at)
           values ('${id[who]}', '${Q1}', 'completed', ${hints}, ${golden}, ${done});`;
      const setup = `
        ${code('h0', 0)} ${code('h1', 1)} ${code('h2', 2)} ${code('gold', 0, true)} ${code('badge', 0)}
        insert into public.user_progress (user_id, quest_id, status, completed_at, stars, best_stars, stars_judged_on, attempts)
          values ('${id.quiz}', '${qz}', 'completed', '2026-10-05 10:00+09', 2, 2, '2026-10-05', 1);
        select public.coin_apply('${id.quiz}', 'star', '${qz}:1', 5);
        insert into public.user_badges (user_id, badge_type, earned_at) values ('${id.badge}', 'first_code', ${done});
        insert into public.user_achievements (user_id, achievement_id, achieved_at) values ('${id.badge}', 'first_code', ${done});
        update public.users set total_xp = 1210 where id = '${id.lv}';
        insert into public.level_curve_adjustments (user_id, level_before, xp_before, xp_after) values ('${id.lv}', 5, 1000, 1210);
        select public.coin_apply('${id.lv}', 'level_up', '2', 20);
        -- 같은 트랜잭션이라 created_at 이 소급과 같아지지 않게 (운영에서는 다른 트랜잭션)
        update public.coin_ledger set created_at = created_at - interval '1 day' where user_id in (${xs.map((x) => `'${x.id}'`).join(',')});`;
      const list = names.map((n, i) => `('${id[n]}'::uuid, '${n}', ${i})`).join(',');
      const progress = (alias) =>
        `coalesce((select p.best_stars || '/' || coalesce(to_char(p.stars_judged_on, 'MM-DD'), '-') || '/' || p.attempts
                     from public.user_progress p where p.user_id = ${alias}.id limit 1), '-')`;
      const state = `select string_agg(n.name || ':' || u.coins || ':' || ${progress('u')} || ':' ||
            coalesce((select string_agg(r.stars || '/' || r.coins, ';') from public.retro_rewards r where r.user_id = u.id), '-'), ',' order by n.ord)
          || '|' || (select count(*) from public.coin_balance_mismatches())
          || '|' || (select string_agg(to_char(achieved_at at time zone 'Asia/Seoul', 'MM-DD') || ':' || (claimed_at is null), ',')
                       from public.user_achievements where user_id = '${id.badge}' and achievement_id = 'first_code')
          || '|' || (select count(*) > 0 from public.user_achievements where user_id = '${id.h0}' and claimed_at is null)
          || '|' || (select count(*) from public.coin_ledger where source = 'achievement' and user_id in (select id from (values ${list}) v(id, name, ord)))
          from (values ${list}) n(id, name, ord) join public.users u on u.id = n.id;`;
      const after = `select string_agg(n.name || ':' || u.coins, ',' order by n.ord) || '|' || (select count(*) from public.coin_balance_mismatches())
            || '|' || (to_regclass('public.retro_rewards') is null)
          from (values ${list}) n(id, name, ord) join public.users u on u.id = n.id;`;
      const r = psql(`BEGIN;\n${setup}\n${file}\n${state}\n${file}\n${state}\n${rollback}\n${after}\nROLLBACK;`);
      if (!r.ok) return { actual: 'error', detail: firstLine(r.err) };
      const [first, second, back] = r.out.split('\n').filter(Boolean).slice(-3);
      // 코인: 퀘스트 10 + 별 번호마다 5 (황금키 0) · 퀴즈는 별 2만(별 1은 받음) · Lv 5 = 레벨 3·4(20)·5(100), 레벨 2는 받음
      const want =
        'h0:25:3/10-01/1:3/25,h1:20:2/10-01/1:2/20,h2:15:1/10-01/1:1/15,gold:0:1/10-01/1:-,' +
        'quiz:10:2/10-05/1:1/5,badge:25:3/10-01/1:3/25,lv:160:-:0/140|0|10-01:true|true|0';
      return (
        compare(
          'RT-1 (이름:잔액:별/판정일/시도:소급 별/코인 | 어긋남 | 이관 업적 | 조용한 업적 | 업적 코인)',
          { first: want, second: want, back: 'h0:0,h1:0,h2:0,gold:0,quiz:5,badge:0,lv:20|0|true' },
          { first, second, back },
        ) ?? { actual: 'ok', detail: '힌트 0/1/2 → ⭐3/2/1 + 25/20/15코인, 황금키 ⭐1·0코인, 퀴즈 새 별만, 레벨 업 140, 두 번째 실행 같음, 되돌리면 소급분만 빠짐' }
      );
    },
  });
  await check({
    group: 'achievements',
    id: 'RT-2',
    role: 'authenticated',
    op: 'retro_rewards: 본인 행 읽기만 · 남의 행·비로그인 읽기 · 본인 seen_at·coins UPDATE · INSERT (닫기는 /api/retro/seen service_role)',
    ...WRITE,
    run: async () => {
      one(`insert into public.retro_rewards (user_id, granted_at, stars, coins) values
             ('${u.alice.id}', '2026-11-01', 3, 25), ('${u.bob.id}', '2026-11-01', 1, 15) on conflict do nothing`);
      try {
        return await rt2();
      } finally {
        one(`delete from public.retro_rewards where user_id in ('${u.alice.id}', '${u.bob.id}')`);
      }
    },
  });
  await check({
    group: 'achievements',
    id: 'PS-2',
    role: 'service_role',
    op: 'profile_stats: 첫 완료 2개(오늘 KST) → 오늘 2 · 업적 지표와 같은 수 · 학습일 = 서로 다른 날짜 · 방패·출석 날 · 이번 주 코인',
    ...OK,
    run: async () => {
      const x = await createUser('ps2', '프로필통계');
      for (const q of stageQuests(STAGE1).slice(0, 2)) await complete(x.id, q);
      one(`insert into public.streak_shield_days (user_id, day) values ('${x.id}', public.kst_today() - 3)`);
      const r = await rpc('profile_stats', { p_user_id: x.id });
      const today = one('select to_char(public.kst_today(), \'YYYY-MM-DD\')');
      const stats = JSON.parse(one(`select public.achievement_stats('${x.id}')::text`));
      const days = one(`select string_agg(d::text, ',' order by d) from public.streak_learning_days('${x.id}') d`);
      const week = one(`select coalesce(sum(delta), 0) from public.coin_ledger where user_id = '${x.id}' and delta > 0`);
      const j = r.json ?? {};
      return (
        compare(
          'PS-2',
          { status: 200, today: 2, days, stats, shield: [one(`select to_char(public.kst_today() - 3, 'YYYY-MM-DD')`)], week: Number(week), streak: 1, tries: 0 },
          {
            status: r.status,
            today: j.days?.[today],
            days: Object.keys(j.days ?? {}).sort().join(','),
            stats: j.stats,
            shield: j.shield_days,
            week: j.coins_week,
            streak: j.streak,
            tries: j.quiz_tries,
          },
        ) ?? { actual: 'ok', detail: `오늘 ${j.days?.[today]}개, 업적 지표 같음, 이번 주 코인 ${j.coins_week}` }
      );
    },
  });
  async function rt2() {
    const own = await rest('GET', '/rest/v1/retro_rewards?select=user_id,stars,coins', { as: u.alice });
    if (own.status !== 200 || own.json.length !== 1 || own.json[0].user_id !== u.alice.id)
      return { actual: 'written', detail: `본인·남의 행 ${own.status} ${JSON.stringify(own.json)}` };
    const anon = classifyRead(await rest('GET', '/rest/v1/retro_rewards?select=*'));
    if (anon.actual === 'allowed') return { actual: 'written', detail: `anon ${anon.detail}` };
    const upd = await classifyWrite(
      rest('PATCH', `/rest/v1/retro_rewards?user_id=eq.${u.alice.id}`, {
        as: u.alice,
        body: { seen_at: new Date().toISOString(), coins: 9999 },
        prefer: 'return=minimal',
      }),
      `select seen_at is not null or coins = 9999 from public.retro_rewards where user_id = '${u.alice.id}'`,
    );
    if (upd.actual === 'written') return upd;
    return classifyWrite(
      rest('POST', '/rest/v1/retro_rewards', {
        as: u.alice,
        body: { user_id: u.alice.id, granted_at: '2026-11-02', stars: 1, coins: 5 },
        prefer: 'return=minimal',
      }),
      `select exists (select 1 from public.retro_rewards where user_id = '${u.alice.id}' and granted_at = '2026-11-02')`,
    );
  }
}

// psql 트랜잭션 안에서 검사하고 되돌림. DO 블록이 기대와 다르면 예외 → 'mismatch'
function sqlCheck(sql) {
  const r = psql(`BEGIN;\n${sql}\nSELECT 'ok';\nROLLBACK;\n`);
  if (r.ok) return { actual: 'ok', detail: r.out.split('\n').slice(-1)[0] };
  return { actual: 'mismatch', detail: firstLine(r.err) };
}
const PYTHON_ISLAND = 'c1000000-0000-0000-0000-000000000001';
const STAGE7 = 'a1000000-0000-0000-0000-000000000007';

async function groupSchema(u) {
  // 월드: 로그인 사용자만 조회 (stages·quests 와 같은 원칙), 쓰기는 service_role
  await check({
    group: 'schema',
    id: 'WD-1',
    role: 'anon',
    op: 'GET /worlds',
    ...READ,
    run: async () =>
      classifyRead(await rest('GET', '/rest/v1/worlds?select=*')),
  });
  await check({
    group: 'schema',
    id: 'WD-2',
    role: 'authenticated',
    op: 'GET /worlds (1월드 python-island)',
    ...READ,
    run: async () => {
      const r = await rest('GET', '/rest/v1/worlds?select=id,slug,order,unlock_rule', {
        as: u.alice,
      });
      const c = classifyRead(r);
      if (c.actual !== 'allowed') return c;
      const w = r.json.find((x) => x.slug === 'python-island');
      return w?.id === PYTHON_ISLAND && w.order === 1 && w.unlock_rule?.type === 'open'
        ? c
        : { actual: 'mismatch', detail: JSON.stringify(r.json) };
    },
  });
  await check({
    group: 'schema',
    id: 'WD-3',
    role: 'authenticated',
    op: 'POST /worlds · PATCH /worlds {title}',
    ...WRITE,
    run: async () => {
      const ins = await classifyWrite(
        rest('POST', '/rest/v1/worlds', {
          as: u.alice,
          body: { slug: 'hack-world', order: 99, title: 'x', theme: 'x' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.worlds where slug = 'hack-world')`,
      );
      if (ins.actual === 'written') return ins;
      const upd = await classifyWrite(
        rest('PATCH', `/rest/v1/worlds?id=eq.${PYTHON_ISLAND}`, {
          as: u.alice,
          body: { title: 'hacked' },
          prefer: 'return=minimal',
        }),
        `select title = 'hacked' from public.worlds where id = '${PYTHON_ISLAND}'`,
      );
      return upd.actual === 'written'
        ? upd
        : { actual: ins.actual, detail: `POST ${ins.detail} · PATCH ${upd.detail}` };
    },
  });
  await check({
    group: 'schema',
    id: 'WD-4',
    role: 'postgres',
    op: '스테이지 world_id·quest_type 백필 (1월드 7개 + 2월드 7개 + 3월드 7개(P11-14 부터 seed), 1월드 project 는 7-1 · project·code·quiz·boss 는 seed 와 같은 수, quiz_kind 는 퀴즈만 · 모바일은 퀴즈·보스만)',
    deny: ['mismatch', 'error'],
    allow: ['ok'],
    run: () =>
      sqlCheck(`DO $$ BEGIN
        -- 1월드(python-island) 7개 + 2월드(code-sea, P10-07 부터 seed) 7개 + 3월드(maker-city, P11-14 부터 seed) 7개
        IF (SELECT count(*) FROM public.stages WHERE world_id = '${PYTHON_ISLAND}') <> 7
           OR (SELECT count(*) FROM public.stages s JOIN public.worlds w ON w.id = s.world_id WHERE w.slug = 'code-sea') <> 7
           OR (SELECT count(*) FROM public.stages s JOIN public.worlds w ON w.id = s.world_id WHERE w.slug = 'maker-city') <> 7
           OR (SELECT count(*) FROM public.stages) <> 21 THEN
          RAISE EXCEPTION 'stages: 1월드 7개 · 2월드 7개 · 3월드 7개가 아님';
        END IF;
        IF (SELECT string_agg(q.id::text, ',') FROM public.quests q JOIN public.stages s ON s.id = q.stage_id
             WHERE q.quest_type = 'project' AND s.world_id = '${PYTHON_ISLAND}') <> '${Q_PROJECT}'
           OR (SELECT count(*) FROM public.quests WHERE quest_type = 'project') <> ${seedQuestCount('project')}
           OR (SELECT count(*) FROM public.quests WHERE quest_type = 'code') <> ${seedQuestCount('code')}
           OR (SELECT count(*) FROM public.quests WHERE quest_type = 'quiz') <> ${seedQuestCount('quiz')}
           OR (SELECT count(*) FROM public.quests WHERE quest_type = 'boss') <> ${seedQuestCount('boss')}
           OR EXISTS (SELECT 1 FROM public.quests
                       WHERE (quiz_kind IS NOT NULL) <> (quest_type = 'quiz')
                          OR is_mobile_friendly <> (quest_type IN ('quiz', 'boss'))) THEN
          RAISE EXCEPTION 'quests: quest_type·quiz_kind·is_mobile_friendly 가 기대와 다름';
        END IF;
      END $$;`),
  });
  await check({
    group: 'schema',
    id: 'WD-5',
    role: 'postgres',
    op: '2월드(code-sea, seed) 첫 스테이지: 1월드와 같은 order 1 이 공존(UNIQUE(world_id, order)), 1월드 마지막 스테이지를 깨야 열림, 리셋은 (월드, 스테이지) 순서',
    deny: ['mismatch', 'error'],
    allow: ['ok'],
    run: () =>
      sqlCheck(`
        DO $$
        DECLARE
          v_uid    UUID := '${u.dan.id}';
          v_stage  UUID;
          v_quest  UUID;
          v_after7 INTEGER;
          v_r      JSONB;
        BEGIN
          -- 2월드 첫 스테이지 (P10-07 부터 seed 의 실제 콘텐츠)
          SELECT s.id INTO v_stage FROM public.stages s JOIN public.worlds w ON w.id = s.world_id
           WHERE w.slug = 'code-sea' AND s."order" = 1;
          SELECT q.id INTO v_quest FROM public.quests q WHERE q.stage_id = v_stage AND q.quest_type = 'code' ORDER BY q."order" LIMIT 1;
          IF v_stage IS NULL OR v_quest IS NULL
             OR NOT EXISTS (SELECT 1 FROM public.stages WHERE world_id = '${PYTHON_ISLAND}' AND "order" = 1) THEN
            RAISE EXCEPTION '1월드·2월드 order 1 스테이지가 함께 있지 않음';
          END IF;
          IF public.is_stage_unlocked(v_uid, v_stage) THEN
            RAISE EXCEPTION '2월드 첫 스테이지가 처음부터 열림';
          END IF;
          INSERT INTO public.user_progress (user_id, quest_id, status, completed_at)
          SELECT v_uid, q.id, 'completed', now() FROM public.quests q WHERE q.stage_id = '${STAGE7}'
          ON CONFLICT (user_id, quest_id) DO UPDATE SET status = 'completed';
          IF NOT public.is_stage_unlocked(v_uid, v_stage) THEN
            RAISE EXCEPTION '1월드 마지막 스테이지를 깼는데 2월드 첫 스테이지가 잠김';
          END IF;
          IF NOT public.is_stage_unlocked(v_uid, '${STAGE1}') THEN
            RAISE EXCEPTION '1월드 첫 스테이지가 잠김';
          END IF;
          INSERT INTO public.user_progress (user_id, quest_id, status, completed_at)
          VALUES (v_uid, v_quest, 'completed', now());
          -- 2월드 스테이지 리셋: 1월드 진행은 그대로
          v_r := public.reset_progress(v_uid, 'stage', v_stage);
          IF (v_r->>'removed_quests')::int <> 1
             OR NOT EXISTS (SELECT 1 FROM public.user_progress WHERE user_id = v_uid AND quest_id = '${Q_PROJECT}') THEN
            RAISE EXCEPTION '2월드 리셋이 1월드 진행을 지움: %', v_r;
          END IF;
          -- 1월드 7스테이지 리셋: 뒤의 2월드 스테이지도 함께 (7단계 + 2월드 전부)
          INSERT INTO public.user_progress (user_id, quest_id, status, completed_at)
          VALUES (v_uid, v_quest, 'completed', now());
          SELECT count(*) INTO v_after7 FROM public.stages s JOIN public.worlds w ON w.id = s.world_id
           WHERE (w."order", s."order") >= (1, 7);
          v_r := public.reset_progress(v_uid, 'stage', '${STAGE7}');
          IF v_after7 < 2 OR jsonb_array_length(v_r->'reset_stages') <> v_after7
             OR NOT (v_r->'reset_stages' @> jsonb_build_array(jsonb_build_object('id', v_stage)))
             OR EXISTS (SELECT 1 FROM public.user_progress WHERE user_id = v_uid AND quest_id = v_quest) THEN
            RAISE EXCEPTION '1월드 리셋이 뒤 월드 스테이지를 함께 리셋하지 않음: %', v_r;
          END IF;
        END $$;`),
  });
  await check({
    group: 'schema',
    id: 'WD-6',
    role: 'postgres',
    op: 'stages UNIQUE: 같은 월드 안 order 중복은 거부',
    deny: ['mismatch', 'error'],
    allow: ['ok'],
    run: () =>
      sqlCheck(`DO $$ BEGIN
        BEGIN
          INSERT INTO public.stages (world_id, "order", title, theme_name) VALUES ('${PYTHON_ISLAND}', 1, '중복', 'x');
          RAISE EXCEPTION '같은 월드에 order 1 스테이지가 두 개 들어감';
        EXCEPTION WHEN unique_violation THEN NULL;
        END;
      END $$;`),
  });

  // 퀴즈 시도: 클라이언트는 쓸 수 없고 본인 것만 읽음
  one(`insert into public.quiz_attempts (user_id, quest_id, mode, attempt_no, answer, is_correct) values
        ('${u.alice.id}', '${Q1}', 'first', 1, '"opt_a"', false),
        ('${u.bob.id}', '${Q1}', 'first', 1, '"opt_b"', true)`);
  await check({
    group: 'schema',
    id: 'QA-1',
    role: 'authenticated',
    op: 'POST /quiz_attempts {is_correct: true} (시도 위조)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/quiz_attempts', {
          as: u.alice,
          body: { user_id: u.alice.id, quest_id: Q2, mode: 'first', attempt_no: 1, answer: 'x', is_correct: true },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.quiz_attempts where user_id = '${u.alice.id}' and quest_id = '${Q2}')`,
      ),
  });
  await check({
    group: 'schema',
    id: 'QA-2',
    role: 'authenticated',
    op: 'PATCH /quiz_attempts {is_correct: true} · DELETE /quiz_attempts (본인 행)',
    ...WRITE,
    run: async () => {
      const upd = await classifyWrite(
        rest('PATCH', `/rest/v1/quiz_attempts?user_id=eq.${u.alice.id}`, {
          as: u.alice,
          body: { is_correct: true },
          prefer: 'return=minimal',
        }),
        `select coalesce(bool_or(is_correct), false) from public.quiz_attempts where user_id = '${u.alice.id}'`,
      );
      if (upd.actual === 'written') return upd;
      const del = await classifyWrite(
        rest('DELETE', `/rest/v1/quiz_attempts?user_id=eq.${u.alice.id}`, {
          as: u.alice,
          prefer: 'return=minimal',
        }),
        `select not exists (select 1 from public.quiz_attempts where user_id = '${u.alice.id}')`,
      );
      return del.actual === 'written'
        ? del
        : { actual: upd.actual, detail: `PATCH ${upd.detail} · DELETE ${del.detail}` };
    },
  });
  await check({
    group: 'schema',
    id: 'QA-3',
    role: 'authenticated(psql)',
    op: 'SET ROLE authenticated; INSERT INTO quiz_attempts',
    ...SQLW,
    run: async () =>
      classifySqlWrite(
        psqlAs(
          'authenticated',
          u.alice.id,
          `INSERT INTO public.quiz_attempts (user_id, quest_id, mode, attempt_no, answer, is_correct)
           VALUES (auth.uid(), '${Q2}', 'first', 1, '"x"', true) RETURNING id;`,
        ),
      ),
  });
  await check({
    group: 'schema',
    id: 'QA-4',
    role: 'anon',
    op: 'GET /quiz_attempts',
    ...READ,
    run: async () =>
      classifyRead(await rest('GET', '/rest/v1/quiz_attempts?select=*')),
  });
  await check({
    group: 'schema',
    id: 'QA-5',
    role: 'authenticated',
    op: 'GET /quiz_attempts → 본인 행만 (다른 사용자 시도는 안 보임)',
    deny: ['others-visible'],
    allow: ['own-only'],
    run: async () => {
      const r = await rest('GET', '/rest/v1/quiz_attempts?select=user_id,mode,attempt_no,is_correct', {
        as: u.alice,
      });
      const c = classifyRead(r);
      if (c.actual !== 'allowed') return c;
      return r.json.every((x) => x.user_id === u.alice.id)
        ? { actual: 'own-only', detail: `rows=${r.json.length}` }
        : { actual: 'others-visible', detail: `rows=${r.json.length}` };
    },
  });

  // 프로필 컬럼: 클라이언트 UPDATE 권한 없음 (UI 를 만드는 P3-11·P2-15 에서 GRANT)
  const userPatch = (id, op, body, verify) =>
    check({
      group: 'schema',
      id,
      role: 'authenticated',
      op,
      ...WRITE,
      run: () =>
        classifyWrite(
          rest('PATCH', `/rest/v1/users?id=eq.${u.alice.id}`, {
            as: u.alice,
            body,
            prefer: 'return=minimal',
          }),
          `select ${verify} from public.users where id = '${u.alice.id}'`,
        ),
    });
  await userPatch('PF-1', 'PATCH /users?id=eq.<본인> {nickname}', { nickname: '파이썬왕' }, `nickname is not distinct from '파이썬왕'`);
  await userPatch(
    'PF-2',
    'PATCH /users?id=eq.<본인> {settings}',
    { settings: { sound: { muted: true } } },
    `settings = '{"sound": {"muted": true}}'::jsonb`,
  );
  await userPatch(
    'PF-3',
    'PATCH /users?id=eq.<본인> {avatar_config, grade}',
    { avatar_config: { hat: 'crown' }, grade: 3 },
    `grade is not distinct from 3`,
  );
  await userPatch(
    'PF-4',
    'PATCH /users?id=eq.<본인> {last_login_provider, last_login_at} (서버 값)',
    { last_login_provider: 'naver', last_login_at: '2000-01-01T00:00:00Z' },
    `last_login_provider is not distinct from 'naver'`,
  );
  await check({
    group: 'schema',
    id: 'PF-5',
    role: 'postgres',
    op: '새 사용자 users.settings 기본값 = §2.2 형태 (sound P0-15 · motion auto/system), avatar_config {}',
    deny: ['mismatch', 'error'],
    allow: ['ok'],
    run: () =>
      sqlCheck(`DO $$
      DECLARE v RECORD;
      BEGIN
        SELECT settings, avatar_config, nickname, grade INTO v FROM public.users WHERE id = '${u.carol.id}';
        IF v.settings->'sound'->>'version' <> '1' OR v.settings->'sound'->'sfx'->>'enabled' <> 'true'
           OR v.settings->'sound'->'bgm'->>'enabled' <> 'false'
           OR v.settings->'motion' <> '{"tier": "auto", "reduced": "system"}'::jsonb
           OR v.avatar_config <> '{}'::jsonb OR v.nickname IS NOT NULL OR v.grade IS NOT NULL THEN
          RAISE EXCEPTION '기본값이 다름: settings=% avatar=% nickname=% grade=%', v.settings, v.avatar_config, v.nickname, v.grade;
        END IF;
      END $$;`),
  });

  // 닉네임 글자 규칙 (§12-Q14): KS X 1001 완성형 2,350자 + 영문·숫자, 2~10자, 대소문자 무시 유일
  await check({
    group: 'schema',
    id: 'NK-1',
    role: 'postgres',
    op: "users_nickname_chars 의 한글 = convert_to(…, 'EUC_KR') 가 되는 완성형 (가~힣 11,172자 전수 비교 → 2,350자)",
    deny: ['mismatch', 'error'],
    allow: ['ok'],
    run: () =>
      sqlCheck(`
        CREATE FUNCTION pg_temp.euckr(t TEXT) RETURNS BOOLEAN LANGUAGE plpgsql AS $f$
        BEGIN PERFORM convert_to(t, 'EUC_KR'); RETURN true; EXCEPTION WHEN OTHERS THEN RETURN false; END $f$;
        DO $$
        DECLARE v_re TEXT; v_ok INT; v_ksx INT; v_diff INT;
        BEGIN
          SELECT substring(pg_get_constraintdef(oid) FROM $r$~ '(.*)'::text$r$) INTO v_re
            FROM pg_constraint WHERE conrelid = 'public.users'::regclass AND conname = 'users_nickname_chars';
          SELECT count(*) FILTER (WHERE ch ~ v_re), count(*) FILTER (WHERE pg_temp.euckr(ch)),
                 count(*) FILTER (WHERE (ch ~ v_re) <> pg_temp.euckr(ch))
            INTO v_ok, v_ksx, v_diff
            FROM (SELECT chr(cp) AS ch FROM generate_series(44032, 55203) cp) h;
          IF v_ok <> 2350 OR v_ksx <> 2350 OR v_diff <> 0 THEN
            RAISE EXCEPTION 'CHECK 허용 %자, EUC-KR %자, 다른 글자 %', v_ok, v_ksx, v_diff;
          END IF;
        END $$;`),
  });
  await check({
    group: 'schema',
    id: 'NK-2',
    role: 'postgres',
    op: '닉네임 CHECK: 파이썬꿈나무·Py123·가나 허용 / 똠방·햏·가·😀가·가 나·11자·제로폭 문자 거부',
    deny: ['mismatch', 'error'],
    allow: ['ok'],
    run: () =>
      sqlCheck(`DO $$
      DECLARE v TEXT;
      BEGIN
        FOREACH v IN ARRAY ARRAY['파이썬꿈나무', 'Py123', '가나', '모험가1234'] LOOP
          UPDATE public.users SET nickname = v WHERE id = '${u.carol.id}';
        END LOOP;
        FOREACH v IN ARRAY ARRAY['똠방', '햏자', '가', '😀가', '가 나', '가나다라마바사아자차카', E'가\\u200B나', 'ㄱㄴ', '가-나'] LOOP
          BEGIN
            UPDATE public.users SET nickname = v WHERE id = '${u.carol.id}';
            RAISE EXCEPTION '거부해야 할 닉네임이 저장됨: %', v;
          EXCEPTION WHEN check_violation THEN NULL;
          END;
        END LOOP;
      END $$;`),
  });
  await check({
    group: 'schema',
    id: 'NK-3',
    role: 'postgres',
    op: '닉네임 유일 (대소문자 무시): PyRoad 가 있으면 pyroad 거부',
    deny: ['mismatch', 'error'],
    allow: ['ok'],
    run: () =>
      sqlCheck(`DO $$ BEGIN
        UPDATE public.users SET nickname = 'PyRoad' WHERE id = '${u.carol.id}';
        BEGIN
          UPDATE public.users SET nickname = 'pyroad' WHERE id = '${u.dan.id}';
          RAISE EXCEPTION '대소문자만 다른 닉네임이 저장됨';
        EXCEPTION WHEN unique_violation THEN NULL;
        END;
      END $$;`),
  });

  // KST 함수: 경계값 + 인라인 (SET search_path 가 없어 식으로 펼쳐짐)
  await check({
    group: 'schema',
    id: 'KST-1',
    role: 'postgres',
    op: 'kst_date 경계값(UTC 15:00 = KST 다음 날)·kst_today = kst_date(now())·인라인(EXPLAIN 에 kst_date 없음)',
    deny: ['mismatch', 'error'],
    allow: ['ok'],
    run: () => {
      const r = sqlCheck(`DO $$ BEGIN
        IF public.kst_date('2026-11-03 14:59:59.999+00') <> DATE '2026-11-03'
           OR public.kst_date('2026-11-03 15:00:00+00') <> DATE '2026-11-04'
           OR public.kst_date('2026-12-31 15:00:00+00') <> DATE '2027-01-01'
           OR public.kst_today() <> (now() AT TIME ZONE 'Asia/Seoul')::date THEN
          RAISE EXCEPTION 'KST 날짜가 다름';
        END IF;
      END $$;`);
      if (r.actual !== 'ok') return r;
      const plan = one(
        `explain (verbose, costs off) select public.kst_date(created_at) from public.stages`,
      );
      return /timezone\('Asia\/Seoul'/.test(plan) && !/kst_date/.test(plan)
        ? { actual: 'ok', detail: '인라인됨' }
        : { actual: 'mismatch', detail: plan.split('\n').join(' | ') };
    },
  });
  await check({
    group: 'schema',
    id: 'RPC-8',
    role: 'postgres',
    op: '00012 함수(KST·스테이지 잠금·리셋·진행 보호 트리거) 중 anon/authenticated 가 EXECUTE 할 수 있는 것',
    ...NONE,
    run: () => {
      const v =
        one(`select coalesce(string_agg(p.proname, ',' order by p.proname), '')
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname in ('kst_date', 'kst_today', 'has_three_day_streak', 'is_stage_unlocked', 'reset_progress',
                           'user_progress_protect_earned_xp')
         and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))`);
      return { actual: v || 'none', detail: v || '(없음)' };
    },
  });
}

// ── auth: 가입·로그인 트리거 (B24, B16, 00013) ──────────────────
async function groupAuthTriggers(u) {
  await check({
    group: 'auth',
    id: 'B16-1',
    role: 'postgres',
    op: '가입 트리거가 provider 이름(full_name)·사진을 공개 display_name·avatar_url 에 복사하는가 (alice: full_name 김앨리스)',
    deny: ['not-copied'],
    allow: ['copied'],
    run: () => {
      const v = one(
        `select display_name || '|' || coalesce(avatar_url, '') from public.users where id = '${u.alice.id}'`,
      );
      const [name, avatar] = v.split('|');
      if (name === '김앨리스') return { actual: 'copied', detail: name };
      return /^모험가\d{4}$/.test(name) && avatar === ''
        ? { actual: 'not-copied', detail: `display_name=${name}` }
        : { actual: 'mismatch', detail: v };
    },
  });
  await check({
    group: 'auth',
    id: 'B16-2',
    role: 'postgres',
    op: 'Kakao·Naver 가입(auth.users INSERT): 실명·닉네임·사진 미복사, nickname NULL, last_login_provider 정규화, 이메일 없어도 가입',
    deny: ['mismatch', 'error'],
    allow: ['ok'],
    run: () =>
      sqlCheck(`
        INSERT INTO auth.users (id, raw_app_meta_data, raw_user_meta_data, last_sign_in_at) VALUES
          ('d1000000-0000-0000-0000-0000000000a1', '{"provider": "kakao", "providers": ["kakao"]}',
           '{"iss": "https://kapi.kakao.com", "name": "홍길동", "full_name": "홍길동", "avatar_url": "https://k.kakaocdn.net/a.jpg"}', now()),
          ('d1000000-0000-0000-0000-0000000000a2', '{"provider": "custom:naver"}', '{"iss": "https://nid.naver.com"}', NULL),
          ('d1000000-0000-0000-0000-0000000000a3', '{"provider": "google"}',
           '{"iss": "https://accounts.google.com", "full_name": "Kim Real", "picture": "https://lh3.googleusercontent.com/x"}', now());
        DO $$
        DECLARE v RECORD;
        BEGIN
          FOR v IN SELECT u.*, a.raw_app_meta_data->>'provider' AS p
                     FROM public.users u JOIN auth.users a ON a.id = u.id
                    WHERE u.id::text LIKE 'd1000000-%' LOOP
            IF v.display_name !~ '^모험가[0-9]{4}$' OR v.avatar_url <> '' OR v.nickname IS NOT NULL
               OR v.last_login_provider IS DISTINCT FROM (CASE v.p WHEN 'custom:naver' THEN 'naver' ELSE v.p END)
               OR v.display_name <> public.placeholder_display_name(v.id) THEN
              RAISE EXCEPTION '가입 행이 다름: % % % %', v.display_name, v.avatar_url, v.nickname, v.last_login_provider;
            END IF;
          END LOOP;
          IF (SELECT count(*) FROM public.users WHERE id::text LIKE 'd1000000-%') <> 3 THEN
            RAISE EXCEPTION '가입 행 수가 3이 아님';
          END IF;
        END $$;`),
  });
  await check({
    group: 'auth',
    id: 'B24-1',
    role: 'postgres',
    op: '로그인(alice, GoTrue 비밀번호 로그인) 뒤 users.last_login_at = auth.users.last_sign_in_at',
    deny: ['mismatch', 'error'],
    allow: ['ok'],
    run: () => {
      const v = one(
        `select (u.last_login_at = a.last_sign_in_at)::text || ' ' || coalesce(a.last_sign_in_at::text, 'null')
           from public.users u join auth.users a on a.id = u.id where u.id = '${u.alice.id}'`,
      );
      return v.startsWith('true ')
        ? { actual: 'ok', detail: v.slice(5) }
        : { actual: 'mismatch', detail: v };
    },
  });
  await check({
    group: 'auth',
    id: 'B24-2',
    role: 'postgres',
    op: '로그인 트리거: 이번 로그인 identity 의 iss 로 last_login_provider (연결 계정 Kakao 로그인 → kakao, 모르는 iss → 유지, 메타데이터만 바뀌면 무시)',
    deny: ['mismatch', 'error'],
    allow: ['ok'],
    run: () =>
      sqlCheck(`DO $$
      DECLARE
        v_uid UUID := '${u.dan.id}';
        v_at  TIMESTAMPTZ := now() + interval '1 minute';
        v RECORD;
      BEGIN
        UPDATE auth.users
           SET raw_user_meta_data = raw_user_meta_data || '{"iss": "https://kapi.kakao.com"}', last_sign_in_at = v_at
         WHERE id = v_uid;
        SELECT last_login_at, last_login_provider INTO v FROM public.users WHERE id = v_uid;
        IF v.last_login_at <> v_at OR v.last_login_provider IS DISTINCT FROM 'kakao' THEN
          RAISE EXCEPTION 'Kakao 로그인 뒤: % %', v.last_login_at, v.last_login_provider;
        END IF;
        UPDATE auth.users
           SET raw_user_meta_data = raw_user_meta_data || '{"iss": "https://unknown.example"}', last_sign_in_at = v_at + interval '1 minute'
         WHERE id = v_uid;
        SELECT last_login_at, last_login_provider INTO v FROM public.users WHERE id = v_uid;
        IF v.last_login_provider IS DISTINCT FROM 'kakao' OR v.last_login_at <> v_at + interval '1 minute' THEN
          RAISE EXCEPTION '모르는 iss 로그인 뒤: % %', v.last_login_at, v.last_login_provider;
        END IF;
        UPDATE auth.users SET raw_user_meta_data = raw_user_meta_data || '{"iss": "https://accounts.google.com"}' WHERE id = v_uid;
        IF (SELECT last_login_provider FROM public.users WHERE id = v_uid) IS DISTINCT FROM 'kakao' THEN
          RAISE EXCEPTION '로그인 없이 메타데이터만 바뀌었는데 provider 가 바뀜';
        END IF;
      END $$;`),
  });

  // P3-06: GoTrue 가 실제로 만드는 모양(spikes/p0-04-kakao/e2e/observed S3·S6·S14, docs/spikes/P0-03 §4)으로 가입·로그인
  await check({
    group: 'auth',
    id: 'SU-1',
    role: 'postgres',
    op: '가입(실측 메타데이터 7종: Google·Kakao 동의/미동의·custom:kakao·custom:naver id_token 클레임만·이름 모르는 OIDC·email) → 모험가NNNN, 사진 빈 값, nickname NULL, provider 정규화(모르면 NULL), 메타데이터 값이 공개 필드·공개 프로필·뷰에 없음',
    ...OK,
    run: () =>
      sqlCheck(`
        CREATE TEMP TABLE su1 (id UUID, email TEXT, app JSONB, meta JSONB, signed TIMESTAMPTZ, want TEXT) ON COMMIT DROP;
        INSERT INTO su1 VALUES
          ('d2000000-0000-0000-0000-000000000001', 'su1-kid@gmail.example',
           '{"provider": "google", "providers": ["google"]}',
           '{"iss": "https://accounts.google.com", "sub": "1098765", "provider_id": "1098765", "name": "김실명", "full_name": "김실명",
             "picture": "https://lh3.googleusercontent.com/a/su1", "avatar_url": "https://lh3.googleusercontent.com/a/su1",
             "email": "su1-kid@gmail.example", "email_verified": true, "phone_verified": false}', now(), 'google'),
          ('d2000000-0000-0000-0000-000000000002', NULL,
           '{"provider": "kakao", "providers": ["kakao"]}',
           '{"iss": "https://kapi.kakao.com", "sub": "4012345678", "provider_id": "4012345678", "name": "파이썬꿈나무",
             "full_name": "파이썬꿈나무", "user_name": "파이썬꿈나무", "preferred_username": "파이썬꿈나무",
             "avatar_url": "http://k.kakaocdn.net/dn/su1/img_640x640.jpg", "email_verified": false, "phone_verified": false}', now(), 'kakao'),
          ('d2000000-0000-0000-0000-000000000003', NULL,
           '{"provider": "kakao", "providers": ["kakao"]}',
           '{"iss": "https://kapi.kakao.com", "sub": "4012345680", "provider_id": "4012345680", "email_verified": false, "phone_verified": false}',
           NULL, 'kakao'),
          ('d2000000-0000-0000-0000-000000000004', NULL,
           '{"provider": "custom:kakao", "providers": ["custom:kakao"]}',
           '{"iss": "https://kauth.kakao.com", "sub": "4012345681", "provider_id": "4012345681", "name": "카카오별명",
             "preferred_username": "카카오별명", "email_verified": false, "phone_verified": false}', now(), 'kakao'),
          ('d2000000-0000-0000-0000-000000000005', NULL,
           '{"provider": "custom:naver", "providers": ["custom:naver"]}',
           '{"iss": "https://nid.naver.com", "sub": "naver-pairwise-su1", "provider_id": "naver-pairwise-su1", "aud": ["naver-client"],
             "exp": 1893456000, "iat": 1893452400, "email_verified": false, "phone_verified": false}', now(), 'naver'),
          ('d2000000-0000-0000-0000-000000000006', NULL,
           '{"provider": "custom:kakao-mock", "providers": ["custom:kakao-mock"]}',
           '{"iss": "https://kauth.kakao.com", "sub": "4012345682", "name": "모의카카오"}', now(), 'kakao'),
          ('d2000000-0000-0000-0000-000000000007', NULL,
           '{"provider": "custom:other", "providers": ["custom:other"]}',
           '{"iss": "https://idp.example", "sub": "x1", "name": "다른곳실명", "picture": "https://idp.example/p.png"}', now(), NULL),
          ('d2000000-0000-0000-0000-000000000008', 'su1-email@example.com',
           '{"provider": "email", "providers": ["email"]}', '{"full_name": "이메일실명"}', NULL, NULL);
        INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data, last_sign_in_at)
          SELECT id, email, app, meta, signed FROM su1;
        DO $$
        DECLARE v RECORD;
        BEGIN
          FOR v IN SELECT s.*, u.display_name, u.avatar_url, u.nickname, u.last_login_provider, u.last_login_at,
                          p.public_name, pv.display_name AS view_name, pv.avatar_url AS view_avatar
                     FROM su1 s
                     LEFT JOIN public.users u ON u.id = s.id
                     LEFT JOIN public.user_public_profiles p ON p.user_id = s.id
                     LEFT JOIN public.user_profiles_public pv ON pv.id = s.id LOOP
            IF v.display_name IS NULL OR v.public_name IS NULL THEN
              RAISE EXCEPTION '% (%): users·공개 프로필 행이 없음', v.id, v.app ->> 'provider';
            END IF;
            IF v.display_name !~ '^모험가[0-9]{4}$' OR v.display_name <> public.placeholder_display_name(v.id)
               OR v.public_name <> v.display_name OR v.view_name IS DISTINCT FROM v.display_name THEN
              RAISE EXCEPTION '% (%): 이름이 자리표시자가 아님 % / % / %', v.id, v.app ->> 'provider',
                v.display_name, v.public_name, v.view_name;
            END IF;
            IF coalesce(v.avatar_url, '') <> '' OR v.view_avatar IS NOT NULL OR v.nickname IS NOT NULL THEN
              RAISE EXCEPTION '% (%): 사진·닉네임이 채워짐 % % %', v.id, v.app ->> 'provider', v.avatar_url, v.view_avatar, v.nickname;
            END IF;
            IF v.last_login_provider IS DISTINCT FROM v.want THEN
              RAISE EXCEPTION '% (%): last_login_provider % (기대 %)', v.id, v.app ->> 'provider', v.last_login_provider, v.want;
            END IF;
            IF v.last_login_at IS NULL OR (v.signed IS NOT NULL AND v.last_login_at <> v.signed) THEN
              RAISE EXCEPTION '% (%): last_login_at % (last_sign_in_at %)', v.id, v.app ->> 'provider', v.last_login_at, v.signed;
            END IF;
            IF EXISTS (SELECT 1 FROM jsonb_each_text(v.meta) e
                        WHERE e.value <> '' AND e.value IN (v.display_name, v.public_name, coalesce(v.avatar_url, ''))) THEN
              RAISE EXCEPTION '% (%): provider 메타데이터 값이 공개 필드에 들어감', v.id, v.app ->> 'provider';
            END IF;
          END LOOP;
        END $$;`),
  });
  await check({
    group: 'auth',
    id: 'SU-2',
    role: 'postgres',
    op: 'social_login_provider(provider, iss) 표: google·kakao·custom:kakao·custom:naver(대소문자·공백 무시), provider 를 모르면 iss, 둘 다 모르면 NULL. 결과는 모두 users_last_login_provider_check 통과',
    ...OK,
    run: () =>
      sqlCheck(`DO $$
      DECLARE v RECORD;
      BEGIN
        FOR v IN SELECT * FROM (VALUES
            ('google', NULL, 'google'), (' Google ', NULL, 'google'),
            ('kakao', NULL, 'kakao'), ('custom:kakao', NULL, 'kakao'),
            ('naver', NULL, 'naver'), ('custom:naver', NULL, 'naver'), ('CUSTOM:NAVER', NULL, 'naver'),
            (NULL, 'https://accounts.google.com', 'google'),
            (NULL, 'https://kapi.kakao.com', 'kakao'), (NULL, 'https://kauth.kakao.com', 'kakao'),
            (NULL, 'https://nid.naver.com', 'naver'),
            ('custom:kakao-mock', 'https://kauth.kakao.com', 'kakao'),
            ('google', 'https://kapi.kakao.com', 'google'),
            ('email', NULL, NULL), ('phone', NULL, NULL), ('anonymous', NULL, NULL),
            ('github', 'https://github.com', NULL), ('custom:other', 'https://idp.example', NULL),
            ('', '', NULL), (NULL, NULL, NULL)
          ) AS t(p, iss, want) LOOP
          IF public.social_login_provider(v.p, v.iss) IS DISTINCT FROM v.want THEN
            RAISE EXCEPTION 'social_login_provider(%, %) = % (기대 %)', v.p, v.iss, public.social_login_provider(v.p, v.iss), v.want;
          END IF;
        END LOOP;
        IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint
             WHERE conrelid = 'public.users'::regclass AND conname = 'users_last_login_provider_check')
           !~ 'google.*kakao.*naver' THEN
          RAISE EXCEPTION 'users_last_login_provider_check 가 google·kakao·naver 가 아님';
        END IF;
      END $$;`),
  });
  await check({
    group: 'auth',
    id: 'SU-3',
    role: 'postgres',
    op: 'handle_new_user·handle_user_signed_in 본문이 이메일·이름·사진 메타데이터(email, full_name, name, nickname, picture, avatar_url …)를 읽는가',
    ...NONE,
    run: () => {
      const v = one(`select coalesce(string_agg(p.proname || ':' || m[1], ', ' order by p.proname), '')
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        cross join lateral regexp_matches(p.prosrc,
          '(NEW\\.email|->>?\\s*''(?:email|full_name|name|nickname|user_name|preferred_username|picture|avatar_url)'')', 'g') m
       where n.nspname = 'public' and p.proname in ('handle_new_user', 'handle_user_signed_in')`);
      return v ? { actual: 'reads', detail: v } : { actual: 'none', detail: '(없음)' };
    },
  });
  await check({
    group: 'auth',
    id: 'SU-4',
    role: 'postgres',
    op: 'GoTrue 실제 가입·비밀번호 로그인(alice, provider email) → last_login_provider NULL (google·kakao·naver 가 아니면 비움, CHECK 위반 없이 가입·로그인)',
    ...OK,
    run: () => {
      const v = one(
        `select coalesce(u.last_login_provider, 'null') || ' ' || coalesce(a.raw_app_meta_data ->> 'provider', '?')
           from public.users u join auth.users a on a.id = u.id where u.id = '${u.alice.id}'`,
      );
      return v.startsWith('null ')
        ? { actual: 'ok', detail: v.slice(5) }
        : { actual: 'mismatch', detail: v };
    },
  });
  await check({
    group: 'auth',
    id: 'LG-1',
    role: 'postgres',
    op: '연결 계정(Google 가입 + Kakao·Naver 연결, app_metadata.provider 는 google 고정) 로그인마다 GoTrue 처럼 identity_data 병합 + last_sign_in_at → kakao → naver → google → custom:kakao(kauth) kakao. 이름·사진·닉네임·공개 이름은 그대로',
    ...OK,
    run: () =>
      sqlCheck(`
        INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data, last_sign_in_at) VALUES
          ('d3000000-0000-0000-0000-000000000001', 'lg1-kid@gmail.example',
           '{"provider": "google", "providers": ["google", "kakao", "custom:naver"]}',
           '{"iss": "https://accounts.google.com", "sub": "g-lg1", "name": "김실명", "full_name": "김실명",
             "picture": "https://lh3.googleusercontent.com/a/lg1", "email": "lg1-kid@gmail.example"}', now() - interval '1 day');
        UPDATE public.users SET nickname = 'Lg1Kid' WHERE id = 'd3000000-0000-0000-0000-000000000001';
        DO $$
        DECLARE
          v_uid  UUID := 'd3000000-0000-0000-0000-000000000001';
          v_at   TIMESTAMPTZ := now();
          v_step RECORD;
          v      RECORD;
          i      INT := 0;
        BEGIN
          IF (SELECT last_login_provider FROM public.users WHERE id = v_uid) IS DISTINCT FROM 'google' THEN
            RAISE EXCEPTION 'Google 가입 직후가 google 이 아님';
          END IF;
          FOR v_step IN SELECT * FROM (VALUES
              (1, '{"iss": "https://kapi.kakao.com", "sub": "4012345690", "provider_id": "4012345690", "name": "카카오닉",
                    "full_name": "카카오닉", "avatar_url": "http://k.kakaocdn.net/dn/lg1.jpg"}'::jsonb, 'kakao'),
              (2, '{"iss": "https://nid.naver.com", "sub": "naver-lg1", "provider_id": "naver-lg1", "aud": ["naver-client"]}'::jsonb, 'naver'),
              (3, '{"iss": "https://accounts.google.com", "sub": "g-lg1", "name": "김실명", "picture": "https://lh3.googleusercontent.com/a/lg1"}'::jsonb, 'google'),
              (4, '{"iss": "https://kauth.kakao.com", "sub": "4012345690", "provider_id": "4012345690", "name": "카카오닉"}'::jsonb, 'kakao')
            ) AS t(n, identity_data, want) ORDER BY n LOOP
            i := i + 1;
            UPDATE auth.users
               SET raw_user_meta_data = raw_user_meta_data || v_step.identity_data,
                   last_sign_in_at    = v_at + make_interval(mins => i)
             WHERE id = v_uid;
            SELECT u.*, p.public_name INTO v
              FROM public.users u JOIN public.user_public_profiles p ON p.user_id = u.id WHERE u.id = v_uid;
            IF v.last_login_provider IS DISTINCT FROM v_step.want OR v.last_login_at <> v_at + make_interval(mins => i) THEN
              RAISE EXCEPTION '로그인 %: % % (기대 %)', v_step.n, v.last_login_provider, v.last_login_at, v_step.want;
            END IF;
            IF v.display_name <> public.placeholder_display_name(v_uid) OR coalesce(v.avatar_url, '') <> ''
               OR v.nickname IS DISTINCT FROM 'Lg1Kid' OR v.public_name IS DISTINCT FROM 'Lg1Kid' THEN
              RAISE EXCEPTION '로그인 %: 공개 필드가 바뀜 % % % %', v_step.n, v.display_name, v.avatar_url, v.nickname, v.public_name;
            END IF;
          END LOOP;
          IF (SELECT raw_app_meta_data ->> 'provider' FROM auth.users WHERE id = v_uid) <> 'google' THEN
            RAISE EXCEPTION '전제 깨짐: app_metadata.provider 가 google 이 아님';
          END IF;
        END $$;`),
  });
  await check({
    group: 'auth',
    id: 'RPC-9',
    role: 'postgres',
    op: '00013 함수(가입·로그인·상태 보호 트리거, provider·자리표시자 함수) 중 anon/authenticated 가 EXECUTE 할 수 있는 것',
    ...NONE,
    run: () => {
      const v =
        one(`select coalesce(string_agg(p.proname, ',' order by p.proname), '')
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname in ('handle_new_user', 'handle_user_signed_in', 'prevent_status_downgrade',
                           'social_login_provider', 'placeholder_display_name')
         and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))`);
      return { actual: v || 'none', detail: v || '(없음)' };
    },
  });
  // B115 (P12-06): Google 이름·사진은 Auth 에 남기지 않음. Kakao·Naver 메타데이터와 이메일은 그대로
  await check({
    group: 'auth',
    id: 'B115-1',
    role: 'postgres',
    op: 'Google 가입·재로그인(병합)·identity 저장 → raw_user_meta_data·identity_data 에 name·full_name·given_name·family_name·picture·avatar_url 없음, iss·sub·email 은 남음. Kakao 메타데이터는 그대로',
    ...OK,
    run: () =>
      sqlCheck(`
        INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data) VALUES
          ('d9100000-0000-0000-0000-000000000001', 'b115-kid@gmail.example', '{"provider": "google", "providers": ["google", "kakao"]}',
           '{"iss": "https://accounts.google.com", "sub": "g-b115", "name": "김실명", "full_name": "김실명", "given_name": "실명",
             "family_name": "김", "picture": "https://lh3.googleusercontent.com/a/b115", "avatar_url": "https://lh3.googleusercontent.com/a/b115",
             "email": "b115-kid@gmail.example", "email_verified": true}');
        INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at) VALUES
          ('g-b115', 'd9100000-0000-0000-0000-000000000001',
           '{"iss": "https://accounts.google.com", "sub": "g-b115", "name": "김실명", "picture": "https://lh3.googleusercontent.com/a/b115",
             "email": "b115-kid@gmail.example"}', 'google', now()),
          ('4012345699', 'd9100000-0000-0000-0000-000000000001',
           '{"iss": "https://kapi.kakao.com", "sub": "4012345699", "name": "카카오닉"}', 'kakao', now());
        DO $$
        DECLARE
          v_uid  UUID := 'd9100000-0000-0000-0000-000000000001';
          v_keys TEXT[] := ARRAY['name', 'full_name', 'given_name', 'family_name', 'picture', 'avatar_url'];
          v      JSONB;
        BEGIN
          SELECT raw_user_meta_data INTO v FROM auth.users WHERE id = v_uid;
          IF v ?| v_keys OR v ->> 'email' IS DISTINCT FROM 'b115-kid@gmail.example' OR v ->> 'sub' IS DISTINCT FROM 'g-b115' THEN
            RAISE EXCEPTION '가입: %', v;
          END IF;
          -- Kakao 로그인(병합): Kakao 값은 그대로
          UPDATE auth.users SET raw_user_meta_data = raw_user_meta_data || '{"iss": "https://kapi.kakao.com", "name": "카카오닉"}' WHERE id = v_uid;
          IF (SELECT raw_user_meta_data ->> 'name' FROM auth.users WHERE id = v_uid) IS DISTINCT FROM '카카오닉' THEN
            RAISE EXCEPTION 'Kakao 로그인 뒤 Kakao 이름이 지워짐';
          END IF;
          -- 다시 Google 로그인(병합): 지움
          UPDATE auth.users SET raw_user_meta_data = raw_user_meta_data || '{"iss": "https://accounts.google.com", "name": "김실명", "picture": "x"}' WHERE id = v_uid;
          SELECT raw_user_meta_data INTO v FROM auth.users WHERE id = v_uid;
          IF v ?| v_keys THEN RAISE EXCEPTION 'Google 재로그인: %', v; END IF;
          SELECT identity_data INTO v FROM auth.identities WHERE user_id = v_uid AND provider = 'google';
          IF v ?| v_keys OR v ->> 'email' IS DISTINCT FROM 'b115-kid@gmail.example' THEN RAISE EXCEPTION 'Google identity: %', v; END IF;
          UPDATE auth.identities SET identity_data = identity_data || '{"full_name": "김실명"}' WHERE user_id = v_uid AND provider = 'google';
          IF (SELECT identity_data ? 'full_name' FROM auth.identities WHERE user_id = v_uid AND provider = 'google') THEN
            RAISE EXCEPTION 'Google identity 갱신에 이름이 남음';
          END IF;
          IF (SELECT identity_data ->> 'name' FROM auth.identities WHERE user_id = v_uid AND provider = 'kakao') IS DISTINCT FROM '카카오닉' THEN
            RAISE EXCEPTION 'Kakao identity 이름이 지워짐';
          END IF;
        END $$;`),
  });
}

// ── board: 게시판 안전장치 (P1-18, B19, 00014·00015) ──────────
/** CHECK 위반(23514)이면 'rejected'. 그 밖은 classifyWrite 와 같음 */
async function classifyCheckWrite(reqPromise, verifySql) {
  const r = await reqPromise;
  const written = one(verifySql) === 't';
  const base = `${r.status} ${errCode(r) ?? ''} ${errMsg(r) ?? ''}`.trim();
  if (written) return { actual: 'written', detail: base };
  if (errCode(r) === '23514') return { actual: 'rejected', detail: base };
  if (r.status === 401 || r.status === 403 || errCode(r) === '42501')
    return { actual: 'denied', detail: base };
  if (r.status >= 200 && r.status < 300)
    return { actual: 'no-op', detail: `${base} (RLS 로 0행)` };
  return { actual: 'error', detail: base };
}
const CHECKW = { deny: ['rejected'], allow: ['written'] };
const CLIENTW = { deny: ['denied', 'no-op', 'rejected'], allow: ['written'] };

async function groupBoard(u) {
  // ① 00014 CHECK: service_role(= 새 API 경로)도 막힘 → DB 가 마지막 방어선 (B19)
  const longTitle = `b19-${RUN}-` + 'x'.repeat(100);
  const checks = [
    ['B19-1', 'POST /board_posts 제목 101자 이상', 'board_posts', { user_id: u.bob.id, title: longTitle, content: 'x' }, `title = ${sqlStr(longTitle)}`],
    ['B19-2', 'POST /board_posts 제목이 공백뿐', 'board_posts', { user_id: u.bob.id, title: '   ', content: `b19-2-${RUN}` }, `content = 'b19-2-${RUN}'`],
    ['B19-3', 'POST /board_posts 내용 2,001자', 'board_posts', { user_id: u.bob.id, title: `b19-3-${RUN}`, content: 'x'.repeat(2001) }, `title = 'b19-3-${RUN}'`],
    ['B19-4', 'POST /board_comments 댓글 501자', 'board_comments', { post_id: u.postId, user_id: u.bob.id, content: `b19-4-${RUN}` + 'x'.repeat(500) }, `content like 'b19-4-${RUN}%'`],
    ['B19-5', 'POST /board_comments 빈 댓글', 'board_comments', { post_id: u.postId, user_id: u.bob.id, content: '' }, `user_id = '${u.bob.id}' and content = ''`],
  ];
  for (const [id, op, table, body, where] of checks) {
    await check({
      group: 'board',
      id,
      role: 'service_role',
      op: `${op} (CHECK)`,
      ...CHECKW,
      run: () =>
        classifyCheckWrite(
          rest('POST', `/rest/v1/${table}`, { as: 'service', body, prefer: 'return=minimal' }),
          `select exists (select 1 from public.${table} where ${where})`,
        ),
    });
  }
  // 한도 경계: 이모지 100개(코드 포인트 100, UTF-16 200) 제목 + 2,000자 내용은 저장됨
  const emojiTitle = '🐍'.repeat(96) + RUN.slice(-4).padStart(4, 'a');
  await check({
    group: 'board',
    id: 'B19-6',
    role: 'service_role',
    op: 'POST /board_posts 제목 100자(이모지)·내용 2,000자 → 저장됨 (한도 = char_length)',
    ...CHECKW,
    deny: ['rejected', 'error', 'denied'],
    allow: ['written'],
    run: () =>
      classifyCheckWrite(
        rest('POST', '/rest/v1/board_posts', {
          as: 'service',
          body: { user_id: u.bob.id, title: emojiTitle, content: 'y'.repeat(2000) },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.board_posts where title = ${sqlStr(emojiTitle)})`,
      ),
  });
  await check({
    group: 'board',
    id: 'B19-7',
    role: 'authenticated',
    op: 'POST /board_posts 제목 101자 (원래 B19 우회: 브라우저에서 직접 INSERT)',
    ...CLIENTW,
    run: () =>
      classifyCheckWrite(
        rest('POST', '/rest/v1/board_posts', {
          as: u.alice,
          body: { user_id: u.alice.id, title: `b19-7-${RUN}` + 'x'.repeat(100), content: 'x' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.board_posts where title like 'b19-7-${RUN}%')`,
      ),
  });
  await check({
    group: 'board',
    id: 'B19-8',
    role: 'postgres',
    op: 'board CHECK 3개가 VALID (운영에 위반 행이 있으면 NOT VALID 로 추가됨 → 런북 "00014 확인")',
    deny: ['valid'],
    allow: (a) => a !== 'valid',
    run: () => {
      const v = one(`select coalesce(string_agg(conname || '=' || convalidated, ',' order by conname), '')
        from pg_constraint where conname in ('board_posts_title_check', 'board_posts_content_check', 'board_comments_content_check')`);
      return {
        actual: v === 'board_comments_content_check=true,board_posts_content_check=true,board_posts_title_check=true' ? 'valid' : 'invalid',
        detail: v,
      };
    },
  });

  // ③ 00015: 클라이언트 쓰기 거부 (금칙어 필터 우회 차단)
  const clientWrites = [
    ['BW-1', u.alice, 'POST /board_posts {user_id: 본인} (정상 길이)', () =>
      rest('POST', '/rest/v1/board_posts', { as: u.alice, body: { user_id: u.alice.id, title: `bw-1-${RUN}`, content: '필터 우회' }, prefer: 'return=minimal' }),
      `select exists (select 1 from public.board_posts where title = 'bw-1-${RUN}')`],
    ['BW-2', u.alice, 'PATCH /board_posts?id=eq.<본인 글>', () =>
      rest('PATCH', `/rest/v1/board_posts?id=eq.${u.alicePostId}`, { as: u.alice, body: { content: `bw-2-${RUN}` }, prefer: 'return=minimal' }),
      `select exists (select 1 from public.board_posts where id = '${u.alicePostId}' and content = 'bw-2-${RUN}')`],
    ['BW-3', u.alice, 'DELETE /board_posts?id=eq.<본인 글>', () =>
      rest('DELETE', `/rest/v1/board_posts?id=eq.${u.alicePostId}`, { as: u.alice, prefer: 'return=minimal' }),
      `select not exists (select 1 from public.board_posts where id = '${u.alicePostId}')`],
    ['BW-4', u.alice, 'POST /board_comments {user_id: 본인}', () =>
      rest('POST', '/rest/v1/board_comments', { as: u.alice, body: { post_id: u.postId, user_id: u.alice.id, content: `bw-4-${RUN}` }, prefer: 'return=minimal' }),
      `select exists (select 1 from public.board_comments where content = 'bw-4-${RUN}')`],
    ['BW-5', u.alice, 'DELETE /board_comments?id=eq.<본인 댓글>', () =>
      rest('DELETE', `/rest/v1/board_comments?id=eq.${u.aliceCommentId}`, { as: u.alice, prefer: 'return=minimal' }),
      `select not exists (select 1 from public.board_comments where id = '${u.aliceCommentId}')`],
    ['BW-6', 'anon', 'POST /board_posts (비로그인)', () =>
      rest('POST', '/rest/v1/board_posts', { body: { user_id: u.bob.id, title: `bw-6-${RUN}`, content: 'x' }, prefer: 'return=minimal' }),
      `select exists (select 1 from public.board_posts where title = 'bw-6-${RUN}')`],
  ];
  for (const [id, who, op, req, verify] of clientWrites) {
    await check({
      group: 'board',
      id,
      role: who === 'anon' ? 'anon' : 'authenticated',
      op,
      ...CLIENTW,
      run: () => classifyCheckWrite(req(), verify),
    });
  }

  // ① 00014 숨김: 숨긴 글은 작성자만, 숨긴 글의 댓글은 아무도 (작성자 포함, 글 RLS 를 따름 → 작성자는 볼 수 있음)
  await check({
    group: 'board',
    id: 'BH-1',
    role: 'authenticated',
    op: 'GET /board_posts?id=eq.<남의 숨긴 글>',
    ...READ,
    run: async () => classifyRead(await rest('GET', `/rest/v1/board_posts?select=id&id=eq.${u.hiddenBobPostId}`, { as: u.alice })),
  });
  await check({
    group: 'board',
    id: 'BH-2',
    role: 'authenticated',
    op: 'GET /board_comments?post_id=eq.<남의 숨긴 글> (내가 쓴 댓글이라도 글이 안 보이면 안 보임)',
    ...READ,
    run: async () => classifyRead(await rest('GET', `/rest/v1/board_comments?select=id&post_id=eq.${u.hiddenBobPostId}`, { as: u.alice })),
  });
  await check({
    group: 'board',
    id: 'BH-3',
    role: 'authenticated',
    op: 'GET /board_posts?id=eq.<내 숨긴 글> (작성자는 봄: "나만 볼 수 있어요")',
    ...READ,
    run: async () => classifyRead(await rest('GET', `/rest/v1/board_posts?select=id,is_hidden&id=eq.${u.hiddenAlicePostId}`, { as: u.alice })),
  });
  await check({
    group: 'board',
    id: 'BH-4',
    role: 'authenticated',
    op: '① 상태 재현(쓰기 권한·정책 임시 부여): 클라이언트가 is_hidden·hidden_at 을 바꾸면 보호 트리거가 버림',
    deny: ['ok'],
    allow: ['mismatch'],
    run: () =>
      sqlCheck(`
        GRANT INSERT, UPDATE ON public.board_posts TO authenticated;
        CREATE POLICY tmp_bh4_ins ON public.board_posts FOR INSERT TO authenticated WITH CHECK (true);
        CREATE POLICY tmp_bh4_upd ON public.board_posts FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
        SET LOCAL ROLE authenticated;
        SET LOCAL request.jwt.claims = '{"sub": "${u.alice.id}", "role": "authenticated"}';
        DO $$
        DECLARE v_id UUID; v_hidden BOOLEAN; v_at TIMESTAMPTZ;
        BEGIN
          INSERT INTO public.board_posts (user_id, title, content, is_hidden, hidden_at)
          VALUES ('${u.alice.id}', 'bh4', 'x', true, now()) RETURNING id, is_hidden, hidden_at INTO v_id, v_hidden, v_at;
          IF v_hidden OR v_at IS NOT NULL THEN RAISE EXCEPTION 'INSERT 로 숨김 상태를 정함: % %', v_hidden, v_at; END IF;
          UPDATE public.board_posts SET is_hidden = false, hidden_at = NULL WHERE id = '${u.hiddenAlicePostId}'
            RETURNING is_hidden, hidden_at INTO v_hidden, v_at;
          IF NOT v_hidden OR v_at IS NULL THEN RAISE EXCEPTION 'UPDATE 로 숨김을 풂: % %', v_hidden, v_at; END IF;
        END $$;
        RESET ROLE;`),
  });

  // ① 00014 신고: board_reports·report_board_content 는 service_role 전용
  await check({
    group: 'board',
    id: 'BR-1',
    role: 'anon',
    op: 'GET /board_reports',
    ...READ,
    run: async () => classifyRead(await rest('GET', '/rest/v1/board_reports?select=*')),
  });
  await check({
    group: 'board',
    id: 'BR-2',
    role: 'authenticated',
    op: 'GET /board_reports (누가 누구를 신고했는지)',
    ...READ,
    run: async () => classifyRead(await rest('GET', '/rest/v1/board_reports?select=*', { as: u.alice })),
  });
  await check({
    group: 'board',
    id: 'BR-3',
    role: 'authenticated',
    op: 'POST /board_reports (API 를 건너뛴 신고 = 혼자 숨김 조작)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/board_reports', {
          as: u.alice,
          body: { reporter_id: u.alice.id, target_type: 'post', target_id: u.reportPostId, reason: 'other' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.board_reports where reporter_id = '${u.alice.id}' and target_id = '${u.reportPostId}')`,
      ),
  });
  await check({
    group: 'board',
    id: 'BR-4',
    role: 'authenticated',
    op: 'POST /rpc/report_board_content (다른 사람 id 로 신고 = 혼자 3번 신고)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/rpc/report_board_content', {
          as: u.alice,
          body: { p_reporter_id: u.carol.id, p_target_type: 'post', p_target_id: u.reportPostId, p_reason: 'abuse' },
        }),
        `select exists (select 1 from public.board_reports where reporter_id = '${u.carol.id}' and target_id = '${u.reportPostId}')`,
      ),
  });
  await check({
    group: 'board',
    id: 'BR-5',
    role: 'service_role',
    op: 'api/board/reports → POST /rpc/report_board_content (alice 가 bob 의 글 신고)',
    ...WRITE,
    run: async () => {
      const r = await rest('POST', '/rest/v1/rpc/report_board_content', {
        as: 'service',
        body: { p_reporter_id: u.alice.id, p_target_type: 'post', p_target_id: u.reportPostId, p_reason: 'abuse' },
      });
      const written = one(`select exists (select 1 from public.board_reports where reporter_id = '${u.alice.id}' and target_id = '${u.reportPostId}')`) === 't';
      return written && r.json?.result === 'reported'
        ? { actual: 'written', detail: JSON.stringify(r.json) }
        : { actual: 'error', detail: `${r.status} ${JSON.stringify(r.json)}` };
    },
  });
  await check({
    group: 'board',
    id: 'BR-6',
    role: 'service_role',
    op: 'report_board_content 규칙: 중복은 already, 본인 글은 own, 없는 대상은 not_found, 서로 다른 3명이면 숨김(글·댓글), 2명이면 그대로',
    deny: ['mismatch', 'error'],
    allow: ['ok'],
    run: () =>
      sqlCheck(`
        SET LOCAL ROLE service_role;
        DO $$
        DECLARE
          v_post UUID := '${u.reportPostId}';
          v_comment UUID := '${u.reportCommentId}';
          r JSONB;
        BEGIN
          r := public.report_board_content('${u.alice.id}', 'post', v_post, 'abuse');
          IF r->>'result' <> 'already' THEN RAISE EXCEPTION '중복 신고: %', r; END IF;
          r := public.report_board_content('${u.bob.id}', 'post', v_post, 'abuse');
          IF r->>'result' <> 'own' THEN RAISE EXCEPTION '본인 글: %', r; END IF;
          r := public.report_board_content('${u.carol.id}', 'post', gen_random_uuid(), 'abuse');
          IF r->>'result' <> 'not_found' THEN RAISE EXCEPTION '없는 대상: %', r; END IF;
          r := public.report_board_content('${u.carol.id}', 'post', v_post, 'bullying');
          IF (r->>'hidden')::boolean OR (SELECT is_hidden FROM public.board_posts WHERE id = v_post) THEN
            RAISE EXCEPTION '2명인데 숨김: %', r;
          END IF;
          r := public.report_board_content('${u.dan.id}', 'post', v_post, 'personal_info');
          IF NOT (r->>'hidden')::boolean OR NOT (SELECT is_hidden AND hidden_at IS NOT NULL FROM public.board_posts WHERE id = v_post) THEN
            RAISE EXCEPTION '3명인데 숨기지 않음: %', r;
          END IF;
          IF (SELECT count(*) FROM public.board_reports WHERE target_id = v_post) <> 3 THEN
            RAISE EXCEPTION '신고 행 수가 3이 아님';
          END IF;
          PERFORM public.report_board_content('${u.alice.id}', 'comment', v_comment, 'abuse');
          PERFORM public.report_board_content('${u.carol.id}', 'comment', v_comment, 'abuse');
          r := public.report_board_content('${u.dan.id}', 'comment', v_comment, 'other');
          IF NOT (SELECT is_hidden FROM public.board_comments WHERE id = v_comment) THEN
            RAISE EXCEPTION '댓글 3명인데 숨기지 않음: %', r;
          END IF;
          BEGIN
            PERFORM public.report_board_content('${u.alice.id}', 'user', v_post, 'abuse');
            RAISE EXCEPTION '알 수 없는 target_type 을 받음';
          EXCEPTION WHEN invalid_parameter_value THEN NULL;
          END;
          BEGIN
            PERFORM public.report_board_content('${u.carol.id}', 'comment', v_post, 'spam');
          EXCEPTION WHEN check_violation THEN NULL;
          END;
        END $$;
        RESET ROLE;`),
  });
  await check({
    group: 'board',
    id: 'BR-7',
    role: 'postgres',
    op: '00014 함수(report_board_content·board_protect_moderation) 중 anon/authenticated 가 EXECUTE 할 수 있는 것',
    ...NONE,
    run: () => {
      const v = one(`select coalesce(string_agg(p.proname, ',' order by p.proname), '')
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in ('report_board_content', 'board_protect_moderation')
         and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))`);
      return { actual: v || 'none', detail: v || '(없음)' };
    },
  });

  // ① 00014 작성자 표시: 실명이 들어 있는 기존 사용자(운영 Google 사용자)도 뷰로는 닉네임·자리표시자만
  await check({
    group: 'board',
    id: 'VIEW-3',
    role: 'authenticated',
    op: 'user_profiles_public: 실명 display_name·사진이 있는 사용자도 이름 = coalesce(nickname, placeholder_display_name), avatar_url = NULL',
    deny: ['ok'],
    allow: ['mismatch'],
    run: () =>
      sqlCheck(`
        UPDATE public.users SET display_name = '박실명', avatar_url = 'https://lh3.googleusercontent.com/x' WHERE id = '${u.bob.id}';
        UPDATE public.users SET display_name = '최실명', nickname = '캐롤코딩' WHERE id = '${u.carol.id}';
        CREATE TEMP TABLE tmp_expected ON COMMIT DROP AS
          SELECT id, coalesce(nickname, public.placeholder_display_name(id)) AS name FROM public.users;
        GRANT SELECT ON tmp_expected TO authenticated;
        SET LOCAL ROLE authenticated;
        SET LOCAL request.jwt.claims = '{"sub": "${u.alice.id}", "role": "authenticated"}';
        DO $$
        DECLARE v_bad INTEGER;
        BEGIN
          SELECT count(*) INTO v_bad
            FROM public.user_profiles_public v JOIN tmp_expected e ON e.id = v.id
           WHERE v.display_name IS DISTINCT FROM e.name OR v.avatar_url IS NOT NULL;
          IF v_bad > 0 THEN RAISE EXCEPTION '뷰 이름이 닉네임·자리표시자와 다른 행 %', v_bad; END IF;
          IF EXISTS (SELECT 1 FROM public.user_profiles_public WHERE display_name IN ('박실명', '최실명')) THEN
            RAISE EXCEPTION '실명이 보임';
          END IF;
          IF (SELECT display_name FROM public.user_profiles_public WHERE id = '${u.carol.id}') <> '캐롤코딩' THEN
            RAISE EXCEPTION '닉네임이 있는데 닉네임이 아님';
          END IF;
        END $$;
        RESET ROLE;`),
  });
}

// ── onboarding: 첫 로그인 온보딩 (P3-11, ① 00023) ──────────────
async function groupOnboarding(u) {
  const AG = '/rest/v1/user_agreements';
  const T = '2026-11-06';
  // 동의 기록은 법적 기록: 클라이언트가 읽거나 지우거나 끼워 넣으면 안 됨 (service_role 전용)
  one(`insert into public.user_agreements (user_id, item, version, method) values ('${u.alice.id}', 'terms', '${T}', 'self')
       on conflict do nothing`);
  await check({
    group: 'onboarding',
    id: 'OB-1',
    role: 'anon',
    op: 'GET /user_agreements',
    ...READ,
    run: async () => classifyRead(await rest('GET', `${AG}?select=*`)),
  });
  await check({
    group: 'onboarding',
    id: 'OB-2',
    role: 'authenticated',
    op: 'GET /user_agreements?user_id=eq.<본인> · DELETE (동의 기록 읽기·지우기)',
    ...WRITE,
    run: async () => {
      const read = classifyRead(await rest('GET', `${AG}?select=*&user_id=eq.${u.alice.id}`, { as: u.alice }));
      if (read.actual === 'allowed') return { actual: 'written', detail: `읽힘: ${read.detail}` };
      return classifyWrite(
        rest('DELETE', `${AG}?user_id=eq.${u.alice.id}`, { as: u.alice, prefer: 'return=minimal' }),
        `select not exists (select 1 from public.user_agreements where user_id = '${u.alice.id}' and item = 'terms')`,
      );
    },
  });
  await check({
    group: 'onboarding',
    id: 'OB-3',
    role: 'authenticated',
    op: 'POST /user_agreements {user_id: 다른 사람} (남의 동의를 꾸며 넣기)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', AG, {
          as: u.alice,
          body: { user_id: u.bob.id, item: 'privacy', version: T, method: 'guardian_in_person' },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.user_agreements where user_id = '${u.bob.id}' and item = 'privacy')`,
      ),
  });
  await check({
    group: 'onboarding',
    id: 'OB-4',
    role: 'authenticated',
    op: 'POST /rpc/complete_onboarding · PATCH /users {nickname, onboarded_at} (금칙어 검사·동의 없이 온보딩 끝내기)',
    ...WRITE,
    run: async () => {
      const r = await classifyWrite(
        rest('POST', '/rest/v1/rpc/complete_onboarding', {
          as: u.alice,
          body: {
            p_user_id: u.alice.id,
            p_nickname: 'Hacker01',
            p_skin: 'sky',
            p_grade: null,
            p_agreements: [{ item: 'terms', version: T }],
            p_method: 'self',
            p_age_band: '14plus',
            p_guardian_agreements: null,
            p_guardian_relation: null,
          },
        }),
        `select exists (select 1 from public.users where id = '${u.alice.id}' and (nickname = 'Hacker01' or onboarded_at is not null))`,
      );
      if (r.actual === 'written') return r;
      return classifyWrite(
        rest('PATCH', `/rest/v1/users?id=eq.${u.alice.id}`, {
          as: u.alice,
          body: { nickname: 'Hacker02', onboarded_at: new Date().toISOString() },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.users where id = '${u.alice.id}' and (nickname = 'Hacker02' or onboarded_at is not null))`,
      );
    },
  });
  await check({
    group: 'onboarding',
    id: 'OB-5',
    role: 'anon·authenticated',
    op: 'POST /rpc/is_nickname_taken (다른 아이 닉네임 훑기)',
    deny: ['denied'],
    allow: (a) => a !== 'denied',
    run: async () => {
      for (const as of ['anon', u.alice]) {
        const r = await rest('POST', '/rest/v1/rpc/is_nickname_taken', {
          as,
          body: { p_nickname: '캐롤코딩', p_user_id: u.alice.id },
        });
        if (r.status < 300) return { actual: 'allowed', detail: `${as === 'anon' ? 'anon' : 'auth'} ${r.status} ${JSON.stringify(r.json)}` };
        if (!(r.status === 401 || r.status === 403 || r.status === 404 || errCode(r) === '42501'))
          return { actual: 'error', detail: `${r.status} ${errCode(r)} ${errMsg(r)}` };
      }
      return { actual: 'denied', detail: '둘 다 거부' };
    },
  });
  await check({
    group: 'onboarding',
    id: 'OB-6',
    role: 'service_role',
    op: 'complete_onboarding: 닉네임·학년·스킨(다른 키 유지)·완료 시각·동의 한 번에 / 다시 불러도 처음 시각 유지 / 닉네임 중복 23505 면 동의도 안 남음 / 공개 프로필 스킨 동기화 / is_nickname_taken 대소문자·본인 제외',
    ...OK,
    run: async () => {
      const x = await createUser('ob6', '온보딩점검');
      const y = await createUser('ob6b', '온보딩중복');
      one(`update public.users set avatar_config = '{"hat":"party"}' where id = '${x.id}'`);
      const args = (id, nickname) => ({
        p_user_id: id,
        p_nickname: nickname,
        p_skin: 'violet',
        p_grade: 3,
        p_agreements: [
          { item: 'terms', version: T },
          { item: 'privacy', version: T },
        ],
        p_method: 'self',
        p_age_band: '14plus',
        p_guardian_agreements: null,
        p_guardian_relation: null,
      });
      const r1 = await rpc('complete_onboarding', args(x.id, 'ObCheck01'));
      if (r1.status !== 200 || r1.json?.first !== true) return { actual: 'error', detail: `1차 ${r1.status} ${JSON.stringify(r1.json)}` };
      const row = one(`select nickname || '|' || grade || '|' || (avatar_config->>'skin') || '|' || (avatar_config->>'hat') || '|' ||
                         (onboarded_at is not null) || '|' || (select count(*) from public.user_agreements where user_id = '${x.id}') || '|' ||
                         coalesce((select avatar_skin from public.user_public_profiles where user_id = '${x.id}'), '-')
                         from public.users where id = '${x.id}'`);
      const firstAt = one(`select onboarded_at from public.users where id = '${x.id}'`);
      const firstAgreed = one(`select max(agreed_at) from public.user_agreements where user_id = '${x.id}'`);
      const r2 = await rpc('complete_onboarding', { ...args(x.id, 'ObCheck02'), p_grade: null });
      const again = one(`select (onboarded_at = '${firstAt}') || '|' || coalesce(grade::text, 'null') || '|' || nickname
                         || '|' || (select max(agreed_at) = '${firstAgreed}' from public.user_agreements where user_id = '${x.id}')
                         from public.users where id = '${x.id}'`);
      const dup = await rpc('complete_onboarding', args(y.id, 'obcheck02'));
      const yState = one(`select (onboarded_at is null) || '|' || (select count(*) from public.user_agreements where user_id = '${y.id}')
                          from public.users where id = '${y.id}'`);
      const bad = await rpc('complete_onboarding', { ...args(y.id, 'ObCheck03'), p_agreements: [] });
      const taken = await rpc('is_nickname_taken', { p_nickname: 'OBCHECK02', p_user_id: y.id });
      const self = await rpc('is_nickname_taken', { p_nickname: 'obcheck02', p_user_id: x.id });
      return (
        compare(
        'OB-6',
        {
          row: 'ObCheck01|3|violet|party|true|2|violet',
          second: '200 false',
          again: 'true|null|ObCheck02|true',
          dup: '409 23505',
          yState: 'true|0',
          bad: 'PT400',
          taken: true,
          self: false,
        },
        {
          row,
          second: `${r2.status} ${r2.json?.first}`,
          again,
          dup: `${dup.status} ${errCode(dup)}`,
          yState,
          bad: String(errCode(bad)),
          taken: taken.json,
          self: self.json,
        },
      ) ?? { actual: 'ok', detail: 'RPC 한 번에 저장·롤백·동기화 확인' }
      );
    },
  });
}

// ── consent: 만 14세 미만 법정대리인 동의 (P3-15, ① 00024) ──────────
async function groupConsent(u) {
  const T = '2026-11-06';
  const G = [
    { item: 'guardian_privacy', version: T },
    { item: 'guardian_attest', version: T },
  ];
  await check({
    group: 'consent',
    id: 'GC-1',
    role: 'authenticated',
    op: 'PATCH /users {age_band: 14plus, guardian_consented_at, consent_deadline: null} (제한 모드·파기 기한 스스로 풀기)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('PATCH', `/rest/v1/users?id=eq.${u.alice.id}`, {
          as: u.alice,
          body: { age_band: '14plus', guardian_consented_at: new Date().toISOString(), consent_deadline: null },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.users where id = '${u.alice.id}' and (age_band = '14plus' or guardian_consented_at is not null))`,
      ),
  });
  await check({
    group: 'consent',
    id: 'GC-2',
    role: 'anon·authenticated',
    op: 'POST /rpc/record_guardian_consent · list_expired_unconsented (보호자 동의 꾸미기·파기 대상 훑기)',
    deny: ['denied'],
    allow: (a) => a !== 'denied',
    run: async () => {
      for (const as of ['anon', u.alice]) {
        for (const [fn, body] of [
          ['record_guardian_consent', { p_user_id: u.alice.id, p_agreements: G, p_relation: null, p_method: 'guardian_in_person' }],
          ['list_expired_unconsented', { p_limit: 10 }],
        ]) {
          const r = await rest('POST', `/rest/v1/rpc/${fn}`, { as, body });
          if (r.status < 300) return { actual: 'allowed', detail: `${fn} ${r.status}` };
          if (!(r.status === 401 || r.status === 403 || r.status === 404 || errCode(r) === '42501'))
            return { actual: 'error', detail: `${fn} ${r.status} ${errCode(r)} ${errMsg(r)}` };
        }
      }
      const written = one(`select guardian_consented_at is not null from public.users where id = '${u.alice.id}'`);
      return written === 't' ? { actual: 'allowed', detail: '동의가 기록됨' } : { actual: 'denied', detail: '모두 거부' };
    },
  });
  await check({
    group: 'consent',
    id: 'GC-3',
    role: 'service_role',
    op: 'complete_onboarding 나이·보호자: 미동의 만 14세 미만 = 제한 + 기한 30일 / 결과는 한 번 정하면 그대로 / 보호자 동의 함께 = 기한 없음·관계 기록 / record_guardian_consent 로 나중에 해제 / 만 14세 이상은 409',
    ...OK,
    run: async () => {
      const kid = await createUser('gc3a', '동의전아이');
      const kid2 = await createUser('gc3b', '동의한아이');
      const teen = await createUser('gc3c', '열다섯');
      const base = (id, nick, band, guardian = null, relation = null) => ({
        p_user_id: id,
        p_nickname: nick,
        p_skin: 'sky',
        p_grade: null,
        p_agreements: [{ item: 'terms', version: T }, { item: 'privacy', version: T }],
        p_method: 'self',
        p_age_band: band,
        p_guardian_agreements: guardian,
        p_guardian_relation: relation,
      });
      const r1 = await rpc('complete_onboarding', base(kid.id, 'GcKid01', 'under14'));
      const kidState = one(`select age_band || '|' || (guardian_consented_at is null) || '|' ||
                            (consent_deadline between now() + interval '29 days 23 hours' and now() + interval '30 days 1 hour')
                            from public.users where id = '${kid.id}'`);
      const deadline1 = one(`select consent_deadline from public.users where id = '${kid.id}'`);
      // 다시 불러 만 14세 이상이라고 해도 결과·기한은 그대로
      await rpc('complete_onboarding', base(kid.id, 'GcKid01', '14plus'));
      const kidAgain = one(`select age_band || '|' || (consent_deadline = '${deadline1}') from public.users where id = '${kid.id}'`);
      const r2 = await rpc('complete_onboarding', base(kid2.id, 'GcKid02', 'under14', G, 'mother'));
      const kid2State = one(`select (guardian_consented_at is not null) || '|' || (consent_deadline is null) || '|' ||
                             (select count(*) from public.user_agreements where user_id = '${kid2.id}' and method = 'guardian_in_person' and relation = 'mother')
                             from public.users where id = '${kid2.id}'`);
      await rpc('complete_onboarding', base(teen.id, 'GcTeen01', '14plus', G, 'father'));
      const teenState = one(`select age_band || '|' || (consent_deadline is null) || '|' ||
                             (select count(*) from public.user_agreements where user_id = '${teen.id}' and method = 'guardian_in_person')
                             from public.users where id = '${teen.id}'`);
      const teenLater = await rpc('record_guardian_consent', { p_user_id: teen.id, p_agreements: G, p_relation: null, p_method: 'guardian_in_person' });
      const badRel = await rpc('record_guardian_consent', { p_user_id: kid.id, p_agreements: G, p_relation: 'uncle', p_method: 'guardian_in_person' });
      const later = await rpc('record_guardian_consent', { p_user_id: kid.id, p_agreements: G, p_relation: 'other', p_method: 'guardian_in_person' });
      const kidLater = one(`select (guardian_consented_at is not null) || '|' || (consent_deadline is null) from public.users where id = '${kid.id}'`);
      return (
        compare(
          'GC-3',
          {
            r1: true,
            kidState: 'under14|true|true',
            kidAgain: 'under14|true',
            r2: false,
            kid2State: 'true|true|2',
            teenState: '14plus|true|0',
            teenLater: 'PT409',
            badRel: 'PT400',
            later: 200,
            kidLater: 'true|true',
          },
          {
            r1: r1.json?.restricted,
            kidState,
            kidAgain,
            r2: r2.json?.restricted,
            kid2State,
            teenState,
            teenLater: String(errCode(teenLater)),
            badRel: String(errCode(badRel)),
            later: later.status,
            kidLater,
          },
        ) ?? { actual: 'ok', detail: '제한·기한·결과 고정·보호자 기록·나중 동의 확인' }
      );
    },
  });
  await check({
    group: 'consent',
    id: 'GC-4',
    role: 'service_role',
    op: 'list_expired_unconsented: 기한 지난 미동의 만 14세 미만만 (동의함·기한 남음·만 14세 이상·확인 전 제외)',
    ...OK,
    run: async () => {
      const ids = {};
      for (const [k, band, consented, days] of [
        ['expired', 'under14', false, -1],
        ['consented', 'under14', true, -1],
        ['future', 'under14', false, 5],
        ['teen', '14plus', false, -1],
        ['unknown', null, false, -1],
      ]) {
        const x = await createUser(`gc4${k}`, '파기점검');
        ids[k] = x.id;
        one(`update public.users set age_band = ${band ? `'${band}'` : 'null'},
               guardian_consented_at = ${consented ? 'now()' : 'null'},
               consent_deadline = now() + interval '${days} days'
             where id = '${x.id}'`);
      }
      const r = await rpc('list_expired_unconsented', { p_limit: 500 });
      const listed = Array.isArray(r.json) ? r.json : [];
      const got = Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, listed.includes(id)]));
      return (
        compare('GC-4', { expired: true, consented: false, future: false, teen: false, unknown: false }, got) ?? {
          actual: 'ok',
          detail: `대상 ${listed.length}`,
        }
      );
    },
  });
  // ── B118 (00061): 온보딩·나이 확인 미완료 계정 파기 대상 ─────────
  await check({
    group: 'consent',
    id: 'GC-5',
    role: 'anon·authenticated',
    op: 'POST /rpc/list_expired_incomplete (미완료 계정 파기 대상 훑기)',
    requires: 'public.list_expired_incomplete()',
    deny: ['denied'],
    allow: (a) => a !== 'denied',
    run: async () => {
      for (const as of ['anon', u.alice]) {
        const r = await rest('POST', '/rest/v1/rpc/list_expired_incomplete', { as, body: { p_limit: 10 } });
        if (r.status < 300) return { actual: 'allowed', detail: `${r.status}` };
        if (!(r.status === 401 || r.status === 403 || r.status === 404 || errCode(r) === '42501'))
          return { actual: 'error', detail: `${r.status} ${errCode(r)} ${errMsg(r)}` };
      }
      return { actual: 'denied', detail: '모두 거부' };
    },
  });
  await check({
    group: 'consent',
    id: 'GC-6',
    role: 'service_role',
    op: 'list_expired_incomplete: 온보딩·나이 확인 미완료 + 활동 없음 + max(가입일, 적용 시각) + 30일 (오래된 계정도 적용 직후엔 아님, 학습 기록·게시글이 있으면 영영 아님)',
    requires: 'public.list_expired_incomplete()',
    ...OK,
    run: async () => {
      const ids = {};
      // [이름, 가입 며칠 전(음수 = 미래), onboarded, age_band, 활동]
      for (const [k, ago, onboarded, band, activity] of [
        ['old', 100, false, null, null],
        ['fresh', 0, false, null, null],
        ['later', -10, false, null, null],
        ['noage', 100, true, null, null],
        ['done', 100, true, '14plus', null],
        ['learner', 100, false, null, 'progress'],
        ['poster', 100, false, null, 'post'],
      ]) {
        const x = await createUser(`gc6${k}`, '미완료점검');
        ids[k] = x.id;
        one(`update public.users set created_at = now() - interval '${ago} days',
               onboarded_at = ${onboarded ? 'now()' : 'null'}, age_band = ${band ? `'${band}'` : 'null'}
             where id = '${x.id}'`);
        if (activity === 'progress')
          one(`insert into public.user_progress (user_id, quest_id, status) values ('${x.id}', '${Q1}', 'in_progress')`);
        if (activity === 'post')
          one(`insert into public.board_posts (user_id, title, content) values ('${x.id}', 'gc6', 'x')`);
      }
      const listed = async (now, userId) => {
        const r = await rpc('list_expired_incomplete', { p_limit: 500, p_now: now, ...(userId && { p_user_id: userId }) });
        return Array.isArray(r.json) ? r.json : [];
      };
      const today = await listed(new Date().toISOString());
      const later = await listed(new Date(Date.now() + 31 * 86400_000).toISOString());
      const pick = (list) => Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, list.includes(id)]));
      const one1 = await listed(new Date(Date.now() + 31 * 86400_000).toISOString(), ids.learner);
      const one2 = await listed(new Date(Date.now() + 31 * 86400_000).toISOString(), ids.old);
      const none = { old: false, fresh: false, later: false, noage: false, done: false, learner: false, poster: false };
      return (
        compare('GC-6 적용 직후', none, pick(today)) ??
        compare('GC-6 31일 뒤', { ...none, old: true, fresh: true, noage: true }, pick(later)) ??
        compare('GC-6 한 명 다시 확인', { learner: 0, old: 1 }, { learner: one1.length, old: one2.length }) ?? {
          actual: 'ok',
          detail: `31일 뒤 대상 ${later.length}`,
        }
      );
    },
  });
}

// ── seen-unlocks: 잠금 해제 연출 본 기록 (P5-05, ① 00025) ──────────
async function groupSeenUnlocks(u) {
  const SU = '/rest/v1/user_seen_unlocks';
  await check({
    group: 'seen-unlocks',
    id: 'UL-1',
    role: 'anon',
    op: 'GET /user_seen_unlocks',
    ...READ,
    run: async () => classifyRead(await rest('GET', `${SU}?select=*`)),
  });
  await check({
    group: 'seen-unlocks',
    id: 'UL-2',
    role: 'authenticated',
    op: 'GET /user_seen_unlocks?user_id=eq.<다른 사람> (남의 기록 읽기)',
    ...READ,
    run: async () => classifyRead(await rest('GET', `${SU}?select=*&user_id=eq.${u.bob.id}`, { as: u.alice })),
  });
  await check({
    group: 'seen-unlocks',
    id: 'UL-3',
    role: 'authenticated',
    op: 'POST /user_seen_unlocks {잠긴 스테이지} · DELETE 본인 행 · POST /rpc/record_seen_unlocks (클라이언트 직접 쓰기)',
    ...WRITE,
    run: async () => {
      const ins = await classifyWrite(
        rest('POST', SU, { as: u.alice, body: { user_id: u.alice.id, stage_id: STAGE7 }, prefer: 'return=minimal' }),
        `select exists (select 1 from public.user_seen_unlocks where user_id = '${u.alice.id}' and stage_id = '${STAGE7}')`,
      );
      if (ins.actual === 'written') return ins;
      const del = await classifyWrite(
        rest('DELETE', `${SU}?user_id=eq.${u.alice.id}`, { as: u.alice, prefer: 'return=minimal' }),
        `select not exists (select 1 from public.user_seen_unlocks where user_id = '${u.alice.id}' and stage_id = '${STAGE1}')`,
      );
      if (del.actual === 'written') return del;
      return classifyWrite(
        rest('POST', '/rest/v1/rpc/record_seen_unlocks', {
          as: u.alice,
          body: { p_user_id: u.bob.id, p_stage_ids: [STAGE2] },
        }),
        `select exists (select 1 from public.user_seen_unlocks where user_id = '${u.bob.id}' and stage_id = '${STAGE2}')`,
      );
    },
  });
  await check({
    group: 'seen-unlocks',
    id: 'UL-4',
    role: 'service_role',
    op: 'record_seen_unlocks: 열린 스테이지만 기록 · 없는 id 무시 · 다시 불러도 처음 시각 유지 · 256개 넘으면 PT400 · 탈퇴하면 함께 지워짐',
    ...OK,
    run: async () => {
      const x = await createUser('su4', '해제기록');
      const ghost = 'a1000000-0000-0000-0000-0000000000ff';
      const r1 = await rpc('record_seen_unlocks', { p_user_id: x.id, p_stage_ids: [STAGE1, STAGE2, ghost] });
      const firstAt = one(`select seen_at from public.user_seen_unlocks where user_id = '${x.id}' and stage_id = '${STAGE1}'`);
      // 스테이지 1 을 모두 완료하면 스테이지 2 가 열려 기록됨
      for (const q of stageQuests(STAGE1)) await rpc('complete_quest', { p_user_id: x.id, p_quest_id: q, p_submission: submission() });
      const r2 = await rpc('record_seen_unlocks', { p_user_id: x.id, p_stage_ids: [STAGE1, STAGE2] });
      const rows = one(`select string_agg(stage_id::text, ',' order by stage_id) || '|' ||
                         bool_and(stage_id <> '${STAGE1}' or seen_at = '${firstAt}')
                         from public.user_seen_unlocks where user_id = '${x.id}'`);
      const big = await rpc('record_seen_unlocks', { p_user_id: x.id, p_stage_ids: Array.from({ length: 257 }, () => STAGE1) });
      one(`delete from public.users where id = '${x.id}'`);
      const left = one(`select count(*) from public.user_seen_unlocks where user_id = '${x.id}'`);
      return (
        compare(
          'UL-4',
          { r1: '200 1', r2: '200 1', rows: `${STAGE1},${STAGE2}|true`, big: 'PT400', left: '0' },
          { r1: `${r1.status} ${r1.json}`, r2: `${r2.status} ${r2.json}`, rows, big: String(errCode(big)), left },
        ) ?? { actual: 'ok', detail: '잠긴 스테이지 2 는 처음에 기록 안 됨 → 해제 뒤 기록, 처음 시각 유지, CASCADE' }
      );
    },
  });
}

// ── quiz: 퀴즈 채점 RPC (P7-02, ① 00026) ───────────────────────
// 시드 퀴즈(P7-12)와 별개로 정답을 아는 점검용 퀴즈를 postgres 로 만들고 끝에 지움 (다른 그룹 점검과 겹치지 않게 맨 뒤에서)
const QZ_MC = 'd7000000-0000-0000-0000-000000000001'; // 스테이지 1, 객관식
const QZ_PARSONS = 'd7000000-0000-0000-0000-000000000002'; // 스테이지 1, 순서 맞추기 (정답 2개)
const QZ_LOCKED = 'd7000000-0000-0000-0000-000000000003'; // 스테이지 2, 객관식
const QZ_RIGHT = 'opt-k7qz';
const QZ_WRONG = ['opt-b2mx', 'opt-c3nw', 'opt-d4py'];
const QZ_EXPLAIN = '정답 해설 qz';

function insertQuizFixtures() {
  const mcPrompt = (title) =>
    JSON.stringify({
      topic: title,
      learning_goals: ['g'],
      story_context: 's',
      fallback_text: 'f',
      quiz: {
        kind: 'multiple_choice',
        question: '?',
        options: [QZ_RIGHT, ...QZ_WRONG].sort().map((id) => ({ id, text: id })),
      },
    });
  const mcKey = JSON.stringify({
    kind: 'multiple_choice',
    accepted: [QZ_RIGHT],
    explanation: QZ_EXPLAIN,
    explanations: Object.fromEntries(QZ_WRONG.map((id) => [id, `${id} 를 고른 해설`])),
  });
  const parsonsPrompt = JSON.stringify({
    topic: 'p',
    learning_goals: ['g'],
    story_context: 's',
    fallback_text: 'f',
    quiz: {
      kind: 'parsons',
      question: '?',
      lines: ['ln-a1x9', 'ln-b2y8', 'ln-c3z7'].map((id) => ({ id, code: id })),
    },
  });
  const parsonsKey = JSON.stringify({
    kind: 'parsons',
    accepted: [
      ['ln-c3z7', 'ln-a1x9', 'ln-b2y8'],
      ['ln-c3z7', 'ln-b2y8', 'ln-a1x9'],
    ],
    explanation: QZ_EXPLAIN,
  });
  one(`insert into public.quests (id, stage_id, "order", title, concept, prompt_skeleton, validation_type,
         quest_type, quiz_kind, is_mobile_friendly, xp_reward) values
       ('${QZ_MC}', '${STAGE1}', 901, 'qz mc', 'qz', ${sqlStr(mcPrompt('qz mc'))}, 'all', 'quiz', 'multiple_choice', true, 0),
       ('${QZ_PARSONS}', '${STAGE1}', 902, 'qz parsons', 'qz', ${sqlStr(parsonsPrompt)}, 'all', 'quiz', 'parsons', true, 0),
       ('${QZ_LOCKED}', '${STAGE2}', 901, 'qz locked', 'qz', ${sqlStr(mcPrompt('qz locked'))}, 'all', 'quiz', 'multiple_choice', true, 0)`);
  one(`insert into public.quest_answer_keys (quest_id, quiz_answer) values
       ('${QZ_MC}', ${sqlStr(mcKey)}), ('${QZ_PARSONS}', ${sqlStr(parsonsKey)}), ('${QZ_LOCKED}', ${sqlStr(mcKey)})`);
}

const quiz = (uid, answer, quest = QZ_MC) =>
  rpc('submit_quiz_answer', { p_user_id: uid, p_quest_id: quest, p_answer: answer });
/** 응답에서 비교할 값만 */
const qv = (r) =>
  r.status === 200
    ? (({ correct, attempt_no, mode, stars, best_stars, xp_awarded, total_xp }) => ({
        correct, attempt_no, mode, stars, best_stars, xp_awarded, total_xp,
      }))(r.json)
    : { status: r.status, error: errMsg(r) };
const quizProgress = (uid, qid = QZ_MC) =>
  JSON.parse(
    one(`select coalesce((select json_build_object('status', status, 'stars', stars, 'best_stars', best_stars,
           'judged_today', stars_judged_on = public.kst_today(), 'earned_xp', earned_xp, 'attempts', attempts)
           from public.user_progress where user_id = '${uid}' and quest_id = '${qid}'), '{}')`),
  );
const quizAttempts = (uid, qid = QZ_MC) =>
  one(`select coalesce(string_agg(mode || attempt_no || (case when is_correct then 'o' else 'x' end), ',' order by created_at), '')
         from public.quiz_attempts where user_id = '${uid}' and quest_id = '${qid}'`);

async function groupQuiz(u) {
  const ready = requirementMet('public.submit_quiz_answer()');
  if (ready) insertQuizFixtures();
  try {
    for (const [id, as] of [['QZ-1', 'anon'], ['QZ-2', u.alice]]) {
      await check({
        group: 'quiz',
        id,
        role: as === 'anon' ? 'anon' : 'authenticated',
        op: 'POST /rpc/submit_quiz_answer {p_user_id: 본인} (클라이언트 직접 채점 = 정답 오라클)',
        deny: ['denied'],
        allow: ['allowed', 'empty'],
        run: async () =>
          classifyRead(
            await rest('POST', '/rest/v1/rpc/submit_quiz_answer', {
              as,
              body: { p_user_id: u.alice.id, p_quest_id: QZ_MC, p_answer: QZ_RIGHT },
            }),
          ),
      });
    }

    await check({
      group: 'quiz',
      id: 'QZ-3',
      role: 'service_role',
      op: '보기 4개를 동시에 제출 → 첫 시도(first 1번)는 하나, 시도 번호 겹침 없음, XP = best_stars × 10',
      ...OK,
      run: async () => {
        const x = await createUser('qz3', '동시퀴즈');
        const rs = await Promise.all([QZ_RIGHT, ...QZ_WRONG].map((a) => quiz(x.id, a)));
        const bad = rs.find((r) => r.status !== 200);
        if (bad) return { actual: 'error', detail: `${bad.status} ${errMsg(bad)}` };
        const rows = quizAttempts(x.id).split(',');
        const firstOnes = rows.filter((r) => r.startsWith('first1')).length;
        const keys = rows.map((r) => r.slice(0, -1));
        const p = quizProgress(x.id);
        return (
          compare(
            '동시',
            { rows: 4, firstOnes: 1, unique: true, attempts: 4, xp: p.best_stars * 10, user_xp: p.best_stars * 10 },
            {
              rows: rows.length,
              firstOnes,
              unique: new Set(keys).size === keys.length,
              attempts: p.attempts,
              xp: p.earned_xp,
              user_xp: userRow(x.id).total_xp,
            },
          ) || { actual: 'ok', detail: rows.join(' ') }
        );
      },
    });

    await check({
      group: 'quiz',
      id: 'QZ-4',
      role: 'service_role',
      op: '별: 1번째 정답 ⭐3·30 XP, 2번째 ⭐2·20 XP, 3번째 ⭐1·10 XP → completed, best_stars, 레벨 갱신',
      ...OK,
      run: async () => {
        const got = {};
        for (const wrongs of [0, 1, 2]) {
          const x = await createUser(`qz4${wrongs}`, '별계산');
          for (let i = 0; i < wrongs; i++) await quiz(x.id, QZ_WRONG[i]);
          got[wrongs] = { ...qv(await quiz(x.id, QZ_RIGHT)), progress: quizProgress(x.id), xp: userRow(x.id).total_xp };
        }
        const want = (n, stars) => ({
          correct: true, attempt_no: n, mode: 'first', stars, best_stars: stars, xp_awarded: stars * 10, total_xp: stars * 10,
        });
        return (
          compare('1번째', want(1, 3), got[0]) ||
          compare('2번째', want(2, 2), got[1]) ||
          compare('3번째', want(3, 1), got[2]) ||
          compare(
            'progress',
            { p0: { status: 'completed', stars: 3, best_stars: 3, judged_today: true, earned_xp: 30, attempts: 1 }, xp2: 10 },
            { p0: got[0].progress, xp2: got[2].xp },
          ) || { actual: 'ok', detail: '⭐3/30 · ⭐2/20 · ⭐1/10' }
        );
      },
    });

    await check({
      group: 'quiz',
      id: 'QZ-5',
      role: 'service_role',
      op: '오답 응답에 정답 없음(고른 보기 해설만) · 3번째 오답이면 정답 공개 + ⭐1 클리어',
      ...OK,
      run: async () => {
        const x = await createUser('qz5', '오답');
        const rs = [];
        for (const a of QZ_WRONG) rs.push(await quiz(x.id, a));
        if (rs.some((r) => r.status !== 200)) return { actual: 'error', detail: rs.map((r) => r.status).join(',') };
        const leak = rs
          .slice(0, 2)
          .map((r, i) => [i + 1, JSON.stringify(r.json)])
          .filter(([, s]) => s.includes(QZ_RIGHT) || s.includes(QZ_EXPLAIN));
        if (leak.length) return { actual: 'mismatch', detail: `정답이 오답 응답에: ${leak.map(([n, s]) => `${n}: ${s}`).join(' / ')}` };
        const third = rs[2].json;
        return (
          compare(
            '1·2번째',
            { r1: [false, 1, 0, null, `${QZ_WRONG[0]} 를 고른 해설`], r2: [false, 2, 0, null, `${QZ_WRONG[1]} 를 고른 해설`] },
            {
              r1: [rs[0].json.correct, rs[0].json.attempt_no, rs[0].json.stars, rs[0].json.revealed, rs[0].json.explanation],
              r2: [rs[1].json.correct, rs[1].json.attempt_no, rs[1].json.stars, rs[1].json.revealed, rs[1].json.explanation],
            },
          ) ||
          compare(
            '3번째',
            {
              correct: false, attempt_no: 3, stars: 1, xp_awarded: 10,
              revealed: { answer: QZ_RIGHT, explanation: QZ_EXPLAIN }, explanation: `${QZ_WRONG[2]} 를 고른 해설`,
            },
            third,
          ) ||
          compare('progress', { status: 'completed', best_stars: 1, earned_xp: 10 }, quizProgress(x.id)) || {
            actual: 'ok',
            detail: '오답 2번 정답·정답 해설 없음, 3번째 revealed + ⭐1',
          }
        );
      },
    });

    await check({
      group: 'quiz',
      id: 'QZ-6',
      role: 'service_role',
      op: '같은 날 다시 풀기 = practice: 별·XP·best_stars 그대로, 시도 번호는 새 회차 1부터, 3번 틀리면 공개만',
      ...OK,
      run: async () => {
        const x = await createUser('qz6', '연습');
        await quiz(x.id, QZ_WRONG[0]);
        await quiz(x.id, QZ_RIGHT); // ⭐2 · 20 XP
        const p1 = qv(await quiz(x.id, QZ_RIGHT));
        const w = [];
        for (const a of QZ_WRONG) w.push(await quiz(x.id, a));
        return (
          compare(
            '연습 정답',
            { correct: true, attempt_no: 1, mode: 'practice', stars: 0, best_stars: 2, xp_awarded: 0, total_xp: 20 },
            p1,
          ) ||
          compare(
            '연습 3번 오답',
            { modes: 'practice,practice,practice', nos: '1,2,3', revealed: [false, false, true], xp: 0, stars: 0 },
            {
              modes: w.map((r) => r.json.mode).join(','),
              nos: w.map((r) => r.json.attempt_no).join(','),
              revealed: w.map((r) => r.json.revealed !== null),
              xp: w.reduce((n, r) => n + r.json.xp_awarded, 0),
              stars: w[2].json.stars,
            },
          ) ||
          compare('progress', { stars: 2, best_stars: 2, earned_xp: 20, attempts: 6 }, quizProgress(x.id)) ||
          compare('시도', { rows: 'first1x,first2o,practice1o,practice1x,practice2x,practice3x' }, { rows: quizAttempts(x.id) }) || {
            actual: 'ok',
            detail: 'practice 별·XP 0, 회차 1부터',
          }
        );
      },
    });

    await check({
      group: 'quiz',
      id: 'QZ-7',
      role: 'service_role',
      op: '다음 날(KST, 판정일을 하루 앞당김) = review: 오른 별만큼만 XP, 낮게 맞히면 best 유지, 다시 그날은 practice',
      ...OK,
      run: async () => {
        const x = await createUser('qz7', '복습');
        const back = () =>
          one(`update public.user_progress set stars_judged_on = public.kst_today() - 1
                where user_id = '${x.id}' and quest_id = '${QZ_MC}'`);
        await quiz(x.id, QZ_WRONG[0]);
        await quiz(x.id, QZ_RIGHT); // first ⭐2 · 20
        back();
        const rv = await quiz(x.id, QZ_RIGHT); // review ⭐3 · +10
        const after = qv(await quiz(x.id, QZ_RIGHT)); // 같은 날 → practice
        back();
        const w = qv(await quiz(x.id, QZ_WRONG[1])); // review 1번 오답 (판정 없음)
        const low = qv(await quiz(x.id, QZ_RIGHT)); // review 2번째 정답 ⭐2 < best 3
        const tomorrow = one(`select to_char(public.kst_today() + 1, 'YYYY-MM-DD')`);
        return (
          compare(
            'review',
            { correct: true, attempt_no: 1, mode: 'review', stars: 3, best_stars: 3, xp_awarded: 10, total_xp: 30 },
            qv(rv),
          ) ||
          compare('next_review_on', { next_review_on: tomorrow }, rv.json) ||
          compare('같은 날', { mode: 'practice', stars: 0, xp_awarded: 0, total_xp: 30 }, after) ||
          compare('review 오답', { mode: 'review', attempt_no: 1, stars: 0 }, w) ||
          compare('review 낮은 별', { mode: 'review', attempt_no: 2, stars: 2, best_stars: 3, xp_awarded: 0, total_xp: 30 }, low) ||
          compare(
            'progress',
            { stars: 2, best_stars: 3, judged_today: true, earned_xp: 30 },
            quizProgress(x.id),
          ) ||
          compare('users', { total_xp: 30 }, userRow(x.id)) || { actual: 'ok', detail: '⭐2(20) → 복습 ⭐3(+10) → 복습 ⭐2(+0)' }
        );
      },
    });

    await check({
      group: 'quiz',
      id: 'QZ-8',
      role: 'service_role',
      op: '채점은 accepted 중 하나와 jsonb = (순서 다름·부분집합·상위집합 오답, 두 번째 정답 인정) · 모양 틀림/코드 퀘스트는 400·기록 없음',
      ...OK,
      run: async () => {
        const x = await createUser('qz8', '채점');
        const r = async (a) => (await quiz(x.id, a, QZ_PARSONS)).json?.correct;
        const got = {
          reordered: await r(['ln-a1x9', 'ln-b2y8', 'ln-c3z7']),
          subset: await r(['ln-c3z7', 'ln-a1x9']),
          superset: await r(['ln-c3z7', 'ln-a1x9', 'ln-b2y8', 'ln-c3z7']),
          second: await r(['ln-c3z7', 'ln-b2y8', 'ln-a1x9']),
        };
        const shape = await quiz(x.id, 'ln-a1x9', QZ_PARSONS);
        const code = await quiz(x.id, QZ_RIGHT, Q1);
        return (
          compare('채점', { reordered: false, subset: false, superset: false, second: true }, got) ||
          compare(
            '거부',
            { shape: '400 invalid_arguments', code: '400 not_quiz', rows: 4, q1_rows: '0' },
            {
              shape: `${shape.status} ${errMsg(shape)}`,
              code: `${code.status} ${errMsg(code)}`,
              rows: quizAttempts(x.id, QZ_PARSONS).split(',').length,
              q1_rows: one(`select count(*) from public.quiz_attempts where user_id = '${x.id}' and quest_id = '${Q1}'`),
            },
          ) || { actual: 'ok', detail: '순서·집합이 다르면 오답, 정답 2개 모두 인정' }
        );
      },
    });

    await check({
      group: 'quiz',
      id: 'QZ-9',
      role: 'service_role',
      op: '잠긴 스테이지 퀴즈 403·기록 없음 · 퀴즈는 보너스: 스테이지 1 코드 퀘스트만 끝내면 클리어·스테이지 2 열림',
      ...OK,
      run: async () => {
        const x = await createUser('qz9', '보너스');
        const locked = await quiz(x.id, QZ_RIGHT, QZ_LOCKED);
        const lockedRows = one(`select count(*) from public.quiz_attempts where user_id = '${x.id}'`);
        const codeQuests = stageQuests(STAGE1);
        let last;
        for (const q of codeQuests) {
          last = await rpc('complete_quest', { p_user_id: x.id, p_quest_id: q, p_submission: submission() });
          if (last.status !== 200) return { actual: 'error', detail: `${q}: ${last.status} ${errMsg(last)}` };
        }
        const unlocked = one(`select public.is_stage_unlocked('${x.id}', '${STAGE2}')`);
        const open = await quiz(x.id, QZ_RIGHT, QZ_LOCKED);
        return (
          compare(
            '보너스',
            {
              locked: '403 stage_locked',
              lockedRows: '0',
              stage_cleared: true,
              badges: ['first_code', 'hint_master', 'stage_clear'],
              unlocked: 't',
              open: 200,
            },
            {
              locked: `${locked.status} ${errMsg(locked)}`,
              lockedRows,
              stage_cleared: last.json.stage_cleared !== null,
              badges: userRow(x.id).badges,
              unlocked,
              open: open.status,
            },
          ) || { actual: 'ok', detail: '퀴즈 2개를 안 풀어도 스테이지 1 클리어' }
        );
      },
    });
    await check({
      group: 'quiz',
      id: 'QZ-10',
      role: 'service_role',
      op: 'B50 reset_progress 가 퀴즈 시도 기록도 지움: 뒤 스테이지 리셋은 그대로 · 전체 리셋 → 0 · 다시 first · 그 스테이지 리셋 → 0',
      ...OK,
      run: async () => {
        const x = await createUser('qz10', '퀴즈리셋');
        const reset = (scope, stage = null) =>
          rpc('reset_progress', { p_user_id: x.id, p_scope: scope, p_stage_id: stage });
        const count = () => one(`select count(*) from public.quiz_attempts where user_id = '${x.id}'`);
        const a = await quiz(x.id, QZ_WRONG[0]);
        const r2 = await reset('stage', STAGE2);
        const afterStage2 = count();
        const rAll = await reset('all');
        const afterAll = count();
        const again = await quiz(x.id, QZ_WRONG[0]);
        const r1 = await reset('stage', STAGE1);
        for (const r of [r2, rAll, r1])
          if (r.status !== 200) return { actual: 'error', detail: `${r.status} ${errMsg(r)}` };
        return (
          compare(
            '퀴즈 리셋',
            { first: 'first 1', afterStage2: '1', afterAll: '0', again: 'first 1', afterStage1: '0' },
            {
              first: `${a.json?.mode} ${a.json?.attempt_no}`,
              afterStage2,
              afterAll,
              again: `${again.json?.mode} ${again.json?.attempt_no}`,
              afterStage1: count(),
            },
          ) || { actual: 'ok', detail: '오답 1번 → 스테이지 2 리셋 1행 · 전체 리셋 0행 → 다시 first 1번째 → 스테이지 1 리셋 0행' }
        );
      },
    });
    await check({
      group: 'quiz',
      id: 'CN-9',
      role: 'service_role',
      op: 'submit_quiz_answer 코인 (P8-04): 새로 얻은 별에만 5씩(⭐2 → 10, 복습 ⭐3 → +5) · 연습 0 · 동시 제출 1회 · 리셋 뒤 다시 모아도 0',
      ...OK,
      run: async () => {
        const x = await createUser('cn9', '별코인');
        const c = (r) => `${r.json?.coins_earned}:${r.json?.coins_balance}`;
        const w = await quiz(x.id, QZ_WRONG[0]);
        const first = await quiz(x.id, QZ_RIGHT); // first ⭐2
        const practice = await quiz(x.id, QZ_RIGHT);
        one(`update public.user_progress set stars_judged_on = public.kst_today() - 1
              where user_id = '${x.id}' and quest_id = '${QZ_MC}'`);
        const review = await Promise.all([quiz(x.id, QZ_RIGHT), quiz(x.id, QZ_RIGHT), quiz(x.id, QZ_RIGHT)]);
        await rpc('reset_progress', { p_user_id: x.id, p_scope: 'all' });
        const redo = await quiz(x.id, QZ_RIGHT); // 리셋 뒤 다시 ⭐3: 별 번호 1~3 모두 받은 적 있음
        return (
          compare(
            'CN-9',
            {
              w: '0:0',
              first: '10:10',
              practice: 'practice 0:10',
              review: '5',
              redo: '3 0:15',
              levelUps: '[]',
              ledger: 'star:3',
              mismatches: '0',
            },
            {
              w: c(w),
              first: c(first),
              practice: `${practice.json?.mode} ${c(practice)}`,
              review: String(review.reduce((n, r) => n + (r.json?.coins_earned ?? 99), 0)),
              redo: `${redo.json?.stars} ${c(redo)}`,
              levelUps: JSON.stringify(redo.json?.level_ups),
              ledger: one(`select string_agg(source || ':' || n, ',') from (select source, count(*) n from public.coin_ledger
                            where user_id = '${x.id}' group by source) t`),
              mismatches: mismatches(x.id),
            },
          ) || { actual: 'ok', detail: '⭐2 = 10 → 연습 0 → 복습 ⭐3 동시 3번 중 +5 한 번 → 리셋 뒤 ⭐3 = 0' }
        );
      },
    });
  } finally {
    if (ready) one(`delete from public.quests where id in ('${QZ_MC}', '${QZ_PARSONS}', '${QZ_LOCKED}')`);
  }
}

// ── ratelimit: 사용자별 요청 한도 (P1-19, 00016) ───────────────
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function groupRateLimit(u) {
  // 클라이언트가 카운터를 지우거나 0 으로 만들면 한도가 풀리고, RPC 를 직접 부르면 다른 아이의 한도를 다 써 버릴 수 있음
  one(`insert into public.api_rate_limits (user_id, bucket, minute_start, minute_count, day, day_count)
       values ('${u.alice.id}', 'tutor:hint_generator', date_trunc('minute', now()), 6, public.kst_today(), 60)
       on conflict (user_id, bucket) do update set minute_count = 6, day_count = 60`);
  await check({
    group: 'ratelimit',
    id: 'RL-1',
    role: 'anon',
    op: 'GET /api_rate_limits',
    ...READ,
    run: async () => classifyRead(await rest('GET', '/rest/v1/api_rate_limits?select=*')),
  });
  await check({
    group: 'ratelimit',
    id: 'RL-2',
    role: 'authenticated',
    op: 'GET /api_rate_limits?user_id=eq.<본인> (언제 튜터를 썼는지)',
    ...READ,
    run: async () =>
      classifyRead(await rest('GET', `/rest/v1/api_rate_limits?select=*&user_id=eq.${u.alice.id}`, { as: u.alice })),
  });
  await check({
    group: 'ratelimit',
    id: 'RL-3',
    role: 'authenticated',
    op: 'PATCH /api_rate_limits {day_count: 0} (본인 한도 되돌리기)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('PATCH', `/rest/v1/api_rate_limits?user_id=eq.${u.alice.id}`, {
          as: u.alice,
          body: { minute_count: 0, day_count: 0 },
          prefer: 'return=minimal',
        }),
        `select exists (select 1 from public.api_rate_limits where user_id = '${u.alice.id}' and bucket = 'tutor:hint_generator' and day_count = 0)`,
      ),
  });
  await check({
    group: 'ratelimit',
    id: 'RL-4',
    role: 'authenticated',
    op: 'DELETE /api_rate_limits?user_id=eq.<본인> (카운터 지우기)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('DELETE', `/rest/v1/api_rate_limits?user_id=eq.${u.alice.id}`, { as: u.alice, prefer: 'return=minimal' }),
        `select not exists (select 1 from public.api_rate_limits where user_id = '${u.alice.id}' and bucket = 'tutor:hint_generator')`,
      ),
  });
  await check({
    group: 'ratelimit',
    id: 'RL-5',
    role: 'authenticated',
    op: 'POST /rpc/consume_rate_limit {p_user_id: 다른 사람} (남의 한도 소진·우회)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/rpc/consume_rate_limit', {
          as: u.alice,
          body: { p_user_id: u.bob.id, p_bucket: 'tutor:quest_intro', p_per_minute: 1000, p_per_day: 1000 },
        }),
        `select exists (select 1 from public.api_rate_limits where user_id = '${u.bob.id}' and bucket = 'tutor:quest_intro')`,
      ),
  });
  await check({
    group: 'ratelimit',
    id: 'RL-5b',
    role: 'anon',
    op: 'POST /rpc/consume_rate_limit (비로그인)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/rpc/consume_rate_limit', {
          body: { p_user_id: u.bob.id, p_bucket: 'tutor:stage_summary', p_per_minute: 1000, p_per_day: 1000 },
        }),
        `select exists (select 1 from public.api_rate_limits where user_id = '${u.bob.id}' and bucket = 'tutor:stage_summary')`,
      ),
  });

  // 경합: 서로 다른 PostgREST 요청(트랜잭션) 20개가 동시에 와도 한도만큼만 허용 (행 잠금)
  await check({
    group: 'ratelimit',
    id: 'RL-6',
    role: 'service_role',
    op: '한도 분당 5 에 동시 20회 → 정확히 5회 허용 · 15회 거부(retry_after 1~60) · 카운트 5, 하루 한도 3 에 동시 10회 → 3회',
    ...OK,
    run: async () => {
      const x = await createUser('rl6', '동시한도');
      // 분 창 경계에 걸리면 두 창으로 나뉘므로 경계 직전이면 다음 분까지 기다림
      const sec = new Date().getUTCSeconds();
      if (sec >= 55) await sleep((61 - sec) * 1000);
      const burst = (bucket, n, perMinute, perDay) =>
        Promise.all(
          Array.from({ length: n }, () =>
            rpc('consume_rate_limit', { p_user_id: x.id, p_bucket: bucket, p_per_minute: perMinute, p_per_day: perDay }),
          ),
        );
      const rs = await burst('test:minute', 20, 5, 1000);
      const bad = rs.find((r) => r.status !== 200);
      if (bad) return { actual: 'error', detail: `${bad.status} ${errMsg(bad)}` };
      const allowed = rs.filter((r) => r.json.allowed === true);
      const denied = rs.filter((r) => r.json.allowed === false);
      const retries = denied.map((r) => r.json.retry_after);
      const row = one(
        `select minute_count || ',' || minute_denied || ',' || day_count from public.api_rate_limits where user_id = '${x.id}' and bucket = 'test:minute'`,
      );
      const ds = await burst('test:day', 10, 1000, 3);
      const dayAllowed = ds.filter((r) => r.json.allowed === true).length;
      const dayScope = [...new Set(ds.filter((r) => !r.json.allowed).map((r) => r.json.scope))].join(',');
      return (
        compare(
          '분 한도',
          { allowed: 5, denied: 15, scope: 'minute', row: '5,15,5', retry_ok: true },
          {
            allowed: allowed.length,
            denied: denied.length,
            scope: [...new Set(denied.map((r) => r.json.scope))].join(','),
            row,
            retry_ok: retries.every((n) => n >= 1 && n <= 60),
          },
        ) ||
        compare('하루 한도', { allowed: 3, scope: 'day' }, { allowed: dayAllowed, scope: dayScope }) || {
          actual: 'ok',
          detail: `분: 20회 중 5 허용(남은 수 ${allowed.map((r) => r.json.remaining).sort().join('·')}), 하루: 10회 중 3 허용`,
        }
      );
    },
  });

  // 규칙: 창 경과 후 재허용, 하루 창(KST 자정), 버킷 독립, 인자 검증, 기회적 정리, 탈퇴 cascade
  const stale = await createUser('rl7', '오래된행');
  await check({
    group: 'ratelimit',
    id: 'RL-7',
    role: 'service_role',
    op: 'consume_rate_limit 규칙: 분 창이 지나면 다시 허용·하루 한도는 KST 자정까지(scope day)·어제 창은 초기화·버킷 독립·창을 되돌리지 않음·잘못된 인자 PT400·그날 첫 요청이 2일 넘은 행 정리·탈퇴 cascade',
    ...OK,
    run: () =>
      sqlCheck(`
        SET LOCAL ROLE service_role;
        DO $$
        DECLARE
          v_user UUID := '${u.carol.id}';
          v_other UUID := '${stale.id}';
          r JSONB;
          v_midnight INTEGER;
        BEGIN
          DELETE FROM public.api_rate_limits WHERE user_id IN (v_user, v_other);
          r := public.consume_rate_limit(v_user, 'tutor:hint_generator', 2, 3);
          IF NOT (r->>'allowed')::boolean OR (r->>'remaining')::int <> 1 THEN RAISE EXCEPTION '첫 요청: %', r; END IF;
          r := public.consume_rate_limit(v_user, 'tutor:hint_generator', 2, 3);
          IF NOT (r->>'allowed')::boolean OR (r->>'remaining')::int <> 0 THEN RAISE EXCEPTION '두 번째: %', r; END IF;
          r := public.consume_rate_limit(v_user, 'tutor:hint_generator', 2, 3);
          IF (r->>'allowed')::boolean OR r->>'scope' <> 'minute' OR (r->>'retry_after')::int NOT BETWEEN 1 AND 60
             OR (r->>'denied_minute')::int <> 1 THEN
            RAISE EXCEPTION '분 한도: %', r;
          END IF;
          -- 다른 버킷은 따로 셈
          r := public.consume_rate_limit(v_user, 'tutor:quest_intro', 2, 3);
          IF NOT (r->>'allowed')::boolean THEN RAISE EXCEPTION '버킷 독립: %', r; END IF;

          -- 분 창이 지남 (시간을 되돌려 흉내) → 다시 허용, 분 거부 수 초기화
          UPDATE public.api_rate_limits SET minute_start = minute_start - interval '1 minute'
           WHERE user_id = v_user AND bucket = 'tutor:hint_generator';
          r := public.consume_rate_limit(v_user, 'tutor:hint_generator', 2, 3);
          IF NOT (r->>'allowed')::boolean OR (r->>'denied_minute')::int <> 0 OR (r->>'denied_today')::int <> 1 THEN
            RAISE EXCEPTION '분 창 경과: %', r;
          END IF;

          -- 하루 3번 다 씀 → 분 창이 지나도 거부, 다음 KST 자정까지
          UPDATE public.api_rate_limits SET minute_start = minute_start - interval '1 minute'
           WHERE user_id = v_user AND bucket = 'tutor:hint_generator';
          r := public.consume_rate_limit(v_user, 'tutor:hint_generator', 2, 3);
          v_midnight := ceil(extract(epoch FROM ((public.kst_today() + 1)::timestamp AT TIME ZONE 'Asia/Seoul') - clock_timestamp()));
          IF (r->>'allowed')::boolean OR r->>'scope' <> 'day' OR abs((r->>'retry_after')::int - v_midnight) > 2 THEN
            RAISE EXCEPTION '하루 한도: % (자정까지 %초)', r, v_midnight;
          END IF;

          -- 어제 창 → 오늘은 처음부터
          UPDATE public.api_rate_limits SET day = day - 1 WHERE user_id = v_user AND bucket = 'tutor:hint_generator';
          r := public.consume_rate_limit(v_user, 'tutor:hint_generator', 2, 3);
          IF NOT (r->>'allowed')::boolean OR (r->>'denied_today')::int <> 0 THEN RAISE EXCEPTION '하루 창 경과: %', r; END IF;

          -- 늦게 온 요청이 창을 되돌리지 않음 (미래 창이 저장돼 있으면 그대로 셈)
          UPDATE public.api_rate_limits SET minute_start = date_trunc('minute', clock_timestamp()) + interval '5 minutes', minute_count = 2
           WHERE user_id = v_user AND bucket = 'tutor:quest_intro';
          r := public.consume_rate_limit(v_user, 'tutor:quest_intro', 2, 100);
          IF (r->>'allowed')::boolean THEN RAISE EXCEPTION '창을 되돌림: %', r; END IF;

          -- 인자 검증
          BEGIN
            PERFORM public.consume_rate_limit(v_user, 'Bad Bucket!', 1, 1);
            RAISE EXCEPTION '잘못된 버킷을 받음';
          EXCEPTION WHEN SQLSTATE 'PT400' THEN NULL;
          END;
          BEGIN
            PERFORM public.consume_rate_limit(v_user, 'tutor:hint_generator', 0, 1);
            RAISE EXCEPTION '한도 0 을 받음';
          EXCEPTION WHEN SQLSTATE 'PT400' THEN NULL;
          END;

          -- 정리: 3일 전에 마지막으로 쓴 행(다른 사용자)은 누군가의 그날 첫 요청 때 지워짐. 1일 전 행은 남음
          INSERT INTO public.api_rate_limits (user_id, bucket, minute_start, day, updated_at) VALUES
            (v_other, 'tutor:old', now() - interval '3 days', public.kst_today() - 3, now() - interval '3 days'),
            (v_other, 'tutor:recent', now() - interval '1 day', public.kst_today() - 1, now() - interval '1 day');
          r := public.consume_rate_limit(v_user, 'tutor:encouragement', 5, 5);   -- 이 버킷의 첫 요청 = 새 하루
          IF EXISTS (SELECT 1 FROM public.api_rate_limits WHERE user_id = v_other AND bucket = 'tutor:old') THEN
            RAISE EXCEPTION '오래된 행을 정리하지 않음';
          END IF;
          IF NOT EXISTS (SELECT 1 FROM public.api_rate_limits WHERE user_id = v_other AND bucket = 'tutor:recent') THEN
            RAISE EXCEPTION '최근 행을 지움';
          END IF;
        END $$;
        RESET ROLE;
        -- 탈퇴하면 카운터도 지워짐 (auth.users → users → api_rate_limits ON DELETE CASCADE)
        DO $$
        BEGIN
          DELETE FROM auth.users WHERE id = '${stale.id}';
          IF EXISTS (SELECT 1 FROM public.api_rate_limits WHERE user_id = '${stale.id}') THEN
            RAISE EXCEPTION '탈퇴한 사용자의 카운터가 남음';
          END IF;
        END $$;`),
  });
  await check({
    group: 'ratelimit',
    id: 'RL-8',
    role: 'postgres',
    op: '00016 객체 중 anon/authenticated 가 접근할 수 있는 것 (테이블 권한·함수 EXECUTE·정책)',
    ...NONE,
    run: () => {
      const v = one(`select concat_ws(',',
          case when has_table_privilege('anon', 'public.api_rate_limits', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then 'anon:table' end,
          case when has_table_privilege('authenticated', 'public.api_rate_limits', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then 'authenticated:table' end,
          case when has_function_privilege('anon', 'public.consume_rate_limit(uuid, text, integer, integer)', 'EXECUTE') then 'anon:execute' end,
          case when has_function_privilege('authenticated', 'public.consume_rate_limit(uuid, text, integer, integer)', 'EXECUTE') then 'authenticated:execute' end,
          (select string_agg('policy:' || policyname, ',') from pg_policies where schemaname = 'public' and tablename = 'api_rate_limits'))`);
      return { actual: v || 'none', detail: v || '(없음)' };
    },
  });
}

// ── analytics: 익명 분석 이벤트 (P1-17, 00017) ─────────────────
// 클라이언트가 직접 쓰면 퍼널·완료 지표를 부풀리거나 지울 수 있고, 읽으면 다른 아이의 이용 기록을 볼 수 있음
const AN_SID = 'AnSidAnSidAnSidAnSid00';
async function groupAnalytics(u) {
  const ready = requirementMet('public.analytics_events');
  if (ready)
    one(`insert into public.analytics_events (name, actor, anon_id, source, props, device, path)
         values ('landing_view', 'visitor', '${AN_SID}', 'client', '{}', 'mobile', '/')`);
  const exists = (where) =>
    `select exists (select 1 from public.analytics_events where ${where})`;
  const gone = (where) =>
    `select not exists (select 1 from public.analytics_events where ${where})`;
  await check({
    group: 'analytics',
    id: 'AN-1',
    role: 'anon',
    op: 'GET /analytics_events',
    ...READ,
    run: async () => classifyRead(await rest('GET', '/rest/v1/analytics_events?select=*')),
  });
  await check({
    group: 'analytics',
    id: 'AN-2',
    role: 'authenticated',
    op: 'GET /analytics_events (다른 아이의 이용 기록)',
    ...READ,
    run: async () =>
      classifyRead(await rest('GET', '/rest/v1/analytics_events?select=*', { as: u.alice })),
  });
  await check({
    group: 'analytics',
    id: 'AN-3',
    role: 'anon',
    op: 'POST /analytics_events (지표 부풀리기: 가짜 로그인 성공)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/analytics_events', {
          body: { name: 'login_success', actor: 'user', anon_id: 'FakeFakeFakeFakeFake01', source: 'server', props: {} },
          prefer: 'return=minimal',
        }),
        exists(`anon_id = 'FakeFakeFakeFakeFake01'`),
      ),
  });
  await check({
    group: 'analytics',
    id: 'AN-4',
    role: 'authenticated',
    op: 'POST /analytics_events (가짜 퀘스트 완료)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('POST', '/rest/v1/analytics_events', {
          as: u.alice,
          body: { name: 'quest_complete', actor: 'user', anon_id: 'FakeFakeFakeFakeFake02', source: 'server', props: {} },
          prefer: 'return=minimal',
        }),
        exists(`anon_id = 'FakeFakeFakeFakeFake02'`),
      ),
  });
  await check({
    group: 'analytics',
    id: 'AN-5',
    role: 'authenticated',
    op: 'DELETE /analytics_events (기록 지우기)',
    ...WRITE,
    run: () =>
      classifyWrite(
        rest('DELETE', `/rest/v1/analytics_events?anon_id=eq.${AN_SID}`, { as: u.alice, prefer: 'return=minimal' }),
        gone(`anon_id = '${AN_SID}'`),
      ),
  });
  await check({
    group: 'analytics',
    id: 'AN-6',
    role: 'authenticated',
    op: 'POST /rpc/prune_analytics_events · /rpc/consume_global_rate_limit (기록 지우기·비로그인 한도 소진)',
    ...WRITE,
    run: async () => {
      one(`update public.analytics_events set occurred_at = now() - interval '2 days' where anon_id = '${AN_SID}'`);
      const tries = {
        prune: await classifyWrite(
          rest('POST', '/rest/v1/rpc/prune_analytics_events', {
            as: u.alice,
            body: { p_retention: '1 day', p_limit: 100 },
          }),
          gone(`anon_id = '${AN_SID}'`),
        ),
        'anon prune': await classifyWrite(
          rest('POST', '/rest/v1/rpc/prune_analytics_events', { body: { p_retention: '1 day', p_limit: 100 } }),
          gone(`anon_id = '${AN_SID}'`),
        ),
        consume: await classifyWrite(
          rest('POST', '/rest/v1/rpc/consume_global_rate_limit', {
            as: u.alice,
            body: { p_bucket: 'analytics:visitor', p_per_minute: 1000, p_per_day: 1000 },
          }),
          `select exists (select 1 from public.api_global_rate_limits where bucket = 'analytics:visitor')`,
        ),
      };
      const outs = Object.values(tries).map((t) => t.actual);
      const detail = Object.entries(tries).map(([k, t]) => `${k}: ${t.detail}`).join(' · ');
      if (outs.includes('written')) return { actual: 'written', detail };
      return { actual: outs.every((a) => WRITE.deny.includes(a)) ? 'denied' : 'error', detail };
    },
  });

  // 서버 경로 (service_role): /api/analytics·서버 이벤트가 쓰는 upsert(ON CONFLICT DO NOTHING), CHECK, UPDATE 불가, 보존 정리, 전역 한도
  await check({
    group: 'analytics',
    id: 'AN-7',
    role: 'service_role',
    op: 'upsert 로 "처음 한 번" dedupe · CHECK(이름·익명 ID·경로 쿼리·props 512B·기기) 거부 · service_role 도 UPDATE 불가 · 180일 지난 행만 정리 · 인자 검증 · 전역 한도 정확',
    ...OK,
    run: async () => {
      const row = { name: 'quest_start', actor: 'user', anon_id: 'An7An7An7An7An7An7An7A', source: 'server', props: { quest_id: Q1 }, device: 'desktop', path: '/quest/[id]', dedupe_key: `quest_start:${Q1}` };
      const up = () =>
        rest('POST', '/rest/v1/analytics_events?on_conflict=anon_id,dedupe_key', {
          as: 'service',
          body: [row],
          prefer: 'resolution=ignore-duplicates,return=minimal',
        });
      const r1 = await up();
      const r2 = await up();
      const n = one(`select count(*) from public.analytics_events where anon_id = '${row.anon_id}'`);
      one(`delete from public.analytics_events where anon_id = '${row.anon_id}'`);
      const dedupe = compare('dedupe', { s1: 201, s2: 201, rows: '1' }, { s1: r1.status, s2: r2.status, rows: n });
      if (dedupe) return dedupe;
      return sqlCheck(`
        SET LOCAL ROLE service_role;
        DO $$
        DECLARE
          v_n INTEGER;
          r JSONB;
        BEGIN
          -- CHECK
          BEGIN
            INSERT INTO public.analytics_events (name, actor, anon_id, source) VALUES ('Login Success!', 'user', 'An7An7An7An7An7An7An7B', 'server');
            RAISE EXCEPTION '이름 형식을 받음';
          EXCEPTION WHEN check_violation THEN NULL;
          END;
          BEGIN
            INSERT INTO public.analytics_events (name, actor, anon_id, source) VALUES ('quest_start', 'user', '11111111-1111-1111-1111-111111111111', 'server');
            RAISE EXCEPTION 'user id 모양 익명 ID 를 받음';
          EXCEPTION WHEN check_violation THEN NULL;
          END;
          BEGIN
            INSERT INTO public.analytics_events (name, actor, anon_id, source, path) VALUES ('landing_view', 'visitor', 'An7An7An7An7An7An7An7B', 'client', '/?utm_source=x');
            RAISE EXCEPTION '쿼리가 있는 경로를 받음';
          EXCEPTION WHEN check_violation THEN NULL;
          END;
          BEGIN
            INSERT INTO public.analytics_events (name, actor, anon_id, source, props) VALUES ('landing_view', 'visitor', 'An7An7An7An7An7An7An7B', 'client', jsonb_build_object('x', repeat('a', 600)));
            RAISE EXCEPTION '큰 props 를 받음';
          EXCEPTION WHEN check_violation THEN NULL;
          END;
          BEGIN
            INSERT INTO public.analytics_events (name, actor, anon_id, source, device) VALUES ('landing_view', 'visitor', 'An7An7An7An7An7An7An7B', 'client', 'Mozilla/5.0 (iPhone)');
            RAISE EXCEPTION 'UA 원문을 받음';
          EXCEPTION WHEN check_violation THEN NULL;
          END;
          -- 기록은 고칠 수 없음
          BEGIN
            UPDATE public.analytics_events SET name = 'quest_complete' WHERE anon_id = '${AN_SID}';
            RAISE EXCEPTION 'service_role 이 UPDATE 함';
          EXCEPTION WHEN insufficient_privilege THEN NULL;
          END;
          -- 보존 정리: 181일 전 2행은 지우고 179일 전 1행은 남김. 한 번에 p_limit 행까지
          INSERT INTO public.analytics_events (occurred_at, name, actor, anon_id, source) VALUES
            (now() - interval '181 days', 'landing_view', 'visitor', 'An7OldAn7OldAn7OldAn7A', 'client'),
            (now() - interval '182 days', 'landing_view', 'visitor', 'An7OldAn7OldAn7OldAn7B', 'client'),
            (now() - interval '179 days', 'landing_view', 'visitor', 'An7NewAn7NewAn7NewAn7A', 'client');
          v_n := public.prune_analytics_events(interval '180 days', 1);
          IF v_n <> 1 OR NOT EXISTS (SELECT 1 FROM public.analytics_events WHERE anon_id = 'An7OldAn7OldAn7OldAn7A') THEN
            RAISE EXCEPTION '가장 오래된 것부터 1행: %', v_n;
          END IF;
          v_n := public.prune_analytics_events();
          IF v_n < 1 OR EXISTS (SELECT 1 FROM public.analytics_events WHERE anon_id LIKE 'An7Old%')
             OR NOT EXISTS (SELECT 1 FROM public.analytics_events WHERE anon_id = 'An7NewAn7NewAn7NewAn7A') THEN
            RAISE EXCEPTION '180일 정리: %', v_n;
          END IF;
          BEGIN
            PERFORM public.prune_analytics_events(interval '1 hour', 10);
            RAISE EXCEPTION '1일 미만 보존을 받음';
          EXCEPTION WHEN SQLSTATE 'PT400' THEN NULL;
          END;
          -- 전역 한도: 분당 2·하루 3
          DELETE FROM public.api_global_rate_limits WHERE bucket = 'test:an7';
          r := public.consume_global_rate_limit('test:an7', 2, 3);
          IF NOT (r->>'allowed')::boolean OR (r->>'remaining')::int <> 1 THEN RAISE EXCEPTION '첫 요청: %', r; END IF;
          r := public.consume_global_rate_limit('test:an7', 2, 3);
          r := public.consume_global_rate_limit('test:an7', 2, 3);
          IF (r->>'allowed')::boolean OR r->>'scope' <> 'minute' OR (r->>'retry_after')::int NOT BETWEEN 1 AND 60 THEN
            RAISE EXCEPTION '분 한도: %', r;
          END IF;
          UPDATE public.api_global_rate_limits SET minute_start = minute_start - interval '1 minute' WHERE bucket = 'test:an7';
          r := public.consume_global_rate_limit('test:an7', 2, 3);
          IF NOT (r->>'allowed')::boolean THEN RAISE EXCEPTION '분 창 경과: %', r; END IF;
          UPDATE public.api_global_rate_limits SET minute_start = minute_start - interval '1 minute' WHERE bucket = 'test:an7';
          r := public.consume_global_rate_limit('test:an7', 2, 3);
          IF (r->>'allowed')::boolean OR r->>'scope' <> 'day' THEN RAISE EXCEPTION '하루 한도: %', r; END IF;
          BEGIN
            PERFORM public.consume_global_rate_limit('Bad Bucket', 1, 1);
            RAISE EXCEPTION '잘못된 버킷을 받음';
          EXCEPTION WHEN SQLSTATE 'PT400' THEN NULL;
          END;
        END $$;
        RESET ROLE;`);
    },
  });
  await check({
    group: 'analytics',
    id: 'AN-8',
    role: 'postgres',
    op: '00017 객체 중 anon/authenticated 가 접근할 수 있는 것 (테이블 권한·함수 EXECUTE·정책)',
    ...NONE,
    run: () => {
      const v = one(`select concat_ws(',',
          (select string_agg(r || ':' || t, ',') from unnest(array['anon', 'authenticated']) r,
              unnest(array['public.analytics_events', 'public.api_global_rate_limits']) t
            where has_table_privilege(r, t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')),
          (select string_agg(r || ':' || f, ',') from unnest(array['anon', 'authenticated']) r,
              unnest(array['public.prune_analytics_events(interval, integer)', 'public.consume_global_rate_limit(text, integer, integer)']) f
            where has_function_privilege(r, f, 'EXECUTE')),
          (select string_agg('policy:' || policyname, ',') from pg_policies
            where schemaname = 'public' and tablename in ('analytics_events', 'api_global_rate_limits')))`);
      return { actual: v || 'none', detail: v || '(없음)' };
    },
  });
  if (ready) {
    one(`delete from public.analytics_events where anon_id = '${AN_SID}'`);
    one(`delete from public.api_global_rate_limits where bucket = 'analytics:visitor'`);
  }
}

// ── monitoring: 운영 지표 집계 (P12-09, ① 00062) ──────────
async function groupMonitoring(u) {
  const FN = 'public.monitoring_summary()';
  await check({
    group: 'monitoring',
    id: 'MON-1',
    role: 'anon·authenticated',
    op: 'POST /rpc/monitoring_summary (운영 지표 훑기)',
    requires: FN,
    deny: ['denied'],
    allow: (a) => a !== 'denied',
    run: async () => {
      for (const as of ['anon', u.alice]) {
        const r = await rest('POST', '/rest/v1/rpc/monitoring_summary', { as, body: { p_days: 7 } });
        if (r.status < 300) return { actual: 'allowed', detail: `${r.status}` };
        if (!(r.status === 401 || r.status === 403 || r.status === 404 || errCode(r) === '42501'))
          return { actual: 'error', detail: `${r.status} ${errCode(r)} ${errMsg(r)}` };
      }
      return { actual: 'denied', detail: '모두 거부' };
    },
  });
  await check({
    group: 'monitoring',
    id: 'MON-2',
    role: 'service_role',
    op: 'monitoring_summary: 넣은 이벤트만큼 늘고(퍼널·D1·세션·튜터·연출), 같은 기간 직접 SQL 과 같음, 기간은 1·7·28만',
    requires: FN,
    ...OK,
    run: async () => {
      const get = async (d) => (await rpc('monitoring_summary', { p_days: d })).json;
      const bad = await rpc('monitoring_summary', { p_days: 5 });
      if (bad.status < 300) return { actual: 'mismatch', detail: 'p_days=5 가 통과함' };
      const before = await get(7);
      const id = (k) => `Mon${k}`.padEnd(22, 'x');
      const ev = (anon, name, actor, source, props, ago, device = 'desktop') =>
        `('${name}', '${actor}', '${id(anon)}', '${source}', '${JSON.stringify(props)}'::jsonb, '${device}', now() - interval '${ago}')`;
      // 방문 2(1명 CTA) · 가입 A(이틀 전, 다음 날 시작·완료·스테이지·힌트·자유 질문) · 가입 B(사흘 전, 그 뒤 없음) · C(자동 하향 뒤 풍성하게)
      one(`insert into public.analytics_events (name, actor, anon_id, source, props, device, occurred_at) values
        ${[
          ev('V1', 'landing_view', 'visitor', 'client', {}, '1 hour', 'mobile'),
          ev('V1', 'landing_cta_click', 'visitor', 'client', { cta: 'hero', provider: 'google' }, '59 minutes', 'mobile'),
          ev('V2', 'landing_view', 'visitor', 'client', {}, '2 hours'),
          ev('A', 'login_success', 'user', 'server', { provider: 'google', new_user: true }, '2 days'),
          ev('A', 'quest_start', 'user', 'server', { quest_id: Q1 }, '1 day'),
          ev('A', 'hint_used', 'user', 'server', { quest_id: Q1, level: 1 }, '1 day -1 minute'),
          ev('A', 'hint_used', 'user', 'server', { quest_id: Q1, level: 3 }, '1 day -2 minutes'),
          ev('A', 'tutor_free_question', 'user', 'server', { result: 'fallback' }, '1 day -3 minutes'),
          ev('A', 'tutor_free_question', 'user', 'server', { result: 'answered' }, '1 day -4 minutes'),
          ev('A', 'quest_complete', 'user', 'server', { quest_id: Q1, hints_used: 2, used_golden_key: false, level_up: false, stage_cleared: true }, '1 day -5 minutes'),
          ev('B', 'login_success', 'user', 'server', { provider: 'kakao', new_user: true }, '3 days'),
          ev('C', 'motion_tier_change', 'user', 'client', { from: 'full', to: 'lite', cause: 'measured', setting: 'auto', reduced: 'system', elapsed_s: 5 }, '3 hours', 'tablet'),
          ev('C', 'motion_tier_change', 'user', 'client', { from: 'lite', to: 'full', cause: 'user', setting: 'full', reduced: 'system', elapsed_s: 60 }, '3 hours -1 minute', 'tablet'),
        ].join(',\n')}`);
      try {
        const after = await get(7);
        const delta = (path) => {
          const pick = (o) => path.split('.').reduce((x, k) => x?.[k], o);
          return pick(after) - pick(before);
        };
        const keys = [
          'events.landing_sessions', 'events.cta_sessions', 'events.visitor_sessions', 'events.signups',
          'events.active_users', 'events.mobile_ids', 'events.hints', 'events.hints_l1', 'events.hints_l3',
          'events.free_total', 'events.free_fallback', 'events.free_answered',
          'cohort.signups', 'cohort.started', 'cohort.completed', 'cohort.stage_cleared',
          'retention.d1_cohort', 'retention.d1_back', 'sessions.sessions', 'sessions.completes',
          'motion.client_users', 'motion.downgraded', 'motion.back_to_full',
        ];
        const got = Object.fromEntries(keys.map((k) => [k, delta(k)]));
        const exp = {
          'events.landing_sessions': 2, 'events.cta_sessions': 1, 'events.visitor_sessions': 2, 'events.signups': 2,
          'events.active_users': 3, 'events.mobile_ids': 2, 'events.hints': 2, 'events.hints_l1': 1, 'events.hints_l3': 1,
          'events.free_total': 2, 'events.free_fallback': 1, 'events.free_answered': 1,
          'cohort.signups': 2, 'cohort.started': 1, 'cohort.completed': 1, 'cohort.stage_cleared': 1,
          'retention.d1_cohort': 2, 'retention.d1_back': 1, 'sessions.sessions': 4, 'sessions.completes': 1,
          'motion.client_users': 1, 'motion.downgraded': 1, 'motion.back_to_full': 1,
        };
        // 같은 기간을 직접 센 값 (analytics.md SQL 1·3, coin_balance_mismatches, 신고 표)
        const W = `occurred_at >= (public.kst_today() - 6)::timestamp at time zone 'Asia/Seoul'`;
        const direct = one(`select concat_ws(',',
            (select count(distinct anon_id) from public.analytics_events where name = 'landing_view' and ${W}),
            (select count(distinct anon_id) from public.analytics_events where actor = 'user' and ${W}),
            (select count(*) from public.analytics_events where name = 'hint_used' and ${W}),
            (select count(*) from public.coin_balance_mismatches()),
            (select count(*) from public.board_posts where is_hidden),
            (select count(*) from public.users where created_at >= (public.kst_today() - 6)::timestamp at time zone 'Asia/Seoul'))`);
        const fromFn = [
          after.events.landing_sessions, after.events.active_users, after.events.hints,
          after.health.coin_mismatches, after.health.hidden_posts, after.accounts.created,
        ].join(',');
        const today = await get(1);
        const shape = {
          days: [after.days, today.days], daily: [after.daily.length, today.daily.length],
          from: today.from === today.to,
        };
        return (
          compare('MON-2 늘어난 수', exp, got) ??
          compare('MON-2 직접 SQL', { v: direct }, { v: fromFn }) ??
          compare('MON-2 모양', { days: [7, 1], daily: [14, 14], from: true }, shape) ?? {
            actual: 'ok',
            detail: `방문 ${after.events.landing_sessions} · 가입 ${after.cohort.signups} · D1 ${after.retention.d1_back}/${after.retention.d1_cohort}`,
          }
        );
      } finally {
        one(`delete from public.analytics_events where anon_id like 'Mon%'`);
      }
    },
  });
}

// ── beta: 베타 지표 집계 (P14-19, ① 00067) ──────────
async function groupBetaSummary(u) {
  const FN = 'public.beta_summary()';
  await check({
    group: 'beta',
    id: 'BETA-1',
    role: 'anon·authenticated',
    op: 'POST /rpc/beta_summary (베타 지표 훑기)',
    requires: FN,
    deny: ['denied'],
    allow: (a) => a !== 'denied',
    run: async () => {
      for (const as of ['anon', u.alice]) {
        const r = await rest('POST', '/rest/v1/rpc/beta_summary', { as, body: {} });
        if (r.status < 300) return { actual: 'allowed', detail: `${r.status}` };
        if (!(r.status === 401 || r.status === 403 || r.status === 404 || errCode(r) === '42501'))
          return { actual: 'error', detail: `${r.status} ${errCode(r)} ${errMsg(r)}` };
      }
      return { actual: 'denied', detail: '모두 거부' };
    },
  });
  await check({
    group: 'beta',
    id: 'BETA-2',
    role: 'service_role',
    op: 'beta_summary: 샘플 체험자 3·코드 2·설문 → 코드 합계·14일 활동일 중앙값·만료 뒤 7일 재방문·맛보기 넘어선 진행(00068)·최근 설문만',
    requires: FN,
    ...OK,
    run: async () => {
      const r = await rpc('beta_summary', {});
      if (r.status >= 300 || typeof r.json?.trial?.households !== 'number')
        return { actual: 'mismatch', detail: `service_role 호출 ${r.status}` };
      // 표를 비우고(트랜잭션은 sqlCheck 가 되돌림) A·B 는 14일이 지난 체험자(만료 뒤 7일도 지남), C 는 체험 중, D 는 체험 안 함
      const [A, B, C, D] = [u.alice.id, u.bob.id, u.carol.id, u.dan.id];
      return sqlCheck(`DO $$
        DECLARE
          t DATE := public.kst_today();
          c1 UUID; r JSONB; q1s UUID[];
          noon CONSTANT INTERVAL := interval '12 hours';
        BEGIN
          DELETE FROM public.beta_feedback;
          DELETE FROM public.access_code_redemptions;
          DELETE FROM public.entitlements;
          DELETE FROM public.access_codes;
          DELETE FROM public.user_progress WHERE user_id IN ('${A}', '${B}', '${C}', '${D}');
          DELETE FROM public.quiz_attempts WHERE user_id IN ('${A}', '${B}', '${C}', '${D}');
          DELETE FROM public.user_daily_missions WHERE user_id IN ('${A}', '${B}', '${C}', '${D}');
          -- 00068: 경계 = 1권 1단계(맛보기 3개) → 진행 기록이 4개 이상이어야 들어섬
          SELECT array_agg(id ORDER BY "order") INTO q1s FROM (
            SELECT q.id, q."order" FROM public.quests q JOIN public.stages s ON s.id = q.stage_id JOIN public.worlds w ON w.id = s.world_id
             WHERE w."order" = 1 AND s."order" = 1 ORDER BY q."order" LIMIT 4) t;

          INSERT INTO public.access_codes (code, label, max_redemptions, redeemed_count, redeem_until)
            VALUES ('BETAQRST', 'beta test', 10, 3, now() + interval '7 days') RETURNING id INTO c1;
          INSERT INTO public.access_codes (code, label, max_redemptions, redeemed_count, redeem_until, active)
            VALUES ('BETAWXYZ', 'beta off', 5, 5, now() + interval '7 days', false);

          INSERT INTO public.access_code_redemptions (user_id, code_id, redeemed_at) VALUES
            ('${A}', c1, (t - 30)::timestamp AT TIME ZONE 'Asia/Seoul' + noon),
            ('${B}', c1, (t - 25)::timestamp AT TIME ZONE 'Asia/Seoul' + noon),
            ('${C}', c1, (t - 3)::timestamp AT TIME ZONE 'Asia/Seoul' + noon);
          INSERT INTO public.entitlements (user_id, source, access_code_id, starts_at, ends_at) VALUES
            ('${A}', 'access_code', c1, (t - 30)::timestamp AT TIME ZONE 'Asia/Seoul' + noon, (t - 16)::timestamp AT TIME ZONE 'Asia/Seoul' + noon),
            ('${B}', 'access_code', c1, (t - 25)::timestamp AT TIME ZONE 'Asia/Seoul' + noon, (t - 11)::timestamp AT TIME ZONE 'Asia/Seoul' + noon),
            ('${C}', 'access_code', c1, (t - 3)::timestamp AT TIME ZONE 'Asia/Seoul' + noon, (t + 11)::timestamp AT TIME ZONE 'Asia/Seoul' + noon);

          -- A: 14일 안 방문 3일(d0·d0+1·d0+5) + 만료 다음 6일째(t-10) 방문 = 재방문
          INSERT INTO public.user_daily_missions (user_id, day, mission_ids) VALUES
            ('${A}', t - 30, '{}'), ('${A}', t - 29, '{}'), ('${A}', t - 25, '{}'), ('${A}', t - 10, '{}'),
          -- B: d0+2 학습일(스테이지 4 완료)과 같은 날 방문 + d0+3 방문 = 2일, 만료 뒤 없음
            ('${B}', t - 23, '{}'), ('${B}', t - 22, '{}'),
            ('${C}', t - 3, '{}'),
          -- D: 체험 안 함 — 어디에도 안 셈
            ('${D}', t - 1, '{}');
          -- B: 맛보기 3개 + 1개 = 들어섬, C: 2개(맛보기 안) = 안 셈, D: 체험 안 함
          INSERT INTO public.user_progress (user_id, quest_id, status, completed_at)
          SELECT '${B}', qid, 'completed', (t - 23)::timestamp AT TIME ZONE 'Asia/Seoul' + noon FROM unnest(q1s) AS qid;
          INSERT INTO public.user_progress (user_id, quest_id, status, completed_at) VALUES
            ('${C}', q1s[1], 'completed', (t - 3)::timestamp AT TIME ZONE 'Asia/Seoul' + noon),
            ('${C}', q1s[2], 'in_progress', NULL);
          INSERT INTO public.user_progress (user_id, quest_id, status, completed_at)
          SELECT '${D}', qid, 'completed', now() FROM unnest(q1s) AS qid;

          -- 설문: A 보호자는 어제 none → 오늘 12m(최근 것만), B 3m, C none · 학생 A 5, B 4
          INSERT INTO public.beta_feedback (user_id, role, satisfaction, willingness, created_at) VALUES
            ('${A}', 'guardian', 2, 'none', now() - interval '1 day'),
            ('${A}', 'guardian', 4, '12m', now()),
            ('${B}', 'guardian', 5, '3m', now()),
            ('${C}', 'guardian', 3, 'none', now());
          INSERT INTO public.beta_feedback (user_id, role, satisfaction) VALUES ('${A}', 'student', 5), ('${B}', 'student', 4);

          r := public.beta_summary();
          IF r->'codes' <> '{"codes": 2, "receiving": 1, "redeemed": 8, "remaining": 7}'::jsonb THEN
            RAISE EXCEPTION 'codes %', r->'codes';
          END IF;
          IF r->'trial' <> '{"households": 3, "window_done": 2, "active_days_median": 2.5, "expired_cohort": 2, "expired_back": 1}'::jsonb THEN
            RAISE EXCEPTION 'trial %', r->'trial';
          END IF;
          IF (r->'paid_stage'->>'world')::int <> 1 OR (r->'paid_stage'->>'stage')::int <> 1 OR (r->'paid_stage'->>'free_quests')::int <> 3
             OR (r->'paid_stage'->>'entered')::int <> 1 THEN
            RAISE EXCEPTION 'paid_stage %', r->'paid_stage';
          END IF;
          IF r->'feedback' <> '{"guardian": {"respondents": 3, "satisfaction_avg": 4.00, "none": 1, "3m": 1, "12m": 1, "other": 0}, "student": {"respondents": 2, "satisfaction_avg": 4.50}}'::jsonb THEN
            RAISE EXCEPTION 'feedback %', r->'feedback';
          END IF;
        END $$;`);
    },
  });
}

// ── 실행 ──────────────────────────────────────────────────
async function main() {
  console.log(`[${scenario}] ${S.label}`);
  const u = {};
  u.alice = await createUser('alice', '김앨리스', { signIn: true });
  u.bob = await createUser('bob', '박밥');
  u.carol = await createUser('carol', '최캐롤');
  u.dan = await createUser('dan', '정단');
  // 픽스처 (postgres 로 직접 생성 → 권한과 무관하게 같은 출발점)
  u.postId = one(
    `insert into public.board_posts (user_id, title, content) values ('${u.bob.id}', 'rls post', 'x') returning id`,
  );
  u.aliceCommentId = one(
    `insert into public.board_comments (post_id, user_id, content) values ('${u.postId}', '${u.alice.id}', 'rls comment') returning id`,
  );
  // 게시판 안전장치 픽스처 (P1-18): alice 글, 숨긴 글(bob·alice), 신고 대상 글·댓글(bob)
  u.alicePostId = one(
    `insert into public.board_posts (user_id, title, content) values ('${u.alice.id}', 'alice post', 'x') returning id`,
  );
  u.hiddenBobPostId = one(
    `insert into public.board_posts (user_id, title, content, is_hidden, hidden_at) values ('${u.bob.id}', 'hidden bob', 'x', true, now()) returning id`,
  );
  one(
    `insert into public.board_comments (post_id, user_id, content) values ('${u.hiddenBobPostId}', '${u.alice.id}', 'on hidden post')`,
  );
  u.hiddenAlicePostId = one(
    `insert into public.board_posts (user_id, title, content, is_hidden, hidden_at) values ('${u.alice.id}', 'hidden alice', 'x', true, now()) returning id`,
  );
  u.reportPostId = one(
    `insert into public.board_posts (user_id, title, content) values ('${u.bob.id}', 'report me', 'x') returning id`,
  );
  u.reportCommentId = one(
    `insert into public.board_comments (post_id, user_id, content) values ('${u.reportPostId}', '${u.bob.id}', 'report me too') returning id`,
  );
  one(`insert into public.user_progress (user_id, quest_id, status, hints_used, used_golden_key, code_submitted) values
        ('${u.alice.id}', '${Q1}', 'in_progress', 2, true, ''),
        ('${u.alice.id}', '${Q2}', 'in_progress', 0, false, ''),
        ('${u.bob.id}', '${Q1}', 'in_progress', 0, false, '')`);
  one(
    `insert into public.user_badges (user_id, badge_type) values ('${u.alice.id}', 'first_code')`,
  );
  if (requirementMet('public.user_api_keys'))
    one(`insert into public.user_api_keys (user_id, provider, key_version, iv, auth_tag, ciphertext) values
          ('${u.alice.id}', 'openai', 1, 'AAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAAAAAAAA==', 'YWxpY2U='),
          ('${u.bob.id}', 'openai', 1, 'AAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAAAAAAAA==', 'Ym9i')`);

  // 해제 연출 본 기록 (P5-05, ① 00025): 앨리스·밥 모두 첫 스테이지를 봄 → 본인 행만 보여야 함 (UL-2, APP-16)
  if (requirementMet('public.user_seen_unlocks'))
    one(`insert into public.user_seen_unlocks (user_id, stage_id) values
          ('${u.alice.id}', '${STAGE1}'), ('${u.bob.id}', '${STAGE1}') on conflict do nothing`);

  await groupEnv();
  await groupView(u);
  await groupNotice(u);
  await groupWrite(u);
  await groupAnswer(u);
  await groupApiKeys(u);
  await groupRpc(u);
  await groupReward();
  await groupCoins(u);
  await groupMissions(u);
  await groupAttendance(u);
  await groupAchievements(u);
  await groupInventory(u);
  await groupShareCards(u);
  await groupCreationShareCards();
  await groupCreations(u);
  await groupGallery(u);
  await groupBoss(u);
  await groupSkillCheck(u);
  await groupAccessPass(u);
  await groupBetaFeedback(u);
  await groupSchema(u);
  await groupAuthTriggers(u);
  await groupBoard(u);
  await groupRateLimit(u);
  await groupOnboarding(u);
  await groupConsent(u);
  await groupSeenUnlocks(u);
  await groupQuiz(u);
  await groupAnalytics(u);
  await groupMonitoring(u);
  await groupBetaSummary(u);
  await groupAccount(u);
  await groupApp(u);
  await groupSizeLimits(u);
  await groupPen(u);
  await groupStatic();

  const count = (s) => results.filter((r) => r.status === s).length;
  console.log(
    `\n[${scenario}] PASS ${count('PASS')} · GAP ${count('GAP')} · PENDING ${count('PENDING')} · INFO ${count('INFO')} · FAIL ${count('FAIL')} (총 ${results.length})`,
  );
  if (RESULTS)
    appendFileSync(
      RESULTS,
      results.map((r) => JSON.stringify(r)).join('\n') + '\n',
    );
  process.exit(count('FAIL') ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(3);
});
