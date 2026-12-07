// 생성물: npm run content:build (content/worlds 의 공개 필드만, P14-05). 직접 고치지 않습니다.
import type { CurriculumWorld } from './curriculum';

export const CURRICULUM: readonly CurriculumWorld[] = [
  {
    "slug": "python-island",
    "order": 1,
    "title": "파이썬 섬",
    "description": "print()부터 함수까지, 파이썬 기초를 배우는 첫 번째 섬이에요!",
    "stages": [
      {
        "order": 1,
        "title": "파이썬 마을 입구",
        "description": "print()와 주석, 기본 입출력을 배워봐요!",
        "theme": "python_village",
        "isFinal": false,
        "free": false,
        "freeQuests": 3,
        "concepts": [
          "print()",
          "print() 여러 줄",
          "작은따옴표, 큰따옴표",
          "주석(#), print()",
          "이스케이프 문자 \\n",
          "print()로 숫자 출력"
        ],
        "quests": [
          {
            "title": "첫 번째 인사",
            "type": "code"
          },
          {
            "title": "내 소개를 해볼까?",
            "type": "code"
          },
          {
            "title": "따옴표의 비밀",
            "type": "code"
          },
          {
            "title": "따옴표 버그 잡기",
            "type": "quiz"
          },
          {
            "title": "주석으로 메모하기",
            "type": "code"
          },
          {
            "title": "특수문자 출력하기",
            "type": "code"
          },
          {
            "title": "두 줄 편지 빈칸",
            "type": "quiz"
          },
          {
            "title": "숫자도 출력해요",
            "type": "code"
          },
          {
            "title": "무엇이 나올까?",
            "type": "quiz"
          },
          {
            "title": "마을 안내판 만들기",
            "type": "code"
          },
          {
            "title": "출력 대장 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 2,
        "title": "변수의 숲",
        "description": "변수 선언, 자료형(int, str, float), 형변환을 배워봐요!",
        "theme": "variable_forest",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "변수 선언",
          "int, str 자료형",
          "변수 재할당",
          "int 연산",
          "문자열 연결(+)",
          "str(), int() 형변환"
        ],
        "quests": [
          {
            "title": "마법 상자에 이름 넣기",
            "type": "code"
          },
          {
            "title": "숫자 상자와 글자 상자",
            "type": "code"
          },
          {
            "title": "상자 이름 바꾸기",
            "type": "code"
          },
          {
            "title": "상자 속에 남은 것",
            "type": "quiz"
          },
          {
            "title": "나이 계산기",
            "type": "code"
          },
          {
            "title": "글자 합치기 마법",
            "type": "code"
          },
          {
            "title": "글자 합치기 순서",
            "type": "quiz"
          },
          {
            "title": "변신 마법! 형변환",
            "type": "code"
          },
          {
            "title": "변신 마법 버그 잡기",
            "type": "quiz"
          },
          {
            "title": "자기소개 카드 만들기",
            "type": "code"
          },
          {
            "title": "상자 바꿔치기 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 3,
        "title": "조건의 갈림길",
        "description": "if/elif/else, 비교연산자, 논리연산자를 배워봐요!",
        "theme": "condition_crossroad",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "if/else",
          "if/else, % 나머지 연산",
          "if/elif/else",
          "비교연산자 (>=, <=, >, <)",
          "and/or/not 논리연산자",
          "중첩 if문"
        ],
        "quests": [
          {
            "title": "비밀번호를 맞춰라!",
            "type": "code"
          },
          {
            "title": "비밀 문 버그 잡기",
            "type": "quiz"
          },
          {
            "title": "짝수인지 홀수인지?",
            "type": "code"
          },
          {
            "title": "숫자 요정의 대답",
            "type": "quiz"
          },
          {
            "title": "성적표 만들기",
            "type": "code"
          },
          {
            "title": "놀이공원 입장",
            "type": "code"
          },
          {
            "title": "마법사의 조건",
            "type": "code"
          },
          {
            "title": "마법사 시험 빈칸",
            "type": "quiz"
          },
          {
            "title": "가위바위보 심판",
            "type": "code"
          },
          {
            "title": "영화관 할인 시스템",
            "type": "code"
          },
          {
            "title": "갈림길 장난꾼 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 4,
        "title": "반복의 동굴",
        "description": "for, while, range(), break/continue를 배워봐요!",
        "theme": "loop_cave",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "for, range()",
          "for 반복문 활용",
          "문자열 반복(*)",
          "누적 변수 + for",
          "while, break",
          "for, if, continue",
          "while 감소 반복"
        ],
        "quests": [
          {
            "title": "숫자 세기",
            "type": "code"
          },
          {
            "title": "동굴 문 숫자 세기",
            "type": "quiz"
          },
          {
            "title": "구구단 외우기",
            "type": "code"
          },
          {
            "title": "별 찍기",
            "type": "code"
          },
          {
            "title": "합계 구하기",
            "type": "code"
          },
          {
            "title": "금화 합계 순서",
            "type": "quiz"
          },
          {
            "title": "보물 찾기",
            "type": "code"
          },
          {
            "title": "짝수만 골라내기",
            "type": "code"
          },
          {
            "title": "카운트다운",
            "type": "code"
          },
          {
            "title": "끝나지 않는 카운트다운",
            "type": "quiz"
          },
          {
            "title": "별 피라미드 만들기",
            "type": "code"
          },
          {
            "title": "메아리 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 5,
        "title": "리스트 호수",
        "description": "리스트 생성, 인덱싱, 슬라이싱, append, len을 배워봐요!",
        "theme": "list_lake",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "리스트 생성",
          "인덱싱, 슬라이싱",
          "for + 리스트",
          "append(), len()",
          "sort()",
          "in 연산자"
        ],
        "quests": [
          {
            "title": "과일 바구니",
            "type": "code"
          },
          {
            "title": "보물 목록 정리",
            "type": "code"
          },
          {
            "title": "없는 과일 꺼내기",
            "type": "quiz"
          },
          {
            "title": "리스트 순회하기",
            "type": "code"
          },
          {
            "title": "친구 목록 관리",
            "type": "code"
          },
          {
            "title": "새 친구 빈칸",
            "type": "quiz"
          },
          {
            "title": "리스트 정렬하기",
            "type": "code"
          },
          {
            "title": "정렬한 물고기",
            "type": "quiz"
          },
          {
            "title": "리스트 속 검색",
            "type": "code"
          },
          {
            "title": "쇼핑 리스트 정리기",
            "type": "code"
          },
          {
            "title": "뒤죽박죽 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 6,
        "title": "함수의 탑",
        "description": "def, 매개변수, return, 내장함수를 배워봐요!",
        "theme": "function_tower",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "def, 함수 호출",
          "매개변수, return",
          "기본 매개변수",
          "내장함수 max(), min()",
          "다중 return (튜플)",
          "함수 조합"
        ],
        "quests": [
          {
            "title": "인사하는 함수",
            "type": "code"
          },
          {
            "title": "인사 함수 순서",
            "type": "quiz"
          },
          {
            "title": "계산기 함수",
            "type": "code"
          },
          {
            "title": "돌려주는 함수 고르기",
            "type": "quiz"
          },
          {
            "title": "기본값이 있는 함수",
            "type": "code"
          },
          {
            "title": "기본값 빈칸",
            "type": "quiz"
          },
          {
            "title": "최댓값 찾기",
            "type": "code"
          },
          {
            "title": "여러 값 돌려주기",
            "type": "code"
          },
          {
            "title": "함수 안의 함수 호출",
            "type": "code"
          },
          {
            "title": "사라진 돌려주기",
            "type": "quiz"
          },
          {
            "title": "성적 분석 프로그램",
            "type": "code"
          },
          {
            "title": "주문 도둑 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 7,
        "title": "프로젝트 왕국",
        "description": "배운 모든 것을 모아 프로젝트를 완성해봐요!",
        "theme": "project_kingdom",
        "isFinal": true,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "종합 프로젝트"
        ],
        "quests": [
          {
            "title": "판정 코드 맞추기",
            "type": "quiz"
          },
          {
            "title": "몇 번 만에 맞혔을까?",
            "type": "quiz"
          },
          {
            "title": "숫자 맞추기 게임",
            "type": "project"
          },
          {
            "title": "버그버그 대왕",
            "type": "boss"
          }
        ]
      }
    ]
  },
  {
    "slug": "code-sea",
    "order": 2,
    "title": "코드 바다",
    "description": "문자열·딕셔너리·랜덤으로 더 큰 문제를 풀어요.",
    "stages": [
      {
        "order": 1,
        "title": "산호 문자열 공방",
        "description": "글자를 자르고, 바꾸고, 붙여서 산호 간판을 고쳐요!",
        "theme": "string_workshop",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "f-string",
          "인덱스, 음수 인덱스, len()",
          "글자 돌며 세기",
          "슬라이싱",
          "upper(), replace()",
          "split(), join()",
          "index(), % 돌아가기"
        ],
        "quests": [
          {
            "title": "반짝 이름표",
            "type": "code"
          },
          {
            "title": "글자 상자 꺼내기",
            "type": "code"
          },
          {
            "title": "조개 도장 세기",
            "type": "code"
          },
          {
            "title": "글자 리본 자르기",
            "type": "code"
          },
          {
            "title": "리본 조각 맞히기",
            "type": "quiz"
          },
          {
            "title": "크게! 작게! 바꿔!",
            "type": "code"
          },
          {
            "title": "공방 도구 빈칸",
            "type": "quiz"
          },
          {
            "title": "조개 목걸이 꿰기",
            "type": "code"
          },
          {
            "title": "이름표가 이상해",
            "type": "quiz"
          },
          {
            "title": "비밀 암호 만들기",
            "type": "code"
          },
          {
            "title": "글자 뒤섞기 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 2,
        "title": "등대 딕셔너리 도서관",
        "description": "이름표(키)와 내용(값)을 짝지어 등대 도서관을 정리해요!",
        "theme": "dict_library",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "딕셔너리 만들기, 키로 꺼내기",
          "딕셔너리 값 추가·수정, len()",
          "in, get()",
          "items()",
          "딕셔너리로 개수 세기",
          "split() + 딕셔너리 세기"
        ],
        "quests": [
          {
            "title": "책 이름표 붙이기",
            "type": "code"
          },
          {
            "title": "책 빌리기 기록장",
            "type": "code"
          },
          {
            "title": "이름표 덮어쓰기",
            "type": "quiz"
          },
          {
            "title": "없는 책을 찾으면?",
            "type": "code"
          },
          {
            "title": "책장 한 바퀴",
            "type": "code"
          },
          {
            "title": "책장 돌기 빈칸",
            "type": "quiz"
          },
          {
            "title": "반장 투표 세기",
            "type": "code"
          },
          {
            "title": "단어장 만들기",
            "type": "code"
          },
          {
            "title": "이름표 도둑 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 3,
        "title": "소용돌이 반복 미로",
        "description": "반복 안에 반복을 넣어 숨은 보물 지도를 찾아요!",
        "theme": "nested_maze",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "중첩 반복",
          "중첩 반복 + f-string",
          "2차원 리스트",
          "2차원 리스트 + 중첩 반복",
          "좌표 찾기, range(len())",
          "반복으로 무늬 만들기"
        ],
        "quests": [
          {
            "title": "바닥 타일 깔기",
            "type": "code"
          },
          {
            "title": "구구단 표",
            "type": "code"
          },
          {
            "title": "몇 번 울릴까?",
            "type": "quiz"
          },
          {
            "title": "보물 지도 칸 꺼내기",
            "type": "code"
          },
          {
            "title": "지도 그리기",
            "type": "code"
          },
          {
            "title": "지도 그리기 순서",
            "type": "quiz"
          },
          {
            "title": "X 표시를 찾아라",
            "type": "code"
          },
          {
            "title": "찌그러진 다이아몬드",
            "type": "quiz"
          },
          {
            "title": "다이아몬드 무늬",
            "type": "code"
          },
          {
            "title": "소용돌이 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 4,
        "title": "해적선 랜덤 놀이공원",
        "description": "주사위와 뽑기 기계로 랜덤과 수학 도구를 써 봐요!",
        "theme": "random_park",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "import, math",
          "random.randint",
          "random.choice",
          "random.shuffle, sort()",
          "시뮬레이션 + 딕셔너리 세기",
          "while + random.choice"
        ],
        "quests": [
          {
            "title": "수학 도구 상자",
            "type": "code"
          },
          {
            "title": "정직한 주사위 검사",
            "type": "code"
          },
          {
            "title": "주사위가 못 내는 수",
            "type": "quiz"
          },
          {
            "title": "오늘의 간식 추천기",
            "type": "code"
          },
          {
            "title": "놀이기구 줄 섞기",
            "type": "code"
          },
          {
            "title": "수학 도구 빈칸",
            "type": "quiz"
          },
          {
            "title": "주사위 600번 굴리기",
            "type": "code"
          },
          {
            "title": "황금 열쇠 뽑기 기계",
            "type": "code"
          },
          {
            "title": "회전목마 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 5,
        "title": "버그 병원선",
        "description": "에러 메시지를 읽고 아픈 코드를 고쳐 줘요!",
        "theme": "bug_hospital",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "에러 메시지 읽기, NameError",
          "SyntaxError",
          "KeyError, get()",
          "try / except ValueError",
          "try / except ZeroDivisionError",
          "print 디버깅",
          "에러 세 가지 고치기"
        ],
        "quests": [
          {
            "title": "진료 기록 읽기",
            "type": "code"
          },
          {
            "title": "문법 응급실",
            "type": "code"
          },
          {
            "title": "어떤 에러일까?",
            "type": "quiz"
          },
          {
            "title": "없는 이름표 처방",
            "type": "code"
          },
          {
            "title": "숫자 변신 안전띠",
            "type": "code"
          },
          {
            "title": "사탕 나누기",
            "type": "code"
          },
          {
            "title": "안전띠 순서",
            "type": "quiz"
          },
          {
            "title": "조용한 버그 탐정",
            "type": "code"
          },
          {
            "title": "하나 모자라요",
            "type": "quiz"
          },
          {
            "title": "고장 난 계산기",
            "type": "code"
          },
          {
            "title": "배탈 난 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 6,
        "title": "해저 알고리즘 산맥",
        "description": "합, 최댓값, 찾기, 줄 세우기를 직접 만들어 봐요!",
        "theme": "algorithm_ridge",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "합계·평균 직접 구하기",
          "최댓값 직접 찾기",
          "조건에 맞는 것 골라내기",
          "차례로 찾기(검색) + break",
          "반씩 줄여 찾기",
          "정렬 직접 만들기"
        ],
        "quests": [
          {
            "title": "진주 합계와 평균",
            "type": "code"
          },
          {
            "title": "가장 큰 물고기",
            "type": "code"
          },
          {
            "title": "대장이 몇 번 바뀔까?",
            "type": "quiz"
          },
          {
            "title": "키 큰 친구 세기",
            "type": "code"
          },
          {
            "title": "조개 속 진주 찾기",
            "type": "code"
          },
          {
            "title": "대장 찾기 빈칸",
            "type": "quiz"
          },
          {
            "title": "업다운 마법",
            "type": "code"
          },
          {
            "title": "키 순서대로 줄 서기",
            "type": "code"
          },
          {
            "title": "산맥 지킴이 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 7,
        "title": "응용 프로젝트 항구",
        "description": "배운 주문을 모아 쓸모 있는 프로그램을 완성해요!",
        "theme": "project_harbor",
        "isFinal": true,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "딕셔너리 + 리스트 + 함수 종합",
          "딕셔너리 + 함수 + random 종합"
        ],
        "quests": [
          {
            "title": "기록 함수 순서",
            "type": "quiz"
          },
          {
            "title": "용돈 기입장",
            "type": "project"
          },
          {
            "title": "기록장 읽기",
            "type": "quiz"
          },
          {
            "title": "단어 퀴즈 프로그램",
            "type": "project"
          },
          {
            "title": "버그버그 선장",
            "type": "boss"
          }
        ]
      }
    ]
  },
  {
    "slug": "maker-city",
    "order": 3,
    "title": "메이커 시티",
    "description": "거북이 그림, 텍스트 게임으로 나만의 작품을 만들어요.",
    "stages": [
      {
        "order": 1,
        "title": "거북이 화가 공방",
        "description": "거북이 느릿이에게 명령해서 하얗게 지워진 벽화를 다시 그려요!",
        "theme": "turtle_studio",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "turtle과 for 반복",
          "def 와 매개변수로 정다각형",
          "begin_fill 과 end_fill",
          "circle 과 색 리스트, 나머지 %",
          "좌표, 함수, 반복으로 장면 그리기"
        ],
        "quests": [
          {
            "title": "첫 번째 네모",
            "type": "code"
          },
          {
            "title": "몇 도 돌까?",
            "type": "quiz"
          },
          {
            "title": "도형 요술 함수",
            "type": "code"
          },
          {
            "title": "반짝 색칠 별",
            "type": "code"
          },
          {
            "title": "요술 함수 순서",
            "type": "quiz"
          },
          {
            "title": "빙글빙글 꽃",
            "type": "code"
          },
          {
            "title": "거북이 마을 그림",
            "type": "project"
          },
          {
            "title": "물감 범벅 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 2,
        "title": "모험 이야기 극장",
        "description": "관객이 고르는 대로 흘러가는 모험 이야기를 만들어요!",
        "theme": "story_theater",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "input()",
          "int(input())",
          "input() 과 if",
          "while 로 다시 묻기",
          "input, 갈림길, while, 함수 종합"
        ],
        "quests": [
          {
            "title": "모험가 별명",
            "type": "code"
          },
          {
            "title": "사탕 두 배",
            "type": "code"
          },
          {
            "title": "입력은 글자!",
            "type": "quiz"
          },
          {
            "title": "두 갈래 문",
            "type": "code"
          },
          {
            "title": "다시 물어볼게요",
            "type": "code"
          },
          {
            "title": "숫자 1과 글자 \"1\"",
            "type": "quiz"
          },
          {
            "title": "숲속 모험 이야기",
            "type": "project"
          },
          {
            "title": "이야기 뒤죽박죽 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 3,
        "title": "두근두근 퀴즈쇼 방송국",
        "description": "답을 진짜로 입력받는 퀴즈쇼를 만들어 방송국을 살려요!",
        "theme": "quiz_studio",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "input() 과 .strip()",
          "리스트 속 딕셔너리와 for",
          "try / except ValueError",
          "문제 은행, 하트, 섞기, 오답 노트 종합"
        ],
        "quests": [
          {
            "title": "한 문제 쇼",
            "type": "code"
          },
          {
            "title": "빈칸 지우개",
            "type": "quiz"
          },
          {
            "title": "문제 은행 돌기",
            "type": "code"
          },
          {
            "title": "숫자 답 안전띠",
            "type": "code"
          },
          {
            "title": "점수판 빈칸",
            "type": "quiz"
          },
          {
            "title": "두근두근 퀴즈쇼",
            "type": "project"
          },
          {
            "title": "퀴즈쇼 진행자 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 4,
        "title": "가상 펫 돌봄 센터",
        "description": "펫 설계도를 만들어 아기 펫들의 배고픔과 기분을 돌봐요!",
        "theme": "pet_center",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "딕셔너리 상태와 막대",
          "함수로 상태 바꾸기, max()",
          "class, __init__, self",
          "메서드, 객체 두 개",
          "class, 메서드, 메뉴 반복 종합"
        ],
        "quests": [
          {
            "title": "펫 상태 카드",
            "type": "code"
          },
          {
            "title": "돌봄 함수",
            "type": "code"
          },
          {
            "title": "0보다 작아질까?",
            "type": "quiz"
          },
          {
            "title": "펫 설계도",
            "type": "code"
          },
          {
            "title": "펫 두 마리",
            "type": "code"
          },
          {
            "title": "설계도 빈칸",
            "type": "quiz"
          },
          {
            "title": "나의 가상 펫",
            "type": "project"
          },
          {
            "title": "펫 장난꾸러기 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 5,
        "title": "데이터 탐정 사무소",
        "description": "설문 쪽지를 세고 막대그래프를 그려 사건을 풀어요!",
        "theme": "detective_office",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "split() 과 딕셔너리로 세기",
          "평균, statistics.mean, median",
          "함수로 막대 그리기",
          "세기, 평균, 막대그래프, 결론 종합"
        ],
        "quests": [
          {
            "title": "설문 쪽지 세기",
            "type": "code"
          },
          {
            "title": "평균과 가운데 값",
            "type": "code"
          },
          {
            "title": "가운데는 누구?",
            "type": "quiz"
          },
          {
            "title": "막대 하나 그리기",
            "type": "code"
          },
          {
            "title": "처음 보는 과일",
            "type": "quiz"
          },
          {
            "title": "과일 사건 탐정 보고서",
            "type": "project"
          },
          {
            "title": "수상한 그래프 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 6,
        "title": "미니 게임 오락실",
        "description": "키보드로 느릿이를 움직이는 게임을 만들어 오락실을 다시 켜요!",
        "theme": "game_arcade",
        "isFinal": false,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "time.sleep()",
          "get_key()와 게임 루프",
          "조건으로 화면 끝 막기",
          "distance()와 True/False 돌려주기",
          "게임 루프, 키 입력, 충돌, 점수 종합"
        ],
        "quests": [
          {
            "title": "째깍째깍 출발",
            "type": "code"
          },
          {
            "title": "화살표로 움직이기",
            "type": "code"
          },
          {
            "title": "몇 번 돌까?",
            "type": "quiz"
          },
          {
            "title": "벽에서 멈춰!",
            "type": "code"
          },
          {
            "title": "닿았을까?",
            "type": "code"
          },
          {
            "title": "키 빈칸",
            "type": "quiz"
          },
          {
            "title": "별똥별 잡기 게임",
            "type": "project"
          },
          {
            "title": "오락실 버그버그",
            "type": "boss"
          }
        ]
      },
      {
        "order": 7,
        "title": "메이커 박람회",
        "description": "나만의 작품을 기획하고 만들어 박람회에 전시해요!",
        "theme": "maker_fair",
        "isFinal": true,
        "free": false,
        "freeQuests": 0,
        "concepts": [
          "기획, 함수와 조건, 엔딩 크레딧 종합"
        ],
        "quests": [
          {
            "title": "이 작품엔 어떤 도구?",
            "type": "quiz"
          },
          {
            "title": "나만의 작품",
            "type": "project"
          },
          {
            "title": "게임 루프 순서",
            "type": "quiz"
          },
          {
            "title": "메가 로봇 버그버그",
            "type": "boss"
          }
        ]
      }
    ]
  }
];
