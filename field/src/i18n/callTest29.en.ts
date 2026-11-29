/**
 * Test-mode call buttons (29 Nov, browser test): on the test server no real
 * call is placed, so nothing ever reports "answered". These buttons tell the
 * server what the phone system would report (POST /calls/:id/test-mode).
 * Shown only when GET /calls/:id says testMode — never on the live system.
 */
export const callTest29En = {
  'calltest.title': 'Test mode: no real call is made',
  'calltest.body': 'Pretend what the phone system would report.',
  'calltest.answered': 'Pretend they answered',
  'calltest.noAnswer': 'Pretend they didn’t answer',
  'calltest.ended': 'Pretend the call ended',
};
