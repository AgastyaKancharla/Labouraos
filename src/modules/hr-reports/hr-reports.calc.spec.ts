import {
  ReportPerson,
  absenteeism,
  dayBefore,
  documentsMissing,
  headcountByRole,
  headcountOn,
  istDay,
  istMonth,
  leaveByKind,
  monthLastDay,
  movementByRole,
  movementForMonth,
  onBooksOn,
  percent,
  shiftMonth,
  tenureBandKey,
  tenureBands,
  trailingMonths,
  validMonth,
  wholeMonthsBetween,
} from './hr-reports.calc';

const person = (role: string, startDay: string, leaves: ReportPerson['leaves'] = [], status = 'active'): ReportPerson => ({ role, status, startDay, leaves });

describe('HR report arithmetic: dates and months (IST)', () => {
  it('reads an instant as the IST day, so 19:00 UTC on 31 Dec is already 1 Jan', () => {
    expect(istDay(new Date('2026-12-31T18:29:59Z'))).toBe('2026-12-31');
    expect(istDay(new Date('2026-12-31T18:30:00Z'))).toBe('2027-01-01');
    expect(istMonth(new Date('2026-12-31T18:30:00Z'))).toBe('2027-01');
  });

  it('knows month ends, leap February and month shifts across a year', () => {
    expect(monthLastDay('2026-12')).toBe('2026-12-31');
    expect(monthLastDay('2028-02')).toBe('2028-02-29');
    expect(monthLastDay('2026-02')).toBe('2026-02-28');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(dayBefore('2026-03-01')).toBe('2026-02-28');
    expect(trailingMonths('2026-02', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });

  it('accepts only a real yyyy-mm', () => {
    expect(validMonth('2026-12')).toBe('2026-12');
    for (const bad of ['2026-13', '2026-00', '2026-1', '26-12', '2026-12-01', '', undefined, null, 'december']) expect(validMonth(bad as string)).toBeNull();
  });

  it('percent rounds to one decimal and refuses to divide by nothing', () => {
    expect(percent(1, 3)).toBe(33.3);
    expect(percent(2, 3)).toBe(66.7);
    expect(percent(0, 10)).toBe(0);
    expect(percent(5, 0)).toBeNull();
  });
});

describe('who is on the books', () => {
  it('counts from the start day, and not while away', () => {
    const p = person('call_agent', '2026-05-10', [{ leftDay: '2026-08-01', returnedDay: '2026-09-15' }]);
    expect(onBooksOn(p, '2026-05-09')).toBe(false);
    expect(onBooksOn(p, '2026-05-10')).toBe(true);
    expect(onBooksOn(p, '2026-07-31')).toBe(true);
    expect(onBooksOn(p, '2026-08-01')).toBe(false);
    expect(onBooksOn(p, '2026-09-14')).toBe(false);
    expect(onBooksOn(p, '2026-09-15')).toBe(true);
    expect(headcountOn([p, person('call_agent', '2026-06-01')], '2026-08-15')).toBe(1);
  });
});

describe('joiners, leavers and attrition (plan 1.11: leavers / average headcount x 100)', () => {
  const people = [
    person('call_agent', '2026-01-05'),
    person('call_agent', '2026-01-05', [{ leftDay: '2026-11-10', returnedDay: null }], 'deactivated'),
    person('field_agent', '2026-02-01'),
    person('field_agent', '2026-11-03'),
    person('team_lead', '2026-06-01', [{ leftDay: '2026-11-20', returnedDay: '2026-12-02' }]),
    person('call_agent', '2026-11-25', [{ leftDay: '2026-11-28', returnedDay: null }], 'deactivated'),
  ];

  it('works out November: 2 joiners, 3 leavers, average of the start and end headcount', () => {
    const m = movementForMonth(people, '2026-11');
    // On 31 Oct four people were on the books (the first, second, third and fifth); on 30 Nov three (the first, third and fourth).
    expect(m).toEqual({ month: '2026-11', joiners: 2, leavers: 3, headcountStart: 4, headcountEnd: 3, averageHeadcount: 3.5, attritionPercent: 85.7 });
  });

  it('does not count a return as a joiner, and counts the person who left again as a second leaver', () => {
    const d = movementForMonth(people, '2026-12');
    expect(d.joiners).toBe(0);
    expect(d.leavers).toBe(0);
    expect(d.headcountEnd).toBe(4);
    const twice = [person('call_agent', '2026-01-01', [{ leftDay: '2026-03-05', returnedDay: '2026-03-20' }, { leftDay: '2026-03-28', returnedDay: null }])];
    expect(movementForMonth(twice, '2026-03').leavers).toBe(2);
  });

  it('gives no percentage when nobody was on the books', () => {
    const empty = movementForMonth([], '2026-12');
    expect(empty).toMatchObject({ joiners: 0, leavers: 0, averageHeadcount: 0, attritionPercent: null });
  });

  it('splits one month by role', () => {
    expect(movementByRole(people, '2026-11')).toEqual([
      { role: 'call_agent', joiners: 1, leavers: 2 },
      { role: 'field_agent', joiners: 1, leavers: 0 },
      { role: 'team_lead', joiners: 0, leavers: 1 },
    ]);
  });

  it('counts the current headcount by role and status', () => {
    expect(headcountByRole([
      { role: 'call_agent', status: 'active' },
      { role: 'call_agent', status: 'pending_invite' },
      { role: 'call_agent', status: 'deactivated' },
      { role: 'hr', status: 'active' },
    ])).toEqual([
      { role: 'call_agent', active: 1, notSignedInYet: 1, deactivated: 1 },
      { role: 'hr', active: 1, notSignedInYet: 0, deactivated: 0 },
    ]);
  });
});

describe('absenteeism = absent days / working days (plan 1.11)', () => {
  it('counts full, half, absent and leave days as working days, leaves off days and open days out, and keeps leave out of absence', () => {
    const rows = [
      { role: 'call_agent', staffId: 'a', dayType: 'full', days: 15 },
      { role: 'call_agent', staffId: 'a', dayType: 'half', days: 2 },
      { role: 'call_agent', staffId: 'a', dayType: 'absent', days: 2 },
      { role: 'call_agent', staffId: 'a', dayType: 'leave', days: 1 },
      { role: 'call_agent', staffId: 'a', dayType: 'off', days: 5 },
      { role: 'call_agent', staffId: 'a', dayType: 'open', days: 1 },
      { role: 'call_agent', staffId: 'b', dayType: 'full', days: 18 },
      { role: 'call_agent', staffId: 'b', dayType: 'absent', days: 2 },
      { role: 'field_agent', staffId: 'c', dayType: 'full', days: 20 },
    ];
    const out = absenteeism(rows);
    expect(out.byRole).toEqual([
      { role: 'call_agent', people: 2, workingDays: 40, absentDays: 4, leaveDays: 1, absenteeismPercent: 10 },
      { role: 'field_agent', people: 1, workingDays: 20, absentDays: 0, leaveDays: 0, absenteeismPercent: 0 },
    ]);
    expect(out.total).toEqual({ role: 'all', people: 3, workingDays: 60, absentDays: 4, leaveDays: 1, absenteeismPercent: 6.7 });
  });

  it('has no percentage without working days', () => {
    expect(absenteeism([]).total.absenteeismPercent).toBeNull();
    expect(absenteeism([{ role: 'hr', staffId: 'x', dayType: 'off', days: 4 }]).byRole).toEqual([]);
  });
});

describe('leave taken by type', () => {
  it('adds requests, days, paid and unpaid days per kind', () => {
    expect(leaveByKind([
      { kind: 'casual', days: 2, paidDays: 2, unpaidDays: 0 },
      { kind: 'casual', days: 1.5, paidDays: 0.5, unpaidDays: 1 },
      { kind: 'emergency', days: 1, paidDays: 1, unpaidDays: 0 },
    ])).toEqual([
      { kind: 'casual', requests: 2, days: 3.5, paidDays: 2.5, unpaidDays: 1 },
      { kind: 'emergency', requests: 1, days: 1, paidDays: 1, unpaidDays: 0 },
    ]);
    expect(leaveByKind([])).toEqual([]);
  });
});

describe('tenure bands', () => {
  it('counts whole calendar months, not days', () => {
    expect(wholeMonthsBetween('2026-09-15', '2026-12-14')).toBe(2);
    expect(wholeMonthsBetween('2026-09-15', '2026-12-15')).toBe(3);
    expect(wholeMonthsBetween('2026-12-20', '2026-12-10')).toBe(0);
  });

  it('puts the edges in the right band', () => {
    const asOf = '2026-12-10';
    expect(tenureBandKey('2026-09-11', asOf)).toBe('under_3_months'); // 2 months 29 days
    expect(tenureBandKey('2026-09-10', asOf)).toBe('3_to_6_months');
    expect(tenureBandKey('2026-06-10', asOf)).toBe('6_to_12_months');
    expect(tenureBandKey('2025-12-10', asOf)).toBe('1_to_2_years');
    expect(tenureBandKey('2024-12-10', asOf)).toBe('2_years_or_more');
  });

  it('counts only people on the books that day, by band and role', () => {
    const rows = tenureBands([
      person('call_agent', '2026-12-01'),
      person('call_agent', '2026-05-01'),
      person('field_agent', '2026-05-01'),
      person('field_agent', '2026-01-01', [{ leftDay: '2026-10-01', returnedDay: null }], 'deactivated'),
      person('hr', '2027-01-01'),
    ], '2026-12-10');
    expect(rows.map((r) => [r.band, r.total])).toEqual([
      ['under_3_months', 1], ['3_to_6_months', 0], ['6_to_12_months', 2], ['1_to_2_years', 0], ['2_years_or_more', 0],
    ]);
    expect(rows[2].byRole).toEqual({ call_agent: 1, field_agent: 1 });
  });
});

describe('documents missing (the joining file, in counts)', () => {
  it('counts required items still missing by role and by item, never a person', () => {
    const complete = {
      role: 'finance',
      documents: [
        'passport_photo', 'pan_card', 'id_proof', 'address_proof', 'bank_proof', 'education_certificate', 'relieving_letter', 'experience_letter', 'reference_check',
        'pf_form_11', 'pf_form_2', 'offer_letter', 'appointment_letter', 'nda', 'code_of_conduct', 'data_privacy_notice', 'it_device_policy', 'posh_acknowledgement', 'leave_policy', 'money_handling', 'bgv_consent',
      ].map((kind) => ({ kind, status: 'verified' })),
      hasDateOfBirth: true,
      hasEmergencyContact: true,
    };
    const lacking = { role: 'finance', documents: [{ kind: 'pan_card', status: 'received' }, { kind: 'id_proof', status: 'rejected' }], hasDateOfBirth: false, hasEmergencyContact: true };
    const report = documentsMissing([complete, lacking, { role: 'ceo', documents: [], hasDateOfBirth: false, hasEmergencyContact: false }]);
    expect(report.people).toBe(2);
    expect(report.complete).toBe(1);
    expect(report.incomplete).toBe(1);
    expect(report.byRole).toHaveLength(1);
    expect(report.byRole[0]).toMatchObject({ role: 'finance', people: 2, complete: 1, incomplete: 1 });
    const items = Object.fromEntries(report.byItem.map((i) => [i.key, i.missing]));
    // The rejected ID counts as missing; the received PAN does not; date of birth comes from the profile.
    expect(items.id_proof).toBe(1);
    expect(items.date_of_birth).toBe(1);
    expect(items.pan_card).toBeUndefined();
    expect(items.emergency_contact).toBeUndefined();
    expect(report.missingItems).toBe(report.byItem.reduce((n, i) => n + i.missing, 0));
    expect(JSON.stringify(report)).not.toMatch(/"(staffId|name|code|id)":/);
  });

  it('treats "not needed" as done', () => {
    const p = { role: 'call_agent', documents: [{ kind: 'bgv_consent', status: 'not_needed' }], hasDateOfBirth: true, hasEmergencyContact: true };
    expect(documentsMissing([p]).byItem.find((i) => i.key === 'bgv_consent')).toBeUndefined();
  });
});
