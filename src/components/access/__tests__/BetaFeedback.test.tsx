// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { BetaSurvey } from '../BetaSurvey';
import { StudentFeedbackPick } from '../StudentFeedbackPick';
import { guardianPassCopy } from '../copy';

vi.mock('@/components/providers/soundContext', () => ({
  useSfx: () => vi.fn(),
}));

// 베타 설문 (P14-18): 보호자 리포트 설문 · 학생 만료 카드 이모지 · 보호자 이용권 문구

afterEach(cleanup);

const OPTIONS = [
  { value: 'none', label: '지금은 쓸 생각이 없습니다' },
  { value: '3m', label: '3개월 이용권 29,000원이면 쓰겠습니다' },
  { value: '12m', label: '12개월' },
  { value: 'other', label: '다른 값' },
] as const;

describe('BetaSurvey (보호자)', () => {
  it('만족도·이용 의향을 골라야 보내기, 보내면 감사 문구', async () => {
    const send = vi.fn(async () => ({ ok: true }));
    render(<BetaSurvey token="T" options={OPTIONS} send={send} />);
    const submit = screen.getByTestId('beta-survey-submit');
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /5/ }));
    fireEvent.click(screen.getByRole('radio', { name: /29,000원/ }));
    fireEvent.change(screen.getByTestId('beta-survey-comment'), {
      target: { value: '좋아요' },
    });
    expect(screen.getByText('3/500')).toBeInTheDocument();
    fireEvent.click(submit);
    expect(await screen.findByTestId('beta-survey-done')).toBeInTheDocument();
    expect(send).toHaveBeenCalledWith({
      role: 'guardian',
      token: 'T',
      satisfaction: 5,
      willingness: '3m',
      comment: '좋아요',
    });
  });

  it('개인정보 안내·500자 제한, 서버 문구를 그대로 보여 줌', async () => {
    const send = vi.fn(async () => ({
      ok: false,
      message: '오늘은 이미 보내 주셨어요. 감사합니다.',
    }));
    render(<BetaSurvey token="T" options={OPTIONS} send={send} />);
    expect(screen.getByText(/개인정보는 적지 말아/)).toBeInTheDocument();
    expect(screen.getByTestId('beta-survey-comment')).toHaveAttribute(
      'maxLength',
      '500',
    );
    fireEvent.click(screen.getByRole('radio', { name: /아쉬워요/ }));
    fireEvent.click(screen.getByRole('radio', { name: /없습니다/ }));
    fireEvent.click(screen.getByTestId('beta-survey-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '오늘은 이미 보내 주셨어요',
    );
  });

  it('오늘 보냈으면 감사 문구로 시작', () => {
    render(<BetaSurvey token="T" options={OPTIONS} sent />);
    expect(screen.queryByTestId('beta-survey')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('감사합니다');
  });
});

describe('StudentFeedbackPick (학생)', () => {
  it('이모지마다 글자 라벨, 고르면 바로 만족도만 보내고 감사 한 줄', async () => {
    const send = vi.fn(async () => ({ ok: true }));
    render(<StudentFeedbackPick send={send} />);
    const faces = screen.getAllByTestId('student-feedback-face');
    expect(faces).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: '재미있었어요' }));
    expect(send).toHaveBeenCalledWith({ role: 'student', satisfaction: 4 });
    expect(await screen.findByText(/고마워요/)).toBeInTheDocument();
    expect(faces[3]).toHaveAttribute('aria-pressed', 'true');
    faces.forEach((f) => expect(f).toBeDisabled());
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('실패하면 문구를 보이고 다시 고를 수 있음', async () => {
    const send = vi.fn(async () => ({ ok: false, message: '앗, 지금은' }));
    render(<StudentFeedbackPick send={send} />);
    fireEvent.click(screen.getByRole('button', { name: '별로였어요' }));
    expect(await screen.findByText('앗, 지금은')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '괜찮았어요' })).toBeEnabled();
  });
});

describe('guardianPassCopy', () => {
  const NOW = new Date('2026-12-01T01:00:00Z');
  it('체험: 마지막 날·남은 날 / 만료: 끝난 날·기록 보존 / 무료', () => {
    expect(
      guardianPassCopy(
        {
          kind: 'trial',
          endsAt: '2026-12-06T14:00:00Z',
          daysLeft: 6,
          ended: null,
        },
        NOW,
      ),
    ).toEqual({
      title: '참여코드로 체험하고 있습니다',
      detail: '12월 6일까지, 오늘을 포함해 6일 남았습니다.',
    });
    expect(
      guardianPassCopy(
        {
          kind: 'free',
          endsAt: null,
          daysLeft: null,
          ended: { kind: 'trial', endsAt: '2026-11-24T05:00:00Z' },
        },
        NOW,
      ).detail,
    ).toMatch(/^11월 24일까지 이용했습니다. 그동안의 진도와 기록은 그대로/);
    expect(
      guardianPassCopy(
        { kind: 'free', endsAt: null, daysLeft: null, ended: null },
        NOW,
      ).title,
    ).toBe('무료 범위를 이용하고 있습니다');
  });
});
