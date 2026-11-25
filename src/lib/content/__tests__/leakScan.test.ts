import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  CONTENT_DIR,
  CURRICULUM_MODULE,
} from '../../../../scripts/content/lib/paths';
import { findLeaks, secretNeedles } from '../leakScan';
import { loadContent, type ContentTree } from '../load';

let tree: ContentTree;
let needles: string[];
let generated: string;

beforeAll(() => {
  tree = loadContent(CONTENT_DIR);
  needles = secretNeedles(tree);
  generated = readFileSync(CURRICULUM_MODULE, 'utf8');
});

describe('공개 커리큘럼 유출 검사 (P14-05)', () => {
  it('정답·힌트·풀이·실력 확인 퀴즈 조각을 넉넉히 모음', () => {
    expect(needles.length).toBeGreaterThan(2000);
    const code = tree.worlds[0].stages
      .flatMap((s) => s.quests)
      .map((q) => q.quest)
      .find((q) => q.quest_type === 'code');
    if (code?.quest_type !== 'code') throw new Error('code 퀘스트 없음');
    const squashed = (s: string) => s.replace(/[\s\\]+/g, '');
    expect(needles).toContain(squashed(code.answer.hints.level_1));
    expect(needles).toContain(squashed(code.answer.solution_code));
  });

  it('커밋한 생성물에 하나도 없음', () => {
    expect(findLeaks(generated, needles)).toEqual([]);
  });

  it('심으면 잡힘: TS·HTML(엔티티·태그)·RSC(JSON 이스케이프) 어느 모양이든', () => {
    const secret =
      'if magic >= 60 and courage >= 60:\n    print("마법사 합격!")';
    const line = 'print("마법사합격!")';
    expect(needles).toContain(line);
    for (const planted of [
      JSON.stringify(secret),
      JSON.stringify(JSON.stringify(secret)),
      '<p>print(&quot;마법사 합격!&quot;)</p>',
      '<p>print(&#x27;x&#x27;) <b>print(</b>"마법사<!-- --> 합격!")</p>',
    ])
      expect(findLeaks(planted, needles), planted).toContain(line);
  });
});
