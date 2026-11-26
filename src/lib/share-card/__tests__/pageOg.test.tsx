import { describe, expect, it } from 'vitest';
import { HERO } from '@/components/parents/copy';
import { INDEX_COPY } from '@/lib/curriculum/copy';
import {
  CURRICULUM,
  countQuests,
  countStages,
} from '@/lib/curriculum/curriculum';
import { publicPageMetadata } from '@/lib/seo/metadata';
import * as curriculumOg from '@/app/curriculum/opengraph-image';
import * as worldOgRoute from '@/app/curriculum/[world]/opengraph-image';
import * as parentsOg from '@/app/parents/opengraph-image';
import { metadata as curriculumMeta } from '@/app/curriculum/page';
import { generateMetadata as worldMeta } from '@/app/curriculum/[world]/page';
import { metadata as parentsMeta } from '@/app/parents/page';
import {
  ASCII,
  CARD_SYMBOLS,
  ksX1001Hangul,
} from '../../../../scripts/fonts/share-card-chars.mjs';
import { CURRICULUM_OG, PARENTS_OG, pageOgAlt, worldOg } from '../pageOg';
import { CARD, TEXT_W } from '../tokens';
import { emWidth } from '../text';

// 공개 페이지별 공유 미리보기 (P14-04, A막 최종 리뷰): 사이트 그림과 같은 틀, 글은 그 페이지 것·사실만

const TEXTS = [
  CURRICULUM_OG,
  PARENTS_OG,
  ...CURRICULUM.map((w) => worldOg(w.slug)),
];
const JUA = new Set([...ksX1001Hangul(), ...ASCII, ...CARD_SYMBOLS]);

describe('페이지별 OG 그림', () => {
  it('라우트: 1200×630 PNG, 빌드 때 정적 생성, 대체 글', () => {
    for (const og of [curriculumOg, worldOgRoute, parentsOg]) {
      expect(og.size).toEqual({ width: CARD.width, height: CARD.height });
      expect(og.contentType).toBe('image/png');
      expect(og.dynamic).toBe('force-static');
      expect(og.alt).toContain('파이뱀');
    }
    expect(curriculumOg.alt).toBe(pageOgAlt(CURRICULUM_OG));
    expect(parentsOg.alt).toBe(pageOgAlt(PARENTS_OG));
    expect(worldOgRoute.dynamicParams).toBe(false);
    expect(worldOgRoute.generateStaticParams()).toEqual(
      CURRICULUM.map((w) => ({ world: w.slug })),
    );
  });

  it('글은 페이지 원문·생성물에서: 제목 = 화면 제목, 개수 = 콘텐츠', () => {
    expect(CURRICULUM_OG.title.join(' ')).toBe(INDEX_COPY.title);
    expect(CURRICULUM_OG.sub).toBe(
      `그림책 ${CURRICULUM.length}권, 퀘스트 ${countQuests(CURRICULUM)}개의 차례`,
    );
    expect(PARENTS_OG.title.join(' ')).toBe(HERO.heading);
    expect(HERO.lead).toContain('배우는 내용과 안전, 집에서 시작하는 순서');
    for (const w of CURRICULUM) {
      const t = worldOg(w.slug);
      expect(t.title[0]).toBe(w.title);
      expect(t.sub).toBe(
        `스테이지 ${countStages([w])}곳, 퀘스트 ${countQuests([w])}개의 차례`,
      );
    }
    expect(() => worldOg('nope')).toThrow();
  });

  it('제목 두 줄은 Jua 서브셋 글자로, 글 영역 안에 한 줄씩 (84px), 이름표·설명도 한 줄', () => {
    for (const t of TEXTS) {
      for (const line of t.title) {
        expect(
          [...line].filter((c) => !JUA.has(c)),
          line,
        ).toEqual([]);
        expect(emWidth(line, 'display') * 84, line).toBeLessThan(TEXT_W);
      }
      expect(emWidth(t.sub, 'sans') * 30, t.sub).toBeLessThan(TEXT_W);
      expect(emWidth(t.kicker, 'sans') * 30 + 80).toBeLessThan(TEXT_W);
    }
  });

  it('메타데이터: 그 페이지들은 images를 적지 않아 폴더의 그림이 붙고, 다른 공개 페이지는 사이트 그림', async () => {
    const world = await worldMeta({
      params: Promise.resolve({ world: CURRICULUM[0].slug }),
    });
    for (const m of [curriculumMeta, world, parentsMeta]) {
      expect(m.openGraph).toBeDefined();
      expect(m.openGraph).not.toHaveProperty('images');
      // twitter도 images를 적지 않아 Next가 og 그림으로 채운다
      expect(m.twitter).not.toHaveProperty('images');
    }
    expect(
      JSON.stringify(publicPageMetadata({ title: 't', description: 'd' })),
    ).toContain('/opengraph-image');
  });
});
