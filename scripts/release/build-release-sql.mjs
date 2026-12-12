#!/usr/bin/env node
// 운영 SQL Editor 붙여넣기용 묶음 파일 생성 (B39, 릴리즈마다)
//
// 릴리즈 런북(docs/release/)의 마이그레이션·콘텐츠 seed 를 실행 순서대로 이어 붙여, 파일마다 BEGIN; … COMMIT; 한 번으로 감쌉니다.
// 하나라도 실패하면 그 파일 전체가 되돌려집니다 (마이그레이션의 자기 검증 예외 포함).
//   v0.4         → release-sql/              1_먼저실행.sql(①) · 2_두번째실행.sql(③ + seed) · 3_선택.sql(00009)   v0.4-runbook.md
//   v0.5-phase2  → release-sql/v0.5-phase2/  1_먼저실행.sql(① 00020)                                            v0.5-runbook.md
//   v0.4-phase3  → release-sql/v0.4-phase3/  1_먼저실행.sql(① 00021·00023·00024) · 2_두번째실행.sql(③ 00022)   v0.4-runbook.md "Phase 3 병합"
//   v0.5-phase5  → release-sql/v0.5-phase5/  1_먼저실행.sql(① 00025)                                            v0.5-runbook.md "Phase 5 병합"
// 새 마이그레이션은 RELEASES 의 그 릴리즈 묶음과 런북 표에 함께 넣습니다. 어느 묶음에도 없으면 오류(단위 테스트가 CI 에서 잡음).
//
// Windows 에서 SQL Editor 에 붙여넣으면 줄바꿈이 모두 CRLF 로 바뀝니다. 마이그레이션·seed 는 CRLF 에 안전하게 써 두었고(B39),
// supabase/tests/run.sh 의 RLS_CRLF=1 이 모든 릴리즈 묶음을 CRLF 로 바꿔 운영 재현 DB 에 RELEASES 순서대로 그대로 적용해 확인합니다.
//
//   node scripts/release/build-release-sql.mjs                         # 모든 릴리즈 → release-sql/ (gitignore)
//   node scripts/release/build-release-sql.mjs --release v0.5-phase2   # 그 릴리즈만 (여러 번 줄 수 있음)
//   node scripts/release/build-release-sql.mjs --out <dir> --crlf      # CRLF 로 씀 (붙여넣기 재현, run.sh 가 사용)
//   … --list                                                           # 쓴 파일 경로만 적용 순서대로 한 줄씩 (run.sh 가 사용)

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MIG = join(REPO, 'supabase/migrations');
const SEED = join(REPO, 'supabase/seed.sql');
// v1.4 기존 회원 legacy 이용권 (P14-22). 날짜는 약관 시행일 한 곳(meta.ts PASS_TERMS_DATE)에서
const LEGACY = join(REPO, 'scripts/release/v1.4-legacy-passes.sql');
const META = join(REPO, 'src/lib/legal/meta.ts');
/** 마이그레이션이 아닌 묶음 부품 */
const EXTRA_PARTS = ['seed', 'legacy'];

/** meta.ts 의 약관 시행일·확정 여부 (TS 를 실행하지 않고 읽음) */
export function passTermsDate(text = readFileSync(META, 'utf8')) {
  const date = /export const PASS_TERMS_DATE = '(\d{4}-\d{2}-\d{2})';/.exec(
    text,
  )?.[1];
  if (!date)
    throw new Error('src/lib/legal/meta.ts 에서 PASS_TERMS_DATE 를 찾지 못함');
  const confirmed = /PASS_TERMS_DATE_CONFIRMED: boolean = true;/.test(text);
  return { date, confirmed };
}

/**
 * 운영 적용 순서대로. `dir` 은 출력 폴더 아래 하위 폴더('' = 바로 아래, v0.4 가 처음 쓰던 자리라 그대로 둠).
 * 묶음의 `parts` 는 런북 표의 순서이고 `stage` 는 마이그레이션 머리 주석의 릴리즈 단계(①=1, ③=3)와 같아야 함.
 * `setup`(선택)은 `BEGIN;` 바로 뒤에 넣는 줄(예: `SET LOCAL lock_timeout`).
 */
export const RELEASES = [
  {
    name: 'v0.4',
    dir: '',
    bundles: [
      {
        file: '1_먼저실행.sql',
        stage: 1,
        head: [
          '-- pyRoad v0.4 운영 적용 1/3: ① 추가형 마이그레이션 (00003·04·06·07·10·12·14·16·17·18·19)',
          '-- 앱 배포 전에 실행. 하나라도 실패하면 전체가 되돌려집니다.',
        ],
        parts: [
          '00003',
          '00004',
          '00006',
          '00007',
          '00010',
          '00012',
          '00014',
          '00016',
          '00017',
          '00018',
          '00019',
        ],
      },
      {
        file: '2_두번째실행.sql',
        stage: 3,
        head: [
          '-- pyRoad v0.4 운영 적용 2/3: ③ 권한 회수 (00005·08·11·13·15) + 콘텐츠 seed',
          '-- 1/3 적용 + 새 앱 배포·확인 후 실행. 하나라도 실패하면 전체가 되돌려집니다.',
          '-- 00009(평문 API 키 컬럼 삭제)는 평문 키 이관 확인 뒤 3/3 으로 따로.',
        ],
        parts: ['00005', '00008', '00011', '00013', '00015', 'seed'],
      },
      {
        file: '3_선택.sql',
        stage: 3,
        head: [
          '-- pyRoad v0.4 운영 적용 3/3 (선택): 00009 평문 API 키 컬럼 삭제',
          '-- 평문 키가 남아 있으면 오류를 내고 아무것도 바꾸지 않습니다(안전). 그 경우 그대로 두면 됩니다.',
        ],
        parts: ['00009'],
      },
    ],
  },
  {
    name: 'v0.5-phase2',
    dir: 'v0.5-phase2',
    bundles: [
      {
        file: '1_먼저실행.sql',
        stage: 1,
        head: [
          '-- pyRoad v0.5 (Phase 2 병합) 운영 적용 1/1: ① 추가형 마이그레이션 (00020 patch_user_settings)',
          '-- feat/phase2 병합(앱 배포) 전에 실행. 실패하면 전체가 되돌려집니다. docs/release/v0.5-runbook.md',
        ],
        parts: ['00020'],
      },
    ],
  },
  {
    // v0.4 태그는 Phase 1+3 완료 뒤(§10). Phase 3 는 Phase 2(v0.5-phase2) 다음에 병합되므로 적용 순서도 그 뒤
    name: 'v0.4-phase3',
    dir: 'v0.4-phase3',
    bundles: [
      {
        file: '1_먼저실행.sql',
        stage: 1,
        head: [
          '-- pyRoad v0.4 (Phase 3 병합) 운영 적용 1/2: ① 추가형 마이그레이션 (00021 public_avatar_skin · 00023 onboarding · 00024 guardian_consent)',
          '-- feat/phase3 병합(앱 배포) 전에 실행. 실패하면 전체가 되돌려집니다. docs/release/v0.4-runbook.md "Phase 3 병합"',
        ],
        parts: ['00021', '00023', '00024'],
      },
      {
        file: '2_두번째실행.sql',
        stage: 3,
        head: [
          '-- pyRoad v0.4 (Phase 3 병합) 운영 적용 2/2: ③ (00022 clear_legacy_real_names, 되돌릴 수 없는 실명·사진 정리)',
          '-- 1/2 적용 + 새 앱 배포·확인 후 실행. 실패하면 전체가 되돌려집니다. docs/release/v0.4-runbook.md "Phase 3 병합"',
        ],
        parts: ['00022'],
      },
    ],
  },
  {
    name: 'v0.5-phase5',
    dir: 'v0.5-phase5',
    bundles: [
      {
        file: '1_먼저실행.sql',
        stage: 1,
        head: [
          '-- pyRoad v0.5 (Phase 5 병합) 운영 적용 1/1: ① 추가형 마이그레이션 (00025 seen_unlocks)',
          '-- feat/phase5 병합(앱 배포) 전에 실행. 실패하면 전체가 되돌려집니다. docs/release/v0.5-runbook.md "Phase 5 병합"',
        ],
        parts: ['00025'],
      },
    ],
  },
  {
    name: 'v0.6-phase7',
    dir: 'v0.6-phase7',
    bundles: [
      {
        file: '1_먼저실행.sql',
        stage: 1,
        head: [
          '-- pyRoad v0.6 (Phase 7 병합) 운영 적용 1/1: ① 추가형 마이그레이션 (00026 quiz_answer_rpc, 00027 reset_quiz_attempts) + 콘텐츠 seed (퀴즈 21문항·해 볼 일·예시 출력)',
          '-- feat/phase7 병합(앱 배포) 전에 실행. 실패하면 전체가 되돌려집니다. docs/release/v0.6-runbook.md "Phase 7 병합"',
        ],
        // seed 는 00026 뒤 (퀴즈가 잠금 계산에서 빠진 뒤에 퀴즈 행을 넣음)
        parts: ['00026', '00027', 'seed'],
      },
    ],
  },
  {
    name: 'v0.6-phase8',
    dir: 'v0.6-phase8',
    bundles: [
      {
        file: '1_먼저실행.sql',
        stage: 1,
        head: [
          '-- pyRoad v0.6 (Phase 8 병합) 운영 적용 1/1: ① 추가형 마이그레이션 (00028 level_curve, 00029 level_recalc, 00030 coin_ledger, 00031 coin_sources, 00032 star_system, 00033 stage_chest, 00034 daily_missions, 00035 attendance_streak, 00036 achievements, 00037 retro_rewards, 00038 profile_stats)',
          '-- feat/phase8 병합(앱 배포) 직전에 실행. 실패하면 전체가 되돌려집니다. docs/release/v0.6-runbook.md "Phase 8 병합"',
        ],
        parts: [
          '00028',
          '00029',
          '00030',
          '00031',
          '00032',
          '00033',
          '00034',
          '00035',
          '00036',
          '00037',
          '00038',
        ],
      },
    ],
  },
  {
    name: 'v0.7-phase9',
    dir: 'v0.7-phase9',
    bundles: [
      {
        file: '1_먼저실행.sql',
        stage: 1,
        head: [
          '-- pyRoad v0.7 (Phase 9 병합) 운영 적용 1/1: ① 추가형 마이그레이션 (00039 shop_items · 00040 인벤토리 · 00041 황금키 보관 · 00042 공개 꾸민 모습 · 00043 공유 카드 · 00044 자랑하기 보상 · 00045 공유 카드 관리 · 00046 보스 배틀 · 00047 보스 업적 지표 · 00048 주 n일 공부 업적 · 00050 보호자 리포트 링크 · 00051 힌트 없이 보스 제외) + 콘텐츠 seed (1월드 보스 7종)',
          '-- feat/phase9 병합(앱 배포) 직전에 실행. 실패하면 전체가 되돌려집니다. docs/release/v0.7-runbook.md "Phase 9 병합"',
        ],
        parts: [
          '00039',
          '00040',
          '00041',
          '00042',
          '00043',
          '00044',
          '00045',
          '00046',
          '00047',
          '00048',
          '00050',
          '00051',
          // seed 는 00046 뒤 (보스 정답 모양 CHECK 가 넓어진 뒤에 보스 행을 넣음)
          'seed',
        ],
      },
    ],
  },
  {
    name: 'v0.8-phase10',
    dir: 'v0.8-phase10',
    bundles: [
      {
        file: '1_먼저실행.sql',
        stage: 1,
        head: [
          '-- pyRoad v0.8 (Phase 10 병합) 운영 적용 1/1: ① 추가형 마이그레이션 (00052 실력 확인 퀴즈 · 00053 코드 바다 업적) + 콘텐츠 seed (2월드 코드 바다 · 실력 확인 퀴즈 문제)',
          '-- feat/phase10 병합(앱 배포) 직전에 실행. 실패하면 전체가 되돌려집니다. docs/release/v0.8-runbook.md "Phase 10 병합"',
        ],
        parts: [
          '00052',
          '00053',
          // seed 는 00052 뒤 (skill_check_questions 테이블이 생긴 뒤에 문제 행을 넣음)
          'seed',
        ],
      },
    ],
  },
  {
    name: 'v0.9-phase11',
    dir: 'v0.9-phase11',
    bundles: [
      {
        file: '1_먼저실행.sql',
        stage: 1,
        head: [
          '-- pyRoad v0.9 (Phase 11 병합) 운영 적용 1/1: ① 추가형 마이그레이션 (00054 작품 · 00055 갤러리 · 00056 작품 자랑 카드 · 00057 메이커 시티 업적 · 00058 메이커 상점) + 콘텐츠 seed (3월드 메이커 시티 · 실력 확인 퀴즈 문제)',
          '-- feat/phase11 병합(앱 배포) 직전에 실행. 실패하면 전체가 되돌려집니다. docs/release/v0.9-runbook.md "Phase 11 병합"',
        ],
        // seed 는 00057 뒤 (3월드 스테이지가 생기기 전에도 업적 지표는 0 이라 순서는 상관없지만 v0.8 과 같이 마이그레이션 뒤)
        parts: ['00054', '00055', '00056', '00057', '00058', 'seed'],
      },
    ],
  },
  {
    name: 'v1.0-phase12',
    dir: 'v1.0-phase12',
    bundles: [
      {
        file: '1_먼저실행.sql',
        stage: 1,
        head: [
          '-- pyRoad v1.0 (Phase 12 병합) 운영 적용: ① 추가형 마이그레이션 (00059 Google 이름·사진 저장 안 함 · 00060 학생이 쓰는 열 크기 상한 · 00061 온보딩 미완료 계정 파기 대상 · 00062 운영 지표 집계 함수)',
          '-- feat/phase12 병합(앱 배포) 전에 실행. 실패하면 전체가 되돌려집니다. docs/release/v1.0-runbook.md 2-1 (이미 저장된 Google 이름·사진 정리는 2-7)',
        ],
        // B132 (P12-07 리허설): 다른 트랜잭션이 users·user_progress·auth.users 를 잡고 있으면 ALTER·CREATE TRIGGER 가 기다리는 동안
        // 학생 요청이 그 뒤에 줄줄이 막힘 → 10초 안에 잠금을 못 얻으면 전체를 되돌리고 나중에 다시 붙여 넣음(런북 2-1)
        setup: ["SET LOCAL lock_timeout = '10s';"],
        parts: ['00059', '00060', '00061', '00062'],
      },
    ],
  },
  {
    name: 'v1.4-phase14',
    dir: 'v1.4-phase14',
    bundles: [
      {
        file: '1_먼저실행.sql',
        stage: 1,
        head: [
          '-- pyRoad v1.4 (Phase 14 B막 이용권 병합) 운영 적용: ① 추가형 마이그레이션 (00063 무료 범위 stages.is_free · 00064 이용권·참여코드, 스테이지 잠금 확장 · 00065 만료 카드 본 기록 설정 키 · 00066 베타 설문 · 00067 베타 지표 집계 함수) + 콘텐츠 seed (무료 스테이지 표시) + 기존 회원 legacy 이용권 (시행일 + 30일)',
          '-- 시행일 당일, feat/access-pass 병합(앱 배포) 전에 실행. 실패하면 전체가 되돌려집니다. docs/release/v1.4-runbook.md 3절',
        ],
        // B132: ALTER TABLE stages 가 잠금을 기다리는 동안 학생 요청이 막히지 않게 10초 안에 못 얻으면 전체를 되돌림
        setup: ["SET LOCAL lock_timeout = '10s';"],
        // seed 는 00063 뒤 (stages.is_free 열이 생긴 뒤에 값을 넣음). 00064 는 seed 앞이어도 한 트랜잭션이라 잠깐도 잠기지 않음.
        // legacy = 기존 회원 30일 이용권(scripts/release/v1.4-legacy-passes.sql, 00064 뒤) — 같은 트랜잭션이라 잠금 확장과 함께 들어감
        parts: ['00063', '00064', '00065', '00066', '00067', 'seed', 'legacy'],
      },
    ],
  },
  {
    name: 'v1.4.3-free-quests',
    dir: 'v1.4.3-free-quests',
    bundles: [
      {
        file: '1_먼저실행.sql',
        stage: 1,
        head: [
          '-- pyRoad v1.4.3 무료 범위 줄임 운영 적용: ① 추가형 마이그레이션 (00068 맛보기 퀘스트 stages.free_quests · is_stage_unlocked 에 맛보기 조건) + 콘텐츠 seed (1권 1단계 free_quests 3, 01~03 is_free false)',
          '-- feat/free-quests 병합(앱 배포) 전에 실행. 실패하면 전체가 되돌려집니다. docs/release/v1.4.3-runbook.md',
        ],
        // B132: ALTER TABLE stages 잠금을 10초 안에 못 얻으면 전체를 되돌림. seed 는 00068 뒤 (free_quests 열이 생긴 뒤)
        setup: ["SET LOCAL lock_timeout = '10s';"],
        parts: ['00068', 'seed'],
      },
    ],
  },
  {
    name: 'v1.4.4-bughunt',
    dir: 'v1.4.4-bughunt',
    bundles: [
      {
        file: '1_먼저실행.sql',
        stage: 1,
        head: [
          '-- pyRoad v1.4.4 버그 찾기 줄마다 수정안 운영 적용: 콘텐츠 seed 만 (마이그레이션 없음, B153)',
          '-- hotfix/game-bugs 병합 → Vercel 배포가 끝난 뒤 바로 실행. 실패하면 전체가 되돌려집니다. docs/release/v1.4.4-runbook.md',
        ],
        parts: ['seed'],
      },
    ],
  },
];
/** 운영에 묶음 없이 이미 적용된 마이그레이션 */
export const ALREADY_APPLIED = ['00001', '00002'];

function parseArgs(argv) {
  const opts = {
    out: join(REPO, 'release-sql'),
    crlf: false,
    list: false,
    releases: [],
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') opts.out = resolve(argv[++i]);
    else if (argv[i] === '--crlf') opts.crlf = true;
    else if (argv[i] === '--list') opts.list = true;
    else if (argv[i] === '--release') opts.releases.push(argv[++i]);
    else throw new Error(`알 수 없는 인자: ${argv[i]}`);
  }
  return opts;
}

/** 번호('00020') → 파일 경로 */
export function migrationFiles(dir = MIG) {
  const files = new Map();
  for (const f of readdirSync(dir).sort()) {
    const m = /^(\d{5})_.*\.sql$/.exec(f);
    if (m) files.set(m[1], join(dir, f));
  }
  return files;
}

/** 묶음 구성 검사: 모든 마이그레이션이 모든 릴리즈를 통틀어 한 번씩, 머리 주석의 릴리즈 단계와 묶음 단계가 같음 */
export function assertReleases(files, releases = RELEASES) {
  const names = releases.map((r) => r.name);
  const dupName = names.filter((n, i) => names.indexOf(n) !== i);
  if (dupName.length) throw new Error(`릴리즈 이름이 겹침: ${dupName}`);
  const listed = releases
    .flatMap((r) => r.bundles.flatMap((b) => b.parts))
    .filter((p) => !EXTRA_PARTS.includes(p));
  const dup = listed.filter((p, i) => listed.indexOf(p) !== i);
  if (dup.length) throw new Error(`묶음에 두 번 들어간 마이그레이션: ${dup}`);
  const missing = [...files.keys()].filter(
    (n) => !ALREADY_APPLIED.includes(n) && !listed.includes(n),
  );
  if (missing.length)
    throw new Error(
      `묶음에 없는 마이그레이션: ${missing} (scripts/release/build-release-sql.mjs RELEASES 와 런북 표에 추가)`,
    );
  for (const r of releases)
    for (const b of r.bundles)
      for (const p of b.parts) {
        if (EXTRA_PARTS.includes(p)) continue;
        if (!files.has(p)) throw new Error(`마이그레이션 파일 없음: ${p}`);
        const tagged3 = /^-- 릴리즈 단계: ③/m.test(
          readFileSync(files.get(p), 'utf8'),
        );
        if (tagged3 !== (b.stage === 3))
          throw new Error(
            `${p}: 머리 주석의 릴리즈 단계와 묶음(${r.name}/${b.file})이 다름`,
          );
      }
}

/**
 * 콘텐츠 seed 를 실제로 넣는 묶음 = 'seed' 가 있는 마지막 묶음 (B76).
 * supabase/seed.sql 은 지금 콘텐츠의 생성물이라 최신 스키마에서만 들어감(예: 보스 행은 00046 정답 모양 CHECK 뒤).
 * 이미 운영에 적용한 앞 릴리즈 묶음은 그때의 seed 로 적용됐으므로, 다시 만들 때는 seed 자리에 안내 주석만 둠.
 */
export function seedBundle(releases = RELEASES) {
  return releases
    .flatMap((r) => r.bundles)
    .findLast((b) => b.parts.includes('seed'));
}

/** 묶음 하나의 SQL (LF) */
export function bundleText(bundle, files) {
  const out = [...bundle.head, 'BEGIN;', ...(bundle.setup ?? []), ''];
  // 시행일이 자리표시면 파일 맨 위에도 (950KB 끝의 legacy 머리만으로는 안 보임)
  if (bundle.parts.includes('legacy') && !passTermsDate().confirmed)
    out.unshift(
      `-- ⚠ 약관 시행일 ${passTermsDate().date} 은 자리표시입니다 (meta.ts PASS_TERMS_DATE_CONFIRMED = false). 운영에 붙여 넣지 마세요 — v1.4 런북 1절`,
    );
  for (const p of bundle.parts) {
    if (p === 'seed' && bundle !== seedBundle()) {
      out.push(
        '-- ===== content seed: 이 묶음은 이미 운영에 적용됨. 지금 seed.sql 은 최신 스키마용이라 마지막 릴리즈 묶음에서만 넣음 (B76) =====',
        '',
      );
      continue;
    }
    if (p === 'legacy') {
      const { date, confirmed } = passTermsDate();
      out.push(
        `-- ===== legacy 이용권: 약관 시행일 ${date}${confirmed ? '' : ' (⚠ 자리표시 — meta.ts PASS_TERMS_DATE_CONFIRMED = false, 운영에 붙여 넣지 말 것)'} =====`,
        readFileSync(LEGACY, 'utf8')
          .replace(/\s+$/, '')
          .replaceAll(":'terms_date'", `'${date}'`),
        '',
      );
      continue;
    }
    const path = p === 'seed' ? SEED : files.get(p);
    const name = p === 'seed' ? 'content seed' : p;
    out.push(
      `-- ===== ${name} =====`,
      readFileSync(path, 'utf8').replace(/\s+$/, ''),
      '',
    );
  }
  out.push('COMMIT;', '');
  const text = out.join('\n');
  if (text.includes('\r'))
    throw new Error(`${bundle.file}: 원본에 CR 이 있음 (LF 로 저장)`);
  return text;
}

/**
 * 고른 릴리즈(없으면 전부)를 out 아래에 쓰고, 쓴 파일 경로를 적용 순서대로 돌려줌
 * @param {{ out?: string, crlf?: boolean, releases?: string[], log?: (line: string) => void }} [options]
 * @returns {string[]}
 */
export function buildReleases({
  out = join(REPO, 'release-sql'),
  crlf = false,
  releases = [],
  log = () => {},
} = {}) {
  const files = migrationFiles();
  assertReleases(files);
  const unknown = releases.filter((n) => !RELEASES.some((r) => r.name === n));
  if (unknown.length)
    throw new Error(
      `모르는 릴리즈: ${unknown} (있는 것: ${RELEASES.map((r) => r.name).join(', ')})`,
    );
  const picked = releases.length
    ? RELEASES.filter((r) => releases.includes(r.name))
    : RELEASES;
  const written = [];
  for (const r of picked) {
    const dir = join(out, r.dir);
    mkdirSync(dir, { recursive: true });
    for (const b of r.bundles) {
      let text = bundleText(b, files);
      if (crlf) text = text.replace(/\n/g, '\r\n');
      const path = join(dir, b.file);
      writeFileSync(path, text);
      written.push(path);
      log(
        `썼어요: ${path} (${Buffer.byteLength(text)} bytes${crlf ? ', CRLF' : ''}) — ${r.name}: ${b.parts.join(' ')}`,
      );
    }
  }
  return written;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const written = buildReleases({
    ...opts,
    log: opts.list ? () => {} : (line) => console.log(line),
  });
  if (opts.list) for (const path of written) console.log(path);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main();
