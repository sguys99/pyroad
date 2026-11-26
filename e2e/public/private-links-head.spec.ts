// 주소가 열쇠인 화면(보호자 리포트 토큰·공유 카드 id)의 메타 태그 (A막 최종 리뷰, `public` 프로젝트).
// 루트가 물려주는 canonical·og:url·hreflang·RSS·사이트 그림이 그 주소로 실리지 않는다. 모양이 틀린 주소는 DB 없이 404.
// 있는 리포트(진짜 토큰)는 guardian-report.spec.ts가 같은 검사를 한다.

import { test, expect } from '@playwright/test';

/** `<meta>`·`<link>` 태그 전부 (스트리밍 메타데이터가 body에 붙어도 잡히게 문서 전체에서) */
const headTags = (html: string) => html.match(/<(?:meta|link)\b[^>]*>/g) ?? [];

for (const { path, secret } of [
  // 23자: 토큰 모양(22자)이 아니라 조회 없이 not-found
  { path: '/guardian/SECRETtokenSECRETtoken1', secret: 'SECRETtoken' },
  { path: '/share/SECRETcardSECRET', secret: 'SECRETcard' },
]) {
  test(`${path.split('/')[1]}: 404 화면의 메타 태그에 주소가 없다`, async ({
    request,
  }) => {
    const res = await request.get(path);
    expect(res.status()).toBe(404);
    const tags = headTags(await res.text());
    expect(tags.join('\n')).toContain('noindex');
    expect(tags.filter((t) => t.includes(secret))).toEqual([]);
    expect(
      tags.filter((t) =>
        /rel="(?:canonical|alternate)"|property="og:|name="twitter:/.test(t),
      ),
    ).toEqual([]);
  });
}
