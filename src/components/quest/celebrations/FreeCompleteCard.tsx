'use client';

import { Check, Lock, Map } from 'lucide-react';

import type { MotionBudget } from '@/lib/motion/tier';
import { PASS_LOCK_KEEP } from '@/components/access/copy';
import { CelebrationCta, CelebrationMascot, Kicker, delayStyle } from './parts';

interface FreeCompleteCardProps {
  /** 이용권 없이 끝낼 수 있는 퀘스트 수 (stages.free_quests, 지금 1권 1단계 3개) */
  freeQuests: number;
  budget: MotionBudget;
  settled: boolean;
  /** 지도 (그 월드). 그 스테이지를 다시 누르면 잠금 시트가 뜬다 */
  worldHref: string;
  onNext: () => void;
}

/**
 * 맛보기 완주 (§12-Q104 ②·Q109, P14-15·P14-27): 맛보기 퀘스트(free_quests)의 마지막을 처음 끝낸 순간 한 번, 이용권이 없을 때만 시퀀스 맨 끝에.
 * 파이뱀 점프 + "맛보기 모험을 다 깼어요!" + 푼 퀘스트 도장 줄(1…N 통과, 다음 칸은 자물쇠) + 이용권 한 줄. 가격·결제 버튼 없음.
 * 컨페티·효과음은 시퀀서(`STEP_SPECS.free_complete` grand·celebrate, 연출 단계·동작 줄이기 대응). 자동으로 넘기지 않음
 */
export function FreeCompleteCard({
  freeQuests,
  budget,
  settled,
  worldHref,
  onNext,
}: FreeCompleteCardProps) {
  const orders = Array.from({ length: freeQuests }, (_, i) => i + 1);
  return (
    <>
      <CelebrationMascot size={96} budget={budget} settled={settled} />

      <div className="cel-head">
        <Kicker>퀘스트 {freeQuests}개 클리어</Kicker>
        <h2
          id="celebration-title"
          className="cel-t font-display cel-rise"
          style={delayStyle(120)}
        >
          맛보기 모험을 다 깼어요!
        </h2>
        <p className="cel-sub">
          퀘스트 {freeQuests}개를 스스로 풀었어요. {PASS_LOCK_KEEP}
        </p>
      </div>

      {/* 지나온 길: 푼 퀘스트 도장 N개 + 잠긴 다음 칸 (번호 원, 낭독은 목록 이름으로) */}
      <ol
        className="cel-trail"
        aria-label={`퀘스트 ${freeQuests}개 통과, 다음 퀘스트는 이용권이 필요해요`}
      >
        {orders.map((n, i) => (
          <li
            key={n}
            className="cel-trail-step cel-pop"
            data-done
            style={delayStyle(320 + i * 90)}
            aria-hidden
          >
            <Check strokeWidth={3} />
            <span>{n}</span>
          </li>
        ))}
        <li
          className="cel-trail-step cel-pop"
          style={delayStyle(320 + orders.length * 90)}
          aria-hidden
        >
          <Lock strokeWidth={2.6} />
          <span>{freeQuests + 1}</span>
        </li>
      </ol>

      <p className="cel-slip-k cel-rise" style={delayStyle(520)}>
        다음 퀘스트부터는 이용권이 있으면 이어서 갈 수 있어요
      </p>

      <div className="cel-actions">
        <CelebrationCta
          href={worldHref}
          icon={<Map aria-hidden />}
          testId="celebration-map-cta"
        >
          지도 보기
        </CelebrationCta>
        <CelebrationCta onClick={onNext} variant="ghost" focus={false}>
          여기 있을래요
        </CelebrationCta>
      </div>
    </>
  );
}
