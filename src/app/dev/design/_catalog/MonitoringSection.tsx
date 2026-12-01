import { MonitoringDashboard } from '@/components/monitoring/MonitoringDashboard';
import {
  BarList,
  StatTile,
  StatusChip,
  TileGrid,
} from '@/components/monitoring/MonitoringParts';
import { sampleBeta, sampleSummary } from '@/lib/monitoring/sample';
import { BetaSection } from '@/components/monitoring/BetaSection';
import { CodeList, IssueCodeForm, type AdminCodeRow } from '@/components/access/AdminCodes';
import { codeNotice } from '@/lib/access/adminCodes';
import { BetaFeedbackList } from '@/components/access/BetaFeedbackList';
import { Demo, Section } from './ui';

/** 운영 지표 (P12-09): 관리자 `/admin` 조각과 견본 값으로 그린 전체 화면 (실제 데이터 아님) */
export function MonitoringSection() {
  return (
    <Section
      id="monitoring"
      kicker="관리자 (P12-09)"
      title="운영 지표"
      description="관리자만 보는 /admin. 숫자 타일 + 인라인 SVG 스파크라인·막대(차트 라이브러리 없음), 크기는 primary 한 색, 상태는 아이콘 + 글자 딱지. 막대·선은 장식이고 값은 글자로, 스파크라인은 낭독 이름에 최솟값·최댓값. 브라우저 JS 없음(기간은 링크)."
    >
      <div className="grid gap-4 md:grid-cols-3">
        <Demo label="숫자 타일" note="스파크라인 · 상태 · 수집 안 함" surface="card">
          <TileGrid>
            <StatTile
              label="활동한 학생"
              value="214"
              spark={{ values: [38, 61, 72, 69, 80, 77, 91], label: '날짜별 활동한 학생' }}
            />
            <StatTile label="앱 오류율" value="—" status={{ status: 'off', text: '여기서는 수집 안 함' }} />
          </TileGrid>
        </Demo>
        <Demo label="상태 딱지" note="색만으로 알리지 않음" surface="card">
          <div className="flex flex-wrap gap-2">
            <StatusChip status="ok">0 정상</StatusChip>
            <StatusChip status="warn">목표 미달</StatusChip>
            <StatusChip status="off">표본 적음</StatusChip>
          </div>
        </Demo>
        <Demo label="막대 목록" note="가장 큰 값 기준 · 수집 안 함 줄" surface="card">
          <BarList
            rows={[
              { label: '1단계', value: 301 },
              { label: '2단계', value: 129 },
              { label: '3단계', value: 56 },
              { label: 'AI/저장된 답변', value: null },
            ]}
          />
        </Demo>
      </div>
      <Demo label="전체 화면 (견본 7일)" data-testid="monitoring-demo">
        <MonitoringDashboard data={sampleSummary()} sentryUrl={null} basePath="/dev/design" />
      </Demo>
      <Demo
        label="베타 절 (P14-19, 견본)"
        note="/admin 아래 · 베타 시작부터 합계만 · C막 판단 기준(가정 20곳 + 지불 의향 30%)은 표 + 아이콘·글자 딱지"
        data-testid="beta-demo"
      >
        <BetaSection data={sampleBeta()} />
      </Demo>
      <div className="grid gap-4 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <Demo label="참여코드 발급 (P14-17)" note="/admin/codes · 서버가 코드 생성" surface="card">
          <IssueCodeForm today="2026-12-01" defaultUntil="2026-12-31" maxUntil="2027-12-02" />
        </Demo>
        <Demo label="참여코드 목록" note="받는 중 · 다 씀 · 마감 지남 · 꺼짐 — 사용 수만, 학생 목록 없음" surface="card">
          <CodeList rows={CODE_SAMPLES} readOnly />
        </Demo>
      </div>
      <Demo label="베타 의견 목록 (P14-18)" note="/admin/feedback · 역할·만족도·지불 의향·의견·날짜만, 누구인지 없음" surface="card">
        <BetaFeedbackList rows={FEEDBACK_SAMPLES} labels={FEEDBACK_LABELS} />
      </Demo>
    </Section>
  );
}

const CODE_SAMPLES: AdminCodeRow[] = (
  [
    ['ABCDEFGH', 'OO맘카페 12월', 14, 50, 12, '2026-12-31T14:59:59Z', true, false],
    ['KMNP2345', '방과후 교실 시범', 30, 20, 20, '2026-12-20T14:59:59Z', true, false],
    ['QRST6789', '11월 체험단', 14, 30, 27, '2026-11-30T14:59:59Z', true, true],
    ['WXYZ2389', '잘못 만든 코드', 14, 10, 0, '2026-12-31T14:59:59Z', false, false],
  ] as const
).map(([code, label, duration_days, max_redemptions, redeemed_count, redeem_until, active, expired]) => {
  const row = { id: code, code, label, duration_days, max_redemptions, redeemed_count, redeem_until, active, expired };
  return { ...row, notice: codeNotice(row) };
});

// 견본 (실제로는 서버 WILLINGNESS_LABELS 가 products.ts 값으로 만듦)
const FEEDBACK_LABELS = {
  none: '지금은 쓸 생각이 없습니다',
  '3m': '3개월 이용권 29,000원이면 쓰겠습니다',
  '12m': '12개월 이용권 79,000원이면 쓰겠습니다',
  other: '다른 값이라면 생각해 보겠습니다',
} as const;
const FEEDBACK_SAMPLES = [
  { id: 'f1', role: 'guardian', satisfaction: 5, willingness: '12m', comment: '아이가 매일 스스로 켜요. 2권도 이어서 하고 싶어 합니다.', created_at: '2026-11-30T12:10:00Z' },
  { id: 'f2', role: 'student', satisfaction: 4, willingness: null, comment: null, created_at: '2026-11-30T08:00:00Z' },
  { id: 'f3', role: 'guardian', satisfaction: 3, willingness: 'other', comment: null, created_at: '2026-11-29T23:40:00Z' },
];
