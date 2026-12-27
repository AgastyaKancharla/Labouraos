import { describe, expect, it } from 'vitest';
import { PORTALS, portalByKey, screenPath, type PortalKey } from '../portals';
import { last4Of, quickActions, savedOutcomeLink, shownNumberText, subjectTypeOfCode, type CallContext } from './phone';

const links = (key: PortalKey) => {
  const portal = portalByKey(key);
  return {
    can: (id: string) => portal.screens.some((s) => s.id === id),
    screenPath: (id: string, params?: Record<string, string>) => screenPath(portal, id, params),
  };
};
const ctx = (over: Partial<CallContext> = {}): CallContext => ({ direction: 'outbound', callRecordId: 'call-abc-1', callbackTaskId: null, startedAt: null, subject: null, ...over });
const keys = (key: PortalKey, c: CallContext, pathname = '/x') => quickActions({ ctx: c, ...links(key), pathname }).map((a) => a.key);

describe('the in-call buttons', () => {
  it('a call agent gets every button that has a record to open', () => {
    const seeker = ctx({ subject: { type: 'job_seeker', code: 'JS-00012', name: 'Asha', last4: null } });
    expect(keys('call-agent', seeker)).toEqual(['jobSeeker', 'business', 'vacancy', 'partner', 'find', 'note', 'book', 'back']);
  });

  it('no Book interview for a business, no Note / outcome for an unknown number', () => {
    const business = ctx({ subject: { type: 'business', code: 'BZ-00004', name: 'Tea Point', last4: null } });
    expect(keys('call-agent', business)).not.toContain('book');
    const unknown = ctx({ callRecordId: null, direction: 'inbound', subject: { type: null, code: null, name: null, last4: '4321' } });
    expect(keys('call-agent', unknown)).toEqual(['jobSeeker', 'business', 'vacancy', 'partner', 'find', 'back']);
  });

  it('+ Vacancy carries the business code when the call is with a business, else opens the picker', () => {
    const business = ctx({ subject: { type: 'business', code: 'BZ-00004', name: 'Tea Point', last4: null } });
    const href = (c: CallContext) => quickActions({ ctx: c, ...links('call-agent'), pathname: '/x' }).find((a) => a.key === 'vacancy')?.href;
    expect(href(business)).toBe('/call-agent/vacancies/new?business=BZ-00004');
    expect(href(ctx())).toBe('/call-agent/vacancies/new');
  });

  it('Book interview carries the job seeker code and the call id', () => {
    const seeker = ctx({ subject: { type: 'job_seeker', code: 'JS-00012', name: 'Asha', last4: null } });
    const book = quickActions({ ctx: seeker, ...links('call-agent'), pathname: '/x' }).find((a) => a.key === 'book');
    expect(book?.href).toBe('/call-agent/interviews/book?person=JS-00012&call=call-abc-1');
  });

  it('an incoming call from a known person opens the incoming card for the note', () => {
    const incoming = ctx({ direction: 'inbound', callRecordId: null, callbackTaskId: 'task-77', subject: { type: 'job_seeker', code: 'JS-00012', name: 'Asha', last4: '1234' } });
    const note = quickActions({ ctx: incoming, ...links('call-agent'), pathname: '/x' }).find((a) => a.key === 'note');
    expect(note?.href).toBe('/call-agent/incoming?task=task-77');
  });

  it('Back to call is not offered on the Call tab itself', () => {
    expect(keys('call-agent', ctx(), '/call-agent/call')).not.toContain('back');
    expect(keys('call-agent', ctx(), '/call-agent/follow-ups')).toContain('back');
  });

  it('every role gets only the buttons whose screens its portal has', () => {
    for (const portal of PORTALS) {
      const have = new Set(portal.screens.map((s) => s.id));
      const offered = quickActions({ ctx: ctx({ subject: { type: 'job_seeker', code: 'JS-00012', name: 'A', last4: null } }), ...links(portal.key), pathname: '/x' });
      for (const a of offered) expect(have.has(a.screen)).toBe(true);
    }
    // 21 Dec 2026: the CEO registers partners and adds vacancies for an agent, so those buttons show; he still has no outcome screen.
    const ceo = keys('ceo', ctx({ subject: { type: 'job_seeker', code: 'JS-00012', name: 'A', last4: null } }));
    expect(ceo).toContain('vacancy');
    expect(ceo).toContain('partner');
    expect(ceo).not.toContain('note');
    expect(ceo).toContain('find');
    // 21 Dec 2026 (owner): the CEO has the Call tab now, so "Back to call" is offered to him too.
    expect(ceo).toContain('back');
  });

  it('no link holds a run of 10 digits or a prefill reference, whoever is on the line', () => {
    const subjects = [
      null,
      { type: 'job_seeker' as const, code: 'JS-00012', name: 'Asha 9876543210', last4: '3210' },
      { type: 'business' as const, code: 'BZ-00004', name: 'Tea Point', last4: '1234' },
      { type: null, code: null, name: null, last4: '4321' },
    ];
    for (const portal of PORTALS) {
      for (const subject of subjects) {
        for (const direction of ['outbound', 'inbound'] as const) {
          const c = ctx({ direction, subject, callbackTaskId: 'task-77' });
          const hrefs = quickActions({ ctx: c, ...links(portal.key), pathname: '/x' }).map((a) => a.href);
          for (const href of hrefs) {
            expect(href).not.toMatch(/\d{10}/);
            expect(href.toLowerCase()).not.toContain('prefill');
            expect(href).not.toContain('incomingCall');
          }
        }
      }
    }
  });
});

describe('after the call', () => {
  const ended = (over: Partial<CallContext> = {}) => ({ direction: 'outbound' as const, callRecordId: 'call-abc-1', callbackTaskId: null, subject: { type: 'job_seeker' as const, code: 'JS-00012', name: 'Asha', last4: null }, ...over });

  it('an outgoing call with a record goes to the note and outcome screen of that call', () => {
    expect(savedOutcomeLink({ ended: ended(), ...links('call-agent') })).toEqual({ kind: 'outcome', href: '/call-agent/calls/call-abc-1' });
  });
  it('an incoming call goes to its card, or the unknown-caller card', () => {
    const known = savedOutcomeLink({ ended: ended({ direction: 'inbound', callRecordId: null, callbackTaskId: 'task-77' }), ...links('call-agent') });
    expect(known).toEqual({ kind: 'incoming', href: '/call-agent/incoming?task=task-77' });
    const unknown = savedOutcomeLink({ ended: ended({ direction: 'inbound', callRecordId: null, callbackTaskId: 'task-77', subject: null }), ...links('call-agent') });
    expect(unknown).toEqual({ kind: 'incoming', href: '/call-agent/incoming/unknown?task=task-77' });
  });
  it('a number with no record asks for the details first', () => {
    expect(savedOutcomeLink({ ended: ended({ subject: null }), ...links('call-agent') })).toEqual({ kind: 'addDetails', href: '/call-agent/register/job-seeker' });
  });
  it('a role with no outcome screen gets no link', () => {
    expect(savedOutcomeLink({ ended: ended(), ...links('manager') })).toBeNull();
  });
});

describe('small helpers', () => {
  it('knows the record kind from its code', () => {
    expect(subjectTypeOfCode('JS-00001')).toBe('job_seeker');
    expect(subjectTypeOfCode('BZ-00001')).toBe('business');
    expect(subjectTypeOfCode('RF-00001')).toBe('referral');
    expect(subjectTypeOfCode('9876543210')).toBeNull();
    expect(subjectTypeOfCode(null)).toBeNull();
  });
  it('keeps only the last 4 digits of a masked number', () => {
    expect(last4Of('XXXXXX3210')).toBe('3210');
    expect(last4Of('••••1234')).toBe('1234');
    expect(last4Of('12')).toBeNull();
    expect(last4Of(null)).toBeNull();
  });
});

describe('the number as staff read it (26 Dec 2026)', () => {
  it.each(['9876543210', '+919876543210', '+91 98765 43210', '919876543210', '09876543210', '98765 43210'])('writes %j as 98765 43210', (raw) => {
    expect(shownNumberText(raw)).toBe('98765 43210');
  });
  it('keeps the digits of a number that is not an Indian mobile, and says nothing for no number', () => {
    expect(shownNumberText('011-2345 6789')).toBe('01123456789');
    expect(shownNumberText(null)).toBe('');
    expect(shownNumberText(undefined)).toBe('');
  });
});
