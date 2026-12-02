import type { Metadata } from 'next';
import { Map as MapIcon } from 'lucide-react';

import { ClearRedeemCookie } from '@/components/access/ClearRedeemCookie';
import { PassStatusPanel } from '@/components/access/PassStatusPanel';
import { BackLink } from '@/components/ui/back-link';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { redeemInitialCode } from '@/lib/access/codeFormat';
import { getPassStatus } from '@/lib/access/status';
import { getAuthUser } from '@/lib/supabase/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: '참여코드 넣기' };

interface Props {
  searchParams: Promise<{ code?: string | string[] }>;
}

/**
 * §12-Q104 ① 코드 바로가기 `/redeem?code=XXXX-XXXX` (P14-16). 관리자 안내 문구의 링크(P14-17)가 여기로.
 * 로그인 필요(`PROTECTED_PATHS`) — 비로그인·온보딩 전이면 미들웨어 쿠키(`REDEEM_COOKIE`)가 코드를 들고 있다가 `/world` 도착 때 여기로 되돌림.
 * 코드는 형식만 정규화해 입력칸에 채우고 **자동 제출하지 않음**(버튼으로 확인). 형식이 틀리면 빈 칸 + 안내.
 * 요청마다 렌더(쿼리를 읽음 + 로그인 레이아웃 force-dynamic → CSP nonce)
 */
export default async function RedeemPage({ searchParams }: Props) {
  const [{ code }, { user }] = await Promise.all([searchParams, getAuthUser()]);
  const initial = redeemInitialCode(code);
  const status = user
    ? await getPassStatus(await createClient(), user.id)
    : null;
  return (
    // 본문 랜드마크 <main>은 LoggedInShell 이 한 번만 둠 (B33)
    <div className="mx-auto min-h-dvh max-w-2xl px-4 py-6">
      <ClearRedeemCookie />
      <BackLink href="/world" className="mb-2">
        모험 지도
      </BackLink>
      <Card
        radius="l"
        padding="lg"
        className="pl-screen"
        data-surface="raised"
        data-testid="redeem-screen"
      >
        <h1 className="pl-title font-display text-foreground">참여코드 넣기</h1>
        {initial === null && (
          <p className="ps-warn" role="status" data-testid="redeem-bad-link">
            링크에 든 코드가 바르지 않아요. 받은 8글자 코드를 직접 넣어 볼까요?
          </p>
        )}
        <PassStatusPanel
          status={status}
          initialCode={initial ?? ''}
          doneAction={
            <Button
              href="/world"
              icon={<MapIcon aria-hidden />}
              className="justify-self-start"
              data-testid="redeem-go-world"
            >
              모험 지도로 가기
            </Button>
          }
        />
      </Card>
    </div>
  );
}
