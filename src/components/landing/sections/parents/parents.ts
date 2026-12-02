/**
 * 랜딩 `#parents` 보호자 안내 문구 (P4-07). 보호자께 하는 말이라 존댓말, 간결하게.
 * **모든 문장은 지금 코드·문서로 확인한 사실만** 쓴다. 근거를 문장 옆 주석에 두고, 바뀌면 같이 고친다.
 * 아직 없는 기능은 쓰지 않는다(로드맵은 `soon`=준비 중). P8-12 휴식 알림은 생겨서 "준비 중"에서 편지로 옮겼다.
 * 로드맵 열림 여부는 content/worlds/<slug>/world.yaml 의 `ready`(세계관 섹션과 같은 곳, B88)
 */
import { WORLDS } from '@/lib/world/worlds';

/** 콘텐츠가 있는 월드면 open (월드 order = 번호) */
const statusOf = (no: 1 | 2 | 3): Stop['status'] =>
  WORLDS.find((w) => w.order === no)?.ready ? 'open' : 'soon';

export interface LetterColumn {
  id: 'safety' | 'ai' | 'learning';
  title: string;
  items: readonly string[];
}

export const LETTER: readonly LetterColumn[] = [
  {
    id: 'safety',
    title: '안전',
    items: [
      // §2.6 · P3-13: 공개 뷰는 닉네임 + 아바타 스킨만, display_name·avatar_url을 읽는 화면 없음. 아이가 올린 글·작품도 보이므로 "만"이라 하지 않음
      '다른 이용자에게는 실명 대신 닉네임과 캐릭터가 보여요. 이메일·사진도 공개하지 않아요.',
      // 지금은 약관 제11조로 결제 자체가 없고, 이용권이 생겨도 결제·가격은 보호자 화면에만(§2.6 재결정·§12-Q91)이라 플래그와 무관하게 참
      // 확률형 뽑기: 약관 제11조 · 광고: 처리방침 "광고를 하지 않고", 쿠키는 인증용만
      '아이 화면에는 결제가 없어요. 확률형 뽑기와 광고도 없고, 광고 추적 쿠키도 쓰지 않아요.',
      // P3-15: 동의 전 제한 모드(학습은 그대로, 게시판 쓰기 403), 30일 안에 동의가 없으면 파기
      '만 14세 미만은 보호자 동의 전까지 학습만 할 수 있어요.',
      // P1-18 · 처리방침 9-5: 금칙어·개인정보 필터, 서로 다른 3명 신고 시 자동 숨김
      '게시판 글은 금칙어·개인정보 필터와 신고 기능으로 지켜요.',
      // P8-12 src/lib/rest/restTimer.ts REST_AFTER_MS: 탭이 보이는 연속 40분이면 휴식 카드(막지 않는 권유, 5분 쉬기 카운트다운)
      '40분 넘게 이어서 하면 파이뱀이 잠깐 쉬어 가자고 알려 줘요.',
    ],
  },
  {
    id: 'ai',
    title: 'AI 튜터 원칙',
    items: [
      // QuestHints MAX_HINTS 3, 버튼으로만. 저장된 힌트 중에는 정답 줄을 그대로 보여 주는 것도 있음(content hints.level_2)
      '힌트는 아이가 누를 때 3단계까지 하나씩 나와요. 답에 가까운 힌트도 있어요.',
      // 자유 질문 칸(P9-17 free_question) · freeQuestionFilter 는 낱말·모양 규칙이라 보장하지 않음
      '아이가 쓴 질문은 개인정보나 부적절한 말을 거르지만, 모두 찾지는 못할 수 있어요.',
      // §12-Q80·처리방침 요약: 운영은 저장된 힌트·답변만, 본인 API 키(선택)를 등록한 때만 코드·질문이 그 AI 회사로
      '지금은 미리 준비한 힌트와 답으로 도와요. 본인 AI 키를 등록해야 코드와 질문이 AI 회사로 가요.',
      // 처리방침 7: AI 튜터 요청에 닉네임·이메일·계정 식별자는 보내지 않음
      'AI 키를 등록해도 닉네임·이메일 같은 계정 정보는 보내지 않아요.',
    ],
  },
  {
    id: 'learning',
    title: '배움',
    items: [
      // Pyodide(CPython) 브라우저 실행 · 코드 에디터 직접 입력
      '진짜 파이썬 코드를 직접 쓰고 브라우저에서 바로 실행해요.',
      // OutputPanel: 에러 메시지를 보여 주고 "여기를 한번 살펴볼까요?", 버그버그 · 튜터 code_feedback "방향만"
      '에러 메시지를 읽고 틀린 곳을 스스로 찾는 연습을 해요.',
      // stageOrder.ts · is_stage_unlocked: 스테이지는 순서대로 열린다
      '스테이지가 순서대로 열려 개념을 한 단계씩 쌓아요.',
    ],
  },
];

export interface Stop {
  world: 1 | 2 | 3;
  /** 월드 이름 (§12-Q40, 2·3은 가칭) */
  name: string;
  /** 지금 열려 있으면 open, 아니면 준비 중 */
  status: 'open' | 'soon';
  summary: string;
}

/** 월드 1 스테이지 이름 (content/worlds/python-island/*\/stage.yaml title, 테스트가 확인) */
export const WORLD1_STAGES = [
  '파이썬 마을 입구',
  '변수의 숲',
  '조건의 갈림길',
  '반복의 동굴',
  '리스트 호수',
  '함수의 탑',
  '프로젝트 왕국',
] as const;

/** 월드 1 퀘스트 수 (content 퀘스트 YAML 수, 테스트가 확인) */
export const WORLD1_QUESTS = 44;

export const ROADMAP: readonly Stop[] = [
  {
    world: 1,
    name: '파이썬 섬',
    status: 'open',
    summary: `print()부터 함수까지 (스테이지 ${WORLD1_STAGES.length}개, 퀘스트 ${WORLD1_QUESTS}개)`,
  },
  {
    // §5 2월드 초안 (Phase 10)
    world: 2,
    name: '코드 바다',
    status: statusOf(2),
    summary: '문자열·딕셔너리·랜덤·에러 처리 같은 응용',
  },
  {
    // §5 3월드 초안 (Phase 11)
    world: 3,
    name: '메이커 시티',
    status: statusOf(3),
    summary: '거북이 그림, 텍스트 게임 같은 나만의 작품',
  },
];
