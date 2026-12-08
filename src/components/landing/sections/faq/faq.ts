import { PASS_ENABLED } from '@/lib/access/flags';
import { pricingPath } from '@/lib/analytics/events';
import { DEFAULT_LOCALE, LOCALES } from '@/lib/seo/site';
import type { JsonLd } from '@/lib/seo/structuredData';

/**
 * 랜딩 `#faq` 자주 묻는 질문 (P4-08). 아이와 보호자가 함께 읽는 말이라 쉬운 해요체, 답은 1~2문장.
 * **답은 지금 코드·문서로 확인한 사실만**. 근거는 항목 옆 주석에. 답 글자도 랜딩 텍스트 서브셋에 들어가므로 짧게 둔다.
 */
export interface FaqItem {
  id: string;
  q: string;
  a: string;
  /** 답 뒤에 붙는 자세히 보기 링크 (같은 사이트 공개 페이지만) */
  more?: { href: string; label: string };
}

export const FAQ: readonly FaqItem[] = [
  {
    // Pyodide(CPython)로 진짜 파이썬 실행 · 1권 첫 퀘스트가 print() (content/worlds/python-island/01-*), 블록이 아니라 글자로 쓰는 코드
    id: 'python',
    q: '파이썬이 뭐예요?',
    a: '컴퓨터에게 할 일을 글자로 알려 주는 프로그래밍 언어예요. 여기서는 print()부터 직접 써 봐요.',
  },
  {
    // 눈높이: GRADE_LEVEL(lib/curriculum/copy.ts)·튜터 프롬프트. 온보딩은 1~6학년을 고를 수 있음 · P3-15 만 14세 미만 보호자 동의
    id: 'age',
    q: '몇 학년부터 할 수 있나요?',
    a: '초등학교 4~6학년 눈높이예요. 더 어린 아이도 할 수 있고, 만 14세 미만은 보호자 동의가 필요해요.',
  },
  {
    // 이용권 켬(P14-20): 무료 범위 = stage.yaml `free_quests`(1권 1단계 퀘스트 3개, §12-Q109, 테스트가 콘텐츠와 대조 — 랜딩 글꼴 서브셋 때문에
    // 커리큘럼 생성물을 import하지 않고 글자로), 베타 = 참여코드 체험·판매 전(§12-Q91). 꺼지면 A막 문구(A막 약관 제11조 "서비스는 무료")
    // 더보기: 켜면 보호자용 이용 안내(약관 제11조와 같은 사실, P14-21), 꺼지면 /pricing 이 404 라 약관
    id: 'free',
    q: '무료인가요?',
    a: PASS_ENABLED
      ? '1권 1단계의 퀘스트 3개는 무료이고, 그다음은 이용권으로 이어 가요. 지금은 베타라 참여코드로 체험해요.'
      : '네, 지금은 무료예요. 아이 화면에는 결제하는 곳도 확률형 뽑기도 없어요.',
    more: PASS_ENABLED
      ? { href: pricingPath('faq'), label: '이용 안내' }
      : { href: '/terms', label: '이용약관' },
  },
  {
    // Pyodide 자체 호스팅 + Web Worker: 파이썬이 브라우저 안에서 실행된다
    id: 'install',
    q: '프로그램을 설치해야 하나요?',
    a: '아니요. 웹 브라우저에서 바로 시작하고, 파이썬도 브라우저 안에서 실행돼요.',
  },
  {
    // 반응형(360·768·1280) 웹 · 폰 퀴즈와 코드 글쇠판(Phase 7). 긴 코드는 키보드가 편함
    id: 'device',
    q: '휴대폰으로도 되나요?',
    a: '네, 휴대폰이나 태블릿 브라우저로 할 수 있어요. 코드를 칠 때는 키보드가 있으면 더 편해요.',
  },
  {
    // LoginSheet: 카카오·네이버·Google 소셜 로그인만 (비밀번호 가입 없음)
    id: 'login',
    q: '어떻게 로그인하나요?',
    a: '카카오, 네이버, Google 계정으로 로그인해요. 따로 비밀번호를 만들지 않아요.',
  },
  {
    // §12-Q80·처리방침 요약: 운영은 저장된 힌트·답변만, 본인 API 키(선택)를 등록한 때만 코드·질문이 그 AI 회사로
    id: 'ai',
    q: 'AI 튜터는 안전한가요?',
    a: '지금은 미리 준비한 힌트와 답으로 도와요. 본인 AI 키를 등록해야 코드와 질문이 AI 회사로 가요.',
  },
  {
    // 메뉴 → 설정 → 계정 관리 → AccountManagementSection "탈퇴하기"(B151) · 처리방침 "탈퇴하면 바로 삭제"
    id: 'leave',
    q: '탈퇴하면 기록은 어떻게 되나요?',
    a: '설정의 “계정 관리”에서 탈퇴할 수 있어요. 내 정보와 기록은 바로 지워져요.',
    more: { href: '/privacy', label: '개인정보처리방침' },
  },
];

/**
 * FAQPage 구조화 데이터 (schema.org). 화면에 보이는 질문·답과 글자 그대로 같아야 한다(검색엔진 지침).
 * 직렬화는 `serializeJsonLd`(P4-10, `src/lib/seo/structuredData.ts`)를 그대로 쓴다.
 */
export function buildFaqStructuredData(items: readonly FaqItem[]): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    inLanguage: LOCALES[DEFAULT_LOCALE].inLanguage,
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  };
}
