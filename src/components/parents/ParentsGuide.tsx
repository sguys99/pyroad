import Link from 'next/link';
import { PybaemStatic } from '@/components/characters/rig';
import { freeRangeText } from '@/components/curriculum/AccessNote';
import { CurriculumMap } from '@/components/curriculum/CurriculumMap';
import { ShotFigure } from '@/components/curriculum/CurriculumWorldPage';
import { PublicShell, StartButton } from '@/components/curriculum/PublicShell';
import { DailyBars } from '@/components/guardian-report/DailyBars';
import { WorldCoverArt } from '@/components/landing/sections/worlds/WorldCoverArt';
import { Card } from '@/components/ui/card';
import { Stars } from '@/components/ui/reward-icon';
import { PASS_ENABLED } from '@/lib/access/flags';
import { pricingPath } from '@/lib/analytics/events';
import { SHOT_FILES, worldCopy } from '@/lib/curriculum/copy';
import {
  CURRICULUM,
  countQuests,
  curriculumPath,
} from '@/lib/curriculum/curriculum';
import { breadcrumbList, type Crumb } from '@/lib/seo/curriculumStructuredData';
import { SITE_NAME, resolveSiteUrl } from '@/lib/seo/site';
import { worldTint } from '@/lib/world/worldBook';
import {
  ACCESS,
  CLOSING,
  DAY,
  HERO,
  LEARN,
  REPORT,
  REPORT_SAMPLE,
  SAFE,
  START,
  TOC,
  projectTitles,
} from './copy';

import './parents.css';

const CRUMBS: readonly Crumb[] = [
  { name: SITE_NAME, path: '/' },
  { name: '보호자 안내', path: '/parents' },
];

/** 문장 안 약관·방침 링크 (조사까지 문장으로 읽힘) */
function LegalLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} prefetch={false} className="pg-inline focus-ring">
      {children}
    </Link>
  );
}

/** 하루 길의 그림: 지도·공책은 진짜 화면, 나머지는 앱에 나오는 그림 그대로 */
const DAY_ART: Record<(typeof DAY.stops)[number]['id'], React.ReactNode> = {
  map: <CurriculumMap world={CURRICULUM[0]} />,
  code: (
    // eslint-disable-next-line @next/next/no-img-element -- 이미 만든 AVIF·WebP (ShotFigure와 같은 파일)
    <img
      src={`/images/curriculum-island-code-584w.v${SHOT_FILES['curriculum-island-code'].version}.webp`}
      width={584}
      height={433}
      alt=""
      loading="lazy"
      decoding="async"
    />
  ),
  hint: <PybaemStatic state="teach" size={116} framing="stage" label="" />,
  reward: <Stars n={3} size={40} label={false} />,
  rest: (
    <PybaemStatic
      state="sleep"
      size={116}
      framing="stage"
      label=""
      idPrefix="pg-rest-"
    />
  ),
};

/** 공개 보호자 안내 `/parents` (P14-06): 그림책의 "함께 읽는 어른을 위한 쪽". 문구·근거는 copy.ts. 서버 컴포넌트 */
export function ParentsGuide() {
  const last = CURRICULUM[CURRICULUM.length - 1];
  const turtle = worldCopy(last.slug).shots[0];
  return (
    <PublicShell
      crumbs={CRUMBS}
      jsonLd={{
        '@context': 'https://schema.org',
        ...breadcrumbList(CRUMBS, resolveSiteUrl()),
      }}
    >
      {/* 펼친 그림책 두 쪽: 어른께 드리는 글 | 차례(한마디 답) */}
      <Card radius="l" padding="none" className="pg-book">
        <div className="pg-letter">
          <h1 className="font-display text-hero text-foreground lg:text-hero-wide">
            {HERO.heading}
          </h1>
          <p>{HERO.lead}</p>
          <StartButton size="lg" />
          <PybaemStatic
            state="wave"
            size={132}
            framing="stage"
            label=""
            className="pg-letter-py"
            idPrefix="pg-hi-"
          />
        </div>
        <nav className="pg-toc" aria-label="이 쪽의 차례">
          <ol role="list">
            {TOC.map((t) => (
              <li key={t.id}>
                <a href={`#${t.id}`} className="focus-ring">
                  <b className="font-display">{t.q}</b> <span>{t.a}</span>
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </Card>

      <section id="learn" className="pg-sec" aria-labelledby="learn-t">
        <h2 id="learn-t" className="font-display">
          {LEARN.heading}
        </h2>
        <p className="pg-lead">
          {LEARN.lead} {LEARN.order}
        </p>
        <div className="pg-learn">
          <ol className="pg-vols" role="list">
            {CURRICULUM.map((w) => (
              <li key={w.slug} data-world={worldTint(w.order)}>
                <span className="wb-art pg-cover" aria-hidden>
                  <WorldCoverArt world={worldTint(w.order) ?? 1} />
                </span>
                <div>
                  <h3 className="font-display">
                    <Link
                      href={curriculumPath(w.slug)}
                      prefetch={false}
                      className="focus-ring"
                    >
                      {w.order}권 {w.title}
                    </Link>
                  </h3>
                  <p>{w.description}</p>
                  <p>
                    스테이지 {w.stages.length}곳에 퀘스트 {countQuests([w])}개가
                    있고, 이런 작품을 만들어요.
                  </p>
                  <ul className="pg-works">
                    {projectTitles(w).map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </div>
              </li>
            ))}
          </ol>
          <ShotFigure shot={turtle} />
        </div>
        <p>
          <Link
            href="/curriculum"
            prefetch={false}
            className="cu-more focus-ring"
          >
            스테이지마다 배우는 개념까지 모두 보기
          </Link>
        </p>
      </section>

      <section id="day" className="pg-sec" aria-labelledby="day-t">
        <h2 id="day-t" className="font-display">
          {DAY.heading}
        </h2>
        <div className="pg-day">
          <svg
            className="pg-road"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden
          >
            <path
              d="M10 26 C20 26 20 78 30 78 S40 26 50 26 S60 78 70 78 S80 26 90 26"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <ol role="list">
            {DAY.stops.map((s) => (
              <li key={s.id}>
                <div className="pg-pic" data-pic={s.id} aria-hidden>
                  {DAY_ART[s.id]}
                </div>
                <div>
                  <h3 className="font-display">{s.title}</h3>
                  <p>{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <p className="pg-lead pt-2">{DAY.note}</p>
      </section>

      <section id="safe" className="pg-sec" aria-labelledby="safe-t">
        <h2 id="safe-t" className="font-display">
          {SAFE.heading}
        </h2>
        {/* 좁은 화면에서 줄을 쌓으면(display: block) 표 의미가 사라지는 브라우저가 있어 role 을 적는다 */}
        <table className="pg-table" role="table" aria-labelledby="safe-t">
          <thead role="rowgroup">
            <tr role="row">
              <td role="cell" />
              {SAFE.columns.map((c) => (
                <th key={c} scope="col" role="columnheader">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {SAFE.rows.map((r) => (
              <tr key={r.who} role="row">
                <th scope="row" role="rowheader" className="font-display">
                  {r.who}
                </th>
                {[r.see, r.hide].map((text, i) => (
                  <td key={i} role="cell">
                    <b className="pg-cell-k" aria-hidden>
                      {SAFE.columns[i]}
                    </b>
                    {text}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="pg-lead">
          {SAFE.processors}
          <LegalLink href="/privacy#outsourcing">개인정보처리방침</LegalLink>에
          적어 두었어요.
        </p>
        <h3 className="pg-h3 font-display">{SAFE.rulesHeading}</h3>
        <ul className="pg-rules">
          {SAFE.rules.map((r) => (
            <li key={r}>{r}</li>
          ))}
          <li>
            {SAFE.rights}
            <LegalLink href="/privacy#rights">개인정보처리방침</LegalLink>에
            있어요.
          </li>
        </ul>
      </section>

      <section
        id="report"
        className="pg-sec pg-report"
        aria-labelledby="report-t"
      >
        <div>
          <h2 id="report-t" className="font-display">
            {REPORT.heading}
          </h2>
          {REPORT.body.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
        <figure>
          <Card radius="l" padding="lg" className="grid gap-4">
            <DailyBars report={REPORT_SAMPLE} />
          </Card>
          <figcaption>{REPORT.caption}</figcaption>
        </figure>
      </section>

      <section id="start" className="pg-sec" aria-labelledby="start-t">
        <h2 id="start-t" className="font-display">
          {START.heading}
        </h2>
        <div className="pg-start">
          <ol className="pg-steps" role="list">
            {START.steps.map((s, i) => (
              <li key={s.title}>
                <span className="cu-no font-sans" aria-hidden>
                  {i + 1}
                </span>
                <div>
                  <h3 className="font-display">{s.title}</h3>
                  <p>{s.body}</p>
                  {'link' in s && (
                    <p>
                      <Link
                        href={s.link.href}
                        prefetch={false}
                        className="cu-more focus-ring"
                      >
                        {s.link.label}
                      </Link>
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <div className="pg-limits">
            <h3 className="pg-h3 font-display">{START.limitsHeading}</h3>
            <ul className="pg-rules">
              {START.limits.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            {PASS_ENABLED && (
              <>
                <h3 className="pg-h3 font-display">{ACCESS.heading}</h3>
                <ul className="pg-rules">
                  <li>{freeRangeText()}</li>
                  {ACCESS.rules.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
                <p>
                  <Link
                    href={pricingPath('parents')}
                    prefetch={false}
                    className="cu-more focus-ring"
                  >
                    {ACCESS.link}
                  </Link>
                </p>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="cu-bye" aria-labelledby="pg-bye-t">
        <PybaemStatic
          state="cheer"
          size={148}
          framing="stage"
          label=""
          idPrefix="pg-bye-"
        />
        <div>
          <h2 id="pg-bye-t" className="font-display text-h2 text-foreground">
            {CLOSING.heading}
          </h2>
          <p>
            {CLOSING.body}
            <LegalLink href="/terms">이용약관</LegalLink>과{' '}
            <LegalLink href="/privacy">개인정보처리방침</LegalLink>에 있어요.
          </p>
          <StartButton size="lg" />
        </div>
      </section>
    </PublicShell>
  );
}
