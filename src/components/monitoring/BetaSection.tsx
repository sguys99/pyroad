import Link from 'next/link';

import {
  BarList,
  MonSection,
  StatTile,
  StatusChip,
  TileGrid,
  type Status,
} from '@/components/monitoring/MonitoringParts';
import {
  BETA_CRITERIA,
  betaDecision,
  type BetaSummary,
} from '@/lib/monitoring/beta';
import { SMALL_SAMPLE, num, pct, ratio } from '@/lib/monitoring/metrics';

/**
 * `/admin` 베타 절 (P14-19): 이용권·참여코드 베타 합계와 C막 판단 기준(§12-Q91). `/admin`과 `/dev/design` 카탈로그(견본 값)가 같이 씀.
 * 기간 고르기와 상관없이 베타 시작부터. 누가 했는지는 없음(합계만). 정의는 docs/monitoring.md "베타"
 */

function chip(
  met: boolean,
  hasData: boolean,
): { status: Status; text: string } {
  if (!hasData) return { status: 'off', text: '데이터 없음' };
  return met
    ? { status: 'ok', text: '충족' }
    : { status: 'warn', text: '미충족' };
}

/** 비율 + 분모 ("45.7%" / "12/26명 · 표본 적음") */
function rateSub(n: number, d: number, tail: string) {
  return `${num(n)}/${num(d)}명${d > 0 && d < SMALL_SAMPLE ? ' · 표본 적음' : ''} · ${tail}`;
}

function avg(v: number | null) {
  return v === null ? '—' : `${v.toFixed(1)} / 5`;
}

export function BetaSection({ data: s }: { data: BetaSummary | null }) {
  if (!s)
    return (
      <div className="mon">
        <MonSection title="베타" id="beta-error" wide>
          <p className="m-0 text-small text-muted-foreground" role="alert">
            베타 집계를 읽지 못했어요. 00067이 적용됐는지 확인해 주세요.
          </p>
        </MonSection>
      </div>
    );

  const t = s.trial;
  const g = s.feedback.guardian;
  const st = s.feedback.student;
  const d = betaDecision(s);
  const paid = s.paid_stage;

  return (
    <div className="grid gap-4" data-testid="beta-section">
      <div className="grid gap-1">
        <h2 className="m-0 font-display text-h2">베타</h2>
        <p className="m-0 text-small text-muted-foreground">
          이용권·참여코드 베타 시작부터 {s.today}까지 (위 기간과 상관없음) ·
          합계만
        </p>
      </div>
      <div className="mon">
        <MonSection
          title="C막 판단 기준"
          id="beta-criteria"
          wide
          note="둘 다 채우면 결제 연결을 시작해요 (§12-Q91, 숫자는 회고 때 조정)"
        >
          <div className="mon-table-wrap">
            <table className="mon-table">
              <caption className="sr-only">C막 판단 기준</caption>
              <thead>
                <tr>
                  <th scope="col">기준</th>
                  <th scope="col">지금</th>
                  <th scope="col">목표</th>
                  <th scope="col">상태</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">체험 가정</th>
                  <td className="mon-num">{num(d.households.value)}곳</td>
                  <td>{BETA_CRITERIA.households}곳 이상</td>
                  <td>
                    <Chip {...chip(d.households.met, true)} />
                  </td>
                </tr>
                <tr>
                  <th scope="row">지불 의향 “있음” (보호자)</th>
                  <td className="mon-num">
                    {pct(d.willing.rate)}
                    <small>
                      {num(d.willing.n)}/{num(d.willing.d)}명
                    </small>
                  </td>
                  <td>{pct(BETA_CRITERIA.willingRate)} 이상</td>
                  <td>
                    <Chip {...chip(d.willing.met, d.willing.d > 0)} />
                  </td>
                </tr>
                <tr>
                  <th scope="row">종합</th>
                  <td>—</td>
                  <td>둘 다</td>
                  <td data-testid="beta-decision">
                    <Chip {...chip(d.met, true)} />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mon-note">
            “있음” = 3개월·12개월·다른 금액. 보호자마다 가장 최근 답 하나.
          </p>
        </MonSection>

        <MonSection
          title="체험"
          id="beta-trial"
          wide
          note="활동일 = 퀘스트·퀴즈를 푼 날 또는 월드맵을 연 날 (한국 시간)"
        >
          <TileGrid>
            <StatTile
              label="체험 가정"
              value={num(t.households)}
              sub={`14일 끝남 ${num(t.window_done)} · 체험 중 ${num(t.households - t.window_done)}`}
            />
            <StatTile
              label="14일 안 활동일 (중앙값)"
              value={
                t.active_days_median === null
                  ? '—'
                  : `${Number(t.active_days_median.toFixed(1))}일`
              }
              sub={`14일이 끝난 ${num(t.window_done)}명 기준`}
            />
            {paid ? (
              <StatTile
                label={
                  paid.free_quests
                    ? `${paid.world}권 ${paid.stage}단계 맛보기 뒤 진행`
                    : `${paid.world}권 ${paid.stage}단계 진입`
                }
                value={pct(ratio(paid.entered, t.households))}
                sub={rateSub(
                  paid.entered,
                  t.households,
                  paid.free_quests
                    ? `‘${paid.title}’ 퀘스트 ${paid.free_quests}개 넘게`
                    : `무료 다음 ‘${paid.title}’`,
                )}
              />
            ) : (
              <StatTile
                label="무료 다음 스테이지 진입"
                value="—"
                status={{ status: 'off', text: '무료 스테이지 없음' }}
              />
            )}
            <StatTile
              label="만료 뒤 7일 재방문"
              value={pct(ratio(t.expired_back, t.expired_cohort))}
              sub={rateSub(
                t.expired_back,
                t.expired_cohort,
                '7일이 다 지난 사람',
              )}
            />
            <StatTile
              label="참여코드 입력"
              value={num(s.codes.redeemed)}
              sub={`받는 코드 ${num(s.codes.receiving)}개 · 남은 자리 ${num(s.codes.remaining)}`}
            />
          </TileGrid>
          <Link
            href="/admin/codes"
            prefetch={false}
            className="text-small font-semibold text-primary-text underline"
          >
            코드별 입력 수·남은 수 보기
          </Link>
        </MonSection>

        <MonSection
          title="설문"
          id="beta-feedback"
          wide
          note="사람·역할마다 가장 최근 답 하나"
        >
          <div className="grid gap-5 md:grid-cols-2">
            <div className="grid content-start gap-2">
              <p className="mon-sub">
                보호자 {num(g.respondents)}명 · 만족도 {avg(g.satisfaction_avg)}
              </p>
              <BarList
                caption="보호자 지불 의향"
                rows={(
                  [
                    ['없음', g.none],
                    ['3개월 이용권', g['3m']],
                    ['12개월 이용권', g['12m']],
                    ['다른 금액', g.other],
                  ] as const
                ).map(([label, v]) => ({
                  label,
                  value: v,
                  text: (
                    <>
                      {num(v)}
                      <small>{pct(ratio(v, g.respondents))}</small>
                    </>
                  ),
                }))}
              />
            </div>
            <div className="grid content-start gap-2">
              <p className="mon-sub">학생 (만료 카드, 만족도만)</p>
              <TileGrid>
                <StatTile label="응답한 학생" value={num(st.respondents)} />
                <StatTile
                  label="만족도 평균"
                  value={avg(st.satisfaction_avg)}
                />
              </TileGrid>
            </div>
          </div>
          <Link
            href="/admin/feedback"
            prefetch={false}
            className="text-small font-semibold text-primary-text underline"
          >
            최근 의견 글 보기
          </Link>
        </MonSection>
      </div>
    </div>
  );
}

function Chip({ status, text }: { status: Status; text: string }) {
  return <StatusChip status={status}>{text}</StatusChip>;
}
