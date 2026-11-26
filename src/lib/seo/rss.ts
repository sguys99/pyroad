/**
 * 공지 RSS 2.0 (P14-03). `src/app/notice/rss.xml/route.ts`가 쓴다.
 * 공개 공지의 제목·요약·날짜만. 글쓴이와 운영자 실명·이메일은 넣지 않는다(§2.6, site.ts 머리말)
 */
import { LEGAL_OPERATOR } from '@/lib/legal/meta';
import { noticePreview } from '@/lib/notice/preview';
import type { Notice } from '@/lib/types/database';
import {
  DEFAULT_LOCALE,
  LOCALES,
  SITE_NAME,
  absoluteUrl,
  resolveSiteUrl,
} from './site';

export const NOTICE_RSS_PATH = '/notice/rss.xml';
export const NOTICE_RSS_TITLE = `${SITE_NAME} 공지사항`;
export const NOTICE_RSS_LIMIT = 20;
/** 요약 글자 수 (코드 포인트) */
const SUMMARY_MAX = 150;

export type RssNotice = Pick<Notice, 'id' | 'title' | 'content' | 'created_at'>;

const XML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

/** XML 1.0에 쓸 수 없는 글자(제어 문자·짝 없는 서로게이트·U+FFFE/FFFF)를 빼고 이스케이프 */
export function escapeXml(text: string): string {
  return text
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/[&<>"']/g, (c) => XML_ENTITIES[c]);
}

/** 한 줄 글자 + 이메일·운영자 실명 제거. 공지 상세 메타데이터도 쓴다 (P14-04) */
export function publicLine(text: string): string {
  return text
    .replace(/(?:mailto:)?[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi, '')
    .replaceAll(LEGAL_OPERATOR.name, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 본문 마크다운 → 한 줄 요약 */
export function noticeSummary(content: string): string {
  const line = publicLine(
    noticePreview(
      content
        // noticePreview가 다루지 않는 것: 목록·인용·가로줄 머리, 그림
        .replace(/^[ \t]*(?:[-*_]{3,}[ \t]*$|[-*+>][ \t]+)/gm, '')
        .replace(/!(\[[^\]]*\]\([^)]*\))/g, '$1'),
    )
      .replace(/\*([^*\s][^*\n]*)\*/g, '$1')
      .replace(/~~|`/g, ''),
  );
  const chars = Array.from(line);
  return chars.length > SUMMARY_MAX
    ? `${chars
        .slice(0, SUMMARY_MAX - 1)
        .join('')
        .trimEnd()}…`
    : line;
}

/** `notices`는 최신순 */
export function buildNoticeRss(
  notices: readonly RssNotice[],
  siteUrl: string = resolveSiteUrl(),
): string {
  const items = notices.slice(0, NOTICE_RSS_LIMIT).map((n) => {
    const url = escapeXml(absoluteUrl(`/notice/${n.id}`, siteUrl));
    return `    <item>
      <title>${escapeXml(publicLine(n.title))}</title>
      <link>${url}</link>
      <guid isPermaLink="false">${escapeXml(n.id)}</guid>
      <description>${escapeXml(noticeSummary(n.content))}</description>
      <pubDate>${new Date(n.created_at).toUTCString()}</pubDate>
    </item>
`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${escapeXml(NOTICE_RSS_TITLE)}</title>
    <link>${escapeXml(absoluteUrl('/notice', siteUrl))}</link>
    <description>${escapeXml(`${SITE_NAME}의 새 소식과 안내를 모아 둔 곳이에요.`)}</description>
    <language>${LOCALES[DEFAULT_LOCALE].htmlLang}</language>
${items.join('')}  </channel>
</rss>
`;
}
