// 빌드한 공개 커리큘럼(HTML·RSC)에 정답·힌트·풀이·출력 예시가 섞이지 않았는지 (P14-05, postbuild)
//
//   npx tsx scripts/content/check-curriculum-leak.ts   # .next/ 가 있어야 함 (npm run build 뒤)

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { findLeaks, secretNeedles } from '@/lib/content/leakScan';
import { loadContent } from '@/lib/content/load';

import { run } from './lib/args';
import { CONTENT_DIR, REPO_ROOT } from './lib/paths';

run(async () => {
  const app = join(REPO_ROOT, '.next/server/app');
  const files = readdirSync(app, { recursive: true, encoding: 'utf8' })
    .filter((f) => /^curriculum(?:[/.]).*\.?(?:html|rsc)$/.test(f))
    .map((f) => join(app, f));
  const tree = loadContent(CONTENT_DIR);
  const html = files.filter((f) => f.endsWith('.html'));
  if (html.length < tree.worlds.length + 1) {
    console.error(
      `[curriculum-leak] 커리큘럼 HTML 이 ${html.length}개뿐이에요. npm run build 뒤에 실행하세요.`,
    );
    return 1;
  }
  const needles = secretNeedles(tree);
  let bad = false;
  for (const file of files) {
    const leaks = findLeaks(readFileSync(file, 'utf8'), needles);
    if (!leaks.length) continue;
    bad = true;
    // 정답을 로그에 그대로 쓰지 않는다
    console.error(
      `[curriculum-leak] ${relative(REPO_ROOT, file)}: 정답·힌트 조각 ${leaks.length}개 (${leaks
        .slice(0, 3)
        .map((l) => `${l.slice(0, 6)}… ${l.length}자`)
        .join(', ')})`,
    );
  }
  if (bad) return 1;
  console.log(
    `[curriculum-leak] 공개 커리큘럼 ${files.length}개 파일에 정답 조각 없음 (${needles.length}개 대조)`,
  );
});
