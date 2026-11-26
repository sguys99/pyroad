// 보호자 리포트(비로그인 열람)도 앱 화면 웹폰트·유틸리티를 쓴다 (공유 페이지와 같음, P9-15)
import type { Metadata } from 'next';
import '@/fonts/app.css';
import '@/app/app.css';

/**
 * 주소가 곧 열쇠(토큰)라 루트가 물려주는 canonical·og:url·hreflang·RSS(`alternates`)와 공유 미리보기(og·twitter, 사이트 그림 포함)를
 * 끊는다: 메타 태그에 토큰 주소가 실리지 않게. 리포트·not-found 모두 이 레이아웃 아래라 함께 적용된다
 */
export const metadata: Metadata = {
  alternates: null,
  openGraph: null,
  twitter: null,
};

export default function GuardianLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
