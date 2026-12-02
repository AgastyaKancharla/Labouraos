import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import SystemScreen from './index';

const NOW = new Date('2026-12-03T06:30:00Z');
const common = {
  'GET /login-codes/pending': [], 'GET /review-flags': [], 'GET /refunds/due': [],
  'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: NOW.toISOString() },
  'GET /system/status/details': { status: 'healthy', timestamp: NOW.toISOString(), uptimeFormatted: '1h', environment: 'test', version: '1', components: [] },
  'GET /ceo/system': { messages: { sent: 0, delivered: 0, failed: 0, byChannel: [], byTemplate: [] }, otps: { sent: 0, verified: 0 }, jobs: [], intervals: [] },
  'GET /jobs/schedules': { allPresent: true, jobs: [] },
};

describe('C-System: WhatsApp health (3 Dec, item 34)', () => {
  it('shows an open WhatsApp problem with what to do, and templates Meta has not approved', async () => {
    mockApi({
      ...common,
      'GET /whatsapp-health': {
        mode: 'meta', checkedAt: NOW.toISOString(),
        last24Hours: { sent: 120, failed: 7, failures: [{ code: '131042', count: 5, meaning: 'Meta has a payment problem with the WhatsApp account' }] },
        openProblems: [{ id: 'f1', code: 'RF-1', createdAt: NOW.toISOString(), title: 'Meta has a payment problem with the WhatsApp account', action: 'Open Meta Business Suite, Billing and payments.' }],
        metaError: null,
        templates: [
          { name: 'payment_receipt', label: 'Payment receipt', metaStatus: 'APPROVED', metaCategory: 'UTILITY', expectedCategory: 'UTILITY' },
          { name: 'hit_recorded', label: 'Missed response', metaStatus: 'NOT_SUBMITTED', metaCategory: null, expectedCategory: 'UTILITY' },
        ],
        notApproved: ['hit_recorded'],
      },
    });
    signInAs('ceo');
    renderScreen(<SystemScreen />, { portal: 'ceo', path: '/ceo/system', now: NOW });
    expect(await screen.findByTestId('wa-problems')).toHaveTextContent(/payment problem.*Billing and payments/);
    expect(screen.getByTestId('wa-not-approved')).toHaveTextContent('1: hit_recorded');
    expect(screen.getByText('120 sent · 7 failed')).toBeInTheDocument();
  });
});
