import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../test/utils';
import { RowStrip, SamePersonStrip, stripParts, type ContactSummary } from './SamePersonStrip';

const NOW = new Date('2026-12-21T12:00:00.000Z');
const base: ContactSummary = {
  person: null,
  owner: { id: 's1', name: 'Asha' },
  chat: { id: 'conv1', status: 'open', owner: { id: 's1', name: 'Asha' }, lastMessageAt: '2026-12-21T11:35:00.000Z', lastMessageFrom: 'agent', lastAgentReplyAt: '2026-12-21T11:35:00.000Z', lastAgentReplyBy: { id: 's1', name: 'Asha' }, waitingSince: null },
  missedCalls: { total: 3, waiting: 3, latestAt: '2026-12-21T11:00:00.000Z', holder: { id: 's1', name: 'Asha' }, calledBack: false, calledBackAt: null, answeredOnWhatsApp: true, answeredOnWhatsAppAt: '2026-12-21T11:35:00.000Z', latestId: 't1' },
  calls: { total: 2, outbound: 2, answered: 1, latestAt: '2026-12-21T10:00:00.000Z', latestDirection: 'outbound', latestAnswered: true, latestOutcome: 'call_back', latestBy: { id: 's1', name: 'Asha' } },
  days: 14,
};

describe('same person strip', () => {
  it('says answered on WhatsApp and still NOT called back (owner decision 3)', () => {
    const parts = stripParts(base, NOW);
    const missed = parts.find((p) => p.key === 'missed')!;
    expect(missed.text).toContain('Rang 3 times');
    expect(missed.text).toContain('answered on WhatsApp');
    expect(missed.text).toContain('not called');
    expect(missed.text).not.toContain('called back');
    expect(missed.tone).toBe('warn');
    expect(parts.find((p) => p.key === 'chat')!.text).toContain('answered by Asha');
    expect(parts.find((p) => p.key === 'calls')!.text).toContain('2 calls (1 answered)');
    expect(parts.find((p) => p.key === 'calls')!.text).toContain('call back later');
    expect(parts.find((p) => p.key === 'owner')!.text).toBe('With Asha');
  });

  it('a called-back missed call is green, an untouched one is red, nobody-has-it is spelled out', () => {
    const done = stripParts({ ...base, missedCalls: { ...base.missedCalls, calledBack: true, calledBackAt: '2026-12-21T11:50:00.000Z', answeredOnWhatsApp: false } }, NOW);
    expect(done.find((p) => p.key === 'missed')).toMatchObject({ tone: 'good' });
    const none = stripParts({ ...base, owner: null, chat: null, missedCalls: { ...base.missedCalls, answeredOnWhatsApp: false, holder: null }, calls: { ...base.calls, total: 0 } }, NOW);
    expect(none.find((p) => p.key === 'missed')).toMatchObject({ tone: 'danger', text: expect.stringContaining('not called back') });
    expect(none.find((p) => p.key === 'chat')!.text).toBe('No chat');
    expect(none.find((p) => p.key === 'calls')!.text).toBe('No calls in 14 days');
    expect(none.find((p) => p.key === 'owner')!.text).toBe('Nobody has it');
  });

  it('a chat where they wrote last shows waiting for our reply', () => {
    const waiting = stripParts({ ...base, chat: { ...base.chat!, lastMessageFrom: 'them', waitingSince: '2026-12-21T11:40:00.000Z' } }, NOW);
    expect(waiting.find((p) => p.key === 'chat')).toMatchObject({ tone: 'warn', text: expect.stringContaining('waiting for our reply') });
  });

  it('renders the strip and never a phone number or a rupee sign', () => {
    renderScreen(<SamePersonStrip summary={base} />, { portal: 'call-agent', path: '/call-agent/call' });
    const strip = screen.getByTestId('same-person-strip');
    expect(strip.textContent).toContain('Rang 3 times');
    expect(strip.textContent).not.toMatch(/₹|\d{10}/);
  });

  it('a row loads its summary and offers Open chat to the chat, not a copy-and-paste number', async () => {
    const api = mockApi({ 'GET /contact-summary': base });
    signInAs('call_agent');
    renderScreen(<RowStrip source={{ callbackTaskId: 't1' }} eager />, { portal: 'call-agent', path: '/call-agent/call' });
    const link = await screen.findByRole('link', { name: 'Open chat' });
    expect(link.getAttribute('href')).toContain('?c=conv1');
    await waitFor(() => expect(api.calls('GET /contact-summary')).toHaveLength(1));
    expect(api.calls('GET /contact-summary')[0]!.query.get('callbackTaskId')).toBe('t1');
  });

  it('a row with no chat has no Open chat button', async () => {
    mockApi({ 'GET /contact-summary': { ...base, chat: null } });
    signInAs('call_agent');
    renderScreen(<RowStrip source={{ callRecordId: 'c1' }} eager />, { portal: 'call-agent', path: '/call-agent/call' });
    expect(await screen.findByText('No chat')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open chat' })).toBeNull();
  });
});
