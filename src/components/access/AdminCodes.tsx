'use client';

import { useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  StatusChip,
  type Status,
} from '@/components/monitoring/MonitoringParts';
import { formatAccessCode } from '@/lib/access/codeFormat';
import { formatKstDate } from '@/lib/time/kst';

/**
 * 관리자 참여코드 화면 조각 (P14-17, `/admin/codes`·`/dev/design` 카탈로그). 쓰기는 `/api/admin/codes`(관리자 확인 + service_role).
 * 안내 문구(`notice`)는 서버가 사이트 주소로 만들어 넘긴다. 목록에는 사용 수만 — 사용한 학생은 그리지 않음
 */

export interface AdminCodeRow {
  id: string;
  code: string;
  label: string;
  duration_days: number;
  max_redemptions: number;
  redeemed_count: number;
  redeem_until: string;
  active: boolean;
  expired: boolean;
  notice: string;
}

const INPUT =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-body text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary';
const LABEL = 'grid gap-1 text-small font-bold text-foreground';
const HELP = 'block text-caption font-normal text-muted-foreground';

export function IssueCodeForm({
  today,
  defaultUntil,
  maxUntil,
}: {
  today: string;
  defaultUntil: string;
  maxUntil: string;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const id = useId();

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setMsg(null);
    const res = await fetch('/api/admin/codes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        label: String(f.get('label') ?? ''),
        maxRedemptions: Number(f.get('maxRedemptions')),
        durationDays: Number(f.get('durationDays')),
        redeemUntil: String(f.get('redeemUntil') ?? ''),
      }),
    }).catch(() => null);
    setBusy(false);
    const body = (await res?.json().catch(() => null)) as {
      code?: string;
      error?: string;
    } | null;
    if (!res?.ok || !body?.code) {
      setMsg({
        ok: false,
        text: body?.error ?? '코드를 만들지 못했어요. 다시 해 주세요.',
      });
      return;
    }
    setMsg({
      ok: true,
      text: `${formatAccessCode(body.code)} 코드를 만들었어요.`,
    });
    form.current
      ?.querySelector<HTMLInputElement>('input[name="label"]')
      ?.select();
    router.refresh();
  }

  return (
    <form
      ref={form}
      className="grid gap-3"
      onSubmit={(e) => void submit(e)}
      data-testid="code-issue-form"
    >
      <label className={LABEL}>
        라벨
        <input
          name="label"
          required
          maxLength={60}
          placeholder="예: OO맘카페 12월"
          aria-describedby={`${id}-label`}
          className={INPUT}
        />
        <span id={`${id}-label`} className={HELP}>
          어디에 나눠 줄 코드인지 적어요. 이름·연락처 같은 개인정보는 쓰지
          마세요.
        </span>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={LABEL}>
          인원
          <input
            name="maxRedemptions"
            type="number"
            required
            min={1}
            max={10000}
            defaultValue={30}
            inputMode="numeric"
            className={INPUT}
          />
        </label>
        <label className={LABEL}>
          체험 일수
          <input
            name="durationDays"
            type="number"
            required
            min={1}
            max={365}
            defaultValue={14}
            inputMode="numeric"
            className={INPUT}
          />
        </label>
      </div>
      <label className={LABEL}>
        입력 마감
        <input
          name="redeemUntil"
          type="date"
          required
          min={today}
          max={maxUntil}
          defaultValue={defaultUntil}
          aria-describedby={`${id}-until`}
          className={INPUT}
        />
        <span id={`${id}-until`} className={HELP}>
          이 날 밤 11시 59분(한국 시간)까지 넣을 수 있어요.
        </span>
      </label>
      <Button type="submit" loading={busy} data-testid="code-issue-submit">
        코드 만들기
      </Button>
      <p
        role="status"
        className="m-0 text-small empty:hidden"
        data-testid="code-issue-status"
      >
        {msg?.text}
      </p>
    </form>
  );
}

function rowStatus(r: AdminCodeRow): { status: Status; text: string } {
  if (!r.active) return { status: 'off', text: '꺼짐' };
  if (r.expired) return { status: 'off', text: '마감 지남' };
  if (r.redeemed_count >= r.max_redemptions)
    return { status: 'off', text: '다 씀' };
  return { status: 'ok', text: '받는 중' };
}

export function CodeList({
  rows,
  readOnly,
}: {
  rows: AdminCodeRow[];
  /** 카탈로그 견본: 버튼이 API 를 부르지 않음 */
  readOnly?: boolean;
}) {
  if (rows.length === 0)
    return (
      <p className="m-0 text-small text-muted-foreground">
        아직 만든 코드가 없어요.
      </p>
    );
  return (
    <ul className="m-0 grid list-none p-0" data-testid="code-list">
      {rows.map((r) => (
        <CodeRow key={r.id} row={r} readOnly={readOnly} />
      ))}
    </ul>
  );
}

function CodeRow({
  row: r,
  readOnly,
}: {
  row: AdminCodeRow;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<'code' | 'notice' | null>(null);
  const [msg, setMsg] = useState('');
  const shown = formatAccessCode(r.code);
  const s = rowStatus(r);

  async function copy(kind: 'code' | 'notice') {
    const ok = await navigator.clipboard
      .writeText(kind === 'code' ? shown : r.notice)
      .then(() => true)
      .catch(() => false);
    setCopied(ok ? kind : null);
    setMsg(
      ok
        ? kind === 'code'
          ? '코드를 복사했어요.'
          : '안내 문구를 복사했어요.'
        : '복사하지 못했어요. 아래 안내 문구를 직접 골라 복사해 주세요.',
    );
    if (ok) setTimeout(() => setCopied((c) => (c === kind ? null : c)), 2000);
  }

  async function toggle() {
    if (readOnly) return;
    setBusy(true);
    setMsg('');
    const res = await fetch('/api/admin/codes', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: r.id, active: !r.active }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setMsg('바꾸지 못했어요. 다시 해 주세요.');
    router.refresh();
  }

  return (
    <li
      className="grid gap-2 border-t border-border py-4 first:border-t-0 first:pt-0 last:pb-0"
      data-testid="code-row"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="font-display text-h3 tracking-wider">{shown}</span>
        <StatusChip status={s.status}>{s.text}</StatusChip>
      </div>
      <p className="m-0 text-body break-words">{r.label}</p>
      <p className="m-0 text-small text-muted-foreground">
        사용 {r.redeemed_count.toLocaleString('ko-KR')}/
        {r.max_redemptions.toLocaleString('ko-KR')}명 · {r.duration_days}일 ·
        마감 {formatKstDate(r.redeem_until, 'monthDay')}
        {r.expired && ' (지남)'}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          icon={
            copied === 'code' ? <Check aria-hidden /> : <Copy aria-hidden />
          }
          onClick={() => void copy('code')}
        >
          {copied === 'code' ? '복사했어요' : '코드 복사'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon={
            copied === 'notice' ? <Check aria-hidden /> : <Copy aria-hidden />
          }
          onClick={() => void copy('notice')}
        >
          {copied === 'notice' ? '복사했어요' : '안내 문구 복사'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          loading={busy}
          onClick={() => void toggle()}
          data-testid="code-toggle"
        >
          {r.active ? '끄기' : '다시 켜기'}
        </Button>
      </div>
      <details className="text-small">
        <summary className="cursor-pointer text-muted-foreground">
          안내 문구 보기
        </summary>
        <p
          className="m-0 mt-2 whitespace-pre-wrap break-words rounded-lg bg-muted p-3"
          data-testid="code-notice"
        >
          {r.notice}
        </p>
      </details>
      <p role="status" className="m-0 text-small empty:hidden">
        {msg}
      </p>
    </li>
  );
}
