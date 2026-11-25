/**
 * 커리큘럼 페이지의 사람이 쓴 문구 (P14-05). 배우는 내용·개수는 content/ 에서 오고(curriculum.ts) 여기에는 검색 제목·소개·예시 화면만.
 * 적힌 개념은 그 월드의 생성물에 실제로 있어야 한다(단위 테스트가 대조)
 */

export interface WorldCopy {
  /** 검색 제목 ("%s - pyRoad") */
  title: string;
  description: string;
  /** 화면 큰 제목 */
  heading: string;
  lead: string;
  /** 제목·설명에 적은 개념 (생성물에 있는지 테스트) */
  terms: readonly string[];
  shots: readonly Shot[];
}

/** 예시 화면: 진짜 앱 화면을 오려 찍은 그림 (`npm run shots:curriculum` → `npm run assets:raster`) */
export interface Shot {
  stage: number;
  id: string;
  /** 파일 폭 (작은 것, 큰 것)과 큰 것의 높이 */
  widths: readonly [number, number];
  height: number;
  alt: string;
  caption: string;
}

export const INDEX_COPY = {
  title: '초등학생 파이썬 커리큘럼',
  heading: '초등학생 파이썬, 그림책 순서대로 배워요',
} as const;

export const WORLD_COPY: Record<string, WorldCopy> = {
  'python-island': {
    title: '초등학교 파이썬 기초: 변수, 조건문, 반복문, 함수',
    description:
      '초등학생이 처음 만나는 파이썬이에요. print() 출력부터 변수, 조건문(if), 반복문(for, while), 리스트, 함수까지 파이썬 섬 지도를 따라 퀘스트로 배워요.',
    heading: '파이썬 섬에서 배우는 파이썬 기초',
    lead: '코드를 처음 써 보는 아이가 출발하는 곳이에요. 글자를 화면에 띄우는 print()에서 시작해 변수, 조건문, 반복문, 리스트를 지나 함수까지 걸어가요.',
    terms: ['print()', '변수', 'if', 'for', 'while', '리스트', '함수'],
    shots: [
      {
        stage: 3,
        id: 'curriculum-island-code',
        widths: [584, 876],
        height: 650,
        alt: '나의 주문 공책 화면. 키가 120 이상인지 묻는 if문 첫 코드가 적혀 있고, 아래에 코드 돌려보기 버튼과 나온 글자 칸이 있어요.',
        caption:
          '“놀이공원 입장” 퀘스트의 공책. 코드를 이어 쓰고 바로 돌려 봐요.',
      },
      {
        stage: 4,
        id: 'curriculum-island-quiz',
        widths: [354, 708],
        height: 1016,
        alt: '휴대폰 퀴즈 화면. 반복문 코드 네 줄이 섞여 있고, 줄 조각을 눌러 순서대로 쌓는 빈칸이 있어요.',
        caption:
          '휴대폰에서 푸는 “금화 합계 순서” 퀴즈. 줄 조각을 눌러 쌓아요.',
      },
    ],
  },
  'code-sea': {
    title: '초등학생 파이썬 딕셔너리, 이중 반복문, 랜덤',
    description:
      '파이썬 기초를 뗀 초등학생의 다음 단계예요. 문자열 슬라이싱, 딕셔너리, 중첩 반복, 랜덤, 에러 고치기, 검색과 정렬을 코드 바다에서 퀘스트로 배워요.',
    heading: '코드 바다에서 배우는 파이썬 응용',
    lead: '기초로 배운 주문을 엮어 더 큰 문제를 풀어요. 글자를 자르고, 딕셔너리로 정리하고, 반복 안에 반복을 넣고, 에러 메시지를 읽어 스스로 고쳐요.',
    terms: ['슬라이싱', '딕셔너리', '중첩 반복', 'random', '에러', '정렬'],
    shots: [
      {
        stage: 2,
        id: 'curriculum-sea-code',
        widths: [584, 876],
        height: 809,
        alt: '나의 주문 공책 화면. 책 제목과 쪽수를 담는 딕셔너리 코드에 채울 빈칸이 남아 있어요.',
        caption:
          '“책 이름표 붙이기” 퀘스트의 공책. 빈칸을 채워 딕셔너리를 만들어요.',
      },
      {
        stage: 5,
        id: 'curriculum-sea-quiz',
        widths: [354, 708],
        height: 850,
        alt: '휴대폰 퀴즈 화면. 약 개수를 세는 코드 네 줄에서 버그가 숨은 줄을 찾는 문제가 보여요.',
        caption:
          '휴대폰에서 푸는 “하나 모자라요” 퀴즈. 버그가 숨은 줄을 찾아요.',
      },
    ],
  },
  'maker-city': {
    title: '초등 파이썬 게임 만들기: 거북이 그림, 퀴즈쇼, 미니 게임',
    description:
      '초등학생이 파이썬으로 직접 작품을 만들어요. turtle 거북이 그림, input() 이야기 게임, 퀴즈쇼, class로 만드는 가상 펫, 막대그래프, 키보드 미니 게임까지 이어져요.',
    heading: '메이커 시티에서 만드는 파이썬 작품',
    lead: '배운 것을 모아 나만의 작품을 만드는 도시예요. 거북이 그림, 이야기 게임, 퀴즈쇼, 가상 펫, 키보드로 움직이는 미니 게임을 차례로 만들어요.',
    terms: ['turtle', 'input()', 'class', '막대', '게임', '퀴즈쇼', '펫'],
    shots: [
      {
        stage: 1,
        id: 'curriculum-city-code',
        widths: [584, 876],
        height: 1383,
        alt: '나의 주문 공책과 그림판. 거북이가 원을 조금씩 돌려 그려 네 가지 색 꽃무늬가 나타났어요.',
        caption: '자유롭게 써 본 거북이 코드. 돌리면 그림판에 바로 그려져요.',
      },
      {
        stage: 1,
        id: 'curriculum-city-quiz',
        widths: [354, 708],
        height: 996,
        alt: '휴대폰 퀴즈 화면. 정오각형을 그릴 때 도는 각도를 묻는 객관식 문제와 보기 네 개가 보여요.',
        caption: '휴대폰에서 푸는 “몇 도 돌까?” 퀴즈. 보기 하나를 골라요.',
      },
    ],
  },
};

export function worldCopy(slug: string): WorldCopy {
  const copy = WORLD_COPY[slug];
  if (!copy)
    throw new Error(`src/lib/curriculum/copy.ts 에 ${slug} 문구가 없어요`);
  return copy;
}
