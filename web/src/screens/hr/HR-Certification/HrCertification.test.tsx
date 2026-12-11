import { describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrCertification from './index';

const base = { id: 'c1', staffId: 's1', staffName: 'Asha K', staffCode: 'CA-1', track: 'call_agent', attempt: 1, status: 'open', phase: 'testing', trainingStartsOn: '2026-12-14', trainingEndsOn: '2026-12-16', quiz: { completed: true, passed: true, scorePercent: 85 }, quizRecordId: 'q1', decidedAt: null, note: null, trainingStatusSeconds: 7200 };
const detail = { ...base, evidence: { kind: 'audits', needed: 3, audits: [1, 2, 3, 4].map((n) => ({ id: `a${n}`, score: 90, auditType: 'team_lead', on: '2026-12-15' })), visits: [] } };

describe('HR-Certification', () => {
  it('lets HR pass only with exactly 3 calls ticked and sends their ids', async () => {
    const api = mockApi({ 'GET /hr/certifications/c1': detail, 'POST /hr/certifications/c1/decide': { ...detail, status: 'passed', phase: 'passed' } });
    signInAs('hr');
    renderScreen(<HrCertification />, { portal: 'hr', path: '/hr/training/week1/c1', route: '/hr/training/week1/:id' });
    expect(await screen.findByText('Pick exactly 3 scored calls')).toBeInTheDocument();
    const pass = screen.getByRole('button', { name: 'Pass' });
    expect(pass).toBeDisabled();
    const boxes = screen.getAllByRole('checkbox');
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[1]);
    expect(pass).toBeDisabled();
    fireEvent.click(boxes[2]);
    expect(pass).not.toBeDisabled();
    fireEvent.click(pass);
    await screen.findByText(/Quiz: 85%/);
    expect(api.calls('POST /hr/certifications/c1/decide')[0]).toMatchObject({ body: { decision: 'passed', auditIds: ['a1', 'a2', 'a3'] } });
  });

  it('keeps Pass off while the quiz is not passed, and Fail needs a note', async () => {
    mockApi({ 'GET /hr/certifications/c1': { ...detail, quiz: { completed: false, passed: null, scorePercent: null } } });
    signInAs('hr');
    renderScreen(<HrCertification />, { portal: 'hr', path: '/hr/training/week1/c1', route: '/hr/training/week1/:id' });
    await screen.findByText('Pick exactly 3 scored calls');
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    expect(screen.getByRole('button', { name: 'Pass' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Fail' })).toBeDisabled();
    expect(screen.getByText(/at least 80 percent/)).toBeInTheDocument();
  });
});
