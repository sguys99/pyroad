import { cn } from '@/lib/utils';
import {
  barRatios,
  monthDay,
  weekdayLabel,
  type GuardianReport,
} from '@/lib/guardian-report/report';

/** 요일별 학습: 막대 = 그날 푼 퀘스트 수(새로 끝냄·복습·퀴즈 포함, 학습 달력과 같은 셈), 점 = 출석 도장. 보호자 안내(`/parents`)의 예시도 씀 */
export function DailyBars({
  report,
}: {
  report: Pick<GuardianReport, 'days'>;
}) {
  const ratios = barRatios(report);
  return (
    <>
      <ol
        className="grid grid-cols-7 gap-1.5 sm:gap-3"
        data-testid="guardian-days"
      >
        {report.days.map((day, i) => {
          const label = weekdayLabel(i);
          const text = day.future
            ? `${label}요일 ${monthDay(day.date)}: 아직 오지 않은 날`
            : `${label}요일 ${monthDay(day.date)}: 퀘스트 ${day.quests}개${day.stamp ? ', 출석' : ''}`;
          return (
            <li
              key={day.date}
              aria-label={text}
              className="grid justify-items-center gap-1.5"
              data-quests={day.quests}
              data-future={day.future || undefined}
            >
              <span
                aria-hidden
                className={cn(
                  'text-small font-bold',
                  day.quests > 0 ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {day.future ? '\u00a0' : day.quests}
              </span>
              <span
                aria-hidden
                className={cn(
                  'flex h-28 w-full max-w-12 items-end overflow-hidden rounded-lg sm:h-36',
                  day.future ? 'border border-line' : 'bg-surface-2',
                )}
              >
                {!day.future && day.quests > 0 && (
                  <span
                    className="w-full rounded-lg bg-primary print:bg-primary-text"
                    style={{ height: `${Math.max(8, ratios[i] * 100)}%` }}
                  />
                )}
              </span>
              <span aria-hidden className="grid justify-items-center">
                <span className="text-small font-bold text-foreground">
                  {label}
                </span>
                <span className="text-caption text-muted-foreground">
                  {day.date.slice(5).replace('-', '.').replace(/^0/, '')}
                </span>
              </span>
              <span
                aria-hidden
                className={cn(
                  'size-2.5 rounded-full',
                  day.stamp ? 'bg-accent' : 'bg-transparent',
                )}
              />
            </li>
          );
        })}
      </ol>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-sm bg-primary" />
          그날 푼 퀘스트 수(복습·퀴즈 포함)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-full bg-accent" />
          출석 도장
        </span>
      </p>
    </>
  );
}
