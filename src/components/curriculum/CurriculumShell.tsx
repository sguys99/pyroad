import type { ReactNode } from 'react';
import Link from 'next/link';
import { LegalNav } from '@/components/legal/LegalPageShell';
import { Button } from '@/components/ui/button';
import { LEGAL_OPERATOR } from '@/lib/legal/meta';
import type { Crumb } from '@/lib/seo/curriculumStructuredData';
import { serializeJsonLd, type JsonLd } from '@/lib/seo/structuredData';

// 지도 재질(worldMap.css)·표지 재질(worldBook.css)은 월드맵과 같은 그림을 그리려고 함께 싣는다
import '@/components/world/map/worldMap.css';
import '@/components/world/book/worldBook.css';
import './curriculum.css';

/** 랜딩으로 (로그인 시트가 거기 있다). 로그인한 사람은 미들웨어가 지도로 보낸다 */
export function StartButton({ size }: { size?: 'sm' | 'lg' }) {
  return (
    <Button href="/" prefetch={false} size={size}>
      무료로 시작하기
    </Button>
  );
}

/** 공개 커리큘럼 틀 (P14-05): 머리(서비스 이름·시작 버튼) + 빵부스러기 + 본문 + 바닥(공지·법적 고지). 서버 컴포넌트 */
export function CurriculumShell({
  crumbs,
  jsonLd,
  world,
  children,
}: {
  crumbs: readonly Crumb[];
  jsonLd: JsonLd;
  /** 월드 틴트 */
  world?: number;
  children: ReactNode;
}) {
  return (
    <div className="cu" data-world={world}>
      <script
        type="application/ld+json"
        // 값은 코드 상수·콘텐츠 생성물뿐이고 serializeJsonLd가 <·>·&를 이스케이프한다
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <header className="cu-top">
        <div className="cu-in flex items-center justify-between gap-4 py-2">
          <Link
            href="/"
            prefetch={false}
            className="focus-ring inline-flex min-h-touch items-center rounded-md font-display text-h3 text-primary-text"
          >
            {LEGAL_OPERATOR.serviceName}
          </Link>
          <StartButton size="sm" />
        </div>
      </header>
      <main className="cu-in pt-2 pb-16">
        <nav aria-label="지금 위치">
          <ol className="cu-crumbs" role="list">
            {crumbs.map((c, i) => (
              <li key={c.path}>
                {i < crumbs.length - 1 ? (
                  <Link href={c.path} prefetch={false} className="focus-ring">
                    {c.name}
                  </Link>
                ) : (
                  <span aria-current="page">{c.name}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>
        {children}
      </main>
      <footer className="border-t border-line">
        <div className="cu-in flex flex-wrap items-center gap-x-6 py-4 text-caption">
          <Link
            href="/notice"
            prefetch={false}
            className="focus-ring inline-flex min-h-touch items-center rounded-md text-muted-foreground underline-offset-4 hover:underline"
          >
            공지사항
          </Link>
          <LegalNav />
        </div>
      </footer>
    </div>
  );
}
