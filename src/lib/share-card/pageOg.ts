/**
 * 공개 페이지별 공유 미리보기 글 (P14-04, A막 최종 리뷰). 그림·틀은 사이트 OG(`SiteOgCard`)와 같고 글만 그 페이지 것.
 * 각 페이지 폴더의 `opengraph-image.tsx`가 빌드 때 PNG로 만든다. 개수·월드 이름은 콘텐츠 생성물에서 센다(글자로 적지 않음).
 * 제목 줄은 Jua 서브셋(완성형 2,350자)으로 그려지므로 그 안의 글자만 (테스트가 확인)
 */
import { GRADE_LEVEL } from '@/lib/curriculum/copy';
import {
  CURRICULUM,
  countQuests,
  countStages,
} from '@/lib/curriculum/curriculum';
import type { SiteCardText } from './site';

const KICKER = `${GRADE_LEVEL} 눈높이`;
const ART = '초록 언덕 지도 위에서 손을 흔드는 뱀 캐릭터 파이뱀';

/** 그림 대체 글: 그림 속 글 + 무대 */
export const pageOgAlt = (t: SiteCardText) =>
  `${t.title.join(' ')}. ${t.sub}. ${ART}`;

/** INDEX_COPY.title('초등학생 파이썬 커리큘럼')을 두 줄로 (테스트가 대조) */
export const CURRICULUM_OG: SiteCardText = {
  kicker: KICKER,
  title: ['초등학생 파이썬', '커리큘럼'],
  sub: `그림책 ${CURRICULUM.length}권, 퀘스트 ${countQuests(CURRICULUM)}개의 차례`,
};

export function worldOg(slug: string): SiteCardText {
  const world = CURRICULUM.find((w) => w.slug === slug);
  if (!world) throw new Error(`없는 월드: ${slug}`);
  return {
    kicker: KICKER,
    title: [world.title, '파이썬 커리큘럼'],
    sub: `스테이지 ${countStages([world])}곳, 퀘스트 ${countQuests([world])}개의 차례`,
  };
}

/** 보호자 안내 HERO.heading을 두 줄로, 설명은 HERO.lead의 "배우는 내용과 안전, 집에서 시작하는 순서" (테스트가 대조) */
export const PARENTS_OG: SiteCardText = {
  kicker: '보호자 안내',
  title: ['집에서 시작하는', '초등학생 파이썬'],
  sub: '배우는 내용과 안전, 시작하는 순서',
};
