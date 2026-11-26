import type { Metadata } from 'next';
import { ParentsGuide } from '@/components/parents/ParentsGuide';
import { PARENTS_META } from '@/components/parents/copy';
import { publicPageMetadata } from '@/lib/seo/metadata';

export const metadata: Metadata = publicPageMetadata({
  ...PARENTS_META,
  ownImage: true,
});

/** 공개 보호자 안내 (P14-06). 정적 페이지 */
export default function ParentsPage() {
  return <ParentsGuide />;
}
