import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LEGAL_OPERATOR } from '@/lib/legal/meta';

// 공지 상세 메타데이터 (P14-04): 공지마다 고유 제목·설명, 운영자 실명·이메일 없음

const mocks = vi.hoisted(() => ({ data: null as unknown }));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ single: async () => ({ data: mocks.data }) }),
      }),
    }),
  }),
}));
vi.mock('@/components/notice/NoticeDetail', () => ({ NoticeDetail: null }));
vi.mock('@/components/shared/PageTransition', () => ({ PageTransition: null }));

import { generateMetadata } from '../page';

const load = () =>
  generateMetadata({ params: Promise.resolve({ noticeId: 'n1' }) });

beforeEach(() => {
  mocks.data = null;
});

describe('공지 상세 메타데이터', () => {
  it('제목·본문 요약이 문서와 공유 미리보기에 들어가고 alternates는 루트 것을 물려받는다', async () => {
    mocks.data = {
      title: '새 월드',
      content: '### 안내\n\n**새 월드**가 열려요',
    };
    const meta = await load();
    expect(meta.title).toEqual({ absolute: '새 월드 - pyRoad' });
    expect(meta.description).toBe('안내 새 월드가 열려요');
    expect(meta.openGraph).toMatchObject({
      title: '새 월드 - pyRoad',
      description: '안내 새 월드가 열려요',
    });
    expect(meta).not.toHaveProperty('alternates');
  });

  it('운영자 실명·이메일을 빼고, 남는 글이 없으면 기본 문구', async () => {
    const personal = `${LEGAL_OPERATOR.name} ${LEGAL_OPERATOR.email}`;
    mocks.data = { title: personal, content: personal };
    const meta = await load();
    expect(JSON.stringify(meta)).not.toContain(LEGAL_OPERATOR.name);
    expect(JSON.stringify(meta)).not.toContain('@');
    expect(meta.title).toEqual({ absolute: '공지사항 - pyRoad' });
    expect(meta.description).toBe('pyRoad 공지: 공지사항');
  });

  it('없는 공지는 공지 레이아웃 값 그대로 (화면이 404)', async () => {
    expect(await load()).toEqual({});
  });
});
