// 빌드한 공개 커리큘럼·보호자 안내·이용 안내(HTML·RSC, 그 페이지가 받는 JS)에 정답·힌트·풀이·출력 예시가 섞이지 않았는지 (P14-05, postbuild)
//
//   npx tsx scripts/content/check-curriculum-leak.ts   # .next/ 가 있어야 함 (npm run build 뒤)

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { BARE_NAME, findLeaks, secretNeedles } from '@/lib/content/leakScan';
import { loadContent } from '@/lib/content/load';

import { run } from './lib/args';
import { CONTENT_DIR, REPO_ROOT } from './lib/paths';

run(async () => {
  const app = join(REPO_ROOT, '.next/server/app');
  const files = readdirSync(app, { recursive: true, encoding: 'utf8' })
    .filter((f) =>
      /^(?:curriculum|parents|pricing)[/.](?:.*\.)?(?:html|rsc)$/.test(f),
    )
    .map((f) => join(app, f));
  const tree = loadContent(CONTENT_DIR);
  const html = files.filter((f) => f.endsWith('.html'));
  if (html.length < tree.worlds.length + 2) {
    console.error(
      `[curriculum-leak] 커리큘럼·보호자 안내 HTML 이 ${html.length}개뿐이에요. npm run build 뒤에 실행하세요.`,
    );
    return 1;
  }
  // 그 HTML 이 부르는 JS 묶음도 (클라이언트 컴포넌트에 잘못 실린 정답)
  const scripts = new Set(
    html.flatMap((f) =>
      [
        ...readFileSync(f, 'utf8').matchAll(/\/_next\/(static\/[^"'\\]+\.js)/g),
      ].map((m) => join(REPO_ROOT, '.next', m[1])),
    ),
  );
  if (scripts.size === 0) {
    console.error('[curriculum-leak] HTML 에서 JS 주소를 찾지 못했어요.');
    return 1;
  }
  files.push(...scripts);
  const needles = secretNeedles(tree);
  // JS 묶음에는 `.replace(`·`.append(` 같은 메서드 이름이 원래 있으므로 이름뿐인 조각은 뺀다
  const codeNeedles = needles.filter((n) => !BARE_NAME.test(n));
  let bad = false;
  for (const file of files) {
    const leaks = findLeaks(
      readFileSync(file, 'utf8'),
      file.endsWith('.js') ? codeNeedles : needles,
    );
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
    `[curriculum-leak] 공개 커리큘럼·보호자 안내·이용 안내 ${files.length}개 파일에 정답 조각 없음 (${needles.length}개 대조)`,
  );
});
