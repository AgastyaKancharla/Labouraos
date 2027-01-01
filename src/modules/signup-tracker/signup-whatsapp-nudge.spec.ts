import { JOURNEY_FOLLOW_UP_MS, JOURNEY_IDLE_MINUTES_DEFAULT, journeyIdleMinutes, journeyIdleMs } from '../message/journey-idle';
import { renderTemplate } from '../message/whatsapp-templates';
import { SIGNUP_SETTING_DEFAULTS, signupSettingsFrom } from './signup-settings';
import { SignupReminder } from './signup-reminder.port';
import { SignupWhatsAppNudgeService, chooseNudge } from './signup-whatsapp-nudge.service';

/**
 * Owner, 10 Dec 2026 (21:23, 21:26): never a message while the person is still moving through the steps;
 * after 7 minutes of nothing (no step, not in the app, not on the link page), ONE WhatsApp that says what
 * is done and lists the steps left, once per stage. The consent and the selfie are one step.
 */
describe('registration reminders on WhatsApp (owner, 10 Dec 2026)', () => {
  describe('how long they must have stopped', () => {
    it('is 7 minutes unless WHATSAPP_REMINDER_IDLE_MINUTES says otherwise (5 to 240)', () => {
      expect(JOURNEY_IDLE_MINUTES_DEFAULT).toBe(7);
      expect(journeyIdleMinutes({})).toBe(7);
      expect(journeyIdleMs({})).toBe(7 * 60 * 1000);
      expect(journeyIdleMinutes({ WHATSAPP_REMINDER_IDLE_MINUTES: '20' })).toBe(20);
      for (const bad of ['0', '4', '241', '12.5', 'soon', '']) {
        expect(journeyIdleMinutes({ WHATSAPP_REMINDER_IDLE_MINUTES: bad })).toBe(7);
      }
      // The later follow-up (registration_stopped, payment_stuck) is 4 hours.
      expect(JOURNEY_FOLLOW_UP_MS).toBe(4 * 60 * 60 * 1000);
    });

    it('an app sign-up gets its first reminder 7 minutes after it stops (was 30), whatever the old policy column says', () => {
      expect(SIGNUP_SETTING_DEFAULTS.signupFirstReminderMinutes).toBe(7);
      const s = signupSettingsFrom({ shiftStart: '09:30', shiftEnd: '18:30', weeklyOffDays: [0], signupFirstReminderMinutes: 30 } as never);
      expect(s.firstReminderMinutes).toBe(7);
    });
  });

  describe('the steps-left texts', () => {
    it('job seeker: what is done and exactly the steps left, consent and selfie as one step', () => {
      const details = renderTemplate('js_steps_left_details', { firstName: 'Ravi', code: 'JS-00016', amount: '₹499.00', link: 'https://l/x' });
      expect(details).toContain('your basic details are saved on Laboura (JS-00016)');
      expect(details).toContain('3 more steps to start getting job offers: 1. Give your consent and take a selfie 2. Pay ₹499.00 3. Check your ID');
      const pay = renderTemplate('js_steps_left_pay', { firstName: 'Ravi', code: 'JS-00016', amount: '₹499.00', days: '30', link: 'https://l/x' });
      expect(pay).toContain('your consent is done');
      expect(pay).toContain('2 steps left to start getting job offers: 1. Pay ₹499.00 2. Check your ID');
      expect(pay).toContain('No job offer in 30 days? You get a full refund.');
    });

    it('business and referral partner: the steps the app shows', () => {
      expect(renderTemplate('biz_steps_left_agreement', { firstName: 'Suresh', businessName: 'Sri Sai Mess', code: 'BZ-00015', amount: '₹499.00', link: 'L' }))
        .toContain('1. Sign the agreement in the Laboura app 2. Pay ₹499.00 for your first hire 3. We check your business');
      expect(renderTemplate('biz_steps_left_pay', { firstName: 'Suresh', businessName: 'Sri Sai Mess', code: 'BZ-00015', amount: '₹499.00' }))
        .toContain('1. Pay ₹499.00 for your first hire in the Laboura app 2. We check your business');
      expect(renderTemplate('rp_steps_left_terms', { firstName: 'Ravi', referralCode: 'RF-00007', link: 'L' })).toContain('4 steps left');
      expect(renderTemplate('rp_steps_left_selfie', { firstName: 'Ravi', referralCode: 'RF-00007', link: 'L' })).toContain('3 steps left');
      expect(renderTemplate('rp_steps_left_id', { firstName: 'Ravi', referralCode: 'RF-00007', link: 'L' })).toContain('2 steps left');
      expect(renderTemplate('rp_steps_left_upi', { firstName: 'Ravi', referralCode: 'RF-00007', amount: '₹150.00', link: 'L' })).toContain('Only 1 step left: add your UPI ID');
    });
  });

  describe('which WhatsApp goes with an app sign-up reminder', () => {
    it('job seeker: nothing at the first reminder (the job seeker flow sends the steps-left message); the 4-hour follow-up only', () => {
      expect(chooseNudge('job_seeker', 'B', ['consent', 'selfie', 'terms', 'payment', 'id_check'], 1)).toBeNull();
      expect(chooseNudge('job_seeker', 'C', ['selfie', 'terms', 'payment', 'id_check'], 1)).toBeNull();
      expect(chooseNudge('job_seeker', 'D', ['terms', 'payment', 'id_check'], 1)).toBeNull();
      expect(chooseNudge('job_seeker', 'B', ['consent', 'selfie'], 2)).toEqual({ template: 'registration_stopped', step: 'consent' });
      expect(chooseNudge('job_seeker', 'C', ['selfie', 'payment'], 2)).toEqual({ template: 'registration_stopped', step: 'selfie' });
      expect(chooseNudge('job_seeker', 'D', ['terms', 'payment', 'id_check'], 2)).toEqual({ template: 'payment_stuck', step: 'payment' });
      expect(chooseNudge('job_seeker', 'E', ['id_check'], 1)).toBeNull();
      expect(chooseNudge('job_seeker', 'E', ['id_check'], 2)).toBeNull();
    });

    it('business: agreement not signed → steps left with a fresh agreement link; signed → the ₹499 first hire left; never at the second slot', () => {
      expect(chooseNudge('business', 'B', ['agreement', 'approval'], 1)).toEqual({ template: 'biz_steps_left_agreement', step: 'agreement' });
      expect(chooseNudge('business', 'C', ['approval'], 1)).toEqual({ template: 'biz_steps_left_pay', step: 'first_hire_payment' });
      expect(chooseNudge('business', 'E', ['approval'], 1)).toEqual({ template: 'biz_steps_left_pay', step: 'first_hire_payment' });
      expect(chooseNudge('business', 'B', ['agreement', 'approval'], 2)).toBeNull();
      // A household waiting for its visit: nothing for them to do.
      expect(chooseNudge('business', 'D', ['visit_done', 'approval'], 1)).toBeNull();
    });

    it('referral partner: the message for the first step left, as the app shows the steps; nothing once the UPI is added', () => {
      expect(chooseNudge('referral', 'B', ['terms', 'selfie', 'id_check', 'upi'], 1)).toEqual({ template: 'rp_steps_left_terms', step: 'terms' });
      expect(chooseNudge('referral', 'C', ['selfie', 'id_check', 'upi'], 1)).toEqual({ template: 'rp_steps_left_selfie', step: 'selfie' });
      expect(chooseNudge('referral', 'C', ['id_check', 'upi'], 1)).toEqual({ template: 'rp_steps_left_id', step: 'id_check' });
      expect(chooseNudge('referral', 'D', ['upi'], 1)).toEqual({ template: 'rp_steps_left_upi', step: 'upi' });
      expect(chooseNudge('referral', 'E', ['upi'], 1)).toBeNull();
      expect(chooseNudge('referral', 'B', ['terms'], 2)).toBeNull();
    });

    it('nothing before a record exists, and nothing with the monthly re-engagement', () => {
      expect(chooseNudge('job_seeker', 'A', ['profile'], 2)).toBeNull();
      expect(chooseNudge('business', 'B', ['agreement'], 'reengage')).toBeNull();
      expect(chooseNudge('referral', 'B', [], 1)).toBeNull();
    });
  });

  describe('SignupWhatsAppNudgeService', () => {
    const savedUrl = process.env.PUBLIC_APP_URL;
    beforeAll(() => {
      process.env.PUBLIC_APP_URL = 'https://app.example.test';
    });
    afterAll(() => {
      if (savedUrl === undefined) delete process.env.PUBLIC_APP_URL;
      else process.env.PUBLIC_APP_URL = savedUrl;
    });
    const reminder = (over: Partial<SignupReminder> = {}): SignupReminder => ({
      accountId: 'acc-1',
      profileId: 'prof-1',
      trackerId: 'trk-1',
      profileKind: 'job_seeker',
      stage: 'B',
      reminder: 2,
      missing: ['consent', 'selfie', 'terms', 'payment', 'id_check'],
      dedupeKey: 'k',
      ...over,
    });

    function setup(opts: { tracker?: Record<string, unknown> | null; earlier?: boolean; blocked?: boolean; stopped?: boolean; sendStatus?: string; business?: Record<string, unknown> } = {}) {
      const tracker = opts.tracker === undefined ? { subjectType: 'job_seeker', subjectId: 'js-1', contactConsent: true, outcome: 'open' } : opts.tracker;
      const prisma = {
        signupTracker: { findUnique: jest.fn().mockResolvedValue(tracker) },
        messageLog: { findFirst: jest.fn().mockResolvedValue(opts.earlier ? { id: 'm-1' } : null) },
        jobSeeker: { findUnique: jest.fn().mockResolvedValue({ name: 'Ravi Kumar', paymentReceivedAt: null, anonymisedAt: null }) },
        business: {
          findUnique: jest.fn().mockResolvedValue({
            name: 'Sri Sai Mess', code: 'BZ-00015', ownerName: 'Suresh Rao', anonymisedAt: null, firstHireRequired: true, firstHirePaidAt: null, firstHireFeePaise: 49900,
            ...opts.business,
          }),
        },
        referral: { findUnique: jest.fn().mockResolvedValue({ name: 'Ravi Kumar', code: 'RF-00007', anonymisedAt: null }) },
      };
      const messaging = {
        automaticStopped: jest.fn().mockResolvedValue(Boolean(opts.stopped)),
        messagingBlocked: jest.fn().mockResolvedValue(Boolean(opts.blocked)),
        sendPreferWhatsApp: jest.fn().mockResolvedValue({ status: opts.sendStatus ?? 'sent' }),
      };
      const consentLinks = {
        createLink: jest.fn().mockResolvedValue({ token: 'tok-js' }),
        createAgreementLink: jest.fn().mockResolvedValue({ token: 'tok-bz' }),
        createReferralTermsLink: jest.fn().mockResolvedValue({ token: 'tok-rf' }),
      };
      const pricing = { current: jest.fn().mockResolvedValue({ firstHireFeePaise: 49900, referralPayoutPaise: 15000 }) };
      const service = new SignupWhatsAppNudgeService(prisma as never, messaging as never, consentLinks as never, pricing as never);
      return { service, prisma, messaging, consentLinks };
    }

    it('the 4-hour follow-up: "registration not finished" with a fresh link that leaves the app link working, keyed by the step', async () => {
      const { service, messaging, consentLinks } = setup();
      await expect(service.nudge(reminder())).resolves.toBe('sent');
      expect(consentLinks.createLink).toHaveBeenCalledWith('js-1', { sms: false, revokeOthers: false, issuedTo: 'whatsapp_nudge' });
      expect(messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({
        template: 'registration_stopped',
        subjectType: 'job_seeker',
        subjectId: 'js-1',
        relatedType: 'registration_step',
        relatedId: 'consent',
        contactAttempt: false,
        variables: expect.objectContaining({ firstName: 'Ravi', step: 'consent' }),
      }));
    });

    it('only once per person and message (also when the registration link sweep sent it)', async () => {
      const { service, messaging } = setup({ earlier: true });
      await expect(service.nudge(reminder())).resolves.toBe('skipped');
      expect(messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
    });

    it('nothing without the contact-me tick, before a record exists, after the sign-up closed, or to a blocked number', async () => {
      for (const tracker of [
        { subjectType: 'job_seeker', subjectId: 'js-1', contactConsent: false, outcome: 'open' },
        { subjectType: null, subjectId: null, contactConsent: true, outcome: 'open' },
        { subjectType: 'job_seeker', subjectId: 'js-1', contactConsent: true, outcome: 'self' },
        null,
      ]) {
        const { service, messaging } = setup({ tracker });
        await expect(service.nudge(reminder())).resolves.toBe('skipped');
        expect(messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
      }
      const blocked = setup({ blocked: true });
      await expect(blocked.service.nudge(reminder())).resolves.toBe('skipped');
      expect(blocked.messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
      // Automatic messages off: no message, and no link made for it either.
      const stopped = setup({ stopped: true });
      await expect(stopped.service.nudge(reminder())).resolves.toBe('skipped');
      expect(stopped.consentLinks.createLink).not.toHaveBeenCalled();
    });

    it('business, agreement not signed: steps left with a fresh agreement link and the ₹499', async () => {
      const biz = setup({ tracker: { subjectType: 'business', subjectId: 'bz-1', contactConsent: true, outcome: 'open' } });
      await expect(biz.service.nudge(reminder({ profileKind: 'business', stage: 'B', reminder: 1, missing: ['agreement', 'approval'] }))).resolves.toBe('sent');
      expect(biz.consentLinks.createAgreementLink).toHaveBeenCalledWith('bz-1', null, undefined, { sms: false, issuedTo: 'whatsapp_nudge' });
      expect(biz.messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({
        template: 'biz_steps_left_agreement',
        relatedId: 'agreement',
        variables: { firstName: 'Suresh', businessName: 'Sri Sai Mess', code: 'BZ-00015', amount: '₹499', link: 'https://app.example.test/p/agreement/tok-bz' },
      }));
    });

    it('business, signed: "pay ₹499 for your first hire in the app" only while it is asked and unpaid', async () => {
      const tracker = { subjectType: 'business', subjectId: 'bz-1', contactConsent: true, outcome: 'open' };
      const due = setup({ tracker });
      await expect(due.service.nudge(reminder({ profileKind: 'business', stage: 'C', reminder: 1, missing: ['approval'] }))).resolves.toBe('sent');
      expect(due.messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({ template: 'biz_steps_left_pay', relatedId: 'first_hire_payment' }));
      // Owner, 20 Dec 2026: the "15% at selection" plan asks nothing now, so no "pay ₹499" nudge.
      for (const business of [{ firstHirePaidAt: new Date() }, { firstHireRequired: false }, { firstHirePlan: 'full_at_selection' }]) {
        const none = setup({ tracker, business });
        await expect(none.service.nudge(reminder({ profileKind: 'business', stage: 'C', reminder: 1, missing: ['approval'] }))).resolves.toBe('skipped');
        expect(none.messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
      }
    });

    it('referral partner: the steps-left message for his first open step, with the link that resumes every step', async () => {
      const rf = setup({ tracker: { subjectType: 'referral', subjectId: 'rf-1', contactConsent: true, outcome: 'open' } });
      await expect(rf.service.nudge(reminder({ profileKind: 'referral', stage: 'C', reminder: 1, missing: ['selfie', 'id_check', 'upi'] }))).resolves.toBe('sent');
      expect(rf.consentLinks.createReferralTermsLink).toHaveBeenCalledWith('rf-1', null, undefined, { sms: false, revokeOthers: false, issuedTo: 'whatsapp_nudge' });
      expect(rf.messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({
        template: 'rp_steps_left_selfie',
        relatedId: 'selfie',
        variables: { firstName: 'Ravi', referralCode: 'RF-00007', link: 'https://app.example.test/p/partner/tok-rf' },
      }));
      const upi = setup({ tracker: { subjectType: 'referral', subjectId: 'rf-1', contactConsent: true, outcome: 'open' } });
      await expect(upi.service.nudge(reminder({ profileKind: 'referral', stage: 'D', reminder: 1, missing: ['upi'] }))).resolves.toBe('sent');
      expect(upi.messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({
        template: 'rp_steps_left_upi',
        variables: expect.objectContaining({ amount: '₹150' }),
      }));
    });

    it('a failed WhatsApp is reported as failed, never thrown', async () => {
      const { service } = setup({ sendStatus: 'failed' });
      await expect(service.nudge(reminder())).resolves.toBe('failed');
    });
  });
});
