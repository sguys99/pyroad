import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALREADY_APPLIED,
  RELEASES,
  assertReleases,
  buildReleases,
  migrationFiles,
  passTermsDate,
} from '../build-release-sql.mjs';
import {
  LEGACY_PASS_END_DATE,
  PASS_TERMS_DATE,
  PASS_TERMS_DATE_CONFIRMED,
} from '@/lib/legal/meta';

type Bundle = { file: string; stage: number; head: string[]; parts: string[] };
type Release = { name: string; dir: string; bundles: Bundle[] };

const releases = RELEASES as Release[];

describe('운영 SQL Editor 붙여넣기 묶음 (B39)', () => {
  it('모든 마이그레이션이 어느 릴리즈 묶음에 한 번씩 들어 있다 (새 파일은 RELEASES·런북 표에 추가)', () => {
    const files = migrationFiles();
    expect(() => assertReleases(files)).not.toThrow();
    const listed = releases
      .flatMap((r) => r.bundles.flatMap((b) => b.parts))
      .filter((p) => p !== 'seed' && p !== 'legacy');
    expect([...ALREADY_APPLIED, ...listed].sort()).toEqual(
      [...files.keys()].sort(),
    );
  });

  it('약관 시행일은 meta.ts 를 그대로 읽는다 (legacy 이용권 날짜의 한 곳)', () => {
    expect(passTermsDate()).toEqual({
      date: PASS_TERMS_DATE,
      confirmed: PASS_TERMS_DATE_CONFIRMED,
    });
    expect(() => passTermsDate('export const X = 1;')).toThrow(
      /PASS_TERMS_DATE/,
    );
  });

  it('묶음에 빠진 파일·단계가 다른 파일을 잡는다', () => {
    const files = migrationFiles();
    const withoutLast = releases.map((r) => ({
      ...r,
      bundles: r.bundles.map((b) => ({
        ...b,
        parts: b.parts.filter((p) => p !== '00020'),
      })),
    }));
    expect(() => assertReleases(files, withoutLast)).toThrow(
      /묶음에 없는 마이그레이션: 00020/,
    );
    const twice = [
      ...releases,
      {
        name: 'x',
        dir: 'x',
        bundles: [{ file: 'a.sql', stage: 1, head: [], parts: ['00020'] }],
      },
    ];
    expect(() => assertReleases(files, twice)).toThrow(/두 번 들어간/);
    // ③ 묶음(00005·08…)을 ① 로 표시하면 머리 주석과 달라 거부
    const stageOnly = releases.map((r) => ({
      ...r,
      bundles: r.bundles.map((b) => ({
        ...b,
        stage: b.file === '2_두번째실행.sql' ? 1 : b.stage,
      })),
    }));
    expect(() => assertReleases(files, stageOnly)).toThrow(/릴리즈 단계/);
  });

  it('v0.4 묶음은 release-sql/ 바로 아래, 이후 릴리즈는 하위 폴더에 적용 순서대로 쓴다', () => {
    const out = mkdtempSync(join(tmpdir(), 'pyroad-release-'));
    const written = buildReleases({ out }).map((p: string) => relative(out, p));
    expect(written).toEqual([
      '1_먼저실행.sql',
      '2_두번째실행.sql',
      '3_선택.sql',
      join('v0.5-phase2', '1_먼저실행.sql'),
      join('v0.4-phase3', '1_먼저실행.sql'),
      join('v0.4-phase3', '2_두번째실행.sql'),
      join('v0.5-phase5', '1_먼저실행.sql'),
      join('v0.6-phase7', '1_먼저실행.sql'),
      join('v0.6-phase8', '1_먼저실행.sql'),
      join('v0.7-phase9', '1_먼저실행.sql'),
      join('v0.8-phase10', '1_먼저실행.sql'),
      join('v0.9-phase11', '1_먼저실행.sql'),
      join('v1.0-phase12', '1_먼저실행.sql'),
      join('v1.4-phase14', '1_먼저실행.sql'),
      join('v1.4.3-free-quests', '1_먼저실행.sql'),
      join('v1.4.4-bughunt', '1_먼저실행.sql'),
    ]);
    const phase2 = readFileSync(
      join(out, 'v0.5-phase2', '1_먼저실행.sql'),
      'utf8',
    );
    expect(phase2).toMatch(/\nBEGIN;\n\n-- ===== 00020 =====\n/);
    expect(phase2).toMatch(/patch_user_settings/);
    expect(phase2.endsWith('\nCOMMIT;\n')).toBe(true);
    expect(phase2).not.toContain('\r');
    // Phase 3 ①: 00021 다음 00023(온보딩, P3-11). ③ 00022 는 2_두번째실행
    const phase3 = readFileSync(
      join(out, 'v0.4-phase3', '1_먼저실행.sql'),
      'utf8',
    );
    expect(phase3.indexOf('-- ===== 00021 =====')).toBeGreaterThan(0);
    expect(phase3.indexOf('-- ===== 00023 =====')).toBeGreaterThan(
      phase3.indexOf('-- ===== 00021 ====='),
    );
    expect(phase3).toMatch(/complete_onboarding/);
    // 00024(P3-15)는 00023 뒤 (complete_onboarding 을 9인자로 다시 정의)
    expect(phase3.indexOf('-- ===== 00024 =====')).toBeGreaterThan(
      phase3.indexOf('-- ===== 00023 ====='),
    );
    expect(phase3).not.toContain('-- ===== 00022 =====');
    // Phase 7 ①: 00026(퀴즈 채점) 다음 00027(reset_progress 가 퀴즈 시도 기록도 지움, B50)
    const phase7 = readFileSync(
      join(out, 'v0.6-phase7', '1_먼저실행.sql'),
      'utf8',
    );
    expect(phase7.indexOf('-- ===== 00026 =====')).toBeGreaterThan(0);
    expect(phase7.indexOf('-- ===== 00027 =====')).toBeGreaterThan(
      phase7.indexOf('-- ===== 00026 ====='),
    );
    expect(phase7).toMatch(/DELETE FROM public\.quiz_attempts/);
    // B76: 지금 seed.sql(보스·실력 확인 퀴즈 행 등)은 마지막 묶음(v1.4 ①, 00063 뒤)에만. 앞 묶음은 안내 주석만
    const seedMark = '-- ===== content seed =====';
    expect(phase7).not.toContain(seedMark);
    expect(readFileSync(join(out, '2_두번째실행.sql'), 'utf8')).not.toContain(
      seedMark,
    );
    const phase9 = readFileSync(
      join(out, 'v0.7-phase9', '1_먼저실행.sql'),
      'utf8',
    );
    // v0.7 은 이미 운영에 적용됨 → 지금 seed 는 v0.8 묶음(00052 뒤)에만 (P10-03)
    expect(phase9).not.toContain(seedMark);
    // v0.8 도 이미 운영에 적용됨 → 지금 seed(3월드 포함)는 v0.9 묶음(00058 뒤)에만 (P11-14)
    const phase10 = readFileSync(
      join(out, 'v0.8-phase10', '1_먼저실행.sql'),
      'utf8',
    );
    expect(phase10).not.toContain(seedMark);
    const phase11 = readFileSync(
      join(out, 'v0.9-phase11', '1_먼저실행.sql'),
      'utf8',
    );
    // v0.9 도 이미 운영에 적용됨 → 지금 seed(stages.is_free 포함)는 v1.4 묶음(00063 뒤)에만 (P14-12)
    expect(phase11).not.toContain(seedMark);
    const phase14 = readFileSync(
      join(out, 'v1.4-phase14', '1_먼저실행.sql'),
      'utf8',
    );
    // v1.4 도 이미 운영에 적용됨 → 지금 seed(stages.free_quests 포함)는 v1.4.3 묶음(00068 뒤)에만 (P14-27)
    expect(phase14).not.toContain(seedMark);
    const taste = readFileSync(
      join(out, 'v1.4.3-free-quests', '1_먼저실행.sql'),
      'utf8',
    );
    // v1.4.3 도 이미 운영에 적용됨 → 지금 seed(버그 찾기 줄마다 수정안)는 v1.4.4 묶음에만 (B153)
    expect(taste).not.toContain(seedMark);
    expect(taste.indexOf('-- ===== 00068 =====')).toBeGreaterThan(-1);
    expect(
      readFileSync(join(out, 'v1.4.4-bughunt', '1_먼저실행.sql'), 'utf8'),
    ).toContain(seedMark);
    // P14-22: 기존 회원 legacy 이용권은 같은 트랜잭션의 맨 끝(00064 entitlements 뒤), 날짜는 meta.ts 시행일 + 30일 0시 KST
    const legacyAt = phase14.indexOf('-- ===== legacy 이용권: 약관 시행일');
    expect(legacyAt).toBeGreaterThan(phase14.indexOf('-- ===== 00064 ====='));
    expect(phase14.lastIndexOf('COMMIT;')).toBeGreaterThan(legacyAt);
    expect(phase14).not.toContain(":'terms_date'");
    expect(phase14).toContain(
      `(('${PASS_TERMS_DATE}'::date + 30)::timestamp AT TIME ZONE 'Asia/Seoul')`,
    );
    expect(LEGACY_PASS_END_DATE).toBe(
      new Date(Date.parse(PASS_TERMS_DATE) + 30 * 864e5)
        .toISOString()
        .slice(0, 10),
    );
    // 자리표시 날짜면 파일 첫 줄에 경고
    expect(phase14.startsWith('-- ⚠ 약관 시행일')).toBe(
      !PASS_TERMS_DATE_CONFIRMED,
    );
    // B132: v1.0 묶음은 잠금을 10초 안에 못 얻으면 전체를 되돌림 (트랜잭션 안에서만 유효한 SET LOCAL)
    const phase12 = readFileSync(
      join(out, 'v1.0-phase12', '1_먼저실행.sql'),
      'utf8',
    );
    expect(phase12).toMatch(
      /\nBEGIN;\nSET LOCAL lock_timeout = '10s';\n\n-- ===== 00059 =====\n/,
    );
    expect(phase11).not.toContain('lock_timeout');
  });

  it('--release 로 고른 릴리즈만, --crlf 면 모든 줄바꿈이 CRLF', () => {
    const out = mkdtempSync(join(tmpdir(), 'pyroad-release-'));
    const written = buildReleases({
      out,
      crlf: true,
      releases: ['v0.5-phase2'],
    });
    expect(written.map((p: string) => relative(out, p))).toEqual([
      join('v0.5-phase2', '1_먼저실행.sql'),
    ]);
    const text = readFileSync(written[0], 'utf8');
    expect(text).toContain('\r\n');
    expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(() => buildReleases({ out, releases: ['v9.9'] })).toThrow(
      /모르는 릴리즈/,
    );
  });
});
