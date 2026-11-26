// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEGAL_OPERATOR } from '@/lib/legal/meta';
import {
  NOTICE_RSS_LIMIT,
  buildNoticeRss,
  escapeXml,
  noticeSummary,
  publicLine,
  type RssNotice,
} from '../rss';

const notice = (over: Partial<RssNotice> = {}): RssNotice => ({
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  title: '새 소식',
  content: '본문',
  created_at: '2026-11-25T00:30:00+09:00',
  ...over,
});

function parse(xml: string) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  return doc;
}

afterEach(() => vi.unstubAllEnvs());

describe('escapeXml', () => {
  it('& < > " \' 를 이스케이프한다', () => {
    expect(escapeXml(`a & <b> "c" 'd'`)).toBe(
      'a &amp; &lt;b&gt; &quot;c&quot; &apos;d&apos;',
    );
  });

  it('XML 1.0에 쓸 수 없는 글자만 뺀다 (이모지·탭·줄바꿈은 남김)', () => {
    expect(escapeXml('가\u0000\u0008\u000B\u001F\uD800￾￿\t\n나🐍')).toBe(
      '가\t\n나🐍',
    );
  });
});

describe('noticeSummary', () => {
  it('마크다운 기호를 빼고 한 줄로', () => {
    expect(
      noticeSummary(
        '### 소제목\r\n\r\n- **굵게** *기울임* ~~지움~~\n* `코드`\n> 인용\n---\n![그림](https://a/b.png) [링크](https://a.b) <https://c.d>',
      ),
    ).toBe('소제목 굵게 기울임 지움 코드 인용 그림 링크 https://c.d');
  });

  it('150자까지만, 서로게이트 쌍을 자르지 않는다', () => {
    const out = noticeSummary('🐍'.repeat(200));
    expect(Array.from(out)).toHaveLength(150);
    expect(out).toBe(`${'🐍'.repeat(149)}…`);
    expect(noticeSummary('가'.repeat(150))).toBe('가'.repeat(150));
  });

  it('이메일·운영자 실명은 넣지 않는다 (§2.6)', () => {
    const out = noticeSummary(
      `문의 ${LEGAL_OPERATOR.name} <mailto:${LEGAL_OPERATOR.email}> ${LEGAL_OPERATOR.email} 끝`,
    );
    expect(out).not.toContain(LEGAL_OPERATOR.name);
    expect(out).not.toContain('@');
    expect(out).toMatch(/^문의 .*끝$/);
  });

  it('publicLine: mailto: 머리까지 함께 지운다', () => {
    expect(
      publicLine(`문의 mailto:a.b+c@mail.example.com 또는 MAILTO:x@y.kr 끝`),
    ).toBe('문의 또는 끝');
  });
});

describe('buildNoticeRss', () => {
  it('제목·요약·날짜(RFC 822)·절대 주소만 담은 올바른 XML', () => {
    const doc = parse(
      buildNoticeRss(
        [
          {
            ...notice({
              title: '<새> & "소식"\u0007',
              content: '## 안녕\n]]>',
            }),
            user_id: 'secret-user',
          } as RssNotice,
        ],
        'https://pyroad.example',
      ),
    );
    const item = doc.querySelector('item')!;
    const url =
      'https://pyroad.example/notice/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    expect(
      Array.from(item.children, (c) => [c.tagName, c.textContent]),
    ).toEqual([
      ['title', '<새> & "소식"'],
      ['link', url],
      ['guid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
      ['description', '안녕 ]]>'],
      ['pubDate', 'Tue, 24 Nov 2026 15:30:00 GMT'],
    ]);
    expect(doc.querySelector('channel > link')?.textContent).toBe(
      'https://pyroad.example/notice',
    );
    // 주소가 아닌 공지 id: 도메인을 바꿔도 수집기가 같은 글로 본다
    expect(item.querySelector('guid')?.getAttribute('isPermaLink')).toBe(
      'false',
    );
    expect(doc.querySelector('channel > language')?.textContent).toBe('ko');
  });

  it('공지가 없어도 올바른 피드', () => {
    const doc = parse(buildNoticeRss([]));
    expect(doc.querySelectorAll('item')).toHaveLength(0);
    expect(doc.querySelector('channel > title')?.textContent).toBe(
      'pyRoad 공지사항',
    );
  });

  it('최근 20개까지', () => {
    const many = Array.from({ length: 25 }, (_, i) => notice({ id: `n${i}` }));
    const links = Array.from(
      parse(buildNoticeRss(many)).querySelectorAll('item > link'),
      (l) => l.textContent,
    );
    expect(links).toHaveLength(NOTICE_RSS_LIMIT);
    expect(links[0]).toMatch(/\/notice\/n0$/);
  });

  it('env 주소를 따른다', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://env.example');
    expect(buildNoticeRss([notice()])).toContain(
      '<link>https://env.example/notice/aaaaaaaa',
    );
  });
});
