import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_NOT_FOUND,
  checkStaticPages,
  htmlFileFor,
} from '../check-static-pages';

const html = (routes: string[]) => (route: string) => routes.includes(route);

describe('정적 페이지 ↔ CSP 정적 정책 목록 (B27)', () => {
  it('랜딩만 정적이면 통과', () => {
    expect(
      checkStaticPages(
        ['/', BUILT_IN_NOT_FOUND, '/icon.svg'],
        html(['/', BUILT_IN_NOT_FOUND]),
        {
          allowed: ['/'],
          hasCatchAll: true,
        },
      ),
    ).toEqual({ unlisted: [], notStatic: [] });
  });

  it('목록에 없는 정적 페이지는 실패 대상 (nonce가 없어 스크립트가 막힘)', () => {
    expect(
      checkStaticPages(['/', '/settings'], html(['/', '/settings']), {
        hasCatchAll: true,
      }).unlisted,
    ).toEqual(['/settings']);
  });

  it('없는 주소를 받는 라우트가 없으면 기본 404도 실패 대상', () => {
    expect(
      checkStaticPages(
        ['/', BUILT_IN_NOT_FOUND],
        html(['/', BUILT_IN_NOT_FOUND]),
        {
          hasCatchAll: false,
        },
      ).unlisted,
    ).toEqual([BUILT_IN_NOT_FOUND]);
  });

  it('HTML이 아닌 정적 라우트(아이콘)는 무시', () => {
    expect(
      checkStaticPages(['/', '/icon.svg'], html(['/']), {
        allowed: ['/'],
        hasCatchAll: true,
      }),
    ).toEqual({ unlisted: [], notStatic: [] });
  });

  it('랜딩이 동적 렌더가 되면 경고 대상', () => {
    expect(
      checkStaticPages([BUILT_IN_NOT_FOUND], html([BUILT_IN_NOT_FOUND]), {
        allowed: ['/'],
        hasCatchAll: true,
      }).notStatic,
    ).toEqual(['/']);
  });

  it('법적 고지(P3-14)·커리큘럼(P14-05)·보호자 안내(P14-06)·이용 안내(P14-20)까지 모두 정적이면 기본 목록(STATIC_PAGE_PATHS)으로 통과', () => {
    const pages = [
      '/terms',
      '/privacy',
      '/licenses',
      '/curriculum',
      '/curriculum/python-island',
      '/curriculum/code-sea',
      '/curriculum/maker-city',
      '/parents',
      '/pricing',
    ];
    expect(
      checkStaticPages(
        ['/', ...pages, BUILT_IN_NOT_FOUND],
        html(['/', ...pages, BUILT_IN_NOT_FOUND]),
        { hasCatchAll: true },
      ),
    ).toEqual({ unlisted: [], notStatic: [] });
  });

  it('HTML 파일 이름', () => {
    expect(htmlFileFor('/')).toBe('index.html');
    expect(htmlFileFor('/_not-found')).toBe('_not-found.html');
    expect(htmlFileFor('/privacy')).toBe('privacy.html');
  });
});
