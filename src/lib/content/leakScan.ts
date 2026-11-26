// 공개 커리큘럼 유출 검사 (P14-05, Node 전용). 정답·힌트·풀이·출력 예시 문자열이 공개 생성물·HTML 에 섞였는지 찾는다.
// 쓰는 곳: 단위 테스트(생성물 + 렌더한 페이지), postbuild `scripts/content/check-curriculum-leak.ts`(빌드한 HTML·RSC)

import type { ContentTree } from './load';

/** 공백을 뺀 글자 수가 이보다 짧은 조각은 일상 낱말과 겹쳐("홀수", "print()") 보지 않는다 */
export const MIN_SECRET_LENGTH = 8;

/** 값이 아니라 형식 이름인 열쇠 */
const FORMAT_KEYS = new Set(['type', 'kind', 'validation_type']);
/** 공개 부분(prompt)이지만 "무엇이 나와야 하는지"를 말하는 열쇠 */
const OUTPUT_KEYS = new Set([
  'example_output',
  'expected_output_hint',
  'expected',
]);

function strings(value: unknown, out: string[]): void {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value))
      if (!FORMAT_KEYS.has(k)) strings(v, out);
}

/** `answer`(어느 깊이든) 전부 + 출력 예시 */
function secrets(value: unknown, out: string[]): void {
  if (Array.isArray(value)) value.forEach((v) => secrets(v, out));
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value))
      if (k === 'answer' || OUTPUT_KEYS.has(k)) strings(v, out);
      else secrets(v, out);
}

/** 개념 이름(`quest.concept`)에 그대로 나오는 함수·예약어 이름("random.choice", "get_key(")은 배우는 내용이지 정답이 아님 */
export const BARE_NAME = /^[.\w]+\(?\)?$/;

const ENTITIES: Record<string, string> = {
  quot: '"',
  apos: "'",
  amp: '&',
  lt: '<',
  gt: '>',
  nbsp: ' ',
};

/**
 * 찾을 조각과 원문을 **같은 방법으로** 비교용 글자로 만든다: JSON 이스케이프(`\n`·`\"`·`\u003c`)와 HTML 엔티티를 풀고 공백·역슬래시를 뺀다.
 * 정답 글자 안의 진짜 역슬래시+n 도 원문의 `\\n` 과 같은 글자가 된다
 */
export function normalize(text: string): string {
  return (
    text
      // RSC 는 HTML 안에서 두 번 이스케이프되기도 함(`\\n`)
      .replace(/\\+u([0-9a-f]{4})/gi, (_, h) =>
        String.fromCharCode(parseInt(h, 16)),
      )
      .replace(/\\+[nrt]/g, ' ')
      .replace(/&#x([0-9a-f]+);/gi, (_, h) =>
        String.fromCodePoint(parseInt(h, 16)),
      )
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
      .replace(/&(quot|apos|amp|lt|gt|nbsp);/g, (_, n) => ENTITIES[n])
      .replace(/[\s\\]+/g, '')
  );
}

/** 원문 그대로의 정답 글자: 문자열 통째 + 줄마다 (한 줄만 새어도 잡음). 짧은 것·개념 이름은 뺌 */
export function secretSources(tree: ContentTree): string[] {
  const raw: string[] = [];
  for (const w of tree.worlds) {
    secrets(w.stages, raw);
    secrets(w.skillCheck, raw);
  }
  const concepts = tree.worlds
    .flatMap((w) => w.stages)
    .flatMap((s) => s.quests.map((q) => normalize(q.quest.concept)));
  return [...new Set(raw.flatMap((s) => [s, ...s.split('\n')]))].filter((s) => {
    const n = normalize(s);
    return (
      n.length >= MIN_SECRET_LENGTH &&
      !(BARE_NAME.test(n) && concepts.some((c) => c.includes(n)))
    );
  });
}

/** 찾을 조각 (비교용 글자) */
export const secretNeedles = (tree: ContentTree): string[] => [
  ...new Set(secretSources(tree).map(normalize)),
];

/** 새어 나온 조각 (없으면 빈 배열). 원문 그대로와 태그를 뺀 글자 둘 다 본다 */
export function findLeaks(text: string, needles: readonly string[]): string[] {
  const hay = [normalize(text), normalize(text.replace(/<[^>]*>/g, ''))];
  return needles.filter((n) => hay.some((h) => h.includes(n)));
}
