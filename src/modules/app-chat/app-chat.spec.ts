import { HttpException, HttpStatus } from '@nestjs/common';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { AppChatAgentPicker } from './app-chat-agent-picker';
import { AppChatClock } from './app-chat.clock';
import { AppChatService, chatName, chatRefund, chatStep } from './app-chat.service';
import { AppChatStore } from './app-chat-store';
import { agentsOnline, appChatHours, BOT_KEYS, englishText, mainMenu, SYSTEM_KEYS } from './app-chat.constants';
import { AppChatFakePrisma } from './testing/app-chat-fake-prisma';

/** IST wall-clock time on 21 Dec 2026 (or another day) as a UTC instant. */
function ist(hhmm: string, day = 21): Date {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(2026, 11, day, h, m) - 330 * 60 * 1000);
}

class FixedClock extends AppChatClock {
  constructor(public at: Date) {
    super();
  }
  now(): Date {
    return this.at;
  }
}

function codeOf(error: unknown): string | undefined {
  return error instanceof HttpException ? (error.getResponse() as { code?: string }).code : undefined;
}

async function expectCode(work: Promise<unknown>, code: string, status?: number): Promise<void> {
  try {
    await work;
  } catch (error) {
    expect(codeOf(error)).toBe(code);
    if (status) expect((error as HttpException).getStatus()).toBe(status);
    return;
  }
  throw new Error(`expected ${code}`);
}

const ids = (buttons: Array<{ id: string }> | null | undefined) => (buttons ?? []).map((b) => b.id);

function jobSeekerHome(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'job_seeker',
    currentStep: 'complete',
    payment: { state: 'confirmed' },
    interview: null,
    guarantee: { active: true, day: 12, days: 30, startedAt: ist('10:00', 9), endsAt: null, paidWaitingForId: false },
    refund: { state: 'none' },
    hits: { count: 1, max: 3 },
    ...overrides,
  };
}

function setup(opts: { at?: Date; pick?: string | null } = {}) {
  const prisma = new AppChatFakePrisma();
  prisma.tables.jobSeeker.push({ id: 'js-1', code: 'JS-00001', name: 'Ravi Kumar' });
  prisma.tables.business.push({ id: 'bz-1', code: 'BZ-00001', name: 'Hotel Sagar' });
  prisma.tables.referral.push({ id: 'rf-1', code: 'RF-00001', name: 'Asha Rao' });
  prisma.tables.jobSeeker.push({ id: 'js-2', code: 'JS-00002', name: 'Other Person' });
  prisma.tables.staff.push({ id: 'ca-1', name: 'Priya S', role: 'call_agent', status: 'active' });
  const profiles = [
    { id: 'prof-js', accountId: 'acc-1', kind: 'job_seeker', role: 'self', jobSeekerId: 'js-1', businessId: null, branchId: null, referralId: null },
    { id: 'prof-bz', accountId: 'acc-1', kind: 'business', role: 'owner', jobSeekerId: null, businessId: 'bz-1', branchId: null, referralId: null },
    { id: 'prof-rf', accountId: 'acc-1', kind: 'referral', role: 'self', jobSeekerId: null, businessId: null, branchId: null, referralId: 'rf-1' },
    { id: 'prof-other', accountId: 'acc-2', kind: 'job_seeker', role: 'self', jobSeekerId: 'js-2', businessId: null, branchId: null, referralId: null },
  ];
  const scope = {
    profile: jest.fn(async (accountId: string, profileId: string) => {
      const row = profiles.find((p) => p.id === profileId && p.accountId === accountId);
      if (!row) throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.PROFILE_NOT_FOUND, 'Profile not found');
      return row;
    }),
  };
  const clock = new FixedClock(opts.at ?? ist('11:00'));
  const audit = { log: jest.fn(async () => undefined) };
  const picker = { round: jest.fn(async () => ({ pick: () => (opts.pick === undefined ? 'ca-1' : opts.pick) })) };
  const store = new AppChatStore(prisma as never, audit as never, picker as unknown as AppChatAgentPicker);
  const homes = {
    jobSeekerHome: jest.fn(async () => jobSeekerHome()),
    businessHome: jest.fn(async (): Promise<Record<string, unknown>> => ({})),
    referralHome: jest.fn(async (): Promise<Record<string, unknown>> => ({})),
  };
  const journeys = { journeyFor: jest.fn(async () => ({ entries: [] as Array<Record<string, unknown>> })) };
  const details = { update: jest.fn(async (_a: string, _p: string, body: Record<string, unknown>) => ({ values: { name: body.name }, pending: {} as Record<string, unknown> })) };
  const requests = { requestCallback: jest.fn(async () => ({ created: true, body: { id: 'cb-1' } })) };
  const firstHire = { status: jest.fn(async () => ({ upfrontDue: false, paid: true })) };
  const service = new AppChatService(
    prisma as never, clock, scope as never, store, homes as never, journeys as never, details as never, requests as never, firstHire as never,
  );
  return { prisma, service, clock, audit, picker, store, homes, journeys, details, requests, firstHire };
}

describe('App chat: message keys and hours', () => {
  it('has short English for every bot and system key', () => {
    for (const key of [...BOT_KEYS, ...SYSTEM_KEYS]) {
      const text = englishText(key, { name: 'Ravi', at: '2026-12-22T05:30:00.000Z', step: 'payment', refund: 'due', count: 2 });
      expect(text.length).toBeGreaterThan(5);
      expect(text.length).toBeLessThan(200);
    }
    expect(englishText('appchat.bot.js.interview', { business: 'Hotel Sagar', at: '2026-12-22T05:30:00.000Z' })).toBe('Your interview at Hotel Sagar is on Tue 22 Dec at 11:00 AM.');
    expect(englishText('appchat.bot.ref.earnings', { duePaise: 15000, approvedPaise: 0, paidPaise: 30000 })).toContain('₹150');
  });

  it('reads APP_CHAT_HOURS, falling back to 10:00-18:00 IST', () => {
    expect(appChatHours({})).toEqual({ from: '10:00', to: '18:00' });
    expect(appChatHours({ APP_CHAT_HOURS: '09:30-19:00' })).toEqual({ from: '09:30', to: '19:00' });
    expect(appChatHours({ APP_CHAT_HOURS: '18:00-10:00' })).toEqual({ from: '10:00', to: '18:00' });
    expect(appChatHours({ APP_CHAT_HOURS: 'always' })).toEqual({ from: '10:00', to: '18:00' });
    const hours = appChatHours({});
    expect(agentsOnline(ist('09:59'), hours)).toBe(false);
    expect(agentsOnline(ist('10:00'), hours)).toBe(true);
    expect(agentsOnline(ist('17:59'), hours)).toBe(true);
    expect(agentsOnline(ist('18:00'), hours)).toBe(false);
  });

  it('names steps, refunds and typed names the way the app and Edit my details do', () => {
    expect(chatStep('id_check')).toBe('idCheck');
    expect(chatStep('payment')).toBe('payment');
    expect(chatRefund('with_finance')).toBe('approved');
    expect(chatRefund('not_owed')).toBe('rejected');
    expect(chatName('  ravi   kumar ')).toBe('ravi kumar');
    expect(chatName('R2D2')).toBeNull();
    expect(chatName('x')).toBeNull();
  });
});

describe('App chat: start and the main menu per profile kind', () => {
  it('greets with the first name and shows the job seeker menu; a second start returns the same chat', async () => {
    const t = setup();
    const first = await t.service.start('acc-1', { profileId: 'prof-js', language: 'kn' });
    expect(first.conversation).toMatchObject({ status: 'bot', language: 'kn', agentFirstName: null });
    expect(first.messages.map((m) => m.textKey)).toEqual(['appchat.bot.greeting', 'appchat.bot.menuPrompt']);
    expect(first.messages[0].params).toEqual({ name: 'Ravi' });
    expect(ids(first.messages[1].buttons)).toEqual(['js_signup_status', 'js_interview', 'js_guarantee', 'js_hits', 'js_change_name', 'js_change_other', 'js_refund', 'call_me_back', 'report_fraud', 'talk_to_person']);
    const again = await t.service.start('acc-1', { profileId: 'prof-js' });
    expect(again.conversation.id).toBe(first.conversation.id);
    expect(t.prisma.tables.appChatConversation).toHaveLength(1);
    expect(t.prisma.tables.appChatConversation[0]).toMatchObject({ profileKind: 'job_seeker', profileId: 'js-1', profileCode: 'JS-00001' });
  });

  it('shows the business and partner menus', () => {
    expect(ids(mainMenu('business'))).toEqual(['biz_status', 'biz_interviews', 'biz_vacancies', 'biz_change_details', 'biz_pay_fee', 'call_me_back', 'report_fraud', 'talk_to_person']);
    expect(ids(mainMenu('referral'))).toEqual(['ref_earnings', 'ref_people', 'ref_change_upi', 'ref_change_name', 'call_me_back', 'report_fraud', 'talk_to_person']);
  });
});

describe('App chat: bot answers from the person\'s own Home data', () => {
  it('job seeker: the sign-up step with the app screen to open', async () => {
    const t = setup();
    t.homes.jobSeekerHome.mockResolvedValue(jobSeekerHome({ currentStep: 'selfie', payment: { state: 'not_started' } }));
    await t.service.start('acc-1', { profileId: 'prof-js' });
    const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_signup_status' });
    expect(res.messages[0]).toMatchObject({ sender: 'customer', tappedButtonId: 'js_signup_status', body: null });
    expect(res.messages[1]).toMatchObject({ sender: 'bot', textKey: 'appchat.bot.js.signupNext', params: { step: 'selfie' } });
    expect(res.messages[1].buttons?.[0]).toEqual({ id: 'open_screen', labelKey: 'appchat.btn.open_screen', kind: 'route', route: '/verify/registration?profileId=prof-js' });
    expect(ids(res.messages[1].buttons)).toEqual(['open_screen', 'menu', 'talk_to_person']);
  });

  describe('21 Dec 2026: "Did you already pay?" before sending him to pay', () => {
    const atPayment = () => {
      const t = setup();
      t.homes.jobSeekerHome.mockResolvedValue(jobSeekerHome({ currentStep: 'payment', payment: { state: 'pending' } }));
      return t;
    };

    it('the ₹499 step asks first, with Yes / No and Talk to a person', async () => {
      const t = atPayment();
      await t.service.start('acc-1', { profileId: 'prof-js' });
      const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_signup_status' });
      expect(res.messages[1]).toMatchObject({ sender: 'bot', textKey: 'appchat.bot.js.askPaid' });
      expect(ids(res.messages[1].buttons)).toEqual(['js_paid_yes', 'js_paid_no', 'talk_to_person']);
    });

    it('"No, pay now" opens the payment step', async () => {
      const t = atPayment();
      await t.service.start('acc-1', { profileId: 'prof-js' });
      await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_signup_status' });
      const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_paid_no' });
      expect(res.messages[1]).toMatchObject({ sender: 'bot', textKey: 'appchat.bot.js.signupNext', params: { step: 'payment' } });
      expect(res.messages[1].buttons?.[0]).toMatchObject({ kind: 'route', route: '/verify/registration?profileId=prof-js' });
    });

    it('"Yes, I paid" saves his word on his own open ₹499 request (never proof), and says checking, up to 1 working day', async () => {
      const t = atPayment();
      t.prisma.tables.payment.push(
        { id: 'pay-other', jobSeekerId: 'js-2', type: 'activation', status: 'pending', method: 'upi_direct', createdAt: ist('09:00'), payerSaidPaidAt: null },
        { id: 'pay-1', jobSeekerId: 'js-1', type: 'activation', status: 'pending', method: 'upi_direct', createdAt: ist('09:30'), payerSaidPaidAt: null },
      );
      await t.service.start('acc-1', { profileId: 'prof-js' });
      await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_signup_status' });
      const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_paid_yes' });
      expect(res.messages[1]).toMatchObject({ sender: 'bot', textKey: 'appchat.bot.js.paidNoted' });
      expect(englishText('appchat.bot.js.paidNoted', null)).toMatch(/up to 1 working day.*do not pay again/);
      expect(t.prisma.tables.payment.find((p) => p.id === 'pay-1')?.payerSaidPaidAt).toEqual(t.clock.now());
      // Nobody else's request is touched, and nothing about the money changes.
      expect(t.prisma.tables.payment.find((p) => p.id === 'pay-other')?.payerSaidPaidAt).toBeNull();
      expect(t.prisma.tables.payment.find((p) => p.id === 'pay-1')?.status).toBe('pending');
    });

    it('"Yes, I paid" with no open request: we cannot find one, talk to a person', async () => {
      const t = atPayment();
      await t.service.start('acc-1', { profileId: 'prof-js' });
      await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_signup_status' });
      const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_paid_yes' });
      expect(res.messages[1]).toMatchObject({ sender: 'bot', textKey: 'appchat.bot.js.paidNoRequest' });
      expect(ids(res.messages[1].buttons)).toContain('talk_to_person');
    });

    it('already said he paid: "checking", with honest timing (no "a few minutes")', async () => {
      const t = setup();
      t.homes.jobSeekerHome.mockResolvedValue(jobSeekerHome({ currentStep: 'payment', payment: { state: 'confirming' } }));
      await t.service.start('acc-1', { profileId: 'prof-js' });
      const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_signup_status' });
      expect(res.messages[1]).toMatchObject({ sender: 'bot', textKey: 'appchat.bot.js.paidConfirming' });
      expect(englishText('appchat.bot.js.paidConfirming', null)).not.toMatch(/few minutes|got your payment/);
    });

    it('the Yes / No buttons are only for that question (409 elsewhere)', async () => {
      const t = atPayment();
      await t.service.start('acc-1', { profileId: 'prof-js' });
      await expectCode(t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_paid_yes' }), CUSTOMER_ERROR_CODES.CHAT_BUTTON_STALE, 409);
    });
  });

  it('job seeker: an offer names the job and area as My jobs does, never the business', async () => {
    const t = setup();
    const at = new Date('2026-12-23T06:00:00.000Z');
    t.homes.jobSeekerHome.mockResolvedValue(jobSeekerHome({ interview: { id: 'iv-1', state: 'offered', at, businessName: null } }));
    t.journeys.journeyFor.mockResolvedValue({ entries: [{ interviewId: 'iv-1', kind: 'offer', trade: 'Cook', area: 'Jayanagar' }] });
    await t.service.start('acc-1', { profileId: 'prof-js' });
    const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_interview' });
    expect(res.messages[1]).toMatchObject({ textKey: 'appchat.bot.js.offer', params: { job: 'Cook', area: 'Jayanagar', at: at.toISOString() } });
    expect(JSON.stringify(res.messages)).not.toContain('Hotel');
  });

  it('job seeker: day X of the guarantee and the refund status, the buttons on the last line only', async () => {
    const t = setup();
    t.homes.jobSeekerHome.mockResolvedValue(jobSeekerHome({ refund: { state: 'with_finance' } }));
    await t.service.start('acc-1', { profileId: 'prof-js' });
    const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_guarantee' });
    expect(res.messages.slice(1).map((m) => [m.textKey, m.params])).toEqual([
      ['appchat.bot.js.guaranteeDay', { day: 12, total: 30 }],
      ['appchat.bot.js.refundStatus', { refund: 'approved' }],
    ]);
    expect(res.messages[1].buttons).toBeNull();
    expect(ids(res.messages[2].buttons)).toEqual(['menu', 'talk_to_person']);
  });

  it('business: the agreement to sign, then results due and the next interview', async () => {
    const t = setup();
    t.homes.businessHome.mockResolvedValue({
      tracker: { agreement: false, verified: false }, nextAction: 'sign_agreement', interviews: [], vacancies: [], drafts: [],
    });
    await t.service.start('acc-1', { profileId: 'prof-bz' });
    const status = await t.service.tap('acc-1', { profileId: 'prof-bz', buttonId: 'biz_status' });
    expect(status.messages[1]).toMatchObject({ textKey: 'appchat.bot.biz.signAgreement' });
    expect(status.messages[1].buttons?.[0].route).toBe('/verify/business_agreement?profileId=prof-bz');

    const next = new Date('2026-12-22T05:30:00.000Z');
    t.homes.businessHome.mockResolvedValue({
      tracker: { agreement: true, verified: true }, nextAction: 'none', vacancies: [], drafts: [],
      interviews: [
        { state: 'result_due', startsAt: new Date('2026-12-20T05:30:00.000Z'), candidate: { firstName: 'Manu' } },
        { state: 'upcoming', startsAt: next, candidate: { firstName: 'Kiran' } },
      ],
    });
    const interviews = await t.service.tap('acc-1', { profileId: 'prof-bz', buttonId: 'menu' })
      .then(() => t.service.tap('acc-1', { profileId: 'prof-bz', buttonId: 'biz_interviews' }));
    expect(interviews.messages.slice(1).map((m) => [m.textKey, m.params])).toEqual([
      ['appchat.bot.biz.resultsDue', { count: 1 }],
      ['appchat.bot.biz.nextInterview', { name: 'Kiran', at: next.toISOString() }],
    ]);
  });

  it('partner: earnings in paise (the app shows rupees); Change UPI only explains and opens Earnings', async () => {
    const t = setup();
    t.homes.referralHome.mockResolvedValue({ money: { duePaise: 15000, approvedPaise: 0, paidPaise: 30000 } });
    await t.service.start('acc-1', { profileId: 'prof-rf' });
    const earnings = await t.service.tap('acc-1', { profileId: 'prof-rf', buttonId: 'ref_earnings' });
    expect(earnings.messages[1]).toMatchObject({ textKey: 'appchat.bot.ref.earnings', params: { duePaise: 15000, approvedPaise: 0, paidPaise: 30000 } });
    await t.service.tap('acc-1', { profileId: 'prof-rf', buttonId: 'menu' });
    const upi = await t.service.tap('acc-1', { profileId: 'prof-rf', buttonId: 'ref_change_upi' });
    expect(upi.messages[1]).toMatchObject({ textKey: 'appchat.bot.ref.upiInfo' });
    expect(upi.messages[1].buttons?.[0].route).toBe('/earnings');
  });

  it('partner: a payout the bank refused is said with its amount, not ₹0 (21 Dec 2026)', async () => {
    const t = setup();
    t.homes.referralHome.mockResolvedValue({ money: { duePaise: 0, approvedPaise: 0, paidPaise: 0, failedPaise: 15000 } });
    await t.service.start('acc-1', { profileId: 'prof-rf' });
    const earnings = await t.service.tap('acc-1', { profileId: 'prof-rf', buttonId: 'ref_earnings' });
    expect(earnings.messages.slice(1).map((m) => [m.textKey, m.params])).toEqual([
      ['appchat.bot.ref.earnings', { duePaise: 0, approvedPaise: 0, paidPaise: 0 }],
      ['appchat.bot.ref.payoutFailed', { amountPaise: 15000 }],
    ]);
    // The buttons come once, after the last line.
    expect(earnings.messages[1].buttons ?? null).toBeNull();
    expect(earnings.messages[2].buttons?.[0].route).toBe('/earnings');
    expect(englishText('appchat.bot.ref.payoutFailed', { amountPaise: 15000 })).toContain('₹150 could not be paid');
  });

  it('typed text the bot does not expect: "buttons for now" and the menu with Talk to a person', async () => {
    const t = setup();
    await t.service.start('acc-1', { profileId: 'prof-js' });
    const res = await t.service.message('acc-1', { profileId: 'prof-js', text: 'when do I get a job?' });
    expect(res.messages.map((m) => [m.sender, m.textKey])).toEqual([['customer', null], ['bot', 'appchat.bot.notUnderstood']]);
    expect(ids(res.messages[1].buttons)).toContain('talk_to_person');
  });

  it('Call me back books the existing callback request', async () => {
    const t = setup();
    await t.service.start('acc-1', { profileId: 'prof-js' });
    const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'call_me_back' });
    expect(t.requests.requestCallback).toHaveBeenCalledWith('acc-1', expect.objectContaining({ topic: 'other', profileId: 'prof-js' }));
    expect(res.messages.slice(1).map((m) => m.textKey)).toEqual(['appchat.sys.callbackBooked', 'appchat.bot.menuPrompt']);
  });
});

describe('App chat: name change through Edit my details', () => {
  async function toConfirm(t: ReturnType<typeof setup>) {
    await t.service.start('acc-1', { profileId: 'prof-js' });
    const ask = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_change_name' });
    expect(ask.messages[1]).toMatchObject({ textKey: 'appchat.bot.askName' });
    const typed = await t.service.message('acc-1', { profileId: 'prof-js', text: '  Ravi   Kumar Shetty ' });
    expect(typed.messages[1]).toMatchObject({ textKey: 'appchat.bot.confirmName', params: { value: 'Ravi Kumar Shetty' } });
    expect(ids(typed.messages[1].buttons)).toEqual(['confirm', 'cancel']);
  }

  it('Confirm applies it through CustomerProfileDetailsService (a name matching the ID check: changed)', async () => {
    const t = setup();
    await toConfirm(t);
    const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'confirm' });
    expect(t.details.update).toHaveBeenCalledWith('acc-1', 'prof-js', { name: 'Ravi Kumar Shetty' });
    expect(res.messages[1]).toMatchObject({ textKey: 'appchat.bot.nameChanged' });
  });

  it('anything else is a pending change for a Team Lead: "sent to our team to check"', async () => {
    const t = setup();
    t.details.update.mockResolvedValue({ values: { name: 'Ravi Kumar' }, pending: { name: { requestedAt: new Date() } } });
    await toConfirm(t);
    const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'confirm' });
    expect(res.messages[1]).toMatchObject({ textKey: 'appchat.bot.nameSentForCheck' });
  });

  it('Cancel changes nothing', async () => {
    const t = setup();
    await toConfirm(t);
    const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'cancel' });
    expect(res.messages[1]).toMatchObject({ textKey: 'appchat.bot.cancelled' });
    expect(t.details.update).not.toHaveBeenCalled();
  });

  it('a locked name: "Ask us to change" and the hand-off goes as locked_detail', async () => {
    const t = setup();
    t.details.update.mockRejectedValue(new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.FIELD_LOCKED, 'locked', { field: 'name', reason: 'paid' }));
    await toConfirm(t);
    const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'confirm' });
    expect(res.messages[1]).toMatchObject({ textKey: 'appchat.bot.nameLocked' });
    expect(ids(res.messages[1].buttons)).toContain('talk_to_person');
    await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'talk_to_person' });
    expect(t.prisma.tables.appChatConversation[0]).toMatchObject({ status: 'waiting', handoffTopic: 'locked_detail' });
  });

  it('Talk to a person works in the middle of a name change, though only Confirm and Cancel are offered', async () => {
    const t = setup();
    await toConfirm(t);
    await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'talk_to_person' });
    expect(t.prisma.tables.appChatConversation[0]).toMatchObject({ status: 'waiting' });
    expect(t.details.update).not.toHaveBeenCalled();
  });

  it('a name with numbers is asked again', async () => {
    const t = setup();
    await t.service.start('acc-1', { profileId: 'prof-js' });
    await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_change_name' });
    const res = await t.service.message('acc-1', { profileId: 'prof-js', text: 'Ravi 123' });
    expect(res.messages[1]).toMatchObject({ textKey: 'appchat.bot.nameInvalid' });
    const again = await t.service.message('acc-1', { profileId: 'prof-js', text: 'Ravi Kumar' });
    expect(again.messages[1]).toMatchObject({ textKey: 'appchat.bot.confirmName', params: { value: 'Ravi Kumar' } });
  });
});

describe('App chat: stale buttons', () => {
  it('a button that is not on the latest bot message is 409 CHAT_BUTTON_STALE and saves nothing', async () => {
    const t = setup();
    await t.service.start('acc-1', { profileId: 'prof-js' });
    await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_change_name' });
    const before = t.prisma.tables.appChatMessage.length;
    // The old menu's button, after the bot asked for the name.
    await expectCode(t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_hits' }), 'CHAT_BUTTON_STALE', 409);
    // Confirm with no "Change your name to …?" on screen.
    await expectCode(t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'confirm' }), 'CHAT_BUTTON_STALE', 409);
    expect(t.prisma.tables.appChatMessage).toHaveLength(before);
  });

  it('no open chat, or a chat with a person: any tap is stale', async () => {
    const t = setup();
    await expectCode(t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'menu' }), 'CHAT_BUTTON_STALE', 409);
    await t.service.start('acc-1', { profileId: 'prof-js' });
    await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'talk_to_person' });
    await expectCode(t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'menu' }), 'CHAT_BUTTON_STALE', 409);
  });
});

describe('App chat: hand-off to a person', () => {
  it('inside hours (11 AM IST): waiting, given to a call agent at once, "An agent will reply soon", audited', async () => {
    const t = setup({ at: ist('11:00') });
    await t.service.start('acc-1', { profileId: 'prof-js', language: 'kn' });
    const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'talk_to_person' });
    expect(res.messages[1]).toMatchObject({ sender: 'system', textKey: 'appchat.sys.handoffNow' });
    expect(res.conversation).toMatchObject({ status: 'waiting', agentFirstName: 'Priya' });
    expect(t.prisma.tables.appChatConversation[0]).toMatchObject({
      status: 'waiting', handoffTopic: 'talk_to_person', handoffAt: ist('11:00'), waitingSince: ist('11:00'), assignedStaffId: 'ca-1', assignedAt: ist('11:00'),
    });
    expect(t.audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'app_chat.handoff', entityCode: res.conversation.id }));
    // Never the message text in the audit log.
    expect(JSON.stringify(t.audit.log.mock.calls)).not.toContain('appchat.');
  });

  it('outside hours (8 PM IST): not assigned, "We will reply after 10 AM"; the morning assigns it', async () => {
    const t = setup({ at: ist('20:00') });
    await t.service.start('acc-1', { profileId: 'prof-js' });
    const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'talk_to_person' });
    expect(res.messages[1]).toMatchObject({ sender: 'system', textKey: 'appchat.sys.handoffLater', params: { from: '10:00', to: '18:00' } });
    expect(t.picker.round).not.toHaveBeenCalled();
    expect(t.prisma.tables.appChatConversation[0]).toMatchObject({ status: 'waiting', assignedStaffId: null });
    // Next morning, 10:05 IST: the console's next request gives it to a call agent logged in.
    expect(await t.store.assignWaiting(ist('09:55', 22))).toBe(0);
    expect(await t.store.assignWaiting(ist('10:05', 22))).toBe(1);
    expect(t.prisma.tables.appChatConversation[0]).toMatchObject({ assignedStaffId: 'ca-1', assignedAt: ist('10:05', 22) });
  });

  it('inside hours with nobody logged in: it waits unassigned', async () => {
    const t = setup({ at: ist('11:00'), pick: null });
    await t.service.start('acc-1', { profileId: 'prof-js' });
    const res = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'talk_to_person' });
    expect(res.messages[1]).toMatchObject({ textKey: 'appchat.sys.handoffNow' });
    expect(t.prisma.tables.appChatConversation[0]).toMatchObject({ status: 'waiting', assignedStaffId: null });
  });

  it('a refund question goes to a person as refund; fraud as fraud (after the bot says thank you)', async () => {
    const t = setup();
    t.homes.jobSeekerHome.mockResolvedValue(jobSeekerHome({ refund: { state: 'due' } }));
    await t.service.start('acc-1', { profileId: 'prof-js' });
    await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_refund' });
    await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'talk_to_person' });
    expect(t.prisma.tables.appChatConversation[0]).toMatchObject({ handoffTopic: 'refund' });

    const u = setup();
    await u.service.start('acc-1', { profileId: 'prof-rf' });
    const res = await u.service.tap('acc-1', { profileId: 'prof-rf', buttonId: 'report_fraud' });
    expect(res.messages.slice(1).map((m) => m.textKey)).toEqual(['appchat.bot.fraud', 'appchat.sys.handoffNow']);
    expect(u.prisma.tables.appChatConversation[0]).toMatchObject({ handoffTopic: 'fraud' });
  });

  it('text typed while waiting is kept for the agent (no bot answer)', async () => {
    const t = setup();
    await t.service.start('acc-1', { profileId: 'prof-js' });
    await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'talk_to_person' });
    const res = await t.service.message('acc-1', { profileId: 'prof-js', text: 'My payment failed' });
    expect(res.messages.map((m) => [m.sender, m.body])).toEqual([['customer', 'My payment failed']]);
  });
});

describe('App chat: own records only', () => {
  it("a customer cannot read another account's chat", async () => {
    const t = setup();
    const mine = await t.service.start('acc-1', { profileId: 'prof-js' });
    // Another account naming my profile: 404, like a profile that does not exist.
    await expectCode(t.service.view('acc-2', 'prof-js'), 'PROFILE_NOT_FOUND', 404);
    await expectCode(t.service.tap('acc-2', { profileId: 'prof-js', buttonId: 'menu' }), 'PROFILE_NOT_FOUND', 404);
    // Another account polling "after" one of my messages gets only its own (empty) chat.
    const theirs = await t.service.updates('acc-2', 'prof-other', mine.messages[0].id);
    expect(theirs).toEqual({ conversation: null, messages: [] });
  });

  it('updates: only the messages after the one the app has', async () => {
    const t = setup();
    const started = await t.service.start('acc-1', { profileId: 'prof-js' });
    const tapped = await t.service.tap('acc-1', { profileId: 'prof-js', buttonId: 'js_hits' });
    const res = await t.service.updates('acc-1', 'prof-js', started.messages[1].id);
    expect(res.messages.map((m) => m.id)).toEqual(tapped.messages.map((m) => m.id));
  });

  it('close: the person ends the chat; the next message starts a new one', async () => {
    const t = setup();
    const started = await t.service.start('acc-1', { profileId: 'prof-js' });
    const closed = await t.service.close('acc-1', { profileId: 'prof-js' });
    expect(closed.conversation).toMatchObject({ id: started.conversation.id, status: 'closed' });
    expect(closed.messages.map((m) => m.textKey)).toEqual(['appchat.sys.closedByYou']);
    const view = await t.service.view('acc-1', 'prof-js');
    expect(view.conversation).toMatchObject({ status: 'closed' });
    const fresh = await t.service.message('acc-1', { profileId: 'prof-js', text: 'hello again' });
    expect(fresh.conversation.id).not.toBe(started.conversation.id);
    expect(fresh.messages.map((m) => m.textKey)).toEqual(['appchat.bot.greeting', 'appchat.bot.menuPrompt', null, 'appchat.bot.notUnderstood']);
  });

  it('refuses empty or too long text', async () => {
    const t = setup();
    await expectCode(t.service.message('acc-1', { profileId: 'prof-js', text: '   ' }), 'VALIDATION_FAILED', 400);
    await expectCode(t.service.message('acc-1', { profileId: 'prof-js', text: 'x'.repeat(1001) }), 'VALIDATION_FAILED', 400);
  });
});
