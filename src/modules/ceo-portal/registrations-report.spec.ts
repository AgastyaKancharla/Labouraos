import { buildRegistrationsReport, channelOf, istWeekKey, medianMinutes, RegistrationRow } from './registrations-report';

const at = (iso: string) => new Date(iso);
const row = (over: Partial<RegistrationRow>): RegistrationRow => ({
  createdAt: at('2026-12-21T05:00:00Z'),
  firstContactAt: at('2026-12-21T04:00:00Z'),
  firstContactKind: 'call',
  referred: false,
  registrarRole: 'call_agent',
  hasAppProfile: false,
  linkOpened: false,
  consentAt: null,
  paid99At: null,
  trade: 'Cook',
  area: 'Jayanagar',
  ...over,
});

describe('registrations report', () => {
  it('names the channel: referral, field agent, app, WhatsApp, call', () => {
    expect(channelOf(row({ referred: true }))).toBe('referral_partner');
    expect(channelOf(row({ registrarRole: 'field_agent' }))).toBe('field_agent');
    expect(channelOf(row({ registrarRole: null, hasAppProfile: true }))).toBe('app');
    expect(channelOf(row({ firstContactKind: 'whatsapp' }))).toBe('whatsapp');
    expect(channelOf(row({}))).toBe('call');
    expect(channelOf(row({ registrarRole: null, firstContactKind: 'registration' }))).toBe('other');
  });

  it('counts, medians, funnel and top lists; the week starts on Monday (IST)', () => {
    expect(istWeekKey(at('2026-12-27T20:00:00Z'))).toBe('2026-12-28'); // Sunday 20:00 UTC is Monday 01:30 IST
    expect(medianMinutes([10, 30, 20])).toBe(20);
    expect(medianMinutes([10, 20])).toBe(15);
    expect(medianMinutes([])).toBeNull();
    const report = buildRegistrationsReport(
      [
        row({ linkOpened: true, consentAt: at('2026-12-21T04:30:00Z'), paid99At: at('2026-12-21T05:00:00Z') }),
        row({ firstContactKind: 'whatsapp', consentAt: at('2026-12-21T05:30:00Z'), trade: 'Driver', area: 'BTM' }),
        row({ createdAt: at('2026-12-22T05:00:00Z'), registrarRole: 'field_agent' }),
      ],
      'day',
    );
    expect(report.totals).toEqual({ registered: 3, openedLink: 2, finishedConsent: 2, paid99: 1 });
    expect(report.medianMinutesToConsent).toBe(60); // 30 and 90 minutes
    expect(report.medianMinutesToPaid99).toBe(60);
    expect(report.periods.map((p) => [p.period, p.registered])).toEqual([['2026-12-21', 2], ['2026-12-22', 1]]);
    expect(report.byChannel.find((c) => c.channel === 'whatsapp')?.count).toBe(1);
    expect(report.topTrades[0]).toEqual({ name: 'Cook', count: 2 });
    expect(report.topTradeAreas[0]).toEqual({ trade: 'Cook', area: 'Jayanagar', count: 2 });
    expect(JSON.stringify(report)).not.toMatch(/paise|rupee/i);
  });
});
