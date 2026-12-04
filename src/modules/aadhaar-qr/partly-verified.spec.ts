import {
  classifyIdName,
  compareDateOfBirth,
  compareDetails,
  compareGender,
  comparePincode,
  JOB_SEEKER_PARTLY_VERIFIED,
  NameKind,
  nameTokens,
  PARTLY_VERIFIED_STATUS,
  sameSpelling,
  spellingKey,
  staffWording,
} from './partly-verified';

// Made-up names only (no real person's data).
describe('Aadhaar partly verified (design 4 Dec 2026)', () => {
  describe('classifyIdName: how the registered name differs from the Aadhaar name', () => {
    const cases: [string, string, NameKind][] = [
      // The 3 Dec rule passes: two words of 3+ letters in common.
      ['Ravi Kumar Rao', 'Ravi Kumar Rao', 'matched'],
      ['Rao Ravi Kumar', 'Ravi Kumar Rao', 'matched'],
      ['ravi  kumar', 'RAVI KUMAR', 'matched'],
      // Initials (registered or on the Aadhaar).
      ['R Rao', 'Ravi Kumar Rao', 'initials'],
      ['R. K. Rao', 'Ravi Kumar Rao', 'initials'],
      ['RK Rao', 'Ravi Kumar Rao', 'initials'],
      ['T S Krishnan', 'Thiru Subramanian Krishnan', 'initials'],
      ['Thiru Subramanian Krishnan', 'T S Krishnan', 'initials'],
      ['Krishnan T S', 'Thiru Subramanian Krishnan', 'initials'],
      ['Venkatesh B', 'Venkatesh Babu', 'initials'],
      ['S Lakshmi', 'Sundaram Lakshmi', 'initials'],
      ['K Meena', 'Kalyani Meena Devi', 'initials'],
      // Spelling (Indian variants).
      ['Sureesh Gowda', 'Suresh Gauda', 'spelling'],
      ['Arun Chaudhary', 'Arun Chowdary', 'spelling'],
      ['Chaudhary', 'Chowdary', 'spelling'],
      ['Mohammed Irfan', 'Mohammad Irfan', 'spelling'],
      ['Mohd Irfan', 'Mohammad Irphan', 'spelling'],
      ['Sreenivas', 'Srinivas', 'spelling'],
      ['Laxmi', 'Lakshmi', 'spelling'],
      ['Kaavya', 'Kavya', 'spelling'],
      // Words in another order, or missing (surname first, no father's name).
      ['Ravi', 'Ravi Kumar', 'order_or_missing_words'],
      ['Anita', 'Anita Devi Sharma', 'order_or_missing_words'],
      ['Li Wu', 'Wu Li', 'order_or_missing_words'],
      ['Sita Ram', 'Sita', 'order_or_missing_words'],
      ['Kumar', 'Suresh Kumar', 'order_or_missing_words'],
      // A different surname (married name).
      ['Priya Sharma', 'Priya Reddy', 'different_surname'],
      ['Priya Sharma', 'Priya Naveen Reddy', 'different_surname'],
      ['Divya Shetty', 'Divya Kamath', 'different_surname'],
      // Very different: nickname, another first name, nothing in common.
      ['Bablu Singh', 'Rajesh Kumar Singh', 'very_different'],
      ['Ramu Rao', 'Ravi Rao', 'very_different'],
      ['Anil Kumar', 'Meera Joseph', 'very_different'],
      ['Pinky', 'Sunita Verma', 'very_different'],
      ['Ram', 'Rao', 'very_different'],
      ['R K Rao', 'Ravi Rao', 'very_different'],
    ];
    it.each(cases)('%s / %s → %s', (registered, onId, kind) => {
      expect(classifyIdName(registered, onId)).toBe(kind);
    });

    it('an empty name on either side is very different, never a match', () => {
      expect(classifyIdName('', 'Ravi Rao')).toBe('very_different');
      expect(classifyIdName('Ravi Rao', '...')).toBe('very_different');
    });
  });

  describe('the pieces of the classifier', () => {
    it('reads initials from single letters, dots and short runs without vowels', () => {
      expect(nameTokens('R.K. Rao')).toEqual([{ text: 'r', initial: true }, { text: 'k', initial: true }, { text: 'rao', initial: false }]);
      expect(nameTokens('TS Om')).toEqual([{ text: 't', initial: true }, { text: 's', initial: true }, { text: 'om', initial: false }]);
      // A short form is a word, not initials.
      expect(nameTokens('Md Irfan')[0]).toEqual({ text: 'md', initial: false });
    });

    it('spelling key: the usual Indian variants compare equal', () => {
      expect(spellingKey('chaudhary')).toBe(spellingKey('chowdary'));
      expect(spellingKey('sreenivas')).toBe(spellingKey('srinivas'));
      expect(spellingKey('lakshmi')).toBe(spellingKey('laxmi'));
      expect(spellingKey('md')).toBe(spellingKey('mohammed'));
      expect(spellingKey('phani')).toBe(spellingKey('fani'));
    });

    it('two short different names are never "the same spelt differently"', () => {
      expect(sameSpelling('ram', 'rao')).toBe(false);
      expect(sameSpelling('anil', 'amil')).toBe(false);
      expect(sameSpelling('venkatesh', 'venkatesa')).toBe(true);
      expect(sameSpelling('krishnan', 'krishna')).toBe(true);
      expect(sameSpelling('suresh', 'ramesh')).toBe(false);
    });
  });

  describe('dates of birth', () => {
    it('same, or which part differs', () => {
      expect(compareDateOfBirth('1998-08-15', '1998-08-15')).toMatchObject({ result: 'same', parts: [] });
      expect(compareDateOfBirth(new Date(Date.UTC(1998, 7, 15)), '1998-08-15')).toMatchObject({ result: 'same' });
      expect(compareDateOfBirth('1998-08-15', '1998-08-16')).toMatchObject({ result: 'differs', parts: ['day'] });
      expect(compareDateOfBirth('1998-08-15', '1998-09-15')).toMatchObject({ result: 'differs', parts: ['month'] });
      expect(compareDateOfBirth('1998-08-15', '1999-08-15')).toMatchObject({ result: 'differs', parts: ['year'] });
      expect(compareDateOfBirth('1998-08-15', '1998-01-01')).toMatchObject({ result: 'differs', parts: ['day', 'month'], firstOfJanuary: true });
    });

    it('a year-only Aadhaar compares the year only; nothing typed is unknown', () => {
      expect(compareDateOfBirth('1998-08-15', '1998')).toMatchObject({ result: 'same', yearOnly: true });
      expect(compareDateOfBirth('1998-08-15', '1997')).toMatchObject({ result: 'differs', parts: ['year'], yearOnly: true });
      expect(compareDateOfBirth(null, '1998-08-15')).toMatchObject({ result: 'unknown' });
      expect(compareDateOfBirth('1998-08-15', null)).toMatchObject({ result: 'unknown' });
    });
  });

  it('gender: typed female / male / other against F / M / T', () => {
    expect(compareGender('female', 'F')).toBe('same');
    expect(compareGender('male', 'M')).toBe('same');
    expect(compareGender('other', 'T')).toBe('same');
    expect(compareGender('male', 'F')).toBe('differs');
    expect(compareGender(null, 'F')).toBe('unknown');
    expect(compareGender('female', null)).toBe('unknown');
  });

  it('pincode: same, near (same first 3 digits), differs', () => {
    expect(comparePincode('560041', '560041')).toBe('same');
    expect(comparePincode('560041', '560078')).toBe('near');
    expect(comparePincode('560041', '570001')).toBe('differs');
    expect(comparePincode(null, '560041')).toBe('unknown');
    expect(comparePincode('5600', '560041')).toBe('unknown');
  });

  describe('the side-by-side comparison and its one-line summary', () => {
    const base = {
      registered: { name: 'R Rao', dateOfBirth: '1998-08-15', gender: 'male', area: 'Jayanagar', pincode: '560041', phoneLast4: '0001' },
      aadhaar: { name: 'Ravi Kumar Rao', dateOfBirth: '1998-08-15', gender: 'M', area: 'Jayanagar', pincode: '560041', phoneLinked: 'linked' },
    };

    it('"3 of 4 details match · name looks like initials": class A, no call needed', () => {
      const c = compareDetails(base);
      expect(c.summary).toBe('3 of 4 details match · name looks like initials');
      expect(c).toMatchObject({ decisionClass: 'A', needsCall: false, dateOfBirthChanges: false, name: { kind: 'initials', hint: 'Initials used instead of full name' } });
      expect(c.mobile).toEqual({ last4: '0001', linkedToAadhaar: 'linked' });
    });

    it('a different date of birth is class C (call first) and the Aadhaar date replaces it', () => {
      const c = compareDetails({ ...base, aadhaar: { ...base.aadhaar, dateOfBirth: '1998-01-01', pincode: '560078' } });
      expect(c.summary).toBe('1 of 4 details match · name looks like initials · date of birth differs');
      expect(c).toMatchObject({ decisionClass: 'C', needsCall: true, dateOfBirthChanges: true, area: { result: 'near' } });
    });

    it('a very different name or another surname is class B (call first)', () => {
      expect(compareDetails({ ...base, registered: { ...base.registered, name: 'Bablu Rao' } })).toMatchObject({ decisionClass: 'B', needsCall: true });
      expect(compareDetails({ ...base, registered: { ...base.registered, name: 'Ravi Shetty' } })).toMatchObject({ decisionClass: 'B', name: { kind: 'different_surname' } });
    });

    it('unknown details are left out of the count; a missing typed date is filled from a full Aadhaar date', () => {
      const c = compareDetails({ ...base, registered: { ...base.registered, dateOfBirth: null, gender: null, pincode: null } });
      expect(c.summary).toBe('0 of 1 details match · name looks like initials');
      expect(c).toMatchObject({ decisionClass: 'A', dateOfBirthChanges: true });
      // A year-only Aadhaar never replaces a typed date.
      expect(compareDetails({ ...base, aadhaar: { ...base.aadhaar, dateOfBirth: '1998' } }).dateOfBirthChanges).toBe(false);
    });
  });

  it('staff wording names both names and says what to tell him; the job seeker wording never names the Aadhaar', () => {
    const w = staffWording('Kavya R', 'Kavya Ramesh');
    expect(w.status).toBe(PARTLY_VERIFIED_STATUS);
    expect(w.status).toBe('Aadhaar partly verified · waiting for Team Lead');
    expect(w.reason).toContain('the name on it, Kavya Ramesh, is different from the name registered, Kavya R.');
    expect(w.hint).toBe('Initials used instead of full name');
    expect(w.tellHim).toMatch(/^Your Aadhaar is fine\./);
    expect(JOB_SEEKER_PARTLY_VERIFIED).not.toContain('Ramesh');
    expect(JOB_SEEKER_PARTLY_VERIFIED).toMatch(/Your 30 days start then\.$/);
  });
});
