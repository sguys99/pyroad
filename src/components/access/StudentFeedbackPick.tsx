'use client';

import { useId, useState } from 'react';

import { BETA_MESSAGES, STUDENT_FACES } from '@/lib/access/betaFeedback';

import { postBetaFeedback, type BetaSend } from './BetaSurvey';

/**
 * 만료 카드 속 학생 의견 (P14-18, 계획서 B막 "베타 피드백"): 이모지 5개 = 만족도 1~5, 고르면 바로 보냄. 자유 글 없음.
 * 이모지는 그림일 뿐 — 버튼마다 글자 라벨(aria-label·title), 고른 뒤에는 그 글자를 화면에도. 실패하면 다시 고를 수 있음
 */
export function StudentFeedbackPick({
  send = postBetaFeedback,
}: {
  /** 카탈로그·테스트용 */
  send?: BetaSend;
}) {
  const id = useId();
  const [picked, setPicked] = useState<number | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [msg, setMsg] = useState('');

  async function pick(value: number, label: string) {
    setPicked(value);
    setState('busy');
    setMsg('');
    const r = await send({ role: 'student', satisfaction: value });
    if (r.ok) {
      setState('done');
      return setMsg(`"${label}" 알려 줘서 고마워요!`);
    }
    setState('idle');
    setMsg(r.message ?? BETA_MESSAGES.student.server);
  }

  return (
    <div
      role="group"
      aria-labelledby={`${id}-q`}
      className="grid gap-2"
      data-testid="student-feedback"
    >
      <p id={`${id}-q`} className="pl-p m-0 font-bold">
        그동안 pyRoad 모험은 어땠어요?
      </p>
      <div className="flex flex-wrap gap-2">
        {STUDENT_FACES.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-label={f.label}
            title={f.label}
            aria-pressed={picked === f.value}
            disabled={state !== 'idle'}
            onClick={() => void pick(f.value, f.label)}
            className="grid size-12 place-items-center rounded-full bg-surface-2 text-h2 transition-colors focus-ring enabled:hover:bg-primary-soft aria-pressed:bg-primary-soft disabled:cursor-default disabled:not-aria-pressed:opacity-50"
            data-testid="student-feedback-face"
          >
            <span aria-hidden>{f.emoji}</span>
          </button>
        ))}
      </div>
      <p role="status" className="pl-p m-0 empty:hidden">
        {msg}
      </p>
    </div>
  );
}
