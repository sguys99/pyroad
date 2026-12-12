'use client';

import { Check, Crown, Lock, Swords } from 'lucide-react';
import type { StageWithStatus } from '@/lib/types/database';
import { RewardIcon, Stars } from '@/components/ui/reward-icon';
import dynamic from 'next/dynamic';
import type { PybaemState } from '@/components/characters/rig';
import { MyPybaemStatic, useMyPybaem } from '@/components/profile/MyLook';
import { SHOW_CHEST, SHOW_STARS } from '@/lib/world/flags';
import { chestState, isPerfectStage } from '@/lib/world/chest';
import { useMotionTier } from '@/lib/motion/MotionTierProvider';
import { isStageOpen } from '@/lib/world/getStageStatuses';
import { PASS_REQUIRED_LABEL } from '@/components/access/copy';

/**
 * 스테이지 노드 (P5-04, 시안 `design/prototypes/src/final/World.tsx` StageNode).
 * 랜드마크 그림은 지도(MapArt 길 레이어)가 한 번만 그리고, 노드는 그 위의 투명한 버튼 + 이름표 + 통과한 퀘스트 수·별 합계(B154) + 도장이다.
 * 크기는 지도 단위(`--u` = 지도 폭 1단위, `--ns` = 랜드마크 배율, worldMap.css)로 잡아 랜드마크와 같이 커지고 작아진다.
 *
 * - 노드 전체가 버튼 하나(랜드마크 + 이름표 + 별). 잠긴 노드도 포커스·탭이 되고(`aria-disabled`) 누르면 안내를 띄운다
 * - 이용권 잠금(`pass_required`, P14-15): 이름표는 흐린 잠김 모양 그대로, 아래 알약이 짙은 면 + 자물쇠 + "이용권이 필요해요"(누르면 잠금 시트)
 * - 진행률 링: 진행 중 스테이지의 번호 원 둘레 (완료 퀘스트 / 전체)
 * - 보스(`is_final`): 왕관 + 금색 번호 원. 지도 쪽 랜드마크도 크게 + 왕관(MapArt)
 */

type NodeState = 'locked' | 'pass' | 'open' | 'current' | 'clear';

function nodeState(stage: StageWithStatus): NodeState {
  if (stage.status === 'locked') return 'locked';
  if (stage.status === 'pass_required') return 'pass';
  if (stage.status === 'completed') return 'clear';
  return stage.completedQuestCount > 0 ? 'current' : 'open';
}

const STATE_TEXT: Record<NodeState, string> = {
  locked: '잠김',
  pass: `잠김, ${PASS_REQUIRED_LABEL}`,
  open: '열림, 지금 여기',
  current: '도전 중, 지금 여기',
  clear: '통과',
};

/**
 * 보스(P9-12)만 남은 스테이지: 코드 퀘스트를 다 끝내고 마지막 관문이 기다림. 보스는 다른 퀘스트를 다 끝내야 열리므로
 * "남은 것 1개 + 보스가 있음" = 보스만 남음
 */
export function bossWaiting(stage: StageWithStatus): boolean {
  return (
    stage.status === 'in_progress' &&
    stage.quests.some((q) => q.quest_type === 'boss') &&
    stage.completedQuestCount === stage.totalQuestCount - 1
  );
}

/** 화면 낭독기용 이름: 단계·이름·상태·(별)·진행. 별은 SHOW_STARS일 때만 (Q51) */
export function stageNodeLabel(stage: StageWithStatus): string {
  const parts = [
    `${stage.order}단계 ${stage.title}${stage.is_final ? ' (보스 스테이지)' : ''}`,
    STATE_TEXT[nodeState(stage)],
  ];
  if (isStageOpen(stage)) {
    if (SHOW_STARS) parts.push(`별 ${stage.stars}/${stage.maxStars}`);
    if (SHOW_STARS && isPerfectStage(stage))
      parts.push('별을 모두 모은 완벽한 스테이지');
    parts.push(
      `퀘스트 ${stage.completedQuestCount}/${stage.totalQuestCount} 완료`,
    );
    if (SHOW_CHEST && chestState(stage) === 'ready')
      parts.push('보물상자를 열 수 있어요');
    if (bossWaiting(stage)) parts.push('보스가 기다려요');
  }
  return parts.join(', ');
}

/** 통과 도장 기울기 (손으로 찍은 느낌, 시안 값) */
const STAMP_ROT = [-14, 9, -6, 12, -10, 7, -12];

interface StageNodeProps {
  stage: StageWithStatus;
  /** 노드를 눌렀을 때 (잠긴 노드 포함). 동작은 WorldMap 한 곳에서 정한다 */
  onOpen: (stage: StageWithStatus) => void;
}

export function StageNode({ stage, onOpen }: StageNodeProps) {
  const state = nodeState(stage);
  const locked = state === 'locked' || state === 'pass';
  const pct =
    stage.totalQuestCount > 0
      ? stage.completedQuestCount / stage.totalQuestCount
      : 0;

  return (
    <div
      className="wn"
      data-stage-id={stage.id}
      data-state={state}
      data-boss={stage.is_final || undefined}
      data-perfect={(SHOW_STARS && isPerfectStage(stage)) || undefined}
    >
      {stage.status === 'in_progress' && (
        <span aria-hidden className="wn-ring" />
      )}
      <button
        type="button"
        className="wn-hit"
        aria-label={stageNodeLabel(stage)}
        aria-disabled={locked || undefined}
        onClick={() => onOpen(stage)}
      >
        <span className="wn-plate">
          <span className="wn-no">
            {stage.status === 'in_progress' && (
              <svg className="wn-prog" viewBox="0 0 36 36" aria-hidden>
                <circle className="wn-prog-track" cx="18" cy="18" r="16" />
                <circle
                  className="wn-prog-bar"
                  cx="18"
                  cy="18"
                  r="16"
                  pathLength={1}
                  strokeDasharray={`${pct} 1`}
                />
              </svg>
            )}
            {stage.order}
          </span>
          {stage.is_final && <Crown className="wn-crown" aria-hidden />}
          <span className="wn-t">{stage.title}</span>
        </span>
        <span className="wn-meta" aria-hidden>
          {bossWaiting(stage) && (
            <span className="wn-boss" data-testid="stage-node-boss">
              <Swords className="size-3.5" strokeWidth={2.6} />
              보스!
            </span>
          )}
          {state === 'pass' ? (
            // 이용권 잠금 (P14-15): 진도 잠김(흐린 "잠김")과 달리 짙은 알약 + 글자 — 색만으로 나누지 않음, 금색 아님
            <span className="wn-pass" data-testid="stage-node-pass">
              <Lock className="size-3.5" strokeWidth={2.6} />
              {PASS_REQUIRED_LABEL}
            </span>
          ) : locked ? (
            <>
              <Lock className="size-3.5" strokeWidth={2.6} /> 잠김
            </>
          ) : (
            // 통과한 퀘스트 수가 먼저, 별은 그 옆 (B154). 별만 있으면 몇 개 통과했는지 지도에서 안 보였음
            <>
              <span className="wn-quests">
                <Check className="wn-check size-3.5" strokeWidth={3} />
                {stage.completedQuestCount}/{stage.totalQuestCount}
              </span>
              {SHOW_STARS && (
                <span className="wn-stars">
                  <Stars n={1} max={1} size={16} label={false} /> {stage.stars}/
                  {stage.maxStars}
                  {/* 별 100% (§12-Q65 (d)): 이름표가 금색 테두리 + 작은 왕관, 움직임 없음(모든 연출 단계 같음) */}
                  {isPerfectStage(stage) && (
                    <Crown className="wn-perfect" strokeWidth={2.6} />
                  )}
                  {/* 열 수 있는 보물상자 (P8-06): 이름표 옆 작은 상자 하나만 — 여는 것은 시트에서 */}
                  {SHOW_CHEST && chestState(stage) === 'ready' && (
                    <RewardIcon kind="chest" size={18} className="wn-chest" />
                  )}
                </span>
              )}
            </>
          )}
        </span>
      </button>
      {state === 'clear' && (
        <span
          aria-hidden
          className="wn-stamp font-display"
          style={
            {
              '--rot': `${STAMP_ROT[(stage.order - 1) % STAMP_ROT.length]}deg`,
            } as React.CSSProperties
          }
        >
          통과
        </span>
      )}
    </div>
  );
}

// 잠금 해제 연출(P5-05) 동안만 라이브 리그를 불러온다. 불러오는 동안은 같은 모습의 정지 그림
const PybaemRig = dynamic(
  () =>
    import('@/components/characters/rig/MascotRig').then((m) => m.PybaemRig),
  {
    ssr: false,
    loading: () => (
      <MyPybaemStatic state="happy" size={120} framing="stage" label="" />
    ),
  },
);

/**
 * 지금 위치: 큰 파이뱀(내가 꾸민 모습, P9-05) + "지금 여기!" 칩. 평소에는 정지 리그 그림(엔진 없음)에 CSS 대기 루프 `.mascot-bob`(full·lite)만.
 * 잠금 해제 연출(P5-05)은 `live`로 라이브 `PybaemRig`(상태 기쁨 → 응원)를 쓰고 칩 글자를 바꾼다
 */
export function CurrentMarker({
  live,
  state = 'happy',
  flag = '지금 여기!',
}: {
  live?: boolean;
  state?: PybaemState;
  flag?: string;
}) {
  // 리그의 선 떨림(SVG 변위 필터)은 비싸서 연출 동안 full 도 lite 로 (시안 rigTier: 도장·길이 주인공)
  const { tier } = useMotionTier();
  const me = useMyPybaem();
  return (
    <div className="wn-here" aria-hidden data-testid="world-current-marker">
      <div className="mascot-bob">
        {live ? (
          <PybaemRig
            {...me}
            state={state}
            size={120}
            framing="stage"
            label=""
            tier={tier === 'full' ? 'lite' : tier}
            lookAt={false}
            pokeable={false}
          />
        ) : (
          <MyPybaemStatic state="happy" size={120} framing="stage" label="" />
        )}
      </div>
      <span className="wn-here-flag">{flag}</span>
    </div>
  );
}
