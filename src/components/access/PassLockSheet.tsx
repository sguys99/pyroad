'use client';

import { useState, type ComponentProps, type ReactNode } from 'react';
import { Lock } from 'lucide-react';

import { MyPybaemStatic } from '@/components/profile/MyLook';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';

import { PASS_LOCK_KEEP, PASS_LOCK_TITLE } from './copy';
import { PassLockPanel } from './PassLockPanel';
import './passLock.css';

type PanelProps = ComponentProps<typeof PassLockPanel>;

/** 파이뱀 + 지금 어디인지(자물쇠 알약). 시트의 media, 잠금 안내 화면의 머리 */
export function PassLockMedia({ where }: { where?: string }) {
  return (
    <div className="pl-head">
      <span className="pl-rig" aria-hidden>
        <MyPybaemStatic
          state="encourage"
          size={92}
          framing="stage"
          label=""
          filters={false}
        />
      </span>
      {where && (
        <span className="pl-where" data-testid="pass-lock-where">
          <Lock aria-hidden strokeWidth={2.6} />
          {where}
        </span>
      )}
    </div>
  );
}

interface PassLockSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 누른 곳 (예: "4단계 반복의 숲", "그림책 2권 코드 바다") */
  where?: string;
  finalFocus?: () => HTMLElement | null;
  /** 제목 (기본 파이뱀 말 "여기부터는…". 만료 카드는 다른 말, P14-16) */
  title?: string;
  /** false 면 참여코드 칸 없음 (체험을 이미 쓴 학생, P14-16) */
  showCode?: boolean;
  /** 잠금 자리 (분석 `pass_lock_view`, P14-19). 만료 카드처럼 잠금이 아닌 시트는 주지 않음 */
  view?: PanelProps['view'];
  /** 보호자님께 보내는 이용 안내 주소의 출처 (기본 lock) */
  from?: PanelProps['from'];
}

/**
 * 이용권 잠금 시트 (P14-15, 계획서 B막 "잠금 시트"): 이용권 잠금 노드·책·무료 완주 뒤 다음 스테이지를 누르면 뜬다.
 * 공통 `Sheet`(768px 미만 바텀시트, 이상 가운데 대화 상자) + 파이뱀 말 + `PassLockPanel`(참여코드·보호자님께). 가격·결제 버튼 없음
 */
export function PassLockSheet({
  open,
  onOpenChange,
  where,
  finalFocus,
  title = PASS_LOCK_TITLE,
  showCode,
  view,
  from,
}: PassLockSheetProps) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={PASS_LOCK_KEEP}
      media={<PassLockMedia where={where} />}
      align="center"
      finalFocus={finalFocus}
      data-testid="pass-lock-sheet"
    >
      <PassLockPanel
        onUnlocked={() => onOpenChange(false)}
        showCode={showCode}
        view={view}
        from={from}
      />
    </Sheet>
  );
}

/** 누르면 잠금 시트를 여는 버튼 (서버 컴포넌트 화면 — 잠긴 책 안내 등 — 에서 쓰는 클라이언트 조각) */
export function PassLockButton({
  where,
  view,
  children,
  ...button
}: Omit<ButtonProps, 'onClick' | 'children'> & {
  where?: string;
  view?: PanelProps['view'];
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button {...button} onClick={() => setOpen(true)}>
        {children}
      </Button>
      <PassLockSheet
        open={open}
        onOpenChange={setOpen}
        where={where}
        view={view}
      />
    </>
  );
}
