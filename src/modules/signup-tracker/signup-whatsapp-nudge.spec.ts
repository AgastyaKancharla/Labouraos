import { JOURNEY_IDLE_MINUTES_DEFAULT, journeyIdleMinutes, journeyIdleMs } from '../message/journey-idle';
import { SIGNUP_SETTING_DEFAULTS } from './signup-settings';
import { SignupReminder } from './signup-reminder.port';
import { SignupWhatsAppNudgeService, chooseNudge } from './signup-whatsapp-nudge.service';

/**
 * 10 Dec 2026 (owner): WhatsApp along the registration flow, never while the person is still moving
 * through the steps; one message 15 minutes after they stop, once per step.
 */
describe('registration reminders on WhatsApp (10 Dec 2026)', () => {
  describe('how long they must have stopped', () => {
    it('is 15 minutes unless WHATSAPP_REMINDER_IDLE_MINUTES says otherwise (5 to 240)', () => {
      expect(JOURNEY_IDLE_MINUTES_DEFAULT).toBe(15);
      expect(journeyIdleMinutes({})).toBe(15);
      expect(journeyIdleMs({})).toBe(15 * 60 * 1000);
      expect(journeyIdleMinutes({ WHATSAPP_REMINDER_IDLE_MINUTES: '20' })).toBe(20);
      for (const bad of ['0', '4', '241', '12.5', 'soon', '']) {
        expect(journeyIdleMinutes({ WHATSAPP_REMINDER_IDLE_MINUTES: bad })).toBe(15);
      }
    });

    it('an app sign-up gets its first reminder 15 minutes after it stops (was 30)', () => {
      expect(SIGNUP_SETTING_DEFAULTS.signupFirstReminderMinutes).toBe(15);
    });
  });

  describe('which WhatsApp goes with an app sign-up reminder', () => {
    it('job seeker stopped before consent or the selfie: "registration not finished" at the first reminder only', () => {
      expect(chooseNudge('job_seeker', 'B', ['consent', 'selfie', 'terms', 'payment', 'id_check'], 1)).toEqual({ template: 'registration_stopped', step: 'consent' });
      expect(chooseNudge('job_seeker', 'C', ['selfie', 'terms', 'payment', 'id_check'], 1)).toEqual({ template: 'registration_stopped', step: 'selfie' });
      expect(chooseNudge('job_seeker', 'B', ['consent'], 2)).toBeNull();
    });

    it('job seeker at the payment: the job seeker flow sends "details saved, pay next"; the second reminder sends "only the payment is left"', () => {
      expect(chooseNudge('job_seeker', 'D', ['terms', 'payment', 'id_check'], 1)).toBeNull();
      expect(chooseNudge('job_seeker', 'D', ['terms', 'payment', 'id_check'], 2)).toEqual({ template: 'payment_stuck', step: 'payment' });
    });

    it('job seeker paid, ID left: nothing here (the job seeker flow sends "payment received" and the daily ID reminders)', () => {
      expect(chooseNudge('job_seeker', 'E', ['id_check'], 1)).toBeNull();
      expect(chooseNudge('job_seeker', 'E', ['id_check'], 2)).toBeNull();
    });

    it('business that has not signed: a fresh agreement link once; nothing while Laboura checks it', () => {
      expect(chooseNudge('business', 'B', ['agreement', 'approval'], 1)).toEqual({ template: 'agreement_link', step: 'agreement' });
      expect(chooseNudge('business', 'B', ['agreement', 'approval'], 2)).toBeNull();
      expect(chooseNudge('business', 'C', ['approval'], 1)).toBeNull();
      expect(chooseNudge('business', 'E', ['approval'], 1)).toBeNull();
    });

    it('referral partner with terms, selfie, ID or UPI left: the partner link that resumes every step, once', () => {
      expect(chooseNudge('referral', 'B', ['terms', 'selfie', 'id_check', 'upi'], 1)).toEqual({ template: 'referral_terms_link', step: 'terms' });
      expect(chooseNudge('referral', 'C', ['selfie', 'id_check', 'upi'], 1)).toEqual({ template: 'referral_terms_link', step: 'selfie' });
      expect(chooseNudge('referral', 'D', ['upi'], 1)).toEqual({ template: 'referral_terms_link', step: 'upi' });
      expect(chooseNudge('referral', 'E', ['upi'], 1)).toBeNull();
    });

    it('nothing before a record exists, and nothing with the monthly re-engagement', () => {
      expect(chooseNudge('job_seeker', 'A', ['profile'], 1)).toBeNull();
      expect(chooseNudge('job_seeker', 'B', ['consent'], 'reengage')).toBeNull();
      expect(chooseNudge('job_seeker', 'B', [], 1)).toBeNull();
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
      reminder: 1,
      missing: ['consent', 'selfie', 'terms', 'payment', 'id_check'],
      dedupeKey: 'k',
      ...over,
    });

    function setup(opts: { tracker?: Record<string, unknown> | null; earlier?: boolean; blocked?: boolean; sendStatus?: string } = {}) {
      const tracker = opts.tracker === undefined ? { subjectType: 'job_seeker', subjectId: 'js-1', contactConsent: true, outcome: 'open' } : opts.tracker;
      const prisma = {
        signupTracker: { findUnique: jest.fn().mockResolvedValue(tracker) },
        messageLog: { findFirst: jest.fn().mockResolvedValue(opts.earlier ? { id: 'm-1' } : null) },
        jobSeeker: { findUnique: jest.fn().mockResolvedValue({ name: 'Ravi Kumar', paymentReceivedAt: null, anonymisedAt: null }) },
        business: { findUnique: jest.fn().mockResolvedValue({ anonymisedAt: null }) },
        referral: { findUnique: jest.fn().mockResolvedValue({ code: 'RF-00007', anonymisedAt: null }) },
      };
      const messaging = {
        messagingBlocked: jest.fn().mockResolvedValue(Boolean(opts.blocked)),
        sendPreferWhatsApp: jest.fn().mockResolvedValue({ status: opts.sendStatus ?? 'sent' }),
      };
      const consentLinks = {
        createLink: jest.fn().mockResolvedValue({ token: 'tok-js' }),
        createAgreementLink: jest.fn().mockResolvedValue({ token: 'tok-bz' }),
        createReferralTermsLink: jest.fn().mockResolvedValue({ token: 'tok-rf' }),
      };
      const service = new SignupWhatsAppNudgeService(prisma as never, messaging as never, consentLinks as never);
      return { service, prisma, messaging, consentLinks };
    }

    it('sends "registration not finished" with a fresh link that leaves the app link working, keyed by the step', async () => {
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

    it('only once per person and step (also when the registration link sweep sent it)', async () => {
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
    });

    it('a business gets a fresh agreement link; a partner the partner link with his ID', async () => {
      const biz = setup({ tracker: { subjectType: 'business', subjectId: 'bz-1', contactConsent: true, outcome: 'open' } });
      await expect(biz.service.nudge(reminder({ profileKind: 'business', stage: 'B', missing: ['agreement', 'approval'] }))).resolves.toBe('sent');
      expect(biz.consentLinks.createAgreementLink).toHaveBeenCalledWith('bz-1', null, undefined, { sms: false, issuedTo: 'whatsapp_nudge' });
      expect(biz.messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({ template: 'agreement_link', relatedId: 'agreement' }));

      const rf = setup({ tracker: { subjectType: 'referral', subjectId: 'rf-1', contactConsent: true, outcome: 'open' } });
      await expect(rf.service.nudge(reminder({ profileKind: 'referral', stage: 'C', missing: ['selfie', 'id_check', 'upi'] }))).resolves.toBe('sent');
      expect(rf.messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({
        template: 'referral_terms_link',
        relatedId: 'selfie',
        variables: expect.objectContaining({ referralCode: 'RF-00007' }),
      }));
    });

    it('a failed WhatsApp is reported as failed, never thrown', async () => {
      const { service } = setup({ sendStatus: 'failed' });
      await expect(service.nudge(reminder())).resolves.toBe('failed');
    });
  });
});
