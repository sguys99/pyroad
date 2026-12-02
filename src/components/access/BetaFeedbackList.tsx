import type { Willingness } from '@/lib/access/betaFeedback';
import { formatKstDate } from '@/lib/time/kst';

export interface BetaFeedbackRow {
  id: string;
  role: string;
  satisfaction: number;
  willingness: string | null;
  comment: string | null;
  created_at: string;
}

/**
 * 관리자 베타 의견 목록 (P14-18, `/admin/feedback`). 역할·만족도·지불 의향·의견·날짜만 — 누구인지 알 수 있는 값은 받지도 않음.
 * 줄마다 1px 선으로만 나눔(카드 속 카드 없음, 코드 목록과 같은 모양)
 */
export function BetaFeedbackList({
  rows,
  labels,
}: {
  rows: readonly BetaFeedbackRow[];
  /** 지불 의향 글자 (서버 `WILLINGNESS_LABELS`) */
  labels: Record<Willingness, string>;
}) {
  if (rows.length === 0)
    return (
      <p className="m-0 text-small text-muted-foreground">
        아직 받은 의견이 없어요.
      </p>
    );
  return (
    <ul className="m-0 grid list-none p-0" data-testid="feedback-list">
      {rows.map((r) => (
        <li
          key={r.id}
          className="grid gap-1 border-t border-border py-4 first:border-t-0 first:pt-0 last:pb-0"
          data-testid="feedback-row"
        >
          <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-small text-muted-foreground">
            <span className="font-bold text-foreground">
              {r.role === 'guardian' ? '보호자' : '학생'}
            </span>
            <span>만족도 {r.satisfaction}/5</span>
            <span>{formatKstDate(r.created_at, 'dot')}</span>
          </p>
          {r.willingness && (
            <p className="m-0 text-small">
              {labels[r.willingness as Willingness] ?? r.willingness}
            </p>
          )}
          {r.comment && (
            <p className="m-0 text-body whitespace-pre-wrap break-words">
              {r.comment}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
