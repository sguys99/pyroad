'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Bot, Compass, UserCog, X } from 'lucide-react';
import { PageTransition } from '@/components/shared/PageTransition';
import { BackLink } from '@/components/ui/back-link';
import { Button } from '@/components/ui/button';
import { LegalNav } from '@/components/legal/LegalPageShell';
import { MotionSettingsSection } from '@/components/settings/MotionSettingsSection';
import { SoundSettingsSection } from '@/components/settings/SoundSettingsSection';
import { InstallAppSection } from '@/components/settings/InstallAppSection';
import { LinkedAccountsSection } from '@/components/settings/LinkedAccountsSection';
import { GuardianConsentStatus } from '@/components/consent/GuardianConsentStatus';
import { GuardianReportSection } from '@/components/guardian-report/GuardianReportSection';
import type { MotionSettings } from '@/lib/motion/tier';
import {
  PROVIDER_LABELS,
  USER_KEY_PROVIDERS,
  type LLMProviderType,
} from '@/lib/tutor/providers/types';

interface SettingsData {
  available_providers: LLMProviderType[];
  current_provider: LLMProviderType;
  has_custom_keys: LLMProviderType[];
  /** 끝 4자리만 (키 원문은 서버 밖으로 나오지 않음, B13) */
  masked_keys?: Partial<Record<LLMProviderType, string>>;
  /** 저장돼 있지만 서버가 읽지 못한 키 → 다시 입력 */
  unreadable_keys?: LLMProviderType[];
  /** false 면 서버에 암호화 키가 없어 내 API 키를 받을 수 없음 */
  custom_keys_enabled?: boolean;
  /** 움직임 설정 (users.settings.motion, P2-15) */
  motion?: MotionSettings;
}

async function errorMessage(res: Response, fallback: string) {
  const data = await res.json().catch(() => null);
  return typeof data?.error === 'string' && /[가-힣]/.test(data.error)
    ? data.error
    : fallback;
}

const PROVIDER_ICONS: Record<LLMProviderType, string> = {
  anthropic: 'A',
  openai: 'O',
  gemini: 'G',
};

/** 설정 화면 본문 (클라이언트). 서버 조각(이용권 절, P14-16)은 `page.tsx`가 `pass`로 넘김 */
export function SettingsClient({ pass }: { pass?: ReactNode }) {
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [selected, setSelected] = useState<LLMProviderType>('gemini');
  const [apiKeys, setApiKeys] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/settings')
      .then((res) => res.json())
      .then((data: SettingsData) => {
        setSettings(data);
        setSelected(data.current_provider);
      });
  }, []);

  async function handleSave() {
    setSaving(true);
    setError('');
    setSaved(false);

    const body: Record<string, unknown> = { provider: selected };

    // 입력된 API 키가 있으면 전송
    const nonEmpty = Object.fromEntries(
      Object.entries(apiKeys).filter(([, v]) => v.length > 0),
    );
    if (Object.keys(nonEmpty).length > 0) {
      body.api_keys = nonEmpty;

      // 새로 키를 입력한 프로바이더가 기존에 없었으면 자동 선택
      const newKeyProviders = Object.keys(nonEmpty) as LLMProviderType[];
      const newlyAdded = newKeyProviders.find(
        (p) => !settings!.available_providers.includes(p),
      );
      if (newlyAdded) {
        body.provider = newlyAdded;
      }
    }

    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    setSaving(false);

    if (res.ok) {
      setSaved(true);
      // 새 키가 추가됐으면 설정 다시 로드
      if (Object.keys(nonEmpty).length > 0) {
        const refreshed = await fetch('/api/settings').then((r) => r.json());
        setSettings(refreshed);
        setApiKeys({});
        // 자동 선택된 프로바이더가 있으면 selected 동기화
        const newKeyProviders = Object.keys(nonEmpty) as LLMProviderType[];
        const newlyAdded = newKeyProviders.find(
          (p) => !settings!.available_providers.includes(p),
        );
        if (newlyAdded) {
          setSelected(newlyAdded);
        }
      }
      setTimeout(() => setSaved(false), 2000);
    } else {
      setError(
        await errorMessage(res, '저장에 실패했어요. 다시 시도해주세요.'),
      );
    }
  }

  async function handleDeleteKey(provider: LLMProviderType) {
    setSaving(true);
    setError('');
    setSaved(false);

    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_keys: { [provider]: '' } }),
    });

    setSaving(false);

    if (res.ok) {
      const refreshed = await fetch('/api/settings').then((r) => r.json());
      setSettings(refreshed);
      setApiKeys((prev) => {
        const next = { ...prev };
        delete next[provider];
        return next;
      });
      // 삭제된 provider가 현재 선택된 provider면 다른 available provider로 전환
      const refreshedData = refreshed as SettingsData;
      if (
        selected === provider &&
        !refreshedData.available_providers.includes(provider)
      ) {
        setSelected(refreshedData.available_providers[0] ?? 'gemini');
      }
    } else {
      setError(
        await errorMessage(res, '삭제에 실패했어요. 다시 시도해주세요.'),
      );
    }
  }

  const header = (
    <>
      {/* 위 줄·제목은 상점·프로필과 같은 짜임 (B100) */}
      <BackLink href="/profile">프로필</BackLink>
      <h1 className="mt-2 mb-5 font-display text-h2">설정</h1>

      {/* 이용권 (P14-16). 서버가 그린 절 — 관리자 안내 문구 "설정 > 이용권에 코드 입력"의 목적지라 맨 위 */}
      {pass}

      {/* 움직임 (P2-15). 연출 단계 Provider 값이라 서버 응답을 기다리지 않음 */}
      <MotionSettingsSection serverMotion={settings?.motion} />
      {/* 소리 (P2-14). 엔진 값이라 서버 응답을 기다리지 않음 (서버 동기화는 로그인 레이아웃) */}
      <SoundSettingsSection />
      {/* 홈 화면에 추가 (P4-11). 기기 판별은 브라우저에서, 데스크톱이면 그리지 않음 */}
      <InstallAppSection />
      {/* 로그인 계정 연결 (P3-07). 세션 identities 를 직접 읽어 서버 응답을 기다리지 않음 */}
      <LinkedAccountsSection />
      {/* 보호자 동의 (P3-15). 로그인 레이아웃 ConsentProvider 값, 모르면 그리지 않음 */}
      <GuardianConsentStatus />
      {/* 보호자 주간 리포트 비밀 링크 (P9-15) */}
      <GuardianReportSection />
      {/* 계정 관리 바로 가기 (B150): 탈퇴는 설정에서 먼저 찾으므로 여기서도 닿게. 실제 동작은 프로필의 계정 관리 한 곳
          (네이버 재인증이 /profile 로 돌아오게 묶여 있음) */}
      <section
        aria-labelledby="account-title"
        className="mb-6 rounded-2xl bg-card p-4 shadow-card"
        data-surface="raised"
        data-testid="settings-account"
      >
        <h2
          id="account-title"
          className="mb-1 flex items-center gap-2 text-lg font-bold text-foreground"
        >
          <UserCog aria-hidden className="h-5 w-5 text-foreground" />
          계정 관리
        </h2>
        <p className="mb-3 text-sm text-muted-foreground">
          진행 기록 지우기와 탈퇴하기는 프로필의 계정 관리에서 할 수 있어요.
        </p>
        <Button href="/profile#account" variant="secondary" size="sm">
          계정 관리 열기
        </Button>
      </section>
    </>
  );

  // AI 튜터 절 (B143): 다른 설정 절과 같은 테두리 없는 카드 + 안쪽 제목(아이콘·h2)
  const aiTitle = (
    <h2
      id="ai-tutor-title"
      className="mb-3 flex items-center gap-2 text-lg font-bold text-foreground"
    >
      <Bot aria-hidden className="h-5 w-5 text-foreground" />
      AI 튜터
    </h2>
  );
  const aiSection = 'mb-6 rounded-2xl bg-card p-4 shadow-card';

  if (!settings) {
    return (
      <PageTransition className="mx-auto min-h-screen max-w-lg px-4 py-4 sm:py-6 md:max-w-2xl">
        {header}
        <section aria-labelledby="ai-tutor-title" className={aiSection}>
          {aiTitle}
          <p className="text-center text-muted-foreground">불러오는 중…</p>
        </section>
      </PageTransition>
    );
  }

  // 서버 Gemini 키가 없으면(v1.0 운영, §12-Q80) 고를 수 없으니 숨김. 학생 Google 키는 받지 않고 저장된 것만 지우기 (B117)
  const allProviders: LLMProviderType[] = [
    ...(settings.available_providers.includes('gemini')
      ? (['gemini'] as const)
      : []),
    ...USER_KEY_PROVIDERS,
  ];
  const keyProviders: LLMProviderType[] = [
    ...(settings.has_custom_keys.includes('gemini')
      ? (['gemini'] as const)
      : []),
    ...USER_KEY_PROVIDERS,
  ];
  const keysEnabled = settings.custom_keys_enabled !== false;

  return (
    <PageTransition className="mx-auto min-h-screen max-w-lg px-4 py-4 sm:py-6 md:max-w-2xl">
      {header}

      <section
        aria-labelledby="ai-tutor-title"
        className={aiSection}
        data-testid="ai-tutor-section"
      >
        {aiTitle}
        {/* 모델 선택 */}
        <h3 className="mb-3 text-sm font-bold text-foreground">AI 모델 선택</h3>
        <div className="flex flex-col gap-2">
          {allProviders.map((provider) => {
            const isAvailable = settings.available_providers.includes(provider);
            const isSelected = selected === provider;
            const hasCustomKey = settings.has_custom_keys.includes(provider);

            return (
              <button
                key={provider}
                onClick={() => isAvailable && setSelected(provider)}
                disabled={!isAvailable}
                // P13-10: 고른 줄 = 배경 하나만 (테두리 + 배경 이중 강조 금지)
                className={`flex items-center gap-3 rounded-lg p-3 text-left transition-colors ${
                  isSelected
                    ? 'bg-primary-soft'
                    : isAvailable
                      ? 'hover:bg-surface-2'
                      : 'cursor-not-allowed opacity-40'
                }`}
              >
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-lg text-lg font-bold ${
                    isSelected
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {PROVIDER_ICONS[provider]}
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium text-foreground">
                    {PROVIDER_LABELS[provider]}
                  </p>
                  <p className="text-caption text-muted-foreground">
                    {isAvailable
                      ? hasCustomKey
                        ? '내 API 키 사용 중'
                        : '사용 가능'
                      : 'API 키가 필요해요'}
                  </p>
                </div>
                {isSelected && (
                  <div className="h-3 w-3 rounded-full bg-primary" />
                )}
              </button>
            );
          })}
        </div>

        {/* API 키 입력: 같은 카드 안, 가는 선으로 나눔 (선택지가 없어도 강조 테두리 없음) */}
        <div className="mt-4 border-t border-line pt-4">
          {settings.available_providers.length === 0 ? (
            <>
              <h3 className="mb-1 text-sm font-bold text-foreground">
                지금은 파이뱀이 준비해 둔 힌트와 답으로 도와줘요
              </h3>
              <p className="mb-3 text-caption text-muted-foreground">
                내 API 키를 넣으면 AI가 내 코드와 질문에 직접 답해 줘요.
              </p>
            </>
          ) : (
            <>
              <h3 className="mb-1 text-sm font-bold text-foreground">
                API 키 설정
              </h3>
              <p className="mb-3 text-caption text-muted-foreground">
                자신의 API 키를 입력하면 해당 모델을 사용할 수 있어요.
              </p>
            </>
          )}
          {!keysEnabled && (
            <p className="mb-3 rounded-lg bg-muted/50 p-3 text-caption text-muted-foreground">
              지금은 내 API 키를 등록할 수 없어요. 파이뱀이 준비해 둔 힌트와
              답은 그대로 쓸 수 있어요.
            </p>
          )}
          <div className="flex flex-col gap-3">
            {keyProviders.map((provider) => {
              const hasKey = settings.has_custom_keys.includes(provider);
              const removeOnly = !USER_KEY_PROVIDERS.includes(provider);
              const masked = settings.masked_keys?.[provider] ?? '••••••••';
              const unreadable = settings.unreadable_keys?.includes(provider);
              return (
                <div key={provider}>
                  <label className="mb-1 block text-caption font-medium text-muted-foreground">
                    {PROVIDER_LABELS[provider]}
                    {removeOnly &&
                      ' — 지금은 쓰지 않아요. 지우기만 할 수 있어요'}
                  </label>
                  <div className="relative">
                    <input
                      type="password"
                      placeholder={
                        hasKey
                          ? `${masked}  (저장됨)`
                          : unreadable
                            ? '키를 다시 입력해 주세요'
                            : 'API 키 입력'
                      }
                      disabled={!keysEnabled || removeOnly}
                      autoComplete="off"
                      value={apiKeys[provider] ?? ''}
                      onChange={(e) =>
                        setApiKeys((prev) => ({
                          ...prev,
                          [provider]: e.target.value,
                        }))
                      }
                      className={`w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${hasKey ? 'pr-9' : ''}`}
                    />
                    {hasKey && (
                      <button
                        type="button"
                        onClick={() => handleDeleteKey(provider)}
                        disabled={saving}
                        className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 text-muted-foreground transition-colors hover:bg-error-soft hover:text-destructive"
                        title="API 키 삭제"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-3 rounded-lg bg-muted/50 p-3">
            <p className="text-caption font-medium text-muted-foreground mb-1">
              API 키는 어디서 받나요?
            </p>
            <ul className="text-caption text-muted-foreground space-y-0.5">
              <li>Anthropic: console.anthropic.com</li>
              <li>OpenAI: platform.openai.com/api-keys</li>
            </ul>
          </div>
        </div>
      </section>

      {/* 저장 버튼 */}
      <div className="flex flex-col items-center gap-2">
        <Button onClick={handleSave} loading={saving} size="lg">
          {saving ? '저장 중…' : 'AI 튜터 설정 저장'}
        </Button>
        {saved && (
          <p className="text-sm font-medium text-primary-text">저장되었어요!</p>
        )}
        {error && (
          <p className="text-sm font-medium text-destructive">{error}</p>
        )}
      </div>

      {/* 30초 튜토리얼 다시 보기 (P3-11) */}
      <div className="mt-10 flex justify-center">
        <Button
          href="/onboarding/tutorial"
          variant="secondary"
          size="sm"
          icon={<Compass aria-hidden />}
          data-testid="settings-tutorial"
        >
          튜토리얼 다시 보기
        </Button>
      </div>

      {/* 법적 고지 (P3-14) */}
      <LegalNav className="mt-6 flex justify-center border-t border-line pt-4" />
    </PageTransition>
  );
}
