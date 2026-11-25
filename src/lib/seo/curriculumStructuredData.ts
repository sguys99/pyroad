/**
 * `/curriculum` 구조화 데이터 (P14-05). 사실만: 만든 곳은 랜딩과 같은 Organization, 값은 content/ 생성물.
 * - 강의 시간·일정을 정해 두지 않으므로 `hasCourseInstance`·학습 시간은 적지 않는다
 * - 무료(`isAccessibleForFree`·가격 0 Offer)는 이용권이 켜지면(B막) 뺀다. 그때 새 값으로
 */
import { PASS_ENABLED } from '@/lib/access/flags';
import { worldCopy } from '@/lib/curriculum/copy';
import {
  countQuests,
  countStages,
  curriculumPath,
  type CurriculumWorld,
} from '@/lib/curriculum/curriculum';
import { SITE_NAME, absoluteUrl } from './site';
import { buildStructuredData, type JsonLd } from './structuredData';

export interface Crumb {
  name: string;
  path: string;
}

/** 화면 빵부스러기와 같은 배열을 쓴다. 마지막이 지금 페이지 */
export function curriculumCrumbs(world?: CurriculumWorld): Crumb[] {
  return [
    { name: SITE_NAME, path: '/' },
    { name: '배우는 내용', path: '/curriculum' },
    ...(world ? [{ name: world.title, path: curriculumPath(world.slug) }] : []),
  ];
}

function breadcrumbList(crumbs: Crumb[], siteUrl: string): JsonLd {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: c.name,
      item: absoluteUrl(c.path, siteUrl),
    })),
  };
}

function organization(siteUrl: string): JsonLd {
  const graph = buildStructuredData(siteUrl)['@graph'] as JsonLd[];
  return graph.find((n) => n['@type'] === 'Organization')!;
}

function course(world: CurriculumWorld, siteUrl: string): JsonLd {
  const url = absoluteUrl(curriculumPath(world.slug), siteUrl);
  return {
    '@type': 'Course',
    '@id': `${url}#course`,
    url,
    name: worldCopy(world.slug).heading,
    description: worldCopy(world.slug).description,
    provider: organization(siteUrl),
    inLanguage: 'ko-KR',
    educationalLevel: '초등학교 4~6학년',
    syllabusSections: world.stages.map((s) => ({
      '@type': 'Syllabus',
      name: s.title,
      description: s.description,
    })),
    ...(PASS_ENABLED
      ? {}
      : {
          isAccessibleForFree: true,
          offers: {
            '@type': 'Offer',
            category: 'Free',
            price: '0',
            priceCurrency: 'KRW',
          },
        }),
  };
}

export function worldStructuredData(
  world: CurriculumWorld,
  siteUrl: string,
): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      course(world, siteUrl),
      breadcrumbList(curriculumCrumbs(world), siteUrl),
    ],
  };
}

/** 목록: 월드마다 자기 페이지를 가리키는 ItemList (Course 내용은 월드 페이지에 한 번만) */
export function indexStructuredData(
  worlds: readonly CurriculumWorld[],
  siteUrl: string,
): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'ItemList',
        name: `${SITE_NAME} 파이썬 커리큘럼`,
        description: `그림책 ${worlds.length}권, 스테이지 ${countStages(worlds)}곳, 퀘스트 ${countQuests(worlds)}개`,
        numberOfItems: worlds.length,
        itemListElement: worlds.map((w, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: w.title,
          url: absoluteUrl(curriculumPath(w.slug), siteUrl),
        })),
      },
      breadcrumbList(curriculumCrumbs(), siteUrl),
    ],
  };
}
