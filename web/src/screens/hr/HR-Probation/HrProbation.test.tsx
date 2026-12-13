import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrProbation from './index';

const row = (over: Record<string, unknown> = {}) => ({ staffId: 's1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent', teamLeadName: 'Ravi Shetty', probationEndsOn: '2027-01-05', daysLeft: 24, reminderDue: false, overdue: false, reviewDone: false, lastDecision: null, ...over });

describe('HR-Probation', () => {
  it('says probation is 1 month and lists who is on it, with a Confirmed column', async () => {
    signInAs('hr');
    mockApi({ 'GET /hr/performance/probation': { rows: [row(), row({ staffId: 's2', code: 'FA-0003', name: 'Ravi Kumar', role: 'field_agent', reviewDone: true, lastDecision: 'confirm', daysLeft: 3, reminderDue: true })], reminderDays: 14 } });
    renderScreen(<HrProbation />, { portal: 'hr', path: '/hr/probation' });
    expect(await screen.findByText('Deepa Nair')).toBeInTheDocument();
    expect(screen.getByText('Probation is 1 month. After that the person continues unless HR or the CEO ends the employment.')).toBeInTheDocument();
    expect(screen.getByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Confirmed/ })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /^Review/ })).toBeNull();
    expect(screen.getByText('There is no probation review to hold. Open a person to see their record.')).toBeInTheDocument();
    expect(screen.queryByText(/14 days before|extend by up to 3 months|write the review|extending moves/i)).toBeNull();
  });

  it('shows the role in words, never the code (quality auditor, HR)', async () => {
    signInAs('hr');
    mockApi({ 'GET /hr/performance/probation': { rows: [row({ staffId: 's3', name: 'Qura Auditor', role: 'quality_auditor' }), row({ staffId: 's4', code: 'HR-0002', name: 'Hema Rao', role: 'hr' })], reminderDays: 14 } });
    renderScreen(<HrProbation />, { portal: 'hr', path: '/hr/probation' });
    await screen.findByText('Qura Auditor');
    expect(screen.getByRole('cell', { name: 'Quality auditor' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'HR' })).toBeInTheDocument();
    expect(screen.queryByText('quality_auditor')).toBeNull();
    expect(screen.queryByText('hr')).toBeNull();
  });
});
