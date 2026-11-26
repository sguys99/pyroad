import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CurriculumWorldPage } from '@/components/curriculum/CurriculumWorldPage';
import { worldCopy } from '@/lib/curriculum/copy';
import { CURRICULUM } from '@/lib/curriculum/curriculum';
import { publicPageMetadata } from '@/lib/seo/metadata';

export const dynamicParams = false;

export function generateStaticParams() {
  return CURRICULUM.map((w) => ({ world: w.slug }));
}

type Props = { params: Promise<{ world: string }> };

async function findWorld({ params }: Props) {
  const { world: slug } = await params;
  return CURRICULUM.find((w) => w.slug === slug);
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const world = await findWorld(props);
  if (!world) return {};
  const { title, description } = worldCopy(world.slug);
  return publicPageMetadata({ title, description, ownImage: true });
}

/** 그림책 한 권의 커리큘럼 (P14-05). 정적 페이지 */
export default async function Page(props: Props) {
  const world = await findWorld(props);
  if (!world) notFound();
  return <CurriculumWorldPage world={world} />;
}
