'use client';

import { useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  BETA_COMMENT_MAX,
  BETA_MESSAGES,
  type Willingness,
} from '@/lib/access/betaFeedback';
import { cn } from '@/lib/utils';

type SendResult = { ok: boolean; message?: string };
export type BetaSend = (body: Record<string, unknown>) => Promise<SendResult>;

/** 기본 보내기: `/api/beta-feedback` */
export const postBetaFeedback: BetaSend = async (body) => {
  const res = await fetch('/api/beta-feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);
  const json = (await res?.json().catch(() => null)) as SendResult | null;
  return { ok: !!res?.ok, message: json?.message };
};

interface BetaSurveyProps {
  token: string;
  /** 지불 의향 보기 (금액 글자는 서버가 `products.ts`로 만듦) */
  options: readonly { value: Willingness; label: string }[];
  /** 오늘 이미 보냄 → 감사 상태로 시작 */
  sent?: boolean;
  /** 카탈로그·테스트용 */
  send?: BetaSend;
}

const SCALE = [1, 2, 3, 4, 5] as const;
const SCALE_ENDS: Record<number, string> = {
  1: '아쉬워요',
  5: '매우 만족해요',
};

/**
 * 보호자 베타 설문 (P14-18, 계획서 B막 "보호자 주간 리포트"): 만족도 1~5 · 이용 의향 4택 · 한 줄 의견(선택, 500자).
 * 보호자께 하는 말이라 존댓말, 짧고 차분하게 — 별점 그림·이모지 없이 숫자 칸과 라디오만. 고른 칸은 면 하나(채움)로,
 * 네이티브 라디오가 낭독·키보드를 맡음. 보내면 감사 문구로 바뀜(하루 1회는 서버가 지킴)
 */
export function BetaSurvey({
  token,
  options,
  sent = false,
  send = postBetaFeedback,
}: BetaSurveyProps) {
  const id = useId();
  const [satisfaction, setSatisfaction] = useState<number | null>(null);
  const [willingness, setWillingness] = useState<Willingness | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(sent);
  const [error, setError] = useState('');

  if (done)
    return (
      <p
        role="status"
        className="m-0 text-body text-pretty text-foreground"
        data-testid="beta-survey-done"
      >
        의견을 보내 주셔서 감사합니다. 이용권을 다듬는 데 잘 쓰겠습니다.
      </p>
    );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!satisfaction || !willingness) return;
    setBusy(true);
    setError('');
    const r = await send({
      role: 'guardian',
      token,
      satisfaction,
      willingness,
      comment,
    });
    setBusy(false);
    if (r.ok) return setDone(true);
    setError(r.message ?? BETA_MESSAGES.guardian.server);
  }

  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => void submit(e)}
      data-testid="beta-survey"
    >
      <p className="m-0 text-small text-pretty text-muted-foreground">
        베타 기간이라 이용권 값을 정하기 전에 보호자님의 생각을 듣고 있습니다.
        세 가지만 여쭙겠습니다.
      </p>

      <fieldset className="m-0 grid gap-2 border-0 p-0">
        <legend className="mb-2 p-0 text-body font-bold text-foreground">
          아이가 pyRoad로 배우는 모습에 얼마나 만족하시나요?
        </legend>
        <div className="grid grid-cols-5 gap-2">
          {SCALE.map((n) => (
            <label
              key={n}
              className="flex min-h-touch cursor-pointer items-center justify-center rounded-xl bg-surface-2 font-display text-h3 text-foreground has-checked:bg-primary has-checked:text-on-primary has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2"
            >
              <input
                type="radio"
                name={`${id}-sat`}
                value={n}
                checked={satisfaction === n}
                onChange={() => setSatisfaction(n)}
                className="sr-only"
              />
              {n}
              {SCALE_ENDS[n] && (
                <span className="sr-only"> ({SCALE_ENDS[n]})</span>
              )}
            </label>
          ))}
        </div>
        <div
          aria-hidden
          className="flex justify-between text-caption text-muted-foreground"
        >
          <span>{SCALE_ENDS[1]}</span>
          <span>{SCALE_ENDS[5]}</span>
        </div>
      </fieldset>

      <fieldset className="m-0 grid gap-2 border-0 p-0">
        <legend className="mb-2 p-0 text-body font-bold text-foreground">
          이용권이 나오면 쓰실 생각이 있으신가요?
        </legend>
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              'flex min-h-touch cursor-pointer items-center gap-3 rounded-xl bg-surface-2 px-4 py-2 text-body text-foreground has-checked:bg-primary-soft has-checked:font-bold',
            )}
          >
            <input
              type="radio"
              name={`${id}-will`}
              value={o.value}
              checked={willingness === o.value}
              onChange={() => setWillingness(o.value)}
              className="size-4 shrink-0 accent-primary"
            />
            {o.label}
          </label>
        ))}
      </fieldset>

      <div className="grid gap-2">
        <label
          htmlFor={`${id}-comment`}
          className="text-body font-bold text-foreground"
        >
          한 줄 의견{' '}
          <span className="font-normal text-muted-foreground">(선택)</span>
        </label>
        <p id={`${id}-hint`} className="m-0 text-small text-muted-foreground">
          이름, 연락처, 학교 같은 개인정보는 적지 말아 주세요.
        </p>
        <textarea
          id={`${id}-comment`}
          aria-describedby={`${id}-hint ${id}-count`}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={BETA_COMMENT_MAX}
          rows={3}
          className="w-full resize-none rounded-lg border border-border bg-background px-3 py-2 text-body text-foreground placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none"
          data-testid="beta-survey-comment"
        />
        <p
          id={`${id}-count`}
          className="m-0 text-right text-caption text-muted-foreground"
        >
          {comment.length}/{BETA_COMMENT_MAX}
        </p>
      </div>

      {error && (
        <p role="alert" className="m-0 text-small text-destructive">
          {error}
        </p>
      )}
      <Button
        type="submit"
        loading={busy}
        disabled={!satisfaction || !willingness}
        className="w-full sm:w-fit"
        data-testid="beta-survey-submit"
      >
        보내기
      </Button>
    </form>
  );
}
