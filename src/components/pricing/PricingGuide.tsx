import Link from 'next/link';
import { PybaemStatic } from '@/components/characters/rig';
import { freeRangeText } from '@/components/curriculum/AccessNote';
import { CurriculumMap } from '@/components/curriculum/CurriculumMap';
import { PublicShell, StartButton } from '@/components/curriculum/PublicShell';
import { buildFaqStructuredData } from '@/components/landing/sections/faq/faq';
import { WorldCoverArt } from '@/components/landing/sections/worlds/WorldCoverArt';
import { Card } from '@/components/ui/card';
import { PASS_PRODUCTS, monthlyPrice, won } from '@/lib/access/products';
import { curriculumPath } from '@/lib/curriculum/curriculum';
import { LEGAL_OPERATOR } from '@/lib/legal/meta';
import { breadcrumbList, type Crumb } from '@/lib/seo/curriculumStructuredData';
import { SITE_NAME, resolveSiteUrl } from '@/lib/seo/site';
import { worldTint } from '@/lib/world/worldBook';
import { PricingViewTracker } from './PricingViewTracker';
import {
  BETA,
  CLOSING,
  FREE_BOOKS,
  HERO,
  PASS,
  PASS_BOOKS,
  PRICING_FAQ,
  RANGE,
} from './copy';

// 절·차례 길·글머리는 보호자 안내와 같은 모양 (`pg-`)
import '@/components/parents/parents.css';
import './pricing.css';

const CRUMBS: readonly Crumb[] = [
  { name: SITE_NAME, path: '/' },
  { name: '이용 안내', path: '/pricing' },
];

/** 이용 안내 `/pricing` (P14-07). 이용권을 켠 뒤에만. 문구·근거는 copy.ts. 서버 컴포넌트 */
export function PricingGuide() {
  const siteUrl = resolveSiteUrl();
  return (
    <PublicShell
      crumbs={CRUMBS}
      jsonLd={{
        '@context': 'https://schema.org',
        // 상품 Offer 는 랜딩 WebApplication 한 곳(structuredData.ts, 같은 상품을 두 번 적지 않음)
        '@graph': [
          breadcrumbList(CRUMBS, siteUrl),
          buildFaqStructuredData(PRICING_FAQ),
        ],
      }}
    >
      <PricingViewTracker />
      {/* 펼친 그림책 두 쪽: 어른께 드리는 글 | 이용권 값 */}
      <Card radius="l" padding="none" className="pg-book">
        <div className="pg-letter">
          <h1 className="font-display text-hero text-foreground lg:text-hero-wide">
            {HERO.heading}
          </h1>
          <p>{freeRangeText()}</p>
          <p>{HERO.beta}</p>
          <StartButton size="lg" />
          <PybaemStatic
            state="teach"
            size={132}
            framing="stage"
            label=""
            className="pg-letter-py"
            idPrefix="pr-hi-"
          />
        </div>
        <section className="pg-toc pr-pass" aria-labelledby="pass-t">
          <h2 id="pass-t" className="font-display">
            {PASS.heading}
          </h2>
          <ul className="pr-prices" role="list">
            {PASS_PRODUCTS.map((p) => (
              <li key={p.months}>
                <h3 className="font-display">{p.months}개월 이용권</h3>
                <p>
                  <b className="font-display">{won(p.price)}</b>{' '}
                  <span>한 달에 약 {won(monthlyPrice(p))}</span>
                </p>
              </li>
            ))}
          </ul>
          {/* C막(P14-24): 결제 버튼 자리. 보호자 링크에서만 */}
          <ul className="pg-rules">
            {PASS.facts.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </section>
      </Card>

      <section id="range" className="pg-sec" aria-labelledby="range-t">
        <h2 id="range-t" className="font-display">
          {RANGE.heading}
        </h2>
        {FREE_BOOKS.map(({ world, stages }) => (
          <div key={world.slug} className="pr-free">
            <CurriculumMap world={world} freeRange />
            <div>
              <h3 className="font-display">무료로 걷는 곳</h3>
              <p>{RANGE.free}</p>
              <ol role="list">
                {stages.map((s) => (
                  <li key={s.order}>
                    <span className="cu-no font-sans">{s.order}</span>
                    <b className="font-display">{s.title}</b>{' '}
                    <span>
                      퀘스트 {s.free ? s.quests.length : s.freeQuests}개
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        ))}
        <div className="pr-more">
          <div>
            <h3 className="font-display">이용권으로 여는 곳</h3>
            <p>{RANGE.pass}</p>
          </div>
          <ul className="pr-books" role="list">
            {PASS_BOOKS.map(({ world, stages, quests }) => (
              <li key={world.slug} data-world={worldTint(world.order)}>
                <span className="wb-art pg-cover" aria-hidden>
                  <WorldCoverArt world={worldTint(world.order) ?? 1} />
                </span>
                <div>
                  <h4>
                    <Link
                      href={curriculumPath(world.slug)}
                      prefetch={false}
                      className="cu-more font-display focus-ring"
                    >
                      {world.order}권 {world.title}
                    </Link>
                  </h4>
                  <p>
                    {stages[0].freeQuests > 0
                      ? `${stages[0].order}단계 ${stages[0].title}의 남은 퀘스트부터, `
                      : stages.length < world.stages.length &&
                        `${stages[0].order}단계 ${stages[0].title}부터, `}
                    퀘스트 {quests}개
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <ul className="pg-rules pr-notes">
          <li>{RANGE.order}</li>
          <li>{RANGE.always}</li>
        </ul>
      </section>

      <section id="beta" className="pg-sec pr-beta" aria-labelledby="beta-t">
        <div>
          <h2 id="beta-t" className="font-display">
            {BETA.heading}
          </h2>
          <p>{BETA.lead}</p>
          <p>
            {BETA.ask}{' '}
            <a
              href={`mailto:${LEGAL_OPERATOR.email}`}
              className="cu-more focus-ring"
            >
              {LEGAL_OPERATOR.email}
            </a>
          </p>
        </div>
        <ol className="pg-steps" role="list">
          {BETA.steps.map((s, i) => (
            <li key={s.title}>
              <span className="cu-no font-sans" aria-hidden>
                {i + 1}
              </span>
              <div>
                <h3 className="font-display">{s.title}</h3>
                <p>{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section id="faq" className="pg-sec" aria-labelledby="faq-t">
        <h2 id="faq-t" className="font-display">
          자주 묻는 질문
        </h2>
        {/* 환불(청약철회)은 C막에서 약관과 함께 (P14-24) */}
        <div className="pr-faq">
          {PRICING_FAQ.map((f) => (
            <div key={f.id}>
              <h3 className="font-display">{f.q}</h3>
              <p>{f.a}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="cu-bye" aria-labelledby="pr-bye-t">
        <PybaemStatic
          state="cheer"
          size={148}
          framing="stage"
          label=""
          idPrefix="pr-bye-"
        />
        <div>
          <h2 id="pr-bye-t" className="font-display text-h2 text-foreground">
            {CLOSING.heading}
          </h2>
          <p>{CLOSING.body}</p>
          <StartButton size="lg" />
          <p>
            <Link
              href="/parents"
              prefetch={false}
              className="cu-more focus-ring"
            >
              보호자 안내: 배우는 내용, 안전, 집에서 시작하는 법
            </Link>
          </p>
        </div>
      </section>
    </PublicShell>
  );
}
