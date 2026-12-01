import { Map as MapIcon } from 'lucide-react';

import { BackLink } from '@/components/ui/back-link';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

import { PASS_LOCK_KEEP, PASS_LOCK_TITLE } from './copy';
import { PassLockPanel } from './PassLockPanel';
import { PassLockMedia } from './PassLockSheet';
import './passLock.css';

interface PassLockProps {
  /** 막힌 곳 (예: "4단계 반복의 숲") */
  where?: string;
  /** 돌아갈 곳 (그 월드 지도) */
  backHref: string;
  /** 제목 단계: 화면은 h1, 카탈로그 견본은 h3 */
  heading?: 'h1' | 'h3';
  /** 잠금 자리 (분석 `pass_lock_view`, P14-19) */
  view?: { world: number; stage: number };
}

/** 잠금 안내 카드 한 장: 파이뱀 말 + `PassLockPanel` + 지도로 돌아가기 (화면·카탈로그가 같이 씀) */
export function PassLockCard({
  where,
  backHref,
  heading: H = 'h1',
  view,
}: PassLockProps) {
  return (
    <Card
      radius="l"
      padding="lg"
      className="pl-screen"
      data-surface="raised"
      data-testid="pass-lock-screen"
    >
      <div className="pl-head">
        <PassLockMedia where={where} />
        <H className="pl-title font-display text-foreground">
          {PASS_LOCK_TITLE}
        </H>
        <p className="pl-keep">{PASS_LOCK_KEEP}</p>
      </div>
      <PassLockPanel view={view} />
      <div className="pl-screen-foot">
        <Button
          href={backHref}
          variant="secondary"
          icon={<MapIcon aria-hidden />}
        >
          지도로 돌아가기
        </Button>
      </div>
    </Card>
  );
}

/**
 * 이용권 잠금 안내 화면 (P14-15): 이용권 범위 퀘스트 주소로 바로 왔을 때(404·월드맵 돌려보내기 대신)와 실력 확인 퀴즈(2권 바로 가기).
 * 흰 카드 한 장에 파이뱀 말 + `PassLockPanel`. 코드가 통과하면 같은 주소를 새로 받아(`router.refresh()`) 퀘스트·퀴즈가 열린다
 */
export function PassLockScreen({
  backLabel = '모험 지도',
  ...card
}: Omit<PassLockProps, 'heading'> & { backLabel?: string }) {
  return (
    // 본문 랜드마크 <main>은 LoggedInShell 이 한 번만 둠 (B33)
    <div className="mx-auto min-h-dvh max-w-2xl px-4 py-6">
      <BackLink href={card.backHref} className="mb-2">
        {backLabel}
      </BackLink>
      <PassLockCard {...card} />
    </div>
  );
}
