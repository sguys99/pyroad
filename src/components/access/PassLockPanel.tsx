'use client';

import {
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { Check, Link2, Share2 } from 'lucide-react';

import { KakaoSymbol } from '@/components/auth/brandMarks';
import { useSfx } from '@/components/providers/soundContext';
import { Button } from '@/components/ui/button';
import {
  formatAccessCodeInput,
  normalizeAccessCode,
  REDEEM_MESSAGES,
} from '@/lib/access/code';
import {
  CONFETTI_PHYSICS,
  CONFETTI_PRESETS,
} from '@/lib/celebration/confettiPresets';
import { fireConfetti } from '@/lib/confetti';
import { useMotionTier } from '@/lib/motion/MotionTierProvider';
import { pricingPath, type PricingFrom } from '@/lib/analytics/events';
import { track } from '@/lib/analytics/track';
import { copyText, kakaoText, loadKakao } from '@/lib/share-card/share';
import { formatKstDate } from '@/lib/time/kst';

import '@/components/auth/social-login.css';
import './passLock.css';

/** QR 그림 (`src/app/pricing/qr.svg/route.ts`, 빌드 때 만든 정적 SVG) */
export const PRICING_QR_SRC = '/pricing/qr.svg';

/** 성공 문구를 읽을 시간을 두고 화면을 새로 받음 (동작 줄이기·minimal 은 짧게) */
const REFRESH_AFTER_MS = 1600;
/** 새로 고침이 이 시간 안에 그려지지 않으면 페이지를 다시 읽음 (P14-27) */
const REFRESH_FALLBACK_MS = 4000;

const GUARDIAN_TEXT =
  'pyRoad에서 파이썬 모험을 이어 가고 싶어요! 이용 안내를 봐 주세요.';

type Tone = 'good' | 'warn';

/**
 * 이용권 잠금 안내의 몸통 (P14-15, 계획서 B막 "잠금 시트"): 참여코드 입력 + 보호자님께 보여 주기(QR·카카오톡·공유·주소 복사).
 * 잠금 시트(`PassLockSheet`)와 잠금 안내 화면(`PassLockScreen`)이 같이 쓴다. **가격·결제 버튼은 없다**(§2.6 아이 화면에는 결제 없음).
 *
 * - 코드: 입력하면서 `XXXX-XXXX`(대문자, 하이픈 자동). 형식이 틀리면 요청하지 않고 안내. 결과 문구는 API 가 준 아이용 말
 *   (`REDEEM_MESSAGES`). 성공하면 짧은 컨페티(연출 단계·동작 줄이기를 따름) + 끝나는 날 → 잠시 뒤 `router.refresh()`로 화면이 열리고, 새 화면이 그려진 뒤 `onUnlocked`(시트 닫기)
 * - 보호자: `/pricing` 절대 주소. 카카오톡은 자랑 카드와 같은 SDK(키가 없거나 실패하면 주소 복사), 기기 공유(`navigator.share`), 주소 복사.
 *   QR 은 서버가 만든 그림이라 이 컴포넌트가 QR 코드를 싣지 않음
 */
export function PassLockPanel({
  onUnlocked,
  initialCode = '',
  showCode = true,
  showGuardian = true,
  doneAction,
  view,
  from = 'lock',
}: {
  /** 코드가 통과해 화면을 새로 받기 직전 (시트를 닫는 등) */
  onUnlocked?: () => void;
  /** 미리 채울 코드 (§12-Q104 ① `/redeem?code=`, P14-16). 채우기만 하고 자동 제출하지 않음 */
  initialCode?: string;
  /** false 면 참여코드 묶음 없음 (이미 체험을 쓴 학생 — 설정·만료 카드, P14-16) */
  showCode?: boolean;
  /** false 면 보호자님께 묶음 없음 (이용권이 넉넉히 남은 학생 — 설정, P14-16) */
  showGuardian?: boolean;
  /** 코드가 통과한 뒤 결과 문구 아래 버튼 (`/redeem`의 "모험 지도로", P14-16) */
  doneAction?: ReactNode;
  /** 잠금 안내로 보일 때 그 자리 (분석 `pass_lock_view`, P14-19 — 그릴 때마다 1번). 설정·만료 카드는 주지 않음 */
  view?: { world: number; stage: number };
  /** 보호자님께 보내는 `/pricing?from=` 출처 (P14-19). QR 은 따로 `qr` */
  from?: Extract<PricingFrom, 'lock' | 'settings' | 'expired'>;
}) {
  const router = useRouter();
  const play = useSfx();
  const { budget } = useMotionTier();
  const inputId = useId();
  const msgId = useId();
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [msg, setMsg] = useState<{ text: string; tone: Tone } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const fallback = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      clearTimeout(fallback.current);
    },
    [],
  );
  // 새로 받은 화면이 커밋된 뒤에 시트를 닫음(isPending 이 끝남 = 새 RSC 가 그려짐). router.refresh() 의 응답 스트림이
  // 가끔 끝나지 않아(CI·로컬에서 몇 번에 한 번, ERR_ABORTED 로만 보임) 지도가 잠긴 채 남던 문제 → 정해진 시간 안에 안 끝나면
  // 페이지를 다시 읽음 (P14-27). 코드 입력은 학생마다 한 번뿐이라 다시 읽기의 깜빡임은 둠
  const [refreshing, startRefresh] = useTransition();
  const closeAfterRefresh = useRef(false);
  useEffect(() => {
    if (refreshing || !closeAfterRefresh.current) return;
    closeAfterRefresh.current = false;
    clearTimeout(fallback.current);
    onUnlocked?.();
  }, [refreshing, onUnlocked]);
  // 시트·화면이 열릴 때마다 새로 그려지므로 마운트에 한 번
  const viewed = useRef(view);
  useEffect(() => {
    if (viewed.current) track('pass_lock_view', viewed.current);
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || done) return;
    if (!normalizeAccessCode(code)) {
      setMsg({ text: REDEEM_MESSAGES.invalid, tone: 'warn' });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/access-pass/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        endsAt?: string | null;
        message?: string;
      } | null;
      if (!res.ok || !body?.ok) {
        setMsg({
          text: body?.message ?? REDEEM_MESSAGES.server,
          tone: 'warn',
        });
        return;
      }
      setDone(true);
      // ends_at 은 그 순간부터 잠김 → 1ms 앞이 마지막 날
      const last = body.endsAt
        ? formatKstDate(new Date(Date.parse(body.endsAt) - 1), 'monthDay')
        : null;
      setMsg({
        text: last
          ? `이용권이 생겼어요! ${last}까지 모든 책을 펼칠 수 있어요.`
          : '이용권이 생겼어요! 이제 모든 책을 펼칠 수 있어요.',
        tone: 'good',
      });
      play('unlock');
      // 짧은 축하: 뱃지 세기 한 번(시퀀서 없이 바로). fireConfetti 가 연출 단계·동작 줄이기를 따름
      for (const { delay, ...burst } of CONFETTI_PRESETS.badge) {
        void delay;
        fireConfetti(
          { ...CONFETTI_PHYSICS, ...burst },
          { scale: budget.particles },
        );
      }
      timer.current = setTimeout(
        () => {
          closeAfterRefresh.current = true;
          fallback.current = setTimeout(
            () => window.location.reload(),
            REFRESH_FALLBACK_MS,
          );
          startRefresh(() => router.refresh());
        },
        budget.springs ? REFRESH_AFTER_MS : REFRESH_AFTER_MS / 2,
      );
    } catch {
      setMsg({
        text: '인터넷 연결을 확인하고 다시 해 볼까요?',
        tone: 'warn',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pl">
      {/* 통과한 뒤 화면을 새로 받아 showCode 가 false(체험 씀)가 돼도 결과 문구는 남김 */}
      {(showCode || done) && (
        <section className="pl-sec" aria-labelledby={`${inputId}-t`}>
          <h3 id={`${inputId}-t`} className="pl-h font-display">
            참여코드가 있나요?
          </h3>
          <p className="pl-p">
            선생님이나 보호자님께 받은 8글자 코드를 넣으면 바로 열려요.
          </p>
          <form className="pl-form" onSubmit={(e) => void submit(e)} noValidate>
            <label htmlFor={inputId} className="sr-only">
              참여코드 8글자
            </label>
            <input
              id={inputId}
              className="pl-input font-display"
              value={code}
              onChange={(e) => {
                setCode(formatAccessCodeInput(e.target.value));
                if (msg?.tone === 'warn') setMsg(null);
              }}
              placeholder="ABCD-EFGH"
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="done"
              maxLength={9}
              readOnly={done}
              aria-invalid={msg?.tone === 'warn' || undefined}
              aria-describedby={msgId}
              data-testid="pass-code-input"
            />
            <Button
              type="submit"
              loading={busy}
              disabled={done}
              icon={done ? <Check aria-hidden /> : undefined}
              data-testid="pass-code-submit"
            >
              {done ? '열렸어요' : '코드 넣기'}
            </Button>
          </form>
          <p
            id={msgId}
            role="status"
            className="pl-msg"
            data-tone={msg?.tone}
            data-testid="pass-code-message"
          >
            {msg?.text}
          </p>
          {done && doneAction}
        </section>
      )}

      {showGuardian && <GuardianShare from={from} />}
    </div>
  );
}

/** 보호자님께 보여 주기: QR + 카카오톡·공유·주소 복사 */
function GuardianShare({ from }: { from: 'lock' | 'settings' | 'expired' }) {
  const titleId = useId();
  const [kakao, setKakao] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [status, setStatus] = useState<{ text: string; copied?: boolean }>();
  const hasKakaoKey = !!process.env.NEXT_PUBLIC_KAKAO_JS_KEY;

  useEffect(() => {
    setCanShare(typeof navigator.share === 'function');
    if (hasKakaoKey) void loadKakao().then((sdk) => setKakao(!!sdk));
  }, [hasKakaoKey]);

  // 보호자용 이용 안내 (가격은 그 페이지에만, 이 화면에는 없음)
  const url = () =>
    new URL(pricingPath(from), window.location.origin).toString();

  const copy = async (fromKakao = false) => {
    if (!(await copyText(url())))
      return setStatus({ text: '복사하지 못했어요. 다시 눌러 볼까요?' });
    setStatus({
      text: fromKakao
        ? '카카오톡을 열 수 없어서 주소를 복사했어요. 보호자님께 붙여 넣어 보내 주세요.'
        : '주소를 복사했어요! 보호자님께 붙여 넣어 보내 주세요.',
      copied: true,
    });
  };

  const sendKakao = () => {
    const sdk = window.Kakao;
    if (!kakao || !sdk) return void copy(true);
    try {
      sdk.Share.sendDefault(kakaoText(GUARDIAN_TEXT, url(), '이용 안내 보기'));
      setStatus({ text: '카카오톡을 열었어요.' });
    } catch {
      void copy(true);
    }
  };

  const share = async () => {
    try {
      await navigator.share({
        title: 'pyRoad 이용 안내',
        text: GUARDIAN_TEXT,
        url: url(),
      });
      setStatus({ text: '보냈어요!' });
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError')
        setStatus({ text: '보내지 못했어요. 주소 복사를 써 볼까요?' });
    }
  };

  return (
    <section
      className="pl-sec pl-guard"
      aria-labelledby={titleId}
      data-testid="pass-guardian"
    >
      {/* 서버가 빌드 때 만든 정적 SVG (next/image 최적화 불필요) */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="pl-qr"
        src={PRICING_QR_SRC}
        width={120}
        height={120}
        alt="보호자용 이용 안내 페이지로 가는 QR 코드"
        data-testid="pass-qr"
      />
      <div className="pl-guard-body">
        <h3 id={titleId} className="pl-h font-display">
          보호자님께 보여 주기
        </h3>
        <p className="pl-p">
          보호자님 휴대폰 카메라로 QR 코드를 찍으면 이용 안내가 열려요. 주소를
          보내 드려도 돼요.
        </p>
        <div className="pl-actions">
          {hasKakaoKey && (
            <button
              type="button"
              className="g-social pl-kakao"
              data-provider="kakao"
              onClick={sendKakao}
              data-testid="pass-share-kakao"
            >
              <KakaoSymbol className="size-5" />
              카카오톡
            </button>
          )}
          {canShare && (
            <Button
              variant="secondary"
              size="sm"
              icon={<Share2 aria-hidden />}
              onClick={() => void share()}
              data-testid="pass-share-web"
            >
              보내기
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            icon={
              status?.copied ? <Check aria-hidden /> : <Link2 aria-hidden />
            }
            onClick={() => void copy()}
            data-testid="pass-share-copy"
          >
            {status?.copied ? '복사했어요' : '주소 복사'}
          </Button>
        </div>
        <p
          role="status"
          className="pl-msg"
          data-tone={status ? 'good' : undefined}
        >
          {status?.text}
        </p>
      </div>
    </section>
  );
}
