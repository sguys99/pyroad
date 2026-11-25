import Link from 'next/link';
import { WorldCoverArt } from '@/components/landing/sections/worlds/WorldCoverArt';
import { Landmark } from '@/components/world/map/MapArt';
import { PASS_ENABLED } from '@/lib/access/flags';
import { SHOT_FILES, worldCopy, type Shot } from '@/lib/curriculum/copy';
import {
  CURRICULUM,
  countQuests,
  curriculumPath,
  questTypeSummary,
  stageAnchor,
  type CurriculumStage,
  type CurriculumWorld,
} from '@/lib/curriculum/curriculum';
import {
  curriculumCrumbs,
  worldStructuredData,
} from '@/lib/seo/curriculumStructuredData';
import { resolveSiteUrl } from '@/lib/seo/site';
import { worldTint } from '@/lib/world/worldBook';
import { AccessNote, freeRangeText } from './AccessNote';
import { CurriculumMap } from './CurriculumMap';
import { CurriculumShell, StartButton } from './CurriculumShell';
import { Goodbye } from './CurriculumIndex';
import { unlockSentence } from './unlockSentence';

function ShotFigure({ shot }: { shot: Shot }) {
  const { version, widths, height } = SHOT_FILES[shot.id];
  const [small, large] = widths;
  const src = (format: string) =>
    `/images/${shot.id}-${small}w.v${version}.${format} ${small}w, /images/${shot.id}-${large}w.v${version}.${format} ${large}w`;
  const sizes = `(min-width: 1024px) ${Math.min(small, 420)}px, (min-width: 480px) ${Math.min(small, 400)}px, calc(100vw - 2rem)`;
  return (
    <figure className="cu-shot" data-phone={small < 400 || undefined}>
      <picture>
        <source type="image/avif" srcSet={src('avif')} sizes={sizes} />
        <img
          src={`/images/${shot.id}-${large}w.v${version}.webp`}
          srcSet={src('webp')}
          sizes={sizes}
          width={large}
          height={height}
          alt={shot.alt}
          loading="lazy"
          decoding="async"
        />
      </picture>
      <figcaption>{shot.caption}</figcaption>
    </figure>
  );
}

function StageEntry({
  world,
  stage,
  shots,
}: {
  world: CurriculumWorld;
  stage: CurriculumStage;
  shots: readonly Shot[];
}) {
  return (
    <li id={stageAnchor(stage.order)} className="cu-stage" tabIndex={-1}>
      <div className="wm cu-scene" aria-hidden>
        {/* 퀘스트 이야기 쪽(StoryPage)과 같은 랜드마크 장면 */}
        <svg
          viewBox={stage.isFinal ? '-135 -163 270 187' : '-110 -128 220 152'}
          className="wm-art"
        >
          <path
            className="wm-f wm-sage"
            d="M-640 -2 C-360 -18 -150 -24 -40 -6 S200 -28 640 -8 V60 H-640Z"
          />
          <Landmark theme={stage.theme} boss={stage.isFinal} />
        </svg>
      </div>
      <div className="cu-stage-main">
        <h3 className="font-display text-h2 text-foreground">
          <span className="cu-no font-sans" aria-hidden>
            {stage.order}
          </span>
          <span className="sr-only">{stage.order}단계 </span>
          {stage.title}
        </h3>
        <p className="text-body">{stage.description}</p>
        <p className="cu-count">
          <span>퀘스트 {stage.quests.length}개</span>{' '}
          <span>{questTypeSummary(stage)}</span>{' '}
          <AccessNote world={world.slug} stage={stage.order} />
        </p>
        <h4>배우는 개념</h4>
        <ul className="cu-concepts">
          {stage.concepts.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </div>
      <div className="cu-stage-side">
        <h4>이런 퀘스트를 풀어요</h4>
        <ul>
          {stage.quests.map((q) => (
            <li key={q.title}>{q.title}</li>
          ))}
        </ul>
      </div>
      {shots.length > 0 && (
        <div className="cu-shots">
          {shots.map((s) => (
            <ShotFigure key={s.id} shot={s} />
          ))}
        </div>
      )}
    </li>
  );
}

function BookLink({
  world,
  children,
}: {
  world: CurriculumWorld;
  children: string;
}) {
  return (
    <Link
      href={curriculumPath(world.slug)}
      prefetch={false}
      className="cu-book focus-ring"
      data-world={worldTint(world.order)}
    >
      <span className="wb-art cu-book-art" aria-hidden>
        <WorldCoverArt world={worldTint(world.order) ?? 1} />
      </span>
      <span>
        <span className="text-caption text-muted-foreground">{children}</span>
        <b className="font-display text-h3">
          {world.order}권 {world.title}
        </b>
      </span>
    </Link>
  );
}

/** 그림책 한 권 `/curriculum/[world]` (P14-05): 지도(차례) → 스테이지마다 개념·퀘스트·예시 화면 */
export function CurriculumWorldPage({ world }: { world: CurriculumWorld }) {
  const copy = worldCopy(world.slug);
  const at = CURRICULUM.findIndex((w) => w.slug === world.slug);
  const prev = CURRICULUM[at - 1];
  const next = CURRICULUM[at + 1];
  return (
    <CurriculumShell
      crumbs={curriculumCrumbs(world)}
      jsonLd={worldStructuredData(world, resolveSiteUrl())}
      world={worldTint(world.order)}
    >
      <div className="cu-intro">
        <h1 className="font-display text-hero text-foreground lg:text-hero-wide">
          {copy.heading}
        </h1>
        <div>
          <p className="text-body">{copy.lead}</p>
          <p className="text-body">
            그림책 {world.order}권이고, 스테이지 {world.stages.length}곳에
            퀘스트 {countQuests([world])}개가 있어요.
            {prev && ` ${unlockSentence(world, prev)}`}
          </p>
          {PASS_ENABLED && <p className="text-body">{freeRangeText()}</p>}
          <StartButton size="lg" />
        </div>
      </div>

      <CurriculumMap world={world} linked />

      <section aria-labelledby="cu-stages-t" className="cu-stages-wrap">
        <h2 id="cu-stages-t" className="font-display text-h2 text-foreground">
          {world.title} 차례
        </h2>
        <ol className="cu-stages" role="list">
          {world.stages.map((s) => (
            <StageEntry
              key={s.order}
              world={world}
              stage={s}
              shots={copy.shots.filter((x) => x.stage === s.order)}
            />
          ))}
        </ol>
      </section>

      <nav aria-label="다른 그림책" className="cu-books">
        {prev && <BookLink world={prev}>앞 권</BookLink>}
        {next && <BookLink world={next}>다음 권</BookLink>}
      </nav>

      <Goodbye />
    </CurriculumShell>
  );
}
