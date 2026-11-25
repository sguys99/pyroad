import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  LETTER,
  ROADMAP,
  WORLD1_QUESTS,
  WORLD1_STAGES,
} from '../sections/parents/parents';
import { ParentsSection } from '../sections/ParentsSection';
import { REST_AFTER_MS } from '@/lib/rest/restTimer';

// 랜딩 보호자 섹션 (P4-07): 로드맵이 실제 콘텐츠와 맞고, 아직 없는 기능은 "준비 중"으로만, 글은 서버 HTML에 보이는 상태

const WORLD1 = join(process.cwd(), 'content/worlds/python-island');
const stageDirs = readdirSync(WORLD1, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

describe('커리큘럼 로드맵 = 콘텐츠', () => {
  it('월드 1 스테이지 이름이 content stage.yaml title과 순서까지 같다', () => {
    const titles = stageDirs.map((dir) => {
      const yaml = readFileSync(join(WORLD1, dir, 'stage.yaml'), 'utf8');
      return /^title:\s*(.+)$/m.exec(yaml)?.[1].trim();
    });
    expect(titles).toEqual([...WORLD1_STAGES]);
  });

  // 랜딩 "퀘스트 N개"는 코드·프로젝트 퀘스트 수 — 보너스 퀴즈와 스테이지 보스(P9-12, 퀴즈 문제 묶음)는 빼고 셈
  it('월드 1 퀘스트 수가 퀘스트 YAML 수와 같다 (보너스 퀴즈·보스는 빼고 셈)', () => {
    const quests = stageDirs.flatMap((dir) =>
      readdirSync(join(WORLD1, dir)).filter(
        (f) =>
          f.endsWith('.yaml') &&
          f !== 'stage.yaml' &&
          !/^quest_type: (quiz|boss)$/m.test(
            readFileSync(join(WORLD1, dir, f), 'utf8'),
          ),
      ),
    );
    expect(quests).toHaveLength(WORLD1_QUESTS);
  });

  it('월드 1·2·3 모두 열림 — 상태는 world.yaml ready 를 따름 (§12-Q40 이름, B88)', () => {
    expect(ROADMAP.map((s) => [s.world, s.name, s.status])).toEqual([
      [1, '파이썬 섬', 'open'],
      [2, '코드 바다', 'open'],
      [3, '메이커 시티', 'open'],
    ]);
  });
});

describe('보호자 문구', () => {
  const all = LETTER.flatMap((c) => c.items).join(' ');

  it('시안 문구 중 사실이 아닌 것은 쓰지 않는다 (스티커만·20분 알림·주간 카드·코인)', () => {
    expect(all).not.toMatch(/스티커|20분|성장 카드|주간|코인/);
  });

  it('AI 칸: 자유 질문 칸(P9-17)·답에 가까운 힌트·저장된 답변(§12-Q80)과 어긋나지 않는다', () => {
    expect(all).not.toMatch(/자유롭게 대화|정답 코드를 바로|안전 지침/);
    expect(all).toMatch(/답에 가까운 힌트도 있어요/);
    expect(all).toMatch(/아이가 쓴 질문은 .*모두 찾지는 못할 수/);
    expect(all).toMatch(/미리 준비한 힌트와 답.*본인 AI 키를 등록해야/);
  });

  it('휴식 알림(P8-12)은 실제 기준(40분)과 같다', () => {
    expect(REST_AFTER_MS).toBe(40 * 60_000);
    expect(all).toMatch(/40분 넘게 이어서 하면 파이뱀이 잠깐 쉬어 가자고/);
  });

  it('보호자께 하는 존댓말로 끝난다', () => {
    for (const item of LETTER.flatMap((c) => c.items))
      expect(item).toMatch(/요\.$/);
  });
});

describe('보호자 섹션 서버 HTML', () => {
  const html = renderToStaticMarkup(<ParentsSection />);

  it('앵커·제목 id·흰 면 띠', () => {
    expect(html).toMatch(/<section[^>]*id="parents"[^>]*data-tone="surface"/);
    expect(html).toContain('id="parents-title"');
  });

  it('공개 보호자 안내로 가는 링크 (P14-06)', () => {
    expect(html).toContain('href="/parents"');
  });

  it('편지 세 단·로드맵이 처음부터 보이는 상태다 (준비 중·바뀔 수 있어요 없음, B88)', () => {
    for (const col of LETTER) {
      expect(html).toContain(`>${col.title}</h3>`);
      for (const item of col.items) expect(html).toContain(item);
    }
    for (const name of WORLD1_STAGES) expect(html).toContain(name);
    expect(html).not.toContain('>준비 중<');
    expect(html).not.toContain('바뀔 수 있어요');
    expect(html).not.toMatch(/opacity:\s*0[;"]/);
  });
});
