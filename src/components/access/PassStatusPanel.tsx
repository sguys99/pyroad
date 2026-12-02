import type { ReactNode } from 'react';

import type { PassStatus } from '@/lib/access/status';

import { passStatusCopy } from './copy';
import { PassLockPanel } from './PassLockPanel';
import './passLock.css';

/** 이용권이 이만큼 넘게 남았으면 보호자님께 묶음을 숨김 (구매·유예 이용권 학생에게 이용 안내를 계속 들이밀지 않게) */
const GUARDIAN_WITHIN_DAYS = 7;

interface PassStatusPanelProps {
  /** `getPassStatus` 결과. null = 못 읽음 → 상태 대신 안내, 코드·보호자 묶음은 그대로 */
  status: PassStatus | null;
  /** `/redeem?code=`의 코드 (채우기만, 자동 제출 없음) */
  initialCode?: string;
  /** 코드가 통과한 뒤 버튼 (`/redeem`의 "모험 지도로") */
  doneAction?: ReactNode;
  /** 카탈로그·테스트용 기준 시각 */
  now?: Date;
}

/**
 * 이용권 상태 + 참여코드 + 보호자님께 (P14-16, 계획서 B막 "설정 > 이용권"·§12-Q104 ①). 설정 > 이용권과 `/redeem`이 같이 쓴다.
 * 상태 줄(무료 / 체험 D-n / 이용권 ~날짜) 아래에 잠금 시트 몸통 `PassLockPanel`을 그대로 — 코드 입력 UI 를 따로 만들지 않음.
 *
 * - 체험은 평생 한 번(00064 `access_code_redemptions.user_id` unique)이라 체험을 쓴 학생에게는 코드 칸 대신 상태 줄의 안내.
 *   판단은 본인 `entitlements`의 source=access_code 행(`usedTrial`) — 표시용이고, 막는 것은 RPC 의 `already_used`
 * - 보호자님께: 이용권이 없거나 곧 끝날 때만
 * - 이미 이용권(legacy·admin)이 있는데 코드를 넣으면 가장 늦게 끝나는 줄이 참여코드라 "체험하고 있어요"로 보임 — 실제로
 *   그 뒤 기간이 체험이라 틀린 말은 아니어서 그대로 둠
 */
export function PassStatusPanel({
  status,
  initialCode,
  doneAction,
  now,
}: PassStatusPanelProps) {
  const copy = status
    ? passStatusCopy(status, now)
    : {
        title: '이용권을 확인하지 못했어요',
        detail: '잠시 뒤에 다시 들어와 볼까요? 참여코드는 지금 넣어도 돼요.',
        badge: null,
      };
  const showCode = !status?.usedTrial;
  const showGuardian =
    !status ||
    status.kind !== 'pass' ||
    (status.daysLeft ?? 0) <= GUARDIAN_WITHIN_DAYS;

  return (
    <div className="ps" data-testid="pass-status" data-kind={status?.kind}>
      <div className="ps-now">
        <p className="ps-t font-display">
          {copy.title}
          {copy.badge && (
            <span className="ps-badge" data-testid="pass-status-badge">
              {copy.badge}
            </span>
          )}
        </p>
        <p className="pl-p">{copy.detail}</p>
      </div>
      {(showCode || showGuardian) && (
        <PassLockPanel
          initialCode={initialCode}
          showCode={showCode}
          showGuardian={showGuardian}
          doneAction={doneAction}
          from="settings"
        />
      )}
    </div>
  );
}
