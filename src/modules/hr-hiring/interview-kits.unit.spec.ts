import { KITS, KIT_ROUND_NUMBERS, kitByKey, kitFor, kitRound, roundPercent } from './interview-kits';

describe('interview kits (11 Dec 2026)', () => {
  const kits = Object.values(KITS);

  it('has a kit for field agents and one for each call track, and none for a call agent without a track', () => {
    expect(kitFor('field_agent', null)?.key).toBe('field_agent');
    expect(kitFor('call_agent', 'job_seeker')?.key).toBe('call_agent_supply');
    expect(kitFor('call_agent', 'business')?.key).toBe('call_agent_matchmaker');
    expect(kitFor('call_agent', null)).toBeNull();
    expect(kitFor('call_agent', 'other')).toBeNull();
    expect(kitFor('team_lead', 'job_seeker')).toBeNull();
    expect(kitByKey('nope')).toBeNull();
    expect(kitByKey('toString')).toBeNull();
  });

  it('every kit has rounds 1 to 4 once each, with 3 to 6 questions in each', () => {
    for (const kit of kits) {
      expect(kit.rounds.map((r) => r.roundNo)).toEqual([...KIT_ROUND_NUMBERS]);
      for (const round of kit.rounds) {
        expect(round.questions.length).toBeGreaterThanOrEqual(3);
        expect(round.questions.length).toBeLessThanOrEqual(6);
        expect(kitRound(kit, round.roundNo)).toBe(round);
      }
    }
  });

  it('question keys are unique across all kits and every question has a good and a poor description', () => {
    const keys = kits.flatMap((k) => k.rounds.flatMap((r) => r.questions.map((qn) => qn.key)));
    expect(new Set(keys).size).toBe(keys.length);
    for (const qn of kits.flatMap((k) => k.rounds.flatMap((r) => r.questions))) {
      expect(qn.good.length).toBeGreaterThan(5);
      expect(qn.poor.length).toBeGreaterThan(5);
    }
  });

  it('holds no digits (prices and numbers live in settings) in the question texts', () => {
    for (const qn of kits.flatMap((k) => k.rounds.flatMap((r) => r.questions))) {
      expect(qn.text).not.toMatch(/\d/);
    }
  });

  it('hardcodes no shift hours or working days (they are company settings and change)', () => {
    const all = kits.flatMap((k) => k.rounds.flatMap((r) => r.questions.flatMap((qn) => [qn.text, qn.good, qn.poor])));
    for (const t of all) {
      expect(t).not.toMatch(/\bhalf past\b|\bo'clock\b|\b(one|two|three|four|five|six|seven) days\b|\bdays a week\b|\b\d/i);
    }
    expect(KITS.call_agent_supply.rounds[0].questions[2].text).toContain('current shift hours and working days');
  });

  it('uses the round keys and kinds of the plan', () => {
    const supply = KITS.call_agent_supply;
    expect(supply.rounds.map((r) => r.kind)).toEqual(['screen', 'voice', 'mock_call', 'manager']);
    expect(supply.rounds[0].questions.map((qn) => qn.key)).toEqual(['cs1_clarity', 'cs1_languages', 'cs1_shift_fit', 'cs1_motivation', 'cs1_reliability']);
    expect(supply.rounds[2].questions.map((qn) => qn.key)).toEqual(['cs3_opening', 'cs3_explain_fee_guarantee', 'cs3_consent', 'cs3_objection', 'cs3_no_false_promise']);
    expect(KITS.call_agent_matchmaker.rounds[2].questions.map((qn) => qn.key)).toEqual(['cb3_discovery', 'cb3_explain_first_hire_and_fee', 'cb3_guarantee_replacements', 'cb3_match_pitch', 'cb3_no_bypass_clause']);
    expect(KITS.field_agent.rounds.map((r) => r.kind)).toEqual(['screen', 'field_roleplay', 'field_roleplay', 'manager']);
    expect(KITS.field_agent.rounds[3].questions.map((qn) => qn.key)).toEqual(['fa4_honesty', 'fa4_learning', 'fa4_overall']);
  });

  it('works out a round percentage from the best possible total', () => {
    const round = KITS.field_agent.rounds[3];
    expect(roundPercent(round, { fa4_honesty: 5, fa4_learning: 5, fa4_overall: 5 })).toBe(100);
    expect(roundPercent(round, { fa4_honesty: 1, fa4_learning: 1, fa4_overall: 1 })).toBe(20);
    expect(roundPercent(round, { fa4_honesty: 4, fa4_learning: 3, fa4_overall: 5 })).toBe(80);
  });
});
