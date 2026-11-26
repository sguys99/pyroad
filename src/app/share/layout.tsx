// 공유 페이지(비로그인 열람)도 앱 화면 웹폰트·유틸리티를 쓴다 (P2-10·P4-12). 랜딩에 싣지 않으려고 루트가 아닌 여기서 import
import type { Metadata } from 'next';
import '@/fonts/app.css';
import '@/app/app.css';

/**
 * 없음·비공개·만료 카드(gone·not-found)에 루트의 canonical·og:url·hreflang·RSS·사이트 그림이 카드 주소로 실리지 않게 끊는다.
 * 있는 카드는 페이지가 canonical·og·twitter를 직접 적는다(`[cardId]/page.tsx`)
 */
export const metadata: Metadata = {
  alternates: null,
  openGraph: null,
  twitter: null,
};

export default function ShareLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
