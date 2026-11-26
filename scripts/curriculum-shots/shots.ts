// `/curriculum` 예시 화면 목록 (P14-05): 찍는 스펙(shots.spec.ts)과 정답 검사(curriculumShots.content.test.ts)가 같이 쓴다

/**
 * 거북이 자유 코드. 어느 퀘스트의 정답도 아니어야 한다: 리스트·% 없는 나선(선 9개 — 10개부터는
 * 자유 작품 프로젝트 7-2 2단계가 통과). 모든 퀘스트·프로젝트 단계의 진짜 채점 규칙에 불합격인 것을 `npm run test:content`가 확인
 */
export const SPIRAL = `import turtle

t = turtle.Turtle()
t.speed(0)
t.pencolor("royalblue")

for i in range(9):
    t.forward(30 + i * 24)
    t.left(122)`;

/** 코드 퀘스트 (1280). `code`를 주면 그 코드를 실행한 화면 */
export const CODE_SHOTS: {
  name: string;
  world: string;
  stage: number;
  title: string;
  code?: string;
}[] = [
  {
    name: 'curriculum-island-code',
    world: 'python-island',
    stage: 3,
    title: '놀이공원 입장',
  },
  {
    name: 'curriculum-sea-code',
    world: 'code-sea',
    stage: 2,
    title: '책 이름표 붙이기',
  },
  {
    name: 'curriculum-city-code',
    world: 'maker-city',
    stage: 1,
    title: '첫 번째 네모',
    code: SPIRAL,
  },
];

/** 폰 퀴즈 (390). 고르지 않은 상태 */
export const QUIZ_SHOTS = [
  {
    name: 'curriculum-island-quiz',
    world: 'python-island',
    stage: 5,
    title: '새 친구 빈칸',
  },
  {
    name: 'curriculum-sea-quiz',
    world: 'code-sea',
    stage: 5,
    title: '하나 모자라요',
  },
  {
    name: 'curriculum-city-quiz',
    world: 'maker-city',
    stage: 6,
    title: '몇 번 돌까?',
  },
];
