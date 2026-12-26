import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { BANNED_STATUS, hideBanned, isBanned, NOT_BANNED_SEEKER, ONLY_BANNED_SEEKER, OPTIONAL_SEEKER_NOT_BANNED, SEEKER_NOT_BANNED, withoutBanned } from './not-banned';

/**
 * Owner, 23 Dec 2026: banned people are hidden everywhere staff and agents work, through the ONE helper in `not-banned.ts`.
 * The second half of this file is the guard: a file that reads job seekers in bulk (findMany / findFirst / count / groupBy /
 * aggregate) must either use the helper or be on the reviewed list below. A NEW list that forgets the helper fails here.
 */
describe('not-banned helper', () => {
  it('says the same thing everywhere', () => {
    expect(BANNED_STATUS).toBe('banned');
    expect(NOT_BANNED_SEEKER).toEqual({ status: { not: 'banned' } });
    expect(ONLY_BANNED_SEEKER).toEqual({ status: 'banned' });
    expect(SEEKER_NOT_BANNED).toEqual({ jobSeeker: { is: { status: { not: 'banned' } } } });
    expect(OPTIONAL_SEEKER_NOT_BANNED).toEqual({ OR: [{ jobSeekerId: null }, { jobSeeker: { is: { status: { not: 'banned' } } } }] });
  });

  it('hideBanned ANDs the rule and never overwrites a status already asked for', () => {
    expect(hideBanned()).toEqual({ status: { not: 'banned' } });
    const mine = { status: 'active', city: 'Bengaluru' };
    expect(hideBanned(mine)).toEqual({ AND: [mine, { status: { not: 'banned' } }] });
  });

  it('isBanned / withoutBanned', () => {
    expect(isBanned({ status: 'banned' })).toBe(true);
    expect(isBanned({ status: 'active' })).toBe(false);
    expect(isBanned(null)).toBe(false);
    expect(withoutBanned([{ id: 1, status: 'active' }, { id: 2, status: 'banned' }, { id: 3, status: 'placed' }]).map((r) => r.id)).toEqual([1, 3]);
  });
});

const SRC = join(__dirname, '..', '..');
const IMPORT = /common\/banned\/|\.\/(not-banned|banned-callers|banned-ids|ban-info)['"]/;
// A file that reads job seekers in bulk.
const BULK = /\bjobSeeker\.(findMany|findFirst|count|groupBy|aggregate)\b/;

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name === 'node_modules' || name === 'generated') continue;
      sources(path, out);
    } else if (name.endsWith('.ts') && !name.endsWith('.spec.ts') && !name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

/**
 * Grandfathered on 23 Dec 2026: the files that read job seekers in bulk without the helper when this guard was added.
 * They are sign-in and permission checks, one-person lookups by id or phone, money and refund records (never hidden),
 * the customer app's own account, scorecards and counters, test-data clean-up, and readers that already filter on a positive
 * status (`status: 'active'`, `in: [...]`), which leaves a banned person out. Not every one was read line by line: the PR
 * report names the ones known to still count or show a banned person. A NEW file never goes here by default: use the helper,
 * or add it with a one-line reason in the PR.
 */
const REVIEWED_WITHOUT_HELPER = new Set<string>([
  // Only the ids of the store reviewers' own two records (storeReview), to close what they leave behind; nobody is listed.
  'modules/app-meeting/app-meeting.service.ts',
  'common/banned/banned-callers.ts',
  'common/banned/banned-ids.ts',
  'common/customer-auth/customer-phone-follow.ts',
  'common/last-contact/last-contact.ts',
  'common/otp/otp.service.ts',
  'common/rbac/manager-scope.ts',
  'common/rbac/rbac.guard.ts',
  'jobs/no-pickup-evaluation.job.ts',
  'modules/aadhaar-qr/other-id-approval.service.ts',
  'modules/bypass-charge/bypass-charge.service.ts',
  'modules/call-request/call-request.service.ts',
  'modules/call/call-access.guard.ts',
  'modules/callback-lead/callback-lead.service.ts',
  'modules/ceo-portal/ceo-admin.service.ts',
  'modules/ceo-portal/ceo-command-center.service.ts',
  'modules/ceo-portal/ceo-team.service.ts',
  'modules/ceo-portal/record-photos.service.ts',
  'modules/ceo-scoreboard/ceo-scoreboard.service.ts',
  'modules/conduct/conduct.service.ts',
  'modules/contact-outcome/contact-outcome-report.service.ts',
  'modules/contact-summary/contact-summary.service.ts',
  // App chats (21 Dec 2026): the console names the record of chats that already exist, one id per chat, as the WhatsApp inbox does.
  'modules/app-chat/app-chat-console.service.ts',
  // App chats retention: finds anonymised records by id to delete their chats; hiding banned people would keep their chats.
  'modules/app-chat/app-chat-retention.ts',
  'modules/customer-account/customer-linking.service.ts',
  // PIN sign-in (21 Dec 2026): one-person lookup by the account's own phone, to send a number our team registered to a call-back.
  'modules/customer-app/customer-registration.service.ts',
  'modules/customer-app/customer-home.service.ts',
  'modules/customer-app/customer-partner.service.ts',
  'modules/customer-app/customer-phone-change.service.ts',
  'modules/customer-notification/customer-notification-settings.service.ts',
  'modules/field-selling/field-selling-screens.service.ts',
  'modules/field-selling/field-selling.service.ts',
  'modules/follow-up/work-handover.service.ts',
  'modules/growth/days-to-first-interview.service.ts',
  'modules/growth/new-match-alert.service.ts',
  'modules/inbox-items/inbox-projector.service.ts',
  'modules/job-seeker/job-seeker-flow.service.ts',
  'modules/job-seeker/job-seeker.service.ts',
  'modules/message/missed-call-message.service.ts',
  'modules/pay-gates/pay-gate.service.ts',
  'modules/person-timeline/person-timeline.service.ts',
  'modules/profile-stuck/profile-stuck.service.ts',
  'modules/quality-feedback/my-quality.service.ts',
  'modules/referral/referral-lead.service.ts',
  'modules/refund-priority/refund-priority.service.ts',
  'modules/refund/refund.service.ts',
  'modules/registration-steps/registration-steps.policy.ts',
  'modules/requests/flag-escalation.service.ts',
  'modules/retention/retention.service.ts',
  'modules/screens-call-registration/screens-call-registration.service.ts',
  'modules/screens-manager/manager-people.service.ts',
  'modules/screens-manager/manager-plan.service.ts',
  'modules/screens-manager/record-section-scope.ts',
  'modules/screens-manager/record-sections.service.ts',
  'modules/screens-team-lead/ceo-quality-picks.service.ts',
  'modules/screens-team-lead/team-lead-quality.service.ts',
  'modules/screens-team-lead/team-lead-screens.service.ts',
  'modules/screens-team-lead/team-lead-today.service.ts',
  'modules/staff-day/staff-day.service.ts',
  'modules/target/call-agent-metrics.service.ts',
  'modules/target/call-scorecard-metrics.service.ts',
  'modules/target/money-at-risk.service.ts',
  'modules/target/work-credit.ts',
  'modules/telephony/missed-call-insight.ts',
  'modules/telephony/mock-telephony.provider.ts',
  'modules/telephony/real-telephony.provider.ts',
  'modules/trade/trade.service.ts',
  'modules/vacancy/matching.service.ts',
  'modules/vacancy/vacancy.service.ts',
  'modules/whatsapp-inbox/agent-waiting.ts',
  'modules/whatsapp-inbox/lead-assignment.ts',
  'modules/whatsapp-inbox/lead-call.service.ts',
  'modules/whatsapp-inbox/whatsapp-retention.ts',
  'scripts/clear-test-data.ts',
]);

describe('every file that lists job seekers hides banned people (guard)', () => {
  const files = sources(SRC).map((f) => ({ rel: relative(SRC, f).split('\\').join('/'), text: readFileSync(f, 'utf8') }));
  const bulk = files.filter((f) => BULK.test(f.text));

  it('finds the job seeker readers (the scan itself works)', () => {
    expect(bulk.length).toBeGreaterThan(50);
    expect(bulk.some((f) => f.rel === 'modules/ceo-portal/ceo-job-seekers.service.ts')).toBe(true);
  });

  it('a file that reads job seekers in bulk uses the helper or is on the reviewed list', () => {
    const forgotten = bulk.filter((f) => !IMPORT.test(f.text) && !REVIEWED_WITHOUT_HELPER.has(f.rel)).map((f) => f.rel);
    expect(forgotten).toEqual([]);
  });

  it('the reviewed list holds no file that now uses the helper or no longer reads job seekers (keep it honest)', () => {
    const byRel = new Map(files.map((f) => [f.rel, f.text]));
    const stale = [...REVIEWED_WITHOUT_HELPER].filter((rel) => {
      const text = byRel.get(rel);
      return text === undefined || !BULK.test(text) || (IMPORT.test(text) && !rel.startsWith('common/banned/'));
    });
    expect(stale).toEqual([]);
  });

  it('the lists the owner named all use the helper', () => {
    const mustUse = [
      'modules/ceo-portal/ceo-job-seekers.service.ts',
      'modules/screens-manager/manager-records.service.ts',
      'modules/matches/matches.service.ts',
      'modules/matches/matches-booking.service.ts',
      'modules/screens-call-agent/call-work.service.ts',
      'modules/screens-call-agent/search.service.ts',
      'modules/screens-field/field-redesign.service.ts',
      'modules/whatsapp-inbox/whatsapp-inbox.service.ts',
      'modules/telephony/telephony.service.ts',
      'modules/vacancy/interview.service.ts',
    ];
    const byRel = new Map(files.map((f) => [f.rel, f.text]));
    for (const rel of mustUse) expect({ rel, uses: IMPORT.test(byRel.get(rel) ?? '') }).toEqual({ rel, uses: true });
  });
});
