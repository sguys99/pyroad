import { Library, Lock, Map as MapIcon } from 'lucide-react';

import { PassLockButton } from '@/components/access/PassLockSheet';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { WorldWithStatus } from '@/lib/world/getStageStatuses';
import {
  STATUS_LABEL,
  type SkillCheckOfferInfo,
  toBook,
  worldTint,
} from '@/lib/world/worldBook';

import { SkillCheckOffer } from './SkillCheckOffer';
import { WorldCover } from './WorldBook';

/**
 * 잠겼거나 준비 중인 월드의 주소(`/world/[slug]`)로 왔을 때 (P5-01): 지도 대신 잠긴 표지 + 해제 조건 + 돌아갈 곳.
 * 판정은 서버(페이지)가 한다 — 잠긴 월드의 스테이지·퀘스트는 내려보내지 않는다.
 * 이용권 범위 책(P14-15)이면 표지 띠지 "이용권" + 한 줄 + 잠금 시트 버튼 (실력 확인 퀴즈는 권하지 않음 — `skillCheckOfferOf`)
 */
export function LockedBook({
  entry,
  no,
  unlock,
  skillCheck = null,
}: {
  entry: WorldWithStatus;
  no: number;
  unlock: string;
  /** 실력 확인 퀴즈로 바로 여는 길 (P10-03, `skillCheckOfferOf`) */
  skillCheck?: SkillCheckOfferInfo | null;
}) {
  const soon = entry.status === 'coming_soon';
  return (
    <Card
      radius="l"
      padding="none"
      className="wb-locked"
      data-world={worldTint(entry.world.order)}
      data-testid="world-locked"
    >
      <div className="wb-book" data-status={entry.status}>
        <WorldCover book={toBook(entry)} />
      </div>
      <div className="flex flex-col gap-3">
        <p className="text-kicker text-muted-foreground">
          그림책 {no}권{' '}
          <span className="ml-2">{STATUS_LABEL[entry.status]}</span>
        </p>
        <h1 className="font-display text-h1 text-foreground">
          {entry.world.title}
        </h1>
        <p className="text-body text-foreground">
          {soon
            ? '이 책은 아직 만들고 있어요. 조금만 기다려 주세요!'
            : '아직 펼칠 수 없는 책이에요.'}
        </p>
        <p className="text-body font-bold text-primary-text">{unlock}</p>
        {entry.needsPass && (
          <p
            className="text-body text-foreground"
            data-testid="locked-book-pass"
          >
            이 책은 이용권이 있으면 펼칠 수 있어요.
          </p>
        )}
        {skillCheck && <SkillCheckOffer {...skillCheck} />}
        <div className="mt-1 flex flex-wrap gap-3">
          <Button href="/world" icon={<MapIcon aria-hidden />}>
            지금 모험 지도로
          </Button>
          {entry.needsPass && (
            <PassLockButton
              variant="secondary"
              icon={<Lock aria-hidden />}
              where={`그림책 ${no}권 ${entry.world.title}`}
              view={{ world: no, stage: 0 }}
              data-testid="locked-book-pass-open"
            >
              이용권 알아보기
            </PassLockButton>
          )}
          <Button
            href="/worlds"
            variant="secondary"
            icon={<Library aria-hidden />}
          >
            책장 보기
          </Button>
        </div>
      </div>
    </Card>
  );
}
