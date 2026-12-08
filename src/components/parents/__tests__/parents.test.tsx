// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PASS_ENABLED } from '@/lib/access/flags';
import { CONSENT_GRACE_DAYS } from '@/lib/consent/status';
import { findLeaks, secretNeedles } from '@/lib/content/leakScan';
import { loadContent } from '@/lib/content/load';
import {
  CURRICULUM,
  countQuests,
  curriculumPath,
} from '@/lib/curriculum/curriculum';
import { PRIVACY } from '@/lib/legal/privacy';
import { ENABLED_LOGIN_PROVIDERS } from '@/lib/auth/enabledProviders';
import { TERMS } from '@/lib/legal/terms';
import { COIN_RULES } from '@/lib/quest/coins';
import { DAILY_QUIZ_COUNT } from '@/lib/quest/dailyQuiz';
import { REST_AFTER_MS, REST_MS, SNOOZE_MS } from '@/lib/rest/restTimer';
import { STATIC_PAGE_PATHS } from '@/lib/security/csp';
import { PUBLIC_PATHS } from '@/lib/seo/site';
import { PROTECTED_PATHS } from '@/lib/supabase/middleware';
import { CONTENT_DIR } from '../../../../scripts/content/lib/paths';
import * as copy from '../copy';

async function render(pass = PASS_ENABLED): Promise<string> {
  vi.resetModules();
  vi.doMock('@/lib/access/flags', async (original) => ({
    ...(await original<object>()),
    PASS_ENABLED: pass,
  }));
  const { ParentsGuide } = await import('../ParentsGuide');
  return renderToStaticMarkup(<ParentsGuide />);
}

const textOf = (html: string) =>
  html
    .replace(/<script.*?<\/script>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

/** 이용권이 꺼진 동안 쓰지 않는 말 ("무료로 시작"은 괜찮음. "결제하는 곳이 없고"는 안전 문구라 따로 확인) */
const PRICE =
  /이용권|참여 ?코드|무료(?!로 시작)|\d\s*원(?![가-힣])|₩|가격|요금|할인|쿠폰/;
/** 지어낸 실적·보장 */
const HYPE = /\d+\s*명|후기|추천사|보장|최고|1위|%|만족도|성적/;

let html: string;
let text: string;
beforeAll(async () => {
  html = await render();
  text = textOf(html);
});
afterEach(() => {
  vi.doUnmock('@/lib/access/flags');
});

describe('보호자 안내 /parents (P14-06)', () => {
  it('h1 하나, 차례 링크가 모두 있는 절을 가리킴', () => {
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    for (const t of copy.TOC) {
      expect(html).toContain(`href="#${t.id}"`);
      expect(html).toContain(`<section id="${t.id}"`);
    }
  });

  it('세 권의 이름·개수·작품이 콘텐츠 생성물에서 오고 월드 페이지로 이어짐', () => {
    expect(text).toContain(`그림책 ${CURRICULUM.length}권`);
    for (const w of CURRICULUM) {
      expect(html).toContain(`href="${curriculumPath(w.slug)}"`);
      expect(text).toContain(w.title);
      expect(text).toContain(
        `스테이지 ${w.stages.length}곳에 퀘스트 ${countQuests([w])}개`,
      );
      // "권마다 프로젝트를 완성해요"의 근거
      expect(copy.projectTitles(w).length).toBeGreaterThan(0);
      for (const t of copy.projectTitles(w)) expect(text).toContain(t);
    }
    expect(text).toContain(CURRICULUM[0].stages[0].quests[0].title);
  });

  it('시간·문제 수·기한이 실제 값과 같음', () => {
    expect(
      [REST_AFTER_MS, REST_MS, SNOOZE_MS].map((ms) => ms / 60_000),
    ).toEqual([40, 5, 20]);
    expect(text).toContain('이어서 40분을 하면 파이뱀이 5분 쉬기를 권해요');
    expect(text).toContain('막지 않고 20분 뒤에 다시');
    expect(text).toContain(`하루에 많아야 ${DAILY_QUIZ_COUNT}문제`);
    expect(CONSENT_GRACE_DAYS).toBe(30);
    expect(text).toContain('30일 안에 동의가 없으면');
  });

  it('코인이 나오는 곳을 모두 말함 (COIN_RULES 에 종류가 늘면 여기서 걸림)', () => {
    const named: Record<keyof typeof COIN_RULES, string> = {
      quest: '퀘스트',
      project: '퀘스트',
      boss: '퀘스트',
      star: '퀴즈',
      mission: '미션',
      attendance: '출석',
      chest: '보물상자',
      achievement: '업적',
      share: '자랑하기',
    };
    expect(Object.keys(COIN_RULES).sort()).toEqual(Object.keys(named).sort());
    const body = copy.DAY.stops.find((s) => s.id === 'reward')!.body;
    for (const word of [...Object.values(named), '레벨 업'])
      expect(body).toContain(word);
    expect(text).not.toContain('공부해야만');
  });

  it('힌트·황금키·보는 사람을 사실대로 (P14-06 검토)', () => {
    expect(text).toContain('프로젝트는 단계마다) 세 번까지');
    expect(text).toContain('개수가 정해진 황금키');
    expect(text).toContain('처음으로 직접 풀어 내면 받을 수 있어요');
    expect(text).toContain('로그인한 다른 이용자');
    expect(text).not.toMatch(/다른 아이들|친구에겐/);
    expect(text).toContain('링크를 아는 사람은 누구나 볼 수 있으니');
    expect(text).toContain('모두 찾아내지는 못할 수 있어요');
    expect(text).toContain('나이 조건을 먼저 확인');
    for (const p of ENABLED_LOGIN_PROVIDERS)
      expect(text).toMatch(
        { kakao: /카카오/, naver: /네이버/, google: /Google/ }[p],
      );
    for (const href of [
      '/privacy#rights',
      '/privacy#outsourcing',
      '/terms',
      '/privacy',
    ])
      expect(html).toContain(`href="${href}"`);
  });

  it('법적 고지에 같은 사실이 있음 (바뀌면 여기 문구도 고친다)', () => {
    const terms = JSON.stringify(TERMS);
    const privacy = JSON.stringify(PRIVACY);
    // "아이 화면에는 결제하는 곳이 없고, 확률형 뽑기도 없어요" = 약관 제11조 (P14-21 개정)
    expect(terms).toContain('유료 아이템과 확률형 뽑기를 제공하지 않습니다');
    expect(terms).toContain(
      '아동 이용자가 보는 학습 화면에는 결제 기능과 가격을 두지 않습니다',
    );
    expect(terms).toContain('학습 기능만 이용할 수 있으며');
    expect(terms).toContain('정해진 스티커로만 반응할 수 있으며');
    expect(terms).toContain('서로 다른 이용자 3명 이상이 신고한 게시물');
    expect(terms).toContain('다른 로그인 수단으로 로그인하면 다른 계정');
    expect(privacy).toContain(
      '다른 이용자에게 공개되는 정보는 닉네임과 캐릭터(꾸민 모습 포함)뿐',
    );
    expect(privacy).toContain(
      '현재 AI 회사에 요청을 보내지 않고 미리 준비한 힌트와 답변으로 응답합니다',
    );
    expect(privacy).toContain('만든 날부터 90일이 지나면 저절로 비공개');
    expect(privacy).toContain('코드는 이용자가 \\"코드도 보여 주기\\"를 켠');
    expect(privacy).toContain('다른 사람에게 다시 보내면 그 사람도 볼 수');
    expect(terms).toContain('스티커·자랑 카드·보호자 리포트 링크');
    for (const id of ['rights', 'outsourcing'])
      expect(PRIVACY.sections.map((s) => s.id)).toContain(id);
    expect(privacy).toContain('광고·추적 목적의 쿠키는 사용하지 않습니다');
  });

  it('본문은 존댓말로 끝나고 지어낸 실적·보장이 없음', () => {
    const sentences = [
      copy.HERO.lead,
      copy.LEARN.lead,
      copy.LEARN.order,
      ...copy.DAY.stops.map((s) => s.body),
      copy.DAY.note,
      ...copy.SAFE.rules,
      ...copy.REPORT.body,
      copy.REPORT.caption,
      ...copy.START.steps.map((s) => s.body),
      ...copy.START.limits,
      ...copy.ACCESS.rules,
      copy.PARENTS_META.description,
    ];
    for (const s of sentences) expect(s).toMatch(/요\.$/);
    expect(text).not.toMatch(HYPE);
    expect(text).toContain('숫자는 예시예요');
  });

  it('표: 줄마다 보이는 것·보이지 않는 것', () => {
    expect(html.match(/role="rowheader"/g)).toHaveLength(copy.SAFE.rows.length);
    for (const r of copy.SAFE.rows)
      expect(text).toContain(`${r.who} 보이는 것 ${r.see}`);
  });

  it('정답·힌트·풀이가 HTML 에 없음', () => {
    expect(findLeaks(html, secretNeedles(loadContent(CONTENT_DIR)))).toEqual(
      [],
    );
  });

  it('구조화 데이터: 빵부스러기만, 화면과 같음 (FAQ는 랜딩 한 곳)', () => {
    const raw = /<script type="application\/ld\+json">(.*?)<\/script>/.exec(
      html,
    );
    const data = JSON.parse(raw![1]);
    expect(data['@type']).toBe('BreadcrumbList');
    expect(data.itemListElement.map((i: { name: string }) => i.name)).toEqual([
      'pyRoad',
      '보호자 안내',
    ]);
    expect(html).not.toContain('FAQPage');
  });

  it('공개 경로: 정적 CSP·sitemap 에 있고 로그인 경로가 아님, 제목·설명이 다른 공개 페이지와 다름', async () => {
    expect(STATIC_PAGE_PATHS).toContain('/parents');
    expect(PUBLIC_PATHS).toContain('/parents');
    expect(PROTECTED_PATHS.some((p) => '/parents'.startsWith(p))).toBe(false);
    const { metadata } = await import('@/app/parents/page');
    const index = await import('@/app/curriculum/page');
    expect(metadata.title).toMatch(/초등학생 파이썬/);
    expect(metadata.title).not.toBe(index.metadata.title);
    expect(metadata.description).not.toBe(index.metadata.description);
    // 공유 그림은 이 폴더의 opengraph-image.tsx (적힌 images가 있으면 파일 규칙 그림이 묻힘)
    expect(metadata.openGraph).not.toHaveProperty('images');
    const og = await import('@/app/parents/opengraph-image');
    expect(og.alt).toContain(copy.HERO.heading);
  });
});

describe('이용권 플래그 (B막)', () => {
  it('켜져 있음 (P14-20): 이용 방법에 무료 범위·참여코드·이용권 + /pricing?from=parents, 값·날수는 /pricing 한 곳에', () => {
    expect(PASS_ENABLED).toBe(true);
    expect(html).toContain('href="/pricing?from=parents"');
    expect(text).toContain(copy.ACCESS.link);
    expect(text).toContain(
      '1권 파이썬 섬 1단계 파이썬 마을 입구의 퀘스트 3개는 무료이고',
    );
    for (const r of copy.ACCESS.rules) expect(text).toContain(r);
    expect(text).toMatch(/참여코드/);
    // 값·날수·상품 이름은 /pricing 에만
    expect(text).not.toMatch(/\d\s*원(?![가-힣])|₩|\d+\s*일 동안|\d+개월/);
    // 이용권이 생겨도 거짓이 되지 않는 말만
    expect(text).not.toMatch(/모든 퀘스트|모두 무료/);
    expect(text).toContain('결제하는 곳이 없고');
  });

  it('끄면(되돌릴 때) 가격·이용권·참여코드를 말하지 않고 /pricing 링크도 없음', async () => {
    const off = await render(false);
    const offText = textOf(off);
    expect(offText).not.toMatch(PRICE);
    expect(
      `${copy.PARENTS_META.title} ${copy.PARENTS_META.description}`,
    ).not.toMatch(PRICE);
    // "결제"는 없다는 말에만
    expect(offText.match(/결제\S*/g)).toEqual(['결제하는']);
    expect(offText).toContain('결제하는 곳이 없고');
    expect(off).not.toContain('/pricing');
    expect(off).toContain('무료로 시작하기');
    for (const bad of ['29,000원', '₩100', '참여코드', '모두 무료', '요금'])
      expect(bad).toMatch(PRICE);
  });
});
