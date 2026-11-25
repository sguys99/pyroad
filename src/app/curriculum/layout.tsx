// 공개 화면도 앱 화면 웹폰트를 쓴다 (P2-10). 랜딩에는 싣지 않으려고 루트가 아닌 여기서 import
import '@/fonts/app.css';
// 앱 화면 전용 유틸리티·연출 CSS (P4-12: 루트 globals.css는 랜딩이 닿는 소스만 훑는다)
import '@/app/app.css';

/**
 * `/curriculum` · `/curriculum/[world]` (P14-05). 비로그인 공개, 빌드 때 정적 HTML → CSP 정적 정책 목록(`STATIC_PAGE_PATHS`).
 * 요청 정보(쿠키·헤더)를 읽지 않는다 — 읽으면 동적 렌더가 되어 postbuild 경고가 난다
 */
export default function CurriculumLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
