'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  Award,
  Bell,
  Flame,
  Frame,
  ListChecks,
  Menu,
  MessageSquare,
  Settings,
  Shield,
  Store,
  TrendingUp,
  Ticket,
} from 'lucide-react';

import { Button, IconButton } from '@/components/ui/button';
import { HudCounter, LevelSeal } from '@/components/ui/hud';
import { ProgressBar } from '@/components/ui/progress-bar';
import { Sheet } from '@/components/ui/sheet';
import { Toast, ToastRegion } from '@/components/ui/toast';
import { MyAvatar } from '@/components/profile/MyLook';
import { LogoutButton } from '@/components/LogoutButton';
import { SoundToggle } from '@/components/sound/SoundToggle';
import { dDayLabel } from '@/components/access/copy';
import { getXPProgress } from '@/lib/quest/xp';
import type { Streak } from '@/lib/time/streak';

import './worldHud.css';
// 업적 도감 진입점의 금색 점 (.ach-dot·.ach-ready, P8-10)
import '@/components/shared/achievementMedal.css';

/**
 * 월드맵·책장 상단 HUD (P5-07, Q47). 위에 붙어 따라오는 얇은 바: 아바타+닉네임(→ /profile) · 레벨 도장 + XP 바 ·
 * 스트릭 불꽃 · 코인 잔액(P8-04, 퀘스트에서 받고 돌아오면 지난번 본 값부터 카운트업) · 오늘의 미션 칸(P8-07, 달성 수 + 받을 보상 금색 점 →
 * 미션 시트, 모든 폭) · 상점(P9-02: 코인 칩을 누르면 `/shop`, 640px 이상은 차양 칩도, 메뉴 시트 맨 위 "상점") · 소리 토글 ·
 * 메뉴(공지·게시판·설정·로그아웃 시트, B151). 미션 칸이 없으면 "곧 열려요"(미션)가 남는데 1024px 미만은 버튼 하나, 640px 미만은 빠진다. 640px 미만은 XP 바가 바 아래
 * 가는 띠로, 400px 미만은 닉네임 글자도 빠진다(아바타 링크 낭독은 그대로). 모양·연출은 `worldHud.css`
 */
export interface WorldHudProps {
  name: string;
  totalXp: number;
  level: number;
  /** 코인 잔액 (users.coins) */
  coins: number;
  streak: Streak;
  /** 가진 스트릭 방패 (P8-08, 0~2). 불꽃 칩 모서리에 작은 방패 그림으로 */
  shields?: number;
  /** 어제를 방패가 메웠음 (P8-08) → 불꽃 쪽지에 "방패가 불꽃을 지켜 줬어요" */
  shieldSaved?: boolean;
  /** 메뉴 시트 맨 위 출석 달력 (P8-08, `AttendanceCalendar`). 출석 진입점은 HUD 바에 더 두지 않음 */
  attendance?: ReactNode;
  /** 오늘의 미션 칸 (P8-07, `MissionHudButton` — 서버는 Suspense 로 감싼 슬롯). 없으면 미션도 "곧 열려요"에 남음 */
  missions?: ReactNode;
  /** 코인을 안 받은 업적 수 (P8-10) → 메뉴 버튼·"업적 도감" 줄에 금색 점 */
  achievementsReady?: number;
  /** 체험 남은 날(`daysLeft`, 오늘 포함) — 끝이 가까울 때만 값(`trialHudDays`, P14-16). 없으면 칩 없음 */
  trialDays?: number | null;
  /** 관리자(`isAdminUser`, 서버가 판별)면 메뉴 맨 아래에 "운영 지표" (P12-09). 학생 화면에는 그리지 않음 */
  admin?: boolean;
}

const SOON = [
  { key: 'mission', label: '오늘의 미션', icon: <ListChecks aria-hidden /> },
] as const;

const SOON_TAIL = '곧 열려요! 조금만 기다려 줘.';

/** 이 탭에서 마지막으로 본 코인 (sessionStorage). 퀘스트에서 받고 지도로 돌아오면 그 값부터 센다 */
const SEEN_COINS_KEY = 'pyroad:hud-coins';

function useSeenCoins(coins: number): number | undefined {
  // 서버 HTML 은 잔액 그대로(HudCounter 첫 값) — 지난 값은 그리기 전 처음 한 번만 쓰므로 hydration 이 어긋나지 않음
  const [from] = useState(() => {
    if (typeof window === 'undefined') return undefined;
    try {
      const raw = window.sessionStorage.getItem(SEEN_COINS_KEY);
      const n = raw === null ? NaN : Number(raw);
      return Number.isInteger(n) && n >= 0 ? n : undefined;
    } catch {
      return undefined;
    }
  });
  useEffect(() => {
    try {
      window.sessionStorage.setItem(SEEN_COINS_KEY, String(coins));
    } catch {
      // 저장소를 못 쓰면 카운트업만 없음
    }
  }, [coins]);
  return from;
}

/** 불꽃 이름(낭독기·툴팁)과 눌렀을 때 쪽지. 방패(P8-08)가 있으면 개수, 어제를 방패가 메웠으면 그 안내를 덧붙임 */
export function streakText(
  { days, today }: Streak,
  shields = 0,
  shieldSaved = false,
): {
  label: string;
  note: string;
} {
  const shieldLabel = shields > 0 ? `, 방패 ${shields}개` : '';
  const shieldNote =
    (shieldSaved ? ' 어제는 방패가 불꽃을 지켜 줬어요.' : '') +
    (shields > 0 ? ` 방패 ${shields}개가 하루 쉬어도 불꽃을 지켜 줘요.` : '');
  if (days === 0) {
    return {
      label: `불꽃이 꺼져 있어요${shieldLabel}`,
      note:
        '불꽃이 꺼져 있어요. 오늘 퀘스트를 하나 풀면 불꽃이 켜져요!' +
        (shields > 0 ? ` 방패 ${shields}개를 가지고 있어요.` : ''),
    };
  }
  const label = `${days}일 연속 모험 중`;
  return {
    label: label + shieldLabel,
    note:
      (today
        ? `${label}이에요! 내일도 만나요.`
        : `${label}이에요! 오늘도 풀면 ${days + 1}일이 돼요.`) + shieldNote,
  };
}

/** 불꽃을 마지막으로 본 일수 (localStorage, 기기마다). 불꽃이 처음 켜진 날·3일이 된 날 한 번 반짝이는 데 씀 */
const SEEN_STREAK_KEY = 'pyroad:hud-streak';

/**
 * 불꽃 반짝임 (P5-07 제안 승인, P8-08): 오늘 풀어서 1일(처음 켜짐) 또는 3일이 됐고, 이 기기에서 그 값을 아직 못 봤으면 한 번.
 * 서버 HTML 에는 없고 그린 뒤에 붙음(hydration 같음). 저장소를 못 쓰면 반짝이지 않음(매번 반짝이지 않게)
 */
export function useStreakSpark({ days, today }: Streak): boolean {
  const [spark, setSpark] = useState(false);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SEEN_STREAK_KEY);
      const prev = raw === null ? 0 : Number(raw);
      window.localStorage.setItem(SEEN_STREAK_KEY, String(days));
      if (today && (days === 1 || days === 3) && !(prev >= days)) {
        setSpark(true);
      }
    } catch {
      // 저장소를 못 쓰면 반짝임 없음
    }
  }, [days, today]);
  return spark;
}

export function WorldHud({
  name,
  totalXp,
  level,
  coins,
  streak,
  shields = 0,
  shieldSaved = false,
  attendance,
  missions,
  achievementsReady = 0,
  admin = false,
  trialDays = null,
}: WorldHudProps) {
  const soon = missions ? [] : SOON;
  const soonName = soon.map((s) => s.label).join('·');
  const coinsFrom = useSeenCoins(coins);
  const [note, setNote] = useState<{ id: number; text: string } | null>(null);
  const say = (text: string) =>
    setNote((n) => ({ id: (n?.id ?? 0) + 1, text }));

  const { currentLevelXP, nextLevelXP } = getXPProgress(totalXp);
  const max = nextLevelXP === null ? 1 : nextLevelXP - currentLevelXP;
  const value = nextLevelXP === null ? 1 : totalXp - currentLevelXP;
  const fire = streakText(streak, shields, shieldSaved);
  const spark = useStreakSpark(streak);

  return (
    <header className="wh" data-testid="world-hud">
      <div className="wh-in">
        <Link
          href="/profile"
          className="wh-me focus-ring"
          aria-label={`${name}, 내 프로필`}
          data-testid="hud-profile"
        >
          <MyAvatar size={32} className="wh-avatar" />
          <span className="wh-name">{name}</span>
        </Link>

        <span className="wh-lv">
          <LevelSeal level={level} />
          <span className="wh-xp">
            <span className="wh-xp-k" aria-hidden>
              경험치
            </span>
            <ProgressBar
              value={value}
              max={max}
              size="sm"
              label="다음 레벨까지 경험치"
              valueText={
                nextLevelXP === null ? '최고 레벨' : `${value} / ${max} XP`
              }
              animateOnMount
            />
          </span>
        </span>

        <button
          type="button"
          className="wh-chip wh-streak focus-ring"
          data-on={streak.days > 0 || undefined}
          data-spark={spark || undefined}
          aria-label={fire.label}
          title={fire.label}
          onClick={() => say(fire.note)}
          data-testid="hud-streak"
        >
          <Flame aria-hidden />
          <span aria-hidden className="wh-num font-display tabular-nums">
            {streak.days}
            <span className="wh-streak-u">일</span>
          </span>
          {shields > 0 && (
            <span
              className="wh-shields"
              aria-hidden
              data-testid="hud-shields"
              data-n={shields}
            >
              {Array.from({ length: shields }, (_, i) => (
                <Shield key={i} strokeWidth={2.6} />
              ))}
            </span>
          )}
        </button>

        {/* 코인 칩을 누르면 상점 (P9-02, 모든 폭 — 640px 미만은 바에 상점 칩 자리가 없음) */}
        <Link
          href="/shop"
          className="wh-coin focus-ring"
          aria-label={`코인 ${coins.toLocaleString('ko-KR')}개, 상점 가기`}
          data-testid="hud-coin-shop"
        >
          <HudCounter kind="coin" value={coins} from={coinsFrom} />
        </Link>

        {missions}

        {/* 체험 D-n (P14-16): 끝이 가까울 때만 작은 칩 → 설정 > 이용권. 금색 아님(보상이 아님) */}
        {trialDays !== null && (
          <Link
            href="/settings#pass"
            className="wh-chip wh-trial focus-ring"
            aria-label={
              trialDays <= 1
                ? '체험은 오늘까지예요, 이용권 보기'
                : `체험 마지막 날까지 ${trialDays - 1}일 남았어요, 이용권 보기`
            }
            data-testid="hud-trial"
          >
            <Ticket aria-hidden />
            <span aria-hidden className="wh-trial-l font-display">
              {dDayLabel(trialDays)}
            </span>
          </Link>
        )}

        {soon.length > 0 && (
          <>
            <span className="wh-soon" role="group" aria-label="곧 열려요">
              <span className="wh-soon-k" aria-hidden>
                곧 열려요
              </span>
              {soon.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  className="wh-soon-b focus-ring"
                  aria-label={`${s.label}, 곧 열려요`}
                  title={`${s.label}, 곧 열려요`}
                  onClick={() => say(`${s.label}은 ${SOON_TAIL}`)}
                  data-testid={`hud-soon-${s.key}`}
                >
                  {s.icon}
                </button>
              ))}
            </span>
            <button
              type="button"
              className="wh-soon-one focus-ring"
              aria-label={`${soonName}, 곧 열려요`}
              onClick={() => say(`${soonName}은 ${SOON_TAIL}`)}
              data-testid="hud-soon"
            >
              <ListChecks aria-hidden />
            </button>
          </>
        )}

        {/* 상점 (P9-02): 640px 이상은 바에 차양 칩, 그 아래는 메뉴 시트 맨 위 */}
        <Link
          href="/shop"
          className="wh-shop focus-ring"
          aria-label="상점"
          title="상점"
          data-testid="hud-shop"
        >
          <Store aria-hidden />
          <span className="wh-shop-l">상점</span>
        </Link>

        <SoundToggle className="wh-icon wh-sound" />

        <Sheet
          title="메뉴"
          trigger={
            <IconButton
              label={
                achievementsReady > 0
                  ? `메뉴, 받을 업적 보상 ${achievementsReady}개`
                  : '메뉴'
              }
              className="wh-icon relative"
              data-testid="hud-menu"
            >
              <Menu aria-hidden />
              {achievementsReady > 0 && (
                <span className="ach-dot" aria-hidden />
              )}
            </IconButton>
          }
          data-testid="hud-menu-sheet"
        >
          <nav aria-label="메뉴" className="grid gap-2">
            {attendance}
            <Button
              href="/shop"
              variant="secondary"
              icon={<Store aria-hidden />}
              className="w-full"
              data-testid="menu-shop"
            >
              상점
            </Button>
            {/* 400px 미만은 바에 자리가 없어 소리 토글이 여기로 (미션 칸 P8-07) */}
            <div className="wh-menu-sound">
              <span>소리</span>
              <SoundToggle />
            </div>
            <Button
              href="/profile/achievements"
              variant="secondary"
              icon={<Award aria-hidden />}
              className="w-full"
              aria-label={
                achievementsReady > 0
                  ? `업적 도감, 받을 보상 ${achievementsReady}개`
                  : undefined
              }
              data-testid="menu-achievements"
            >
              업적 도감
              {achievementsReady > 0 && (
                <span className="ach-ready" aria-hidden>
                  {achievementsReady}
                </span>
              )}
            </Button>
            <Button
              href="/gallery"
              variant="secondary"
              icon={<Frame aria-hidden />}
              className="w-full"
              data-testid="menu-gallery"
            >
              작품 갤러리
            </Button>
            <Button
              href="/notice"
              variant="secondary"
              icon={<Bell aria-hidden />}
              className="w-full"
            >
              공지사항
            </Button>
            <Button
              href="/board"
              variant="secondary"
              icon={<MessageSquare aria-hidden />}
              className="w-full"
            >
              게시판
            </Button>
            {admin && (
              <Button
                href="/admin"
                variant="secondary"
                icon={<TrendingUp aria-hidden />}
                className="w-full"
                data-testid="menu-admin"
              >
                운영 지표
              </Button>
            )}
            {/* 설정은 로그아웃 바로 위 (B151). 계정 관리(기록 지우기·탈퇴)는 설정 맨 아래 — 메뉴에서 바로 닿지 않게 */}
            <Button
              href="/settings"
              variant="secondary"
              icon={<Settings aria-hidden />}
              className="w-full"
              data-testid="menu-settings"
            >
              설정
            </Button>
            <LogoutButton />
          </nav>
        </Sheet>
      </div>

      <ToastRegion className="wh-toast" label="HUD 안내">
        {note && (
          <Toast key={note.id} onClose={() => setNote(null)}>
            {note.text}
          </Toast>
        )}
      </ToastRegion>
    </header>
  );
}
