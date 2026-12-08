import { describe, expect, it } from 'vitest';
import {
  LEGACY_PASS_END_DATE,
  LEGAL_LINKS,
  LEGAL_OPERATOR,
  PASS_TERMS_DATE,
  PASS_TERMS_DATE_CONFIRMED,
  PRIVACY_EFFECTIVE_DATE,
  PRIVACY_VERSION,
  TERMS_EFFECTIVE_DATE,
  TERMS_VERSION,
  formatLegalDate,
} from '../meta';
import { PRIVACY } from '../privacy';
import { TERMS } from '../terms';
import { LAST_LOGIN_STORAGE_KEY } from '@/lib/auth/lastLogin';
import { SHARED_DEVICE_STORAGE_KEY } from '@/lib/auth/sharedDevice';
import { LEGACY_GRACE_DAYS, TRIAL_DAYS } from '@/lib/access/products';
import { ISSUE_LIMITS } from '@/lib/access/adminCodes';
import { CURRICULUM } from '@/lib/curriculum/curriculum';
import type { LegalBlock, LegalDocument, LegalInline } from '../types';

// 약관·개인정보처리방침 문서 (P3-14): 구조, 쉬운 말 요약, 안쪽 링크, 코드와 맞아야 하는 사실

function inlineText(c: LegalInline | LegalInline[]): string {
  return (Array.isArray(c) ? c : [c])
    .map((p) => (typeof p === 'string' ? p : p.text))
    .join('');
}

function blockText(b: LegalBlock): string {
  switch (b.type) {
    case 'p':
    case 'note':
      return inlineText(b.content);
    case 'ul':
    case 'ol':
      return b.items.map(inlineText).join('\n');
    case 'table':
      return [
        b.head.join(' '),
        ...b.rows.map((r) => r.map(inlineText).join(' ')),
      ].join('\n');
  }
}

function fullText(doc: LegalDocument): string {
  return [
    ...doc.preamble.map(blockText),
    ...doc.sections.flatMap((s) => [s.title, ...s.blocks.map(blockText)]),
  ].join('\n');
}

function links(doc: LegalDocument): string[] {
  const out: string[] = [];
  const visit = (c: LegalInline | LegalInline[]) => {
    for (const p of Array.isArray(c) ? c : [c])
      if (typeof p !== 'string') out.push(p.href);
  };
  for (const s of doc.sections) {
    for (const b of s.blocks) {
      if (b.type === 'p' || b.type === 'note') visit(b.content);
      else if (b.type === 'ul' || b.type === 'ol') b.items.forEach(visit);
      else if (b.type === 'table') b.rows.flat().forEach(visit);
    }
  }
  return out;
}

describe.each([TERMS, PRIVACY])('$title 문서 구조', (doc) => {
  it('쉬운 말 요약은 5~7줄', () => {
    expect(doc.summary.length).toBeGreaterThanOrEqual(5);
    expect(doc.summary.length).toBeLessThanOrEqual(7);
  });

  it('절 id는 겹치지 않는 anchor 형식이고 개정 이력이 있다', () => {
    const ids = doc.sections.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9-]*$/);
    expect(ids).not.toContain('history'); // 화면이 개정 이력 anchor로 씀
    expect(doc.history[0].date).toBe(doc.version);
  });

  it('표의 칸 수가 머리와 같다', () => {
    for (const s of doc.sections) {
      for (const b of s.blocks) {
        if (b.type !== 'table') continue;
        for (const row of b.rows) expect(row).toHaveLength(b.head.length);
      }
    }
  });

  it('안쪽 링크는 있는 페이지·절을 가리킨다', () => {
    const docs: Record<string, LegalDocument> = {
      '/terms': TERMS,
      '/privacy': PRIVACY,
    };
    for (const href of links(doc)) {
      if (!href.startsWith('/')) {
        expect(href).toMatch(/^(https:\/\/|mailto:)/);
        continue;
      }
      // 약관 제11조의 무료 범위 안내 (P14-21, 이용권을 켠 뒤의 공개 페이지)
      if (href === '/pricing') continue;
      const [path, hash] = href.split('#');
      expect(LEGAL_LINKS.map((l) => l.href as string)).toContain(path);
      if (hash) expect(docs[path].sections.map((s) => s.id)).toContain(hash);
    }
  });

  it('운영자 연락처가 있다', () => {
    expect(fullText(doc)).toContain(LEGAL_OPERATOR.email);
  });
});

describe('개인정보처리방침이 코드와 맞는 사실을 담는다', () => {
  const text = fullText(PRIVACY);

  it.each([
    ['만 14세 미만 절 (P3-15·약관 링크 대상)', '법정대리인'],
    ['미동의 계정 30일 파기 (§12-Q36)', '30일'],
    ['파기 7일 전 안내', '7일 전부터'],
    ['분석 보존 180일 (P1-17)', '180일'],
    ['DNT·GPC 존중', 'Global Privacy Control'],
    ['API 키 암호화 (B13)', 'AES-256-GCM'],
    ['AI 튜터 국외 전송', 'Gemini'],
    [
      '튜터에 계정 정보를 보내지 않음',
      '닉네임·이메일·계정 식별자는 보내지 않음',
    ],
    ['본인 키 provider', 'Anthropic'],
    [
      '오류 기록 최소 수집 (P1-16)',
      '작성한 코드·입력 내용·쿠키·IP 주소는 보내지 않음',
    ],
    [
      '카카오 자체 보호자 동의와 별개 (P0-04)',
      '카카오가 자체 보호자 동의 화면',
    ],
    ['탈퇴 버튼 위치', '탈퇴하기'],
    ['신고 기관', '118'],
    ['제3자 제공 없음', '제3자에게 제공하지 않습니다'],
  ])('%s', (_, phrase) => {
    expect(text).toContain(phrase);
  });

  it('카카오·네이버는 식별자만 받는다고 적는다 (이메일 미수집, §2.8)', () => {
    const items = PRIVACY.sections.find((s) => s.id === 'items')!;
    const table = items.blocks.find((b) => b.type === 'table');
    if (table?.type !== 'table') throw new Error('항목 표가 없음');
    const row = (label: string) =>
      table.rows
        .find((r) => inlineText(r[0]).includes(label))!
        .map(inlineText)
        .join(' ');
    expect(row('카카오')).not.toContain('이메일');
    expect(row('네이버')).not.toContain('이메일');
    expect(row('Google')).toContain('이메일');
  });
});

describe('개인정보처리방침 10절 = 코드의 브라우저 저장 (P3-08)', () => {
  it('최근 로그인 수단은 쿠키가 아니라 웹 저장소(pyroad.lastLogin.v1)에, 쿠키는 인증 쿠키만', () => {
    const cookies = PRIVACY.sections.find((s) => s.id === 'cookies')!;
    const text = cookies.blocks.map(blockText).join('\n');
    expect(LAST_LOGIN_STORAGE_KEY).toBe('pyroad.lastLogin.v1');
    expect(text).toMatch(/웹 저장소:[^\n]*최근에 사용한 로그인 수단/);
    expect(text).toContain('인증 쿠키만 사용합니다');
  });

  it('공용 기기 표시(P4-09, pyroad.sharedDevice.v1)도 웹 저장소 문장에 있다', () => {
    const cookies = PRIVACY.sections.find((s) => s.id === 'cookies')!;
    const text = cookies.blocks.map(blockText).join('\n');
    expect(SHARED_DEVICE_STORAGE_KEY).toBe('pyroad.sharedDevice.v1');
    expect(text).toMatch(/웹 저장소:[^\n]*공용 기기 표시/);
  });
});

describe('개인정보처리방침 파기 절차 = 탈퇴 때 provider 연결 해제 (P3-16)', () => {
  it('카카오 unlink·네이버 재확인 후 해제, 실패 시 직접 해제 방법, 토큰 미저장', () => {
    const text = fullText(PRIVACY);
    expect(text).toContain('카카오 로그인 연결 끊기를 카카오에 요청');
    expect(text).toContain(
      '네이버로 한 번 더 확인하여 네이버 로그인 연결을 해제',
    );
    expect(text).toContain('연결된 서비스 관리');
    expect(text).toContain('네이버 토큰은 저장하지 않습니다');
    expect(text).not.toContain('TODO');
  });
});

describe('개인정보처리방침 v0.7 개정 = 공유 링크·튜터 질문 (P9-07~11·P9-15·P9-17)', () => {
  const text = fullText(PRIVACY);

  it.each([
    ['자랑 카드 90일 자동 비공개 (§12-Q67 ①)', '90일이 지나면 저절로 비공개'],
    [
      '공개 카드에 요일별 기록 없음 (§12-Q67 ②)',
      '요일별 기록, 코드, 질문은 담지 않음',
    ],
    ['카카오로 가는 정보', '카드 제목·카드 그림 주소·링크가 카카오'],
    [
      '카카오 미리보기는 지울 수 없음 (P9-11)',
      '미리보기 그림은 운영자가 지울 수 없으며',
    ],
    [
      '보호자 리포트는 링크 원문 저장 안 함 (00050 해시)',
      '링크 주소 원문은 저장하지 않음',
    ],
    [
      '보호자 리포트 끄기·새로 만들기',
      '새 링크를 만들면 예전 링크는 바로 열리지 않음',
    ],
    [
      '공유는 보호자 동의 뒤 (guardianWriteGate)',
      '법정대리인 동의를 마친 뒤에만 자랑 카드',
    ],
    ['튜터 질문 저장 안 함', '저장하지 않음 (답을 만든 뒤 바로 버림)'],
    ['거른 질문은 내용 없이', '질문 내용 없이 걸러진 종류와 일시만'],
    ['튜터 질문이 AI 회사로', '이용자가 직접 쓴 질문(걸러지지 않은 경우만)'],
  ])('%s', (_, phrase) => {
    expect(text).toContain(phrase);
  });

  it('쉬운 말 요약에 공유 링크와 질문이 있다', () => {
    const summary = PRIVACY.summary.join('\n');
    expect(summary).toContain('자랑 카드');
    expect(summary).toContain('질문은 저장하지 않고');
  });
});

describe('v1.4 이용권 개정 (P14-21)', () => {
  const terms = fullText(TERMS);
  const privacy = fullText(PRIVACY);
  const article11 = TERMS.sections
    .find((s) => s.id === 'free')!
    .blocks.map(blockText)
    .join('\n');

  it('"무료 서비스" 잔재가 없다 (약관·처리방침 본문·요약)', () => {
    for (const text of [
      terms,
      privacy,
      TERMS.summary.join('\n'),
      PRIVACY.summary.join('\n'),
    ]) {
      expect(text).not.toMatch(
        /무료 (파이썬 )?학습 서비스|서비스는 무료|무료 서비스|돈을 내는 일은 하나도|결제[^.]*제공하지 않습니다/,
      );
    }
  });

  it('제11조 무료 범위 = 콘텐츠 free_quests (첫 그림책 1단계 퀘스트 N개, §12-Q109)', () => {
    const free = CURRICULUM.flatMap((w) =>
      w.stages
        .filter((s) => s.freeQuests > 0)
        .map((s) => ({ world: w, stage: s })),
    );
    // 무료 스테이지는 없고, 맛보기는 첫 그림책 첫 스테이지 하나 (content:build 가 위치 검사)
    expect(free).toHaveLength(1);
    const [{ world, stage }] = free;
    expect([world.order, stage.order, stage.free]).toEqual([1, 1, false]);
    expect(article11).toContain(
      `첫 번째 그림책 "${world.title}" 1단계의 퀘스트 ${stage.freeQuests}개`,
    );
    expect(TERMS.summary[0]).toContain(
      `1권 1단계의 퀘스트 ${stage.freeQuests}개는 무료`,
    );
  });

  it.each([
    [
      '기간제, 자동 갱신 없음 (§12-Q95)',
      '자동으로 갱신되거나 연장되지 않습니다',
    ],
    [
      `참여코드 기본 ${TRIAL_DAYS}일 = 발급 기본값`,
      `그 코드에 정한 기간(기본 ${ISSUE_LIMITS.durationDays.default}일)`,
    ],
    ['체험은 계정 하나에 한 번 (user_id PK)', '계정 하나에 한 번만'],
    ['코드마다 인원·마감', '사용할 수 있는 인원과 입력 마감'],
    ['이어 붙임 (redeem_access_code)', '그 이용권이 끝나는 때부터 시작'],
    [
      '만료 뒤 진도 보존 (B막 "만료되면")',
      '그때까지 쌓인 정보는 지워지지 않습니다',
    ],
    ['판매 전 약관 변경', '제3조에 따라 이 약관을 변경하고 미리 알립니다'],
    ['아이 화면에 결제 없음 (§2.6)', '결제 기능과 가격을 두지 않습니다'],
    ['불리한 변경 30일 전', '시행일 30일 전부터 알립니다'],
    ['뽑기·현금 가치 없음 유지', '확률형 뽑기를 제공하지 않습니다'],
  ])('약관 제11조: %s', (_, phrase) => {
    expect(TRIAL_DAYS).toBe(ISSUE_LIMITS.durationDays.default);
    expect(article11).toContain(phrase);
  });

  it('결제·환불 조건은 아직 정하지 않는다 (C막)', () => {
    expect(article11).not.toMatch(/\d\s*원|₩|환불[^,]*일 이내/);
  });

  it('부칙: 시행일 전 가입자는 시행일 + 30일(legacy 이용권)부터 이용권 범위 적용', () => {
    expect(LEGACY_GRACE_DAYS).toBe(30);
    const days =
      (Date.parse(LEGACY_PASS_END_DATE) - Date.parse(PASS_TERMS_DATE)) /
      86_400_000;
    expect(days).toBe(LEGACY_GRACE_DAYS);
    const addendum = TERMS.sections.find((s) => s.id === 'addendum')!;
    expect(addendum.blocks.map(blockText).join('\n')).toContain(
      `제11조 제2항을 ${formatLegalDate(LEGACY_PASS_END_DATE)}부터 적용`,
    );
  });

  it('시행일·버전은 한 상수 (두 문서 같은 날), v1.4 개정일보다 앞서지 않음', () => {
    for (const v of [
      PRIVACY_VERSION,
      TERMS_EFFECTIVE_DATE,
      PRIVACY_EFFECTIVE_DATE,
    ])
      expect(v).toBe(TERMS_VERSION);
    expect(TERMS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(TERMS_VERSION >= PASS_TERMS_DATE).toBe(true);
    expect(PASS_TERMS_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    if (!PASS_TERMS_DATE_CONFIRMED)
      console.warn(
        `[P14-21] 약관·처리방침 시행일 ${PASS_TERMS_DATE}은 자리표시입니다. 배포 전에 meta.ts에서 확정하세요 (v1.4 런북)`,
      );
  });

  it.each([
    ['이용권 항목', '이용권 기간(시작·끝 일시)'],
    ['참여코드 사용 기록', '사용한 참여코드와 사용 일시'],
    [
      '베타 의견 (00066 열)',
      '이용권 지불 의향(없음·3개월·12개월·다른 금액 중 하나)',
    ],
    ['의견 500자', '500자 이내'],
    ['의견에 개인정보 쓰지 말라는 안내', '개인정보를 적지 말아 달라고'],
    [
      '보유: 탈퇴 시 삭제',
      '연결된 학생 계정이 탈퇴할 때까지 (탈퇴하면 바로 삭제)',
    ],
    [
      '파기 절차에 포함 (users CASCADE)',
      '이용권, 참여코드 사용 기록, 베타 의견이 함께 삭제',
    ],
    ['분석에 코드 값 없음', '참여코드 입력 결과(코드 값 제외)'],
  ])('처리방침: %s', (_, phrase) => {
    expect(privacy).toContain(phrase);
  });
});

describe('날짜 표기', () => {
  it('YYYY-MM-DD → 한국어 날짜 (시간대와 무관)', () => {
    expect(formatLegalDate('2026-11-06')).toBe('2026년 11월 6일');
    expect(formatLegalDate('2027-01-15')).toBe('2027년 1월 15일');
    expect(formatLegalDate('nope')).toBe('nope');
  });
});
