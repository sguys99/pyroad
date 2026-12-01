import Link from 'next/link';
import {
  CalendarCheck,
  CalendarDays,
  Flame,
  Lightbulb,
  Map as MapIcon,
  MessageSquareText,
  Star,
  Swords,
  Ticket,
  Trophy,
  Zap,
} from 'lucide-react';
import { BetaSurvey, type BetaSend } from '@/components/access/BetaSurvey';
import { guardianPassCopy } from '@/components/access/copy';
import { PybaemStatic } from '@/components/characters/rig';
import { UserAvatar } from '@/components/profile/UserAvatar';
import { cn } from '@/lib/utils';
import { PASS_ENABLED } from '@/lib/access/flags';
import { pricingPath } from '@/lib/analytics/events';
import type { PassStatus } from '@/lib/access/status';
import type { Willingness } from '@/lib/access/betaFeedback';
import {
  reportSummary,
  weekRange,
  type GuardianReport,
} from '@/lib/guardian-report/report';
import { DailyBars } from './DailyBars';
import { GuardianReportActions } from './GuardianReportActions';

/** 보호자 안내·이용 안내로 가는 글자 링크 */
const FOOT_LINK =
  'inline-flex min-h-touch w-fit items-center rounded-md text-small font-bold text-primary-text underline underline-offset-4 focus-ring';

/** 로고 줄 (공유 페이지와 같은 모양) */
function ReportHeader() {
  return (
    <header className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-gutter py-4">
      <Link
        href="/"
        className="inline-flex min-h-touch items-center font-display text-h2 text-primary-text"
      >
        pyRoad
      </Link>
      <span className="text-caption text-muted-foreground">
        보호자용 학습 리포트
      </span>
    </header>
  );
}

function Panel({
  title,
  icon,
  children,
  className,
  testId,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <section
      className={cn(
        'grid content-start gap-4 rounded-2xl bg-card p-5 shadow-card print:break-inside-avoid print:shadow-none print:ring-1 print:ring-line',
        className,
      )}
      data-surface="raised"
      data-testid={testId}
    >
      <h2 className="flex items-center gap-2 text-h3 font-bold text-foreground">
        <span
          aria-hidden
          className="grid size-8 place-items-center rounded-full bg-primary-soft text-primary-text [&>svg]:size-4"
        >
          {icon}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Stat({
  icon,
  label,
  value,
  unit,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | string;
  unit: string;
}) {
  return (
    <div className="grid gap-1 rounded-2xl bg-card p-4 shadow-card print:shadow-none print:ring-1 print:ring-line">
      <dt className="flex items-center gap-1.5 text-small text-muted-foreground [&>svg]:size-4 [&>svg]:shrink-0">
        {icon}
        {label}
      </dt>
      <dd className="font-display text-h1 text-foreground">
        {value}
        <span className="ml-1 font-sans text-small text-muted-foreground">
          {unit}
        </span>
      </dd>
    </div>
  );
}

function WeekTabs({ token, offset }: { token: string; offset: 0 | 1 }) {
  const tabs = [
    { label: '이번 주', href: `/guardian/${token}`, on: offset === 0 },
    {
      label: '지난 주',
      href: `/guardian/${token}?week=last`,
      on: offset === 1,
    },
  ];
  return (
    <nav
      aria-label="주 고르기"
      className="flex w-full rounded-full bg-surface-2 p-1 sm:w-fit print:hidden"
    >
      {tabs.map((t) => (
        <Link
          key={t.label}
          href={t.href}
          aria-current={t.on ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-10 flex-1 items-center justify-center rounded-full px-4 text-small font-bold',
            t.on
              ? 'bg-card text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground',
          )}
          data-testid={t.on ? 'guardian-week-current' : 'guardian-week-other'}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** 이용권 상태·베타 설문 (P14-18). 읽지 못하면 넘기지 않음 → 두 칸 모두 숨김 */
export interface GuardianAccess {
  status: PassStatus;
  /** open: 받는 때(체험 10일째부터·만료 뒤) · sent: 오늘 이미 보냄 · null: 받지 않음 */
  survey: 'open' | 'sent' | null;
  options: readonly { value: Willingness; label: string }[];
  /** 카탈로그용 (기본 `/api/beta-feedback`) */
  send?: BetaSend;
}

/**
 * 보호자 주간 리포트 본문 (P9-15). 어른에게 하는 존댓말(아이 화면과 말투를 나눔), 학습 기록의 집계만.
 * 360: 한 줄로 쌓음 · 768+: 숫자 4칸·두 열. 인쇄하면 주 고르기·버튼은 숨고 카드 그림자 대신 테두리
 */
export function GuardianReportView({
  report,
  token,
  access,
  now,
}: {
  report: GuardianReport;
  token: string;
  access?: GuardianAccess | null;
  /** 카탈로그용 기준 시각 */
  now?: Date;
}) {
  const name = report.nickname ?? '모험가';
  const { totals } = report;
  const pass = access && guardianPassCopy(access.status, now);
  return (
    <div className="min-h-dvh bg-background font-sans print:bg-card">
      <ReportHeader />
      <main className="mx-auto grid w-full max-w-3xl gap-5 px-gutter pb-12">
        <section
          aria-labelledby="guardian-title"
          className="flex flex-wrap items-center gap-4"
        >
          <UserAvatar skin={report.skin} size={64} />
          <div className="grid min-w-0 flex-1 gap-0.5">
            <h1
              id="guardian-title"
              className="font-display text-h1 text-balance break-keep text-foreground"
            >
              {name} 학생의 한 주
            </h1>
            <p className="text-small text-muted-foreground">
              {weekRange(report)}
              {report.level !== null && (
                <>
                  {' '}
                  <span className="ml-2">레벨 {report.level}</span>
                </>
              )}
            </p>
          </div>
          <WeekTabs token={token} offset={report.week.offset} />
        </section>

        <p
          className="rounded-2xl bg-primary-soft px-5 py-4 text-body text-pretty text-foreground"
          data-testid="guardian-summary"
        >
          {reportSummary(report)}
        </p>

        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            icon={<CalendarCheck aria-hidden />}
            label="공부한 날"
            value={totals.active_days}
            unit="/ 7일"
          />
          <Stat
            icon={<Trophy aria-hidden />}
            label="새로 마친 퀘스트"
            value={totals.quests}
            unit="개"
          />
          <Stat
            icon={<Star aria-hidden />}
            label="모은 별"
            value={totals.stars}
            unit="개"
          />
          <Stat
            icon={<Zap aria-hidden />}
            label="얻은 경험치"
            value={totals.xp}
            unit="XP"
          />
        </dl>

        <Panel
          title="요일별 학습"
          icon={<CalendarDays />}
          testId="guardian-daily"
        >
          <DailyBars report={report} />
        </Panel>

        {/* 위아래로 쌓음 (B144): 두 열이면 긴 "새로 익힌 내용" 옆 "꾸준함과 도전" 카드가 빈 면으로 늘어남 → 목록을 768부터 두 줄로 */}
        <div className="grid gap-5">
          <Panel
            title="새로 익힌 내용"
            icon={<Lightbulb />}
            testId="guardian-learned"
          >
            {report.learned.length === 0 ? (
              <p className="text-small text-muted-foreground">
                이 주에 새로 마친 퀘스트가 없습니다.
              </p>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2 md:gap-x-6">
                {report.learned.map((l, i) => (
                  <li key={`${l.title}-${i}`} className="grid gap-0.5">
                    <span className="text-body font-bold text-foreground">
                      {l.concept}
                    </span>
                    <span className="text-small text-muted-foreground">
                      {l.stage} · {l.title}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="꾸준함과 도전" icon={<Flame />}>
            <ul className="grid gap-3 text-body text-foreground">
              <li className="flex items-center justify-between gap-3">
                <span>지금 이어 가는 연속 학습</span>
                <strong>{report.streak}일</strong>
              </li>
              <li className="flex items-center justify-between gap-3">
                <span>이 주의 출석 도장</span>
                <strong>{totals.stamps}번</strong>
              </li>
            </ul>
            <div className="grid gap-2 border-t border-line pt-3">
              <p className="flex items-center gap-1.5 text-small font-bold text-foreground [&>svg]:size-4">
                <Swords aria-hidden />
                보스 관문
              </p>
              {report.bosses.length === 0 ? (
                <p className="text-small text-muted-foreground">
                  이 주에 새로 통과한 보스 관문이 없습니다. 보스는 스테이지
                  마지막에 배운 내용을 연달아 확인하는 문제입니다.
                </p>
              ) : (
                <ul className="grid gap-1.5" data-testid="guardian-bosses">
                  {report.bosses.map((b, i) => (
                    <li
                      key={`${b.title}-${i}`}
                      className="flex items-center justify-between gap-3 text-small text-foreground"
                    >
                      <span>{b.title} 통과</span>
                      <span className="text-muted-foreground">
                        별 {b.stars}개
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Panel>
        </div>

        <Panel title="다음에 할 것" icon={<MapIcon />} testId="guardian-next">
          <div className="flex items-center gap-4">
            <PybaemStatic
              state="wave"
              size={64}
              framing="avatar"
              label=""
              className="hidden shrink-0 sm:block print:hidden"
            />
            <div className="grid gap-1">
              {report.next ? (
                <p className="text-body text-foreground">
                  다음 퀘스트는{' '}
                  <strong>
                    {report.next.stage} · {report.next.title}
                  </strong>
                  입니다.
                </p>
              ) : (
                <p className="text-body text-foreground">
                  지금 열린 퀘스트를 모두 마쳤습니다. 새 퀘스트가 열리면 이어서
                  할 수 있습니다.
                </p>
              )}
              <p className="text-small text-pretty text-muted-foreground">
                오늘 배운 내용을 아이가 직접 설명해 보게 하면 더 오래
                기억합니다. 결과보다 꾸준히 한 날을 칭찬해 주세요.
              </p>
            </div>
          </div>
        </Panel>

        {pass && (
          <Panel title="이용권" icon={<Ticket />} testId="guardian-pass">
            <div className="grid gap-1">
              <p className="m-0 text-body font-bold text-foreground">
                {pass.title}
              </p>
              <p className="m-0 text-small text-pretty text-muted-foreground">
                {pass.detail}
              </p>
              {/* 값·참여코드는 이용 안내 한 곳에 (P14-20, 출처 report) */}
              {PASS_ENABLED && (
                <Link
                  href={pricingPath('report')}
                  prefetch={false}
                  className={`${FOOT_LINK} print:hidden`}
                >
                  이용권 값과 참여코드 안내 보기
                </Link>
              )}
            </div>
          </Panel>
        )}

        {access?.survey && (
          <Panel
            title="베타 설문"
            icon={<MessageSquareText />}
            className="print:hidden"
            testId="guardian-survey"
          >
            <BetaSurvey
              token={token}
              options={access.options}
              sent={access.survey === 'sent'}
              send={access.send}
            />
          </Panel>
        )}

        <footer className="grid gap-3 border-t border-line pt-4">
          <p className="text-caption text-pretty text-muted-foreground">
            이 페이지는 {name} 학생이 보호자께 보여 드리려고 만든 비공개
            링크입니다. 링크를 아는 사람만 볼 수 있고, 학생의 코드·질문 내용은
            담지 않습니다. 학생이 설정에서 링크를 다시 만들거나 끄면 이 주소는
            더 이상 열리지 않습니다.
          </p>
          <Link
            href="/parents"
            prefetch={false}
            className={`${FOOT_LINK} print:hidden`}
          >
            pyRoad 보호자 안내 보기
          </Link>
          <GuardianReportActions offset={report.week.offset} />
        </footer>
      </main>
    </div>
  );
}

/** 없음·꺼짐·다시 만들어 무효 (404). 학생 정보는 하나도 보이지 않는다 */
export function GuardianReportGoneView() {
  return (
    <div className="min-h-dvh bg-background font-sans">
      <ReportHeader />
      <main className="mx-auto grid w-full max-w-md gap-4 px-gutter pt-4 pb-12 text-center">
        <PybaemStatic
          state="think"
          size={120}
          framing="avatar"
          label=""
          className="mx-auto"
        />
        <h1 className="font-display text-h1 text-balance text-foreground">
          이 리포트 링크는 열 수 없습니다
        </h1>
        <p className="text-body text-pretty text-muted-foreground">
          학생이 링크를 끄거나 새로 만들었을 수 있습니다. 학생에게 설정 →
          &lsquo;보호자에게 보여 주기&rsquo;에서 새 링크를 받아 주세요.
        </p>
      </main>
    </div>
  );
}
