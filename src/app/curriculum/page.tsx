import type { Metadata } from 'next';
import { CurriculumIndex } from '@/components/curriculum/CurriculumIndex';
import { GRADE_LEVEL, INDEX_COPY } from '@/lib/curriculum/copy';
import {
  CURRICULUM,
  countQuests,
  countStages,
} from '@/lib/curriculum/curriculum';
import { publicPageMetadata } from '@/lib/seo/metadata';

export const metadata: Metadata = publicPageMetadata({
  title: INDEX_COPY.title,
  description: `${GRADE_LEVEL} 눈높이의 파이썬 커리큘럼이에요. 변수와 조건문, 반복문부터 게임 만들기까지 그림책 ${CURRICULUM.length}권, 스테이지 ${countStages(CURRICULUM)}곳, 퀘스트 ${countQuests(CURRICULUM)}개의 차례를 볼 수 있어요.`,
  ownImage: true,
});

/** 공개 커리큘럼 목록 (P14-05). 정적 페이지 */
export default function CurriculumPage() {
  return <CurriculumIndex />;
}
