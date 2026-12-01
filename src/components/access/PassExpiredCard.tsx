'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { KeyRound, Users } from 'lucide-react';

import { MyPybaemStatic } from '@/components/profile/MyLook';
import { Button } from '@/components/ui/button';
import type { PassStatus } from '@/lib/access/status';

import { PASS_LOCK_KEEP, passEndedTitle } from './copy';
import { PassLockSheet } from './PassLockSheet';
import '@/components/world/attendance.css';
import './passLock.css';

async function recordSeen() {
  await fetch('/api/access-pass/expired-seen', { method: 'POST' }).catch(
    () => null,
  );
}

interface PassExpiredCardProps {
  /** 아직 안 본 만료 (`WorldMapData.passExpired`). null 이면 그리지 않음 */
  ended: PassStatus['ended'];
  /** 체험을 이미 썼는지 → 시트에 참여코드 칸을 둘지 */
  usedTrial: boolean;
  /** 본 기록 (기본 `/api/access-pass/expired-seen`. 카탈로그·테스트용) */
  onSeen?: () => Promise<void> | void;
  /** 학생 의견(이모지 = 만족도, `StudentFeedbackPick`, P14-18) */
  feedback?: ReactNode;
}

/**
 * 만료 첫 방문 카드 (P14-16, 계획서 B막 "체험 중 HUD"): 체험·이용권이 끝난 다음 첫 방문에 한 번
 * "체험이 끝났어요 — 그동안 모은 건 그대로예요" + 보호자님께 보여 주기(체험을 안 썼으면 참여코드도, 잠금 시트 재사용).
 *
 * - "한 번": 화면에 보인 순간(반쯤 들어옴) 서버에 본 기록(`users.settings.pass.expiredSeen` = 그 ends_at, 00065) — 기기와 무관. 닫기를 기다리면
 *   안 닫고 지나가는 학생에게 매 방문 다시 떠 압박 배너가 되므로 보인 때 기록
 * - 기록 뒤 다른 쓰기(출석 도장 등)의 router.refresh() 로 서버가 null 을 줘도 이 방문 동안은 남게 첫 값을 붙잡음 → 화면은 늘 이 컴포넌트를 둔다
 * - 출석 카드와 같은 쪽지(`.at`): 등장 한 번(연출 단계별, 동작 줄이기는 없음), 반복 연출 없음, 금색 없음
 */
export function PassExpiredCard({
  ended,
  usedTrial,
  onSeen = recordSeen,
  feedback,
}: PassExpiredCardProps) {
  const [shown] = useState(ended);
  const [hidden, setHidden] = useState(false);
  const [sheet, setSheet] = useState(false);
  const seen = useRef(onSeen);
  const box = useRef<HTMLElement>(null);
  // 화면에 반쯤 들어온 때 기록 (월드맵은 들어오면 지금 위치로 스크롤해 맨 위 카드를 못 볼 수 있음)
  useEffect(() => {
    const el = box.current;
    if (!shown || !el) return;
    if (typeof IntersectionObserver === 'undefined') return void seen.current();
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        void seen.current();
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shown]);
  if (!shown || hidden) return null;

  return (
    <section
      ref={box}
      className="at pe"
      aria-labelledby="pass-expired-title"
      data-testid="pass-expired"
      data-surface="raised"
      data-kind={shown.kind}
    >
      <div className="pe-body">
        <span className="pe-rig" aria-hidden>
          <MyPybaemStatic
            state="encourage"
            size={56}
            framing="stage"
            label=""
            filters={false}
          />
        </span>
        <div className="pe-text">
          <h2 id="pass-expired-title" className="at-t font-display">
            {passEndedTitle(shown.kind)}
          </h2>
          <p className="pl-p">
            {PASS_LOCK_KEEP} 무료 스테이지는 계속 갈 수 있고, 이용권이 생기면
            멈춘 곳에서 이어서 가요.
          </p>
        </div>
      </div>
      {feedback}
      <div className="pe-acts">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setHidden(true)}
          data-testid="pass-expired-close"
        >
          알겠어요
        </Button>
        <Button
          size="sm"
          icon={usedTrial ? <Users aria-hidden /> : <KeyRound aria-hidden />}
          onClick={() => setSheet(true)}
          data-testid="pass-expired-open"
        >
          {usedTrial ? '보호자님께 보여 주기' : '참여코드 넣기'}
        </Button>
      </div>
      <PassLockSheet
        open={sheet}
        onOpenChange={setSheet}
        title="이용권이 있으면 모든 책을 펼칠 수 있어요"
        showCode={!usedTrial}
        from="expired"
      />
    </section>
  );
}
