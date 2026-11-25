import Link from 'next/link';
import { PybaemStatic } from '@/components/characters/rig';
import { WorldCoverArt } from '@/components/landing/sections/worlds/WorldCoverArt';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PASS_ENABLED } from '@/lib/access/flags';
import { GRADE_LEVEL, INDEX_COPY } from '@/lib/curriculum/copy';
import {
  CURRICULUM,
  countQuests,
  countStages,
  curriculumPath,
  stageAnchor,
  tocConcepts,
  type CurriculumWorld,
} from '@/lib/curriculum/curriculum';
import {
  curriculumCrumbs,
  indexStructuredData,
} from '@/lib/seo/curriculumStructuredData';
import { resolveSiteUrl } from '@/lib/seo/site';
import { worldTint } from '@/lib/world/worldBook';
import { AccessNote, freeRangeText } from './AccessNote';
import { CurriculumMap } from './CurriculumMap';
import { PublicShell, StartButton } from './PublicShell';
import { unlockSentence } from './unlockSentence';

/** 그림책 한 권을 펼친 두 쪽: 왼쪽은 그 월드의 지도와 소개, 오른쪽은 차례 */
function BookSpread({ world }: { world: CurriculumWorld }) {
  const id = `book-${world.order}`;
  return (
    <Card
      radius="l"
      padding="none"
      className="cu-spread"
      data-world={worldTint(world.order)}
      role="region"
      aria-labelledby={id}
    >
      <div className="cu-page">
        <CurriculumMap world={world} />
        <div className="cu-page-body">
          <h2 id={id} className="font-display text-h2 text-foreground">
            {world.order}권 {world.title}
          </h2>
          <p>{world.description}</p>
          <p className="cu-count">
            <span>스테이지 {world.stages.length}곳</span>{' '}
            <span>퀘스트 {countQuests([world])}개</span>
          </p>
          <div>
            <Button
              href={curriculumPath(world.slug)}
              prefetch={false}
              variant="secondary"
              aria-label={`${world.title}에서 배우는 내용 자세히 보기`}
            >
              자세히 보기
            </Button>
          </div>
        </div>
      </div>
      <ol className="cu-toc" role="list" aria-label={`${world.title} 차례`}>
        {world.stages.map((s) => (
          <li key={s.order}>
            <Link
              href={`${curriculumPath(world.slug)}#${stageAnchor(s.order)}`}
              prefetch={false}
              className="focus-ring"
            >
              <span className="cu-no font-sans">{s.order}</span>
              <span className="cu-toc-t">
                <b className="font-display">{s.title}</b>
                <span>{tocConcepts(s)}</span>
              </span>
              <AccessNote world={world.slug} stage={s.order} />
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  );
}

/** 공개 커리큘럼 목록 `/curriculum` (P14-05) */
export function CurriculumIndex() {
  const worlds = CURRICULUM;
  return (
    <PublicShell
      crumbs={curriculumCrumbs()}
      jsonLd={indexStructuredData(worlds, resolveSiteUrl())}
    >
      <div className="cu-hero">
        <div className="cu-hero-t">
          <h1 className="font-display text-hero text-foreground lg:text-hero-wide">
            {INDEX_COPY.heading}
          </h1>
          <p className="text-body">
            {GRADE_LEVEL} 눈높이에 맞춘 파이썬 차례예요. 변수, 조건문,
            반복문에서 출발해 게임과 작품 만들기까지, 그림책 {worlds.length}권에
            스테이지 {countStages(worlds)}곳과 퀘스트 {countQuests(worlds)}개가
            들어 있어요.
          </p>
          {PASS_ENABLED && <p className="text-body">{freeRangeText()}</p>}
          <StartButton size="lg" />
        </div>
        <div className="cu-stack" aria-hidden>
          {[...worlds].reverse().map((w) => (
            <div
              key={w.slug}
              className="wb-art"
              data-world={worldTint(w.order)}
            >
              <WorldCoverArt world={worldTint(w.order) ?? 1} />
            </div>
          ))}
        </div>
      </div>

      <ol className="cu-trail" role="list">
        {worlds.map((w, i) => (
          <li key={w.slug}>
            {i > 0 && (
              <p className="cu-between">
                <Trail flip={i % 2 === 0} />
                <span>{unlockSentence(w, worlds[i - 1])}</span>
              </p>
            )}
            <BookSpread world={w} />
          </li>
        ))}
      </ol>

      <Goodbye />
    </PublicShell>
  );
}

/** 책과 책 사이 지도 길 (그림 안의 점선, components.md "점선을 남기는 곳") */
function Trail({ flip }: { flip: boolean }) {
  return (
    <svg
      viewBox="0 0 120 88"
      className="cu-trail-art"
      data-flip={flip || undefined}
      aria-hidden
    >
      <path d="M60 2C18 22 104 34 62 52S60 78 60 86" />
    </svg>
  );
}

/** 맨 아래: 시작 안내 */
export function Goodbye() {
  return (
    <section className="cu-bye" aria-labelledby="cu-bye-t">
      <PybaemStatic state="idle" size={148} framing="stage" label="" />
      <div>
        <h2 id="cu-bye-t" className="font-display text-h2 text-foreground">
          첫 퀘스트는 “{CURRICULUM[0].stages[0].quests[0].title}”예요
        </h2>
        {/* 근거: 랜딩 FAQ device와 같음 — 반응형 웹이라 휴대폰·태블릿도 됨, 코드 입력은 키보드가 편함. 퀴즈는 키보드 없이 누르기만 */}
        <p>
          설치할 것 없이 웹 브라우저에서 바로 파이썬을 돌려요. 휴대폰과
          태블릿에서도 되고, 코드를 칠 때는 키보드가 있으면 더 편해요. 퀴즈는
          손가락으로 눌러서 풀 수 있어요.
        </p>
        <StartButton size="lg" />
        <p>
          <Link href="/parents" prefetch={false} className="cu-more focus-ring">
            보호자 안내: 안전, 하루 공부 시간, 집에서 시작하는 법
          </Link>
        </p>
      </div>
    </section>
  );
}
