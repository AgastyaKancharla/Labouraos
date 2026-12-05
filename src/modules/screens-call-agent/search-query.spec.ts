import { parseSearchQuery } from './search.service';

describe('reading the search bar', () => {
  it('reads IDs with or without the zero padding, in any case', () => {
    expect(parseSearchQuery('JS-00198')).toEqual({ kind: 'id', idType: 'job_seeker', code: 'JS-00198' });
    expect(parseSearchQuery('bz-207')).toEqual({ kind: 'id', idType: 'business', code: 'BZ-00207' });
    expect(parseSearchQuery('RF 19')).toEqual({ kind: 'id', idType: 'referral', code: 'RF-00019' });
    expect(parseSearchQuery('VC-')).toEqual({ kind: 'id', idType: 'vacancy', code: 'VC-' });
    expect(parseSearchQuery('PL-00012')).toEqual({ kind: 'id', idType: 'placement', code: 'PL-00012' });
  });

  it('reads a test record\'s code with its T (Manager browser test B13, 5 Dec)', () => {
    expect(parseSearchQuery('JS-T0004')).toEqual({ kind: 'id', idType: 'job_seeker', code: 'JS-T0004' });
    expect(parseSearchQuery('js-t1')).toEqual({ kind: 'id', idType: 'job_seeker', code: 'JS-T0001' });
    expect(parseSearchQuery('BZ T0012')).toEqual({ kind: 'id', idType: 'business', code: 'BZ-T0012' });
    // A name that starts like a prefix stays a name.
    expect(parseSearchQuery('Rf Tarun')).toEqual({ kind: 'name', name: 'Rf Tarun' });
  });

  it('reads a mobile number, full or the last 4 digits', () => {
    expect(parseSearchQuery('4412')).toEqual({ kind: 'phone', digits: '4412' });
    expect(parseSearchQuery('98765 43210')).toEqual({ kind: 'phone', digits: '9876543210', full: true });
    expect(parseSearchQuery('+91 98765 43210')).toEqual({ kind: 'phone', digits: '9876543210', full: true });
    expect(parseSearchQuery('123')).toBeNull();
  });

  // Security AC-2: a 5-to-9-digit suffix search let a caller rebuild a full
  // number one digit at a time from the result counts.
  it.each(['54321', '654321', '7654321', '87654321', '987654321', '12345678901', '0000000000'])(
    'never reads %j as a phone search',
    (typed) => {
      expect(parseSearchQuery(typed)).toBeNull();
    },
  );

  it.each(['9876543210', '+919876543210', '+91 98765 43210', '919876543210', '09876543210', '98765-43210'])(
    'reads the mobile typed as %j as the 10 digits of the saved +919876543210',
    (typed) => {
      expect(parseSearchQuery(typed)).toEqual({ kind: 'phone', digits: '9876543210', full: true });
    },
  );

  it('reads anything else as a name, from 2 letters', () => {
    expect(parseSearchQuery('  Ramesh   Gowda ')).toEqual({ kind: 'name', name: 'Ramesh Gowda' });
    expect(parseSearchQuery('R')).toBeNull();
    expect(parseSearchQuery('')).toBeNull();
  });
});
