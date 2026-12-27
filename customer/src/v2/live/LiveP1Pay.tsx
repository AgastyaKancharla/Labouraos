import type { ReactNode } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { meetingQueryKeys, type Match } from '@/api/meetings';
import { queryKeys } from '@/api/queryClient';
import type { FirstHirePlan, FirstHireStatus, JobSeekerHome, PaymentsView, ProfileKind, ProfileSummary } from '@/api/types';
import { useI18n } from '@/i18n';
import type { PaymentSummary } from '@/verify/types';
import { t2 } from '../i18n';
import { formatDateKey, formatDayIst, formatTimeIst } from '../i18n/format';
import { rich } from '../i18n/rich';
import { useNav, useParams } from '../nav';
import { Between, Btn, C, Card, Col, DL, Header, Icon, Li, List, Note, NOTE_FG, Pill, Row, Screen, Side, Txt, ic, type Tone } from '../ui';
import { ErrorBody, LoadingBody, PAY_OFF_TEXT, amountText, isBusinessOwner, useMyProfile } from './accountParts';
import { bizProblem } from './bizParts';
import { Numbered, PayingTo, ResultHead } from './designForms';
import { kindOf } from './LiveJ9Verify';
import { PositionTerms } from './matchParts';
import { AskedPayment, PayingFor, UpiCard, isPaymentsOff, useMeetingsOn, usePaySwitch } from './payParts';
import { paymentWords } from './paymentWords';

/**
 * The payment page, connected: what the server has really asked for, and nothing else.
 * - Nothing asked: it says so calmly, and when a payment comes. Nobody is ever invited to pay before a match, whatever
 *   the switches say.
 * - Job seeker: "Confirm your interview", only when an interview waits for the fee (GET …/matches), when a request is open
 *   (GET …/payments), or when a payment is being checked or paid (`home.payment`). Paying itself is the server's own step
 *   in J9Verify (`?pay=1`), with its terms.
 * - Business (`?for=business`): the older first hire (GET …/first-hire), only for a request that is open or paid: the plan,
 *   the amount, where it stands and the refund rule with the server's own numbers. With paid interviews a business pays for
 *   each position after a match, under Hiring.
 * - One other payment the server already asked for (`?pay=<id>` of a "To pay" row in My payments), such as the hiring
 *   fee after a person is selected.
 *
 * Paying is switched on and off by the server (`usePaySwitch`). Off: the page only reads. No payment request is made, and
 * a UPI link or QR code the server may send for an open request is not shown. Either way a person who already paid can give
 * the UPI reference number, and "Paid" always comes from the server (Laboura's Finance team matches the money by hand),
 * never from a tap.
 */

// ------------------------------------------------------------------ shared

interface PayPageProps {
  title: string;
  sub?: string;
  /** Whose money it is: shown over a real payment. */
  payer?: ProfileSummary;
  children?: ReactNode;
  /** The page's own small button, to stand beside "Help". */
  second?: ReactNode;
}

function PayPage({ title, sub, payer, children, second }: PayPageProps) {
  const nav = useNav();
  return (
    <Screen testID="p1-pay-live" header={<Header back title={title} sub={sub} />}>
      {payer ? <PayingFor name={payer.displayName} code={payer.code} /> : null}
      {children}
      <Side>
        {second}
        <Btn label="Help" variant="line" onPress={() => nav.go('X2Help')} testID="p1-help" />
      </Side>
    </Screen>
  );
}

/** While paying is switched off, beside a payment that is really asked for: nothing is charged now. */
function PayOff() {
  return (
    <Note tone="info">
      <Txt v="note" color={NOTE_FG.info} testID="p1-pay-off">
        {PAY_OFF_TEXT}
      </Txt>
    </Note>
  );
}

function PaymentsButton({ kind }: { kind: ProfileKind }) {
  const nav = useNav();
  return <Btn label="See my payments" variant="line" onPress={() => nav.replace('Q1Payment', { for: kind })} testID="p1-list" />;
}

/** The server has asked for nothing: said calmly, with when a payment comes. `feePaise`: the server's interview fee. */
function NothingDue({ kind, feePaise = 0, children }: { kind: 'job_seeker' | 'business'; feePaise?: number; children?: ReactNode }) {
  const nav = useNav();
  const meetings = useMeetingsOn();
  const seeker = kind === 'job_seeker';
  return (
    <>
      <ResultHead
        tone="ok"
        d={ic.check}
        title="Nothing to pay now"
        body={seeker ? 'Looking at jobs and tapping Interested is free. You pay only when an interview is waiting for you.' : 'Looking at people and tapping Interested is free. You pay only after you and a person both say yes.'}
        testID="p1-none"
      />
      {meetings ? (
        <Numbered
          title="How it works"
          testID="p1-how"
          items={
            seeker
              ? [
                  { title: 'Look at jobs and tap Interested', body: 'It is free, for as many jobs as you like.' },
                  { title: 'A business says yes too', body: 'Then you pick a time for the interview.' },
                  {
                    title: 'Confirm your interview',
                    body: feePaise > 0 ? t2('Only now you pay the interview fee of {amount}, once, for up to 3 interviews. GST is included.', { amount: amountText(feePaise) }) : 'Only now you pay the interview fee, once, for up to 3 interviews.',
                  },
                ]
              : [
                  { title: 'Look at people and tap Interested', body: 'It is free, for as many people as you like.' },
                  { title: 'A person says yes too', body: 'You see it under Interviews and pick the times.' },
                  { title: 'Pay for that position', body: 'You see the price and choose before you pay.' },
                ]
          }
        />
      ) : (
        <Note tone="info">When there is something to pay, it shows here with the amount. Your receipts are under My payments.</Note>
      )}
      <Col gap={10}>
        {children}
        {meetings ? <Btn label={seeker ? 'See jobs' : 'Go to Interviews'} onPress={() => nav.go(seeker ? 'J3Jobs' : 'B5Hiring')} testID="p1-look" /> : null}
      </Col>
    </>
  );
}

// ------------------------------------------------------------------ job seeker

const FEE_STATE: Record<JobSeekerHome['payment']['status'], { pill: string; tone: Tone }> = {
  not_paid: { pill: 'Not paid yet', tone: 'amber' },
  confirming: { pill: 'Being checked', tone: 'blue' },
  paid: { pill: 'Paid', tone: 'green' },
};

/** The days that follow the payment, as the server reports them; null when it reports none to say. */
export function daysLine(g: JobSeekerHome['guarantee']): string | null {
  if (g.status === 'waiting_id') return t2('Your {n} days start when your ID check is done.', { n: g.totalDays });
  if (g.status === 'running' && g.endsOn) return t2('Your {n} days end on {date}.', { n: g.totalDays, date: formatDateKey(g.endsOn) });
  return null;
}

/** An interview that waits for this person's fee: they took a time, and the server says that the payment is still needed. */
export function interviewWaits(matches: readonly Match[]): boolean {
  return matches.some((m) => m.meeting?.state === 'accepted' && m.meeting.needs.payment);
}

type Due = PaymentsView['due'][number];

/** The payments the server is waiting for. Not read (or nobody may see them): the page goes on without them. */
function useDue(profileId: string, enabled: boolean) {
  const api = useCustomerApi();
  return useQuery({ queryKey: queryKeys.payments(profileId), queryFn: () => api.payments(profileId), enabled, refetchOnMount: 'always', retry: false });
}

/** What the interview fee pays for, the refund, and what comes before it: with the server's own amount and days. */
function AboutTheFee({ home }: { home: JobSeekerHome }) {
  const amount = amountText(home.payment.amountPaise);
  const idDone = home.steps.idCheck === 'done';
  return (
    <>
      <Numbered
        title="What the fee pays for"
        testID="p1-what"
        items={[
          { title: 'Your interview is fixed', body: 'You see the business, the time, the address and the way there.' },
          { title: 'Up to 3 interviews', body: 'You pay once. The next ones are in the same fee.' },
          { title: 'Help from our team', body: 'You can call Laboura about your interview from the app.' },
        ]}
      />
      <Note tone="ok">
        <Txt v="note" color={NOTE_FG.ok} testID="p1-promise">
          {rich('<b>Our promise.</b> If you go to your interviews and no business selects you in {days} days, your {amount} comes back.', { days: home.guarantee.totalDays, amount })}
        </Txt>
      </Note>
      <Card gap={12}>
        <Txt v="h2">Good to know before you pay</Txt>
        <List>
          <Li title="ID check" sub="It comes first, so you never pay before it is done." right={<Pill tone={idDone ? 'green' : 'grey'}>{idDone ? 'Done' : 'To do'}</Pill>} />
          <Li title="If you miss an interview without telling us" sub="The refund ends. If you cannot go, tell us before it starts." />
          <Li title="Laboura does not promise a job" sub="The business chooses, and the business pays your salary." last />
        </List>
      </Card>
    </>
  );
}

function JobSeekerPage({ profile, payId }: { profile: ProfileSummary; payId: string | null }) {
  const api = useCustomerApi();
  const nav = useNav();
  const pay = usePaySwitch();
  const meetings = useMeetingsOn();
  const profileId = profile.id;
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), refetchOnMount: 'always' });
  const js = home.data?.kind === 'job_seeker' ? home.data : null;
  const status = js?.payment.status ?? null;
  const asked = useDue(profileId, status !== null && status !== 'paid');
  // "Confirm your interview" opens this page: the server's own list says whether an interview waits for the fee.
  const matches = useQuery({ queryKey: meetingQueryKeys.matches(profileId), queryFn: () => api.matches(profileId), enabled: meetings && status === 'not_paid', refetchOnMount: 'always', retry: false });

  if (!js || status === null) return <PayPage title="Payments">{home.isError || home.data ? <ErrorBody error={home.error} onRetry={() => void home.refetch()} /> : <LoadingBody />}</PayPage>;
  // The interview fee has its own terms first; only a later payment (a balance) is paid from its own request.
  if (payId !== null && status === 'paid') return <OnePayment profile={profile} kind="job_seeker" payId={payId} />;

  const { amountPaise } = js.payment;
  // The request that is open now, whoever asked for it (the person in this app, or Laboura's team with a link).
  const request = asked.data?.due.find((d) => d.kind === 'job_seeker_fee') ?? null;
  const token = request?.payPageToken ?? null;
  const waits = matches.data ? interviewWaits(matches.data) : false;

  // Part of the fee is in and part is left: both as the server says them, and the rest is paid only from its own request.
  if (js.money?.state === 'first') {
    const { paidPaise, leftPaise, balanceRequest } = js.money;
    const days = daysLine(js.guarantee);
    return (
      <PayPage title="Your payment" payer={profile} second={<PaymentsButton kind="job_seeker" />}>
        <PayingTo title="Laboura fee" amount={null} pill={null} tone="green" testID="p1-fee">
          <Col gap={0}>
            <DL k="Paid" v={amountText(paidPaise)} />
            <DL k="Left to pay" v={amountText(leftPaise)} last />
          </Col>
          <Txt v="small" muted>
            You pay the rest when you get the job.
          </Txt>
          {days ? (
            <Txt v="small" muted testID="p1-days">
              {days}
            </Txt>
          ) : null}
        </PayingTo>
        {balanceRequest ? <Btn label={t2('Pay {amount} now', { amount: amountText(balanceRequest.amountPaise) })} onPress={() => nav.go('P1Pay', { pay: balanceRequest.paymentId })} testID="p1-balance" /> : null}
      </PayPage>
    );
  }

  if (status === 'not_paid' && !request && !waits) {
    if (asked.isLoading || matches.isLoading) return <PayPage title="Payments"><LoadingBody /></PayPage>;
    // Not known whether a request is open or an interview waits: never said that there is nothing to pay.
    const failed = [asked, matches].filter((q) => q.isError);
    if (failed.length > 0) return <PayPage title="Payments"><ErrorBody error={failed[0]?.error} onRetry={() => failed.forEach((q) => void q.refetch())} /></PayPage>;
    return (
      <PayPage title="Payments" second={<PaymentsButton kind="job_seeker" />}>
        <NothingDue kind="job_seeker" feePaise={amountPaise} />
      </PayPage>
    );
  }

  const amount = amountPaise > 0 ? amountText(amountPaise) : null;
  const days = status === 'paid' ? daysLine(js.guarantee) : null;
  const toPay = () => nav.go('J9Verify', { pay: '1' });
  const card = (
    <PayingTo title="Interview fee" sub="Paid once · GST included" amount={amount} {...FEE_STATE[status]} testID="p1-fee">
      {days ? (
        <Txt v="small" muted testID="p1-days">
          {days}
        </Txt>
      ) : null}
    </PayingTo>
  );
  if (status === 'paid') {
    return (
      <PayPage title="Your payment" payer={profile}>
        <ResultHead tone="ok" d={ic.check} title={amount ? t2('Paid {amount}', { amount }) : 'Paid'} body="Your receipt is under My payments." testID="p1-done" />
        {card}
        <Btn label="See my payments" onPress={() => nav.replace('Q1Payment', { for: 'job_seeker' })} testID="p1-list" />
      </PayPage>
    );
  }
  return (
    <PayPage
      title="Confirm your interview"
      sub={status === 'not_paid' && amount ? t2('Pay once · {amount}, GST included', { amount }) : undefined}
      payer={profile}
      second={status === 'confirming' && token === null ? <Btn label={home.isFetching ? 'Checking…' : 'Check again'} variant="line" disabled={home.isFetching} onPress={() => void home.refetch()} testID="p1-check" /> : null}
    >
      {card}
      {status === 'confirming' && token === null ? (
        <ResultHead tone="wait" d={ic.clock} title="Our team is checking your payment" body="Do not pay again. It shows as paid here once our team finds it in Laboura's bank." />
      ) : null}
      {status === 'not_paid' ? <AboutTheFee home={js} /> : null}
      {status === 'not_paid' && pay === 'on' ? (
        <>
          <Txt v="note">
            {"First come your permission, your selfie, your ID check and Laboura's terms, if they are not done yet. Then you see how to pay by UPI. It counts as paid only when our team finds the money in Laboura's bank."}
          </Txt>
          <Btn label="Confirm your interview" size="lg" onPress={toPay} testID="p1-go" />
        </>
      ) : null}
      {status === 'not_paid' && pay === 'off' ? <PayOff /> : null}
      {token !== null ? <AskedPayment token={token} profileId={profileId} canPay={false} onPay={pay === 'on' ? toPay : undefined} /> : null}
    </PayPage>
  );
}

// ------------------------------------------------------------------ one payment already asked for

/** What a hiring fee is worked out from, as the server sends it: "15% of ₹20,000", the tax, what is taken off. */
export function feeRows(s: PaymentSummary): { k: string; v: string }[] {
  const p = s.placement;
  if (!p) return [];
  const rows: { k: string; v: string }[] = [];
  if (p.candidateFirstName) rows.push({ k: 'Person', v: p.candidateFirstName });
  if (p.placementFeePaise) rows.push({ k: p.feePercent && p.agreedSalaryPaise ? t2('Fee, {percent}% of {pay}', { percent: p.feePercent, pay: amountText(p.agreedSalaryPaise) }) : 'Fee', v: amountText(p.placementFeePaise) });
  if (p.gstPaise) rows.push({ k: p.gstPercent ? t2('GST, {percent}%', { percent: p.gstPercent }) : 'GST', v: amountText(p.gstPaise) });
  if (p.firstHireCreditPaise) rows.push({ k: 'First hire fee already paid', v: `- ${amountText(p.firstHireCreditPaise)}` });
  if (p.paymentDueAt) rows.push({ k: 'Pay by', v: `${formatDayIst(p.paymentDueAt)}, ${formatTimeIst(p.paymentDueAt)}` });
  return rows;
}

/** A payment from "To pay" in My payments: the server's own request for it, in whatever state it is. */
function OnePayment({ profile, kind, payId }: { profile: ProfileSummary; kind: ProfileKind; payId: string }) {
  const nav = useNav();
  const pay = usePaySwitch();
  const profileId = profile.id;
  const list = useDue(profileId, true);
  const api = useCustomerApi();
  // A position's payment: the page must say what it buys. The server tells the plan on the position's own match.
  const asked = list.data?.due.find((d) => d.id === payId);
  const forPosition = asked?.kind === 'position_fee';
  const matches = useQuery({ queryKey: meetingQueryKeys.matches(profileId), queryFn: () => api.matches(profileId), enabled: forPosition, refetchOnMount: 'always' });
  const plans = new Set(matches.data?.flatMap((m) => (m.meeting?.position && !m.meeting.position.paid && m.meeting.position.totalPaise === asked?.amountPaise ? [m.meeting.position.plan] : [])));
  const plan = plans.size === 1 ? [...plans][0] : undefined;
  const toList = <PaymentsButton kind={kind} />;
  if (!list.data) return <PayPage title="Your payment">{list.isError ? <ErrorBody error={list.error} onRetry={() => void list.refetch()} /> : <LoadingBody />}</PayPage>;
  const due: Due | undefined = list.data.due.find((d) => d.id === payId);
  const paid = list.data.paid.find((p) => p.id === payId);
  if (paid) {
    return (
      <PayPage title="Your payment" payer={profile} second={toList}>
        <ResultHead tone="ok" d={ic.check} title={t2('Paid {amount}', { amount: amountText(paid.amountPaise) })} body="Your receipt is under My payments." />
        <PayingTo title={paymentWords(paid.kind)} amount={amountText(paid.amountPaise)} pill="Paid" tone="green" testID="p1-fee" />
      </PayPage>
    );
  }
  if (!due) {
    return (
      <PayPage title="Your payment" second={toList}>
        <ResultHead tone="ok" d={ic.check} title="Nothing to pay now" body="This payment is not waiting any more. Do not pay for it." testID="p1-gone" />
      </PayPage>
    );
  }
  return (
    <PayPage title="Your payment" payer={profile}>
      <PayingTo title={paymentWords(due.kind)} amount={amountText(due.amountPaise)} pill="Not paid yet" tone="amber" testID="p1-fee" />
      {pay === 'off' ? <PayOff /> : null}
      {plan ? <PositionTerms plan={plan} /> : null}
      {forPosition && !plan && !matches.isLoading ? (
        <>
          {matches.isError ? <ErrorBody error={matches.error} onRetry={() => void matches.refetch()} /> : null}
          <Btn label="Go to Interviews" onPress={() => nav.go('B5Hiring')} testID="p1-hiring" />
        </>
      ) : null}
      {due.payPageToken ? (
        <AskedPayment token={due.payPageToken} profileId={profileId} canPay={pay === 'on' && (!forPosition || plan !== undefined)}>
          {(summary) => {
            const rows = feeRows(summary);
            return rows.length > 0 ? (
              <Card gap={0} testID="p1-fee-rows">
                {rows.map((row, i) => (
                  <DL key={row.k} k={row.k} v={row.v} last={i === rows.length - 1} />
                ))}
              </Card>
            ) : null;
          }}
        </AskedPayment>
      ) : pay === 'off' ? null : (
        <Txt v="note" testID="p1-ask-help">Talk to Laboura in Help to know where this stands.</Txt>
      )}
      {toList}
    </PayPage>
  );
}

// ------------------------------------------------------------------ business

const PLAN_WORDS: Record<FirstHirePlan, string> = {
  starter: 'First hire, one fixed fee',
  guarantee: 'First hire with guarantee',
  full_at_selection: 'Pay when you select a person',
};

/** The server also says whether the plan was ever picked on purpose (`planChosen`, not in the client's type); an older server says nothing. */
export function planChosen(s: FirstHireStatus): boolean {
  return (s as FirstHireStatus & { planChosen?: boolean }).planChosen !== false;
}

/** The first hire fee before tax, and the tax added to it when the server has a rate: "₹499 + 18% GST". */
export function firstHireAmount(s: FirstHireStatus): string {
  return s.gstPercent > 0 ? t2('{amount} + {percent}% GST', { amount: amountText(s.firstHireFeePaise), percent: s.gstPercent }) : amountText(s.firstHireFeePaise);
}

/** What each plan gives, with the server's own numbers (the rules of the signed agreement today). */
export function planPoints(s: FirstHireStatus, plan: FirstHirePlan): string[] {
  if (plan === 'starter') {
    return [
      'One suitable person for your first vacancy',
      'No replacement, and no refund once the person is given',
      t2('The full fee back if no one is selected within {days} days (not if you turned down {n} suitable people)', { days: s.refund.days, n: s.refund.turnDowns }),
    ];
  }
  if (plan === 'guarantee') {
    return [
      t2(s.gstPercent > 0 ? "{fee}% of the first month's salary + {gst}% GST" : "{fee}% of the first month's salary", { fee: s.laterHireFeePercent, gst: s.gstPercent }),
      t2('Up to {n} free replacements if they leave within {days} days', { n: s.guarantee.freeReplacements, days: s.guarantee.windowDays }),
      t2('Full refund if we cannot replace within {days} days', { days: s.guarantee.searchDays }),
      t2('{amount} is paid first and counts toward the fee. The rest is paid when you select the person', { amount: amountText(s.firstHireFeePaise) }),
    ];
  }
  return ['Nothing is paid before you select a person'];
}

type Standing = 'paid' | 'sign_first' | 'not_asked' | 'at_selection' | 'waiting' | 'due';

/** Where the first hire fee stands, from the server's answer alone. */
export function firstHireStanding(s: FirstHireStatus): Standing {
  if (s.paid) return 'paid';
  if (!s.agreementSigned) return 'sign_first';
  if (!s.required) return 'not_asked';
  if (s.plan === 'full_at_selection') return 'at_selection';
  return s.payment?.status === 'pending' ? 'waiting' : 'due';
}

const STANDING_PILL: Record<Standing, { pill: string; tone: Tone }> = {
  paid: { pill: 'Paid', tone: 'green' },
  sign_first: { pill: 'Not due yet', tone: 'grey' },
  not_asked: { pill: 'Not asked', tone: 'grey' },
  at_selection: { pill: 'Nothing due now', tone: 'grey' },
  // An open request: asked for, and not seen at the bank. It does not say that anyone paid.
  waiting: { pill: 'Not paid yet', tone: 'amber' },
  due: { pill: 'Not paid yet', tone: 'amber' },
};

function Points({ points }: { points: readonly string[] }) {
  return (
    <Col gap={6}>
      {points.map((point) => (
        <Row key={point} gap={8} align="flex-start">
          <Icon d={ic.check} size={16} color={C.greenText} sw={2.6} />
          <Txt v="tiny" style={{ flex: 1 }}>
            {point}
          </Txt>
        </Row>
      ))}
    </Col>
  );
}

interface PlanPickProps {
  s: FirstHireStatus;
  busy: boolean;
  onPick: (plan: FirstHirePlan) => void;
}

/** The two plans to choose from (paying switched on, the owner, before the first person is selected). */
function PlanPick({ s, busy, onPick }: PlanPickProps) {
  const chosen = planChosen(s);
  return (
    <>
      <Txt v="lbl">Choose how you want your first hire</Txt>
      {(['starter', 'guarantee'] as const).map((plan) => {
        const on = chosen && s.plan === plan;
        return (
          <Pressable
            key={plan}
            onPress={busy || on ? undefined : () => onPick(plan)}
            disabled={busy}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, checked: on, disabled: busy }}
            accessibilityLabel={t2(PLAN_WORDS[plan])}
            style={[styles.plan, on ? styles.planOn : null]}
            testID={`p1-plan-${plan}`}
          >
            <Between>
              <Txt v="h2" style={{ flexShrink: 1 }}>
                {PLAN_WORDS[plan]}
              </Txt>
              {on ? <Pill tone="blue">Chosen</Pill> : null}
            </Between>
            <Points points={planPoints(s, plan)} />
          </Pressable>
        );
      })}
    </>
  );
}

function BusinessFee({ profile }: { profile: ProfileSummary }) {
  const api = useCustomerApi();
  const client = useQueryClient();
  const nav = useNav();
  const { t } = useI18n();
  const paySwitch = usePaySwitch();
  const payOn = paySwitch === 'on';
  const profileId = profile.id;
  const owner = isBusinessOwner(profile);
  const query = useQuery({
    queryKey: queryKeys.firstHire(profileId),
    queryFn: () => api.firstHire(profileId),
    // Always fresh on opening: signing the agreement just before changes what this page shows.
    refetchOnMount: 'always',
    // While a payment waits for the bank, look again every 15 seconds.
    refetchInterval: (q) => (payOn && q.state.data?.paid === false && q.state.data.payment?.status === 'pending' ? 15_000 : false),
  });
  const act = useMutation({
    mutationFn: async (action: 'pay' | FirstHirePlan): Promise<FirstHireStatus> => {
      // The last gate in the app: with paying switched off nothing here reaches the server (which refuses it too).
      if (!payOn) throw new Error('Paying is switched off');
      return action === 'pay' ? api.payFirstHire(profileId) : api.chooseFirstHirePlan(profileId, action);
    },
    onSuccess: (next) => {
      client.setQueryData(queryKeys.firstHire(profileId), next);
      void client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
      void client.invalidateQueries({ queryKey: queryKeys.payments(profileId) });
    },
    onError: (error) => {
      // Switched off meanwhile: read the switch again, so the page says so.
      if (isPaymentsOff(error)) void client.invalidateQueries({ queryKey: queryKeys.config });
    },
  });
  const waiting = query.data !== undefined && firstHireStanding(query.data) === 'waiting';
  const mayAsk = query.data !== undefined && firstHireStanding(query.data) === 'due';
  const asks = useDue(profileId, owner && (waiting || mayAsk));

  const s = query.data;
  if (!s) return <PayPage title="Payments">{query.isError ? <ErrorBody error={query.error} onRetry={() => void query.refetch()} /> : <LoadingBody />}</PayPage>;

  const standing = firstHireStanding(s);
  const request = asks.data?.due.find((d) => d.kind === 'first_hire') ?? null;
  // Only a request that is really open is shown as a fee. An agreement that names a fee is no request: a business pays after a match.
  const open = standing === 'waiting' || (standing === 'due' && request !== null);
  if (standing !== 'paid' && !open) {
    if (standing === 'due' && asks.isLoading) return <PayPage title="Payments"><LoadingBody /></PayPage>;
    return (
      <PayPage title="Payments" second={<PaymentsButton kind="business" />}>
        <NothingDue kind="business">
          {standing === 'sign_first' ? <Btn label="Photos and agreement" variant="sec2" onPress={() => nav.go('J9Verify', { for: 'business' })} testID="p1-sign" /> : null}
        </NothingDue>
      </PayPage>
    );
  }
  const asked = open ? (s.payment?.amountPaise ?? null) : null;
  // Paid: the amount of the payment itself, when the server sends it.
  const paidPaise = s.paid ? (s.payment?.amountPaise ?? null) : null;
  const pickable = payOn && owner && open && !s.planLocked;
  const chosen = planChosen(s);
  const qrSvg = standing === 'waiting' ? s.payment?.qrSvg : undefined;
  const refundBy = s.paid && s.refund.after && !s.firstPlacement ? formatDayIst(s.refund.after) : null;

  // The open request's own pay page (the server gives it to the owner only): its state, and where the UTR goes.
  const token = open ? (request?.payPageToken ?? null) : null;

  let pay: ReactNode = null;
  if (open && !owner) {
    pay = payOn ? (
      <Note tone="info">
        <Txt v="note" color={NOTE_FG.info} testID="p1-owner-only">
          Only the owner of the business can choose the first hire and pay for it.
        </Txt>
      </Note>
    ) : paySwitch === 'off' ? <PayOff /> : null;
  } else if (open && !payOn) {
    pay = paySwitch === 'loading' ? <LoadingBody /> : (
      <>
        <PayOff />
        {token ? <AskedPayment token={token} profileId={profileId} canPay={false} /> : null}
      </>
    );
  } else if (standing === 'waiting' && asks.isLoading) pay = <LoadingBody />;
  else if (token) pay = <AskedPayment token={token} profileId={profileId} canPay />;
  else if (open && s.payment && qrSvg) {
    pay = <UpiCard amountPaise={s.payment.amountPaise ?? s.firstHireFeePaise} qrSvg={qrSvg} upiUri={s.payment.upiUri ?? null} checking={query.isFetching} onCheck={() => void query.refetch()} />;
  } else if (open && !chosen) pay = <Txt v="note" testID="p1-choose-first">Choose one of the two first. Then you can pay.</Txt>;
  else if (open) {
    pay = <Btn label={act.isPending ? 'Please wait…' : t2('Pay {amount}', { amount: firstHireAmount(s) })} size="lg" disabled={act.isPending} onPress={() => act.mutate('pay')} testID="p1-pay" />;
  }

  return (
    <PayPage title={standing === 'paid' ? 'Your payment' : 'Your first hire fee'} payer={profile}>
      {standing === 'paid' ? <ResultHead tone="ok" d={ic.check} title={paidPaise === null ? 'Paid' : t2('Paid {amount}', { amount: amountText(paidPaise) })} body="Your receipt is under My payments." /> : null}
      <PayingTo title="First hire fee" amount={paidPaise === null ? firstHireAmount(s) : amountText(paidPaise)} {...STANDING_PILL[standing]} testID="p1-fee">
        <Col>
          <DL k="Your plan" v={chosen ? PLAN_WORDS[s.plan] : 'Not chosen yet'} last={asked === null} />
          {asked === null ? null : <DL k="Amount asked" v={amountText(asked)} last />}
        </Col>
      </PayingTo>

      {standing === 'paid' ? (
        <Note tone="ok">
          <Txt v="note" color={NOTE_FG.ok} testID="p1-paid">
            {[
              s.paidAt && !s.paidOutside ? t2('Paid on {date}.', { date: formatDayIst(s.paidAt) }) : t2('Paid to our team.'),
              refundBy ? t2('If no one is selected by {date}, you get the full fee back (not if you turned down {n} suitable people).', { date: refundBy, n: s.refund.turnDowns }) : null,
            ]
              .filter(Boolean)
              .join(' ')}
          </Txt>
        </Note>
      ) : null}
      {pickable ? <PlanPick s={s} busy={act.isPending} onPick={(plan) => act.mutate(plan)} /> : null}
      {open && !pickable && chosen ? (
        <Card variant="soft" testID="p1-plan-now">
          <Txt v="h2">What this plan gives</Txt>
          <Points points={planPoints(s, s.plan)} />
          {s.planLocked ? <Txt v="tiny" muted>Your first person is already selected, so the plan is fixed.</Txt> : null}
        </Card>
      ) : null}

      {act.isError ? (
        <Note tone="bad">
          <Txt v="note" color={NOTE_FG.bad} testID="p1-error">
            {bizProblem(t, act.error)}
          </Txt>
        </Note>
      ) : null}
      {pay}
    </PayPage>
  );
}

// ------------------------------------------------------------------ the page

export default function LiveP1Pay() {
  const params = useParams();
  const kind = kindOf(params.for);
  const payId = params.pay ?? null;
  const mine = useMyProfile(kind);

  if (mine.error) return <PayPage title="Payments"><ErrorBody error={mine.error} onRetry={mine.retry} /></PayPage>;
  if (!mine.profile) return <PayPage title="Payments"><LoadingBody /></PayPage>;
  if (kind === 'job_seeker') return <JobSeekerPage profile={mine.profile} payId={payId} />;
  if (kind === 'business' && payId !== null && isBusinessOwner(mine.profile)) return <OnePayment profile={mine.profile} kind="business" payId={payId} />;
  if (kind === 'business') return <BusinessFee profile={mine.profile} />;
  return (
    <PayPage title="Payments">
      <ResultHead tone="ok" d={ic.check} title="Nothing to pay now" body="There is nothing to pay here. The money for your referrals is under Payouts." testID="p1-partner" />
    </PayPage>
  );
}

const styles = StyleSheet.create({
  plan: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 2, borderColor: C.line, backgroundColor: C.white },
  planOn: { borderColor: C.blue, backgroundColor: C.soft },
});
