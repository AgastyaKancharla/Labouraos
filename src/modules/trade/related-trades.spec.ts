import { TRADE_CATALOGUE } from './trade-catalogue';
import { makeTradeResolver, relatedRule, relatedSources, relatedTargets, tradeTier, TYPED_NAMES } from './related-trades';

const names = TRADE_CATALOGUE.map((t) => t.name);
const resolver = makeTradeResolver([
  ...TRADE_CATALOGUE.map((t) => ({ name: t.name, alsoCalled: t.alsoCalled, category: t.category })),
  // Trades people typed: active, no category, no other names.
  ...['Security', 'Account', 'Washerman', 'Saloan', 'Nurshing home helper', 'Tattoo artist'].map((name) => ({ name, alsoCalled: [], category: null })),
]);

/** One name per trade, and related work (owner, 22 Dec 2026: "nanny or patient care taker … think in this way for all trades"). */
describe('related trades', () => {
  it('another name for the same work is that trade, in any spelling', () => {
    const same: Array<[string, string]> = [['Security', 'Security guard'], [' account ', 'Accountant'], ['WASHERMAN', 'Laundry / ironing'], ['Saloan', 'Hair stylist / barber'], ['Nurshing home helper', 'Ward boy / aaya (GDA)'],
      ['Sefty Officer', 'Safety officer'], ['IT Field', 'Software engineer'], ['Tecnical Support Engineer', 'IT support engineer'], ['HR', 'HR executive'], ['WARDEN', 'Hostel warden']];
    for (const [typed, listed] of same) expect([typed, resolver.resolve(typed)]).toEqual([typed, listed]);
    expect(resolver.namesFor('Security guard')).toEqual(expect.arrayContaining(['security', 'security guard']));
    // Nothing on the list means it: it stays as typed.
    expect(resolver.resolve('Tattoo artist')).toBe('Tattoo artist');
    for (const name of names) expect(resolver.resolve(name)).toBe(name);
  });

  it('every related trade is a trade on the list, so no rule is dead', () => {
    const listed = new Set(names.map((n) => n.toLowerCase()));
    const used = names.flatMap((n) => [...relatedSources(n), ...relatedTargets(n)]);
    expect(used.length).toBeGreaterThan(60);
    expect(used.filter((n) => !listed.has(n) && !TYPED_NAMES.has(n))).toEqual([]);
    // Written with the exact catalogue name: both directions agree.
    for (const to of names) for (const from of relatedSources(to)) expect(relatedRule(from, to)).not.toBeNull();
  });

  it('nanny and patient care are linked with a question; one-way links stay one way; links never chain', () => {
    expect(relatedRule('Caretaker / nanny', 'Patient care attendant')?.ask).toBe('Do you have experience caring for patients or elders?');
    expect(relatedRule('Patient care attendant', 'Caretaker / nanny')?.ask).toBe('Do you have experience looking after children or elders?');
    expect(relatedRule('Cook', 'Head chef')).not.toBeNull();
    expect(relatedRule('Head chef', 'Cook')).toBeNull();
    // House maid → nanny and housekeeping, but never → ward boy through them.
    expect(relatedRule('House maid', 'Ward boy / aaya (GDA)')).toBeNull();
  });

  it('30 Dec 2026: every driver comes up for a Driver job, also one saved under a typed name', () => {
    const typed = ['DRIVING', 'OFFICE CAR DRIVER', 'Driver, Restaurant Kitchen Supervisor'];
    const live = makeTradeResolver([...TRADE_CATALOGUE, ...typed.map((name) => ({ name, alsoCalled: [], category: null }))]);
    for (const trade of typed) expect(tradeTier([{ trade }], 'Driver', live)).toEqual({ tier: 'same' });
    expect(tradeTier([{ trade: 'Heavy vehicle driver' }], 'Driver', live)).toMatchObject({ tier: 'related', ask: 'Will you drive a car?' });
  });

  it('30 Dec 2026: other typed names come up too: plain ones as the same work, vague ones with a question', () => {
    const typed = ['Picking Packing', 'Graphics Design', 'Office Work', 'Work From Home', 'Helper For Electrical Work'];
    const live = makeTradeResolver([...TRADE_CATALOGUE, ...typed.map((name) => ({ name, alsoCalled: [], category: null }))]);
    expect(tradeTier([{ trade: 'Picking Packing' }], 'Warehouse packer', live)).toEqual({ tier: 'same' });
    expect(tradeTier([{ trade: 'Graphics Design' }], 'Graphic designer', live)).toEqual({ tier: 'same' });
    expect(tradeTier([{ trade: 'Office Work' }], 'Telecaller', live)).toMatchObject({ tier: 'related', needsExperience: false });
    expect(tradeTier([{ trade: 'Work From Home' }], 'Telecaller', live)).toMatchObject({ tier: 'related', ask: expect.stringContaining('every day') });
    expect(tradeTier([{ trade: 'Electrician' }], 'helper for electrical work', live)).toMatchObject({ tier: 'related' });
    expect(tradeTier([{ trade: 'Office Work' }], 'Driver', live)).toBeNull();
  });

  it('says same, related (and whether experience is missing) or nothing', () => {
    expect(tradeTier([{ trade: 'Security' }], 'Security guard', resolver)).toEqual({ tier: 'same' });
    expect(tradeTier([{ trade: 'Cook', yearsExperience: 2 }], 'Head chef', resolver)).toMatchObject({ tier: 'related', needsExperience: true });
    expect(tradeTier([{ trade: 'Cook', yearsExperience: 6 }], 'Head chef', resolver)).toMatchObject({ tier: 'related', needsExperience: false });
    expect(tradeTier([{ trade: 'Plumber' }], 'Head chef', resolver)).toBeNull();
  });
});
