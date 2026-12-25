import type { ReactNode } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { FirstHirePlan, FirstHireStatus, JobSeekerHome, PaymentsView, ProfileKind, ProfileSummary } from '@/api/types';
import { useI18n } from '@/i18n';
import type { PaymentSummary } from '@/verify/types';
import { t2 } from '../i18n';
import { formatDateKey, formatDayIst, formatTimeIst } from '../i18n/format';
import { useNav, useParams } from '../nav';
import { Between, Btn, C, Card, Col, DL, Header, Icon, Note, NOTE_FG, Pill, Row, Screen, Txt, ic, type Tone } from '../ui';
import { AskForCall, ErrorBody, LoadingBody, PAY_OFF_TEXT, amountText, isBusinessOwner, useMyProfile } from './accountParts';
import { bizProblem } from './bizParts';
import { kindOf } from './LiveJ9Verify';
import { AskedPayment, PayingFor, UpiCard, isPaymentsOff, usePaySwitch } from './payParts';
import { paymentWords } from './paymentWords';

/**
 * "Pay the fee", connected: what is due, from the server only.
 * - Job seeker: the amount and where the payment stands (`home.payment`). Paying itself is the server's own step
 *   in "Finish your sign-up" (J9Verify), with its terms.
 * - Business (`?for=business`): the first hire (GET …/first-hire): the plan, the amount, where it stands and the
 *   refund rule with the server's own numbers.
 * - One other payment the server already asked for (`?pay=<id>` of a "To pay" row in My payments), such as the hiring
 *   fee after a person is selected.
 *
 * Paying is switched on and off by the server (`usePaySwitch`). Off: the page only reads. No payment request is made, and
 * a UPI link or QR code the server may send for an open request is not shown. On, the business's owner chooses the plan
 * and pays by UPI. Either way a person who already paid can give the UPI reference number, and "Paid" always comes from
 * the server (Laboura's Finance team matches the money by hand), never from a tap.
 */

// ------------------------------------------------------------------ shared

/** While paying is switched off: says so, and offers a real call back and Help. */
function PayOff({ profileId }: { profileId: string }) {
  return (
    <>
      <Note tone="info">
        <Txt v="note" color={NOTE_FG.info} testID="p1-pay-off">
          {PAY_OFF_TEXT}
        </Txt>
      </Note>
      <AskForCall profileId={profileId} topic="payment" testID="p1-call" />
    </>
  );
}

function FeeCard({ title, amount, pill, tone, children }: { title: string; amount: string | null; pill: string | null; tone: Tone; children?: ReactNode }) {
  return (
    <Card variant="lift" gap={8} testID="p1-fee">
      <Between>
        <Txt v="h2" style={{ flexShrink: 1 }}>
          {title}
        </Txt>
        {pill ? <Pill tone={tone}>{pill}</Pill> : null}
      </Between>
      {amount ? <Txt v="big">{amount}</Txt> : null}
      {children}
    </Card>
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

type Due = PaymentsView['due'][number];

/** The payments the server is waiting for. Not read (or nobody may see them): the page goes on without them. */
function useDue(profileId: string, enabled: boolean) {
  const api = useCustomerApi();
  return useQuery({ queryKey: queryKeys.payments(profileId), queryFn: () => api.payments(profileId), enabled, refetchOnMount: 'always', retry: false });
}

function JobSeekerFee({ profileId, home }: { profileId: string; home: { data: JobSeekerHome; isFetching: boolean; refetch: () => unknown } }) {
  const nav = useNav();
  const pay = usePaySwitch();
  const { status, amountPaise } = home.data.payment;
  const asked = useDue(profileId, status !== 'paid');
  // The request that is open now, whoever asked for it (the person in this app, or Laboura's team with a link).
  const token = asked.data?.due.find((d) => d.kind === 'job_seeker_fee')?.payPageToken ?? null;
  const days = status === 'paid' ? daysLine(home.data.guarantee) : null;
  const toPay = () => nav.go('J9Verify', { pay: '1' });
  return (
    <>
      <FeeCard title="Interview fee" amount={amountPaise > 0 ? amountText(amountPaise) : null} {...FEE_STATE[status]}>
        {days ? (
          <Txt v="small" muted testID="p1-days">
            {days}
          </Txt>
        ) : null}
      </FeeCard>
      {status === 'confirming' && token === null ? (
        <>
          <Note tone="warn">{"Do not pay again. It shows as paid here once our team finds it in Laboura's bank."}</Note>
          <Btn label={home.isFetching ? 'Checking…' : 'Check again'} variant="line" disabled={home.isFetching} onPress={() => void home.refetch()} testID="p1-check" />
        </>
      ) : null}
      {status === 'not_paid' && pay === 'on' ? (
        <>
          <Txt v="note">
            {"First come your permission, your selfie, your ID check and Laboura's terms, if they are not done yet. Then you see how to pay by UPI. It counts as paid only when our team finds the money in Laboura's bank."}
          </Txt>
          <Btn label="Go to the payment" size="lg" onPress={toPay} testID="p1-go" />
        </>
      ) : null}
      {status === 'not_paid' && pay === 'off' ? <PayOff profileId={profileId} /> : null}
      {status !== 'paid' && token !== null ? <AskedPayment token={token} profileId={profileId} canPay={false} onPay={pay === 'on' ? toPay : undefined} /> : null}
    </>
  );
}

function JobSeekerBody({ profileId, payId }: { profileId: string; payId: string | null }) {
  const api = useCustomerApi();
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), refetchOnMount: 'always' });
  const js = home.data?.kind === 'job_seeker' ? home.data : null;
  if (!js) return home.isError || home.data ? <ErrorBody error={home.error} onRetry={() => void home.refetch()} /> : <LoadingBody />;
  // The registration fee has its own terms first; only a later payment (a balance) is paid from its own request.
  if (payId !== null && js.payment.status === 'paid') return <OnePayment profileId={profileId} kind="job_seeker" payId={payId} />;
  return <JobSeekerFee profileId={profileId} home={{ data: js, isFetching: home.isFetching, refetch: home.refetch }} />;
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

function OneFee({ due }: { due: Due }) {
  return <FeeCard title={paymentWords(due.kind)} amount={amountText(due.amountPaise)} pill="Not paid yet" tone="amber" />;
}

/** A payment from "To pay" in My payments: the server's own request for it, in whatever state it is. */
function OnePayment({ profileId, kind, payId }: { profileId: string; kind: ProfileKind; payId: string }) {
  const nav = useNav();
  const pay = usePaySwitch();
  const list = useDue(profileId, true);
  if (!list.data) return list.isError ? <ErrorBody error={list.error} onRetry={() => void list.refetch()} /> : <LoadingBody />;
  const due = list.data.due.find((d) => d.id === payId);
  const paid = list.data.paid.find((p) => p.id === payId);
  const toList = <Btn label="See my payments" variant="line" onPress={() => nav.replace('Q1Payment', { for: kind })} testID="p1-list" />;
  if (paid) {
    return (
      <>
        <FeeCard title={paymentWords(paid.kind)} amount={amountText(paid.amountPaise)} pill="Paid" tone="green" />
        {toList}
      </>
    );
  }
  if (!due) {
    return (
      <>
        <Txt v="note" testID="p1-gone">
          This payment is not waiting any more. Do not pay for it.
        </Txt>
        {toList}
      </>
    );
  }
  return (
    <>
      <OneFee due={due} />
      {pay === 'off' ? <PayOff profileId={profileId} /> : null}
      {due.payPageToken ? (
        <AskedPayment token={due.payPageToken} profileId={profileId} canPay={pay === 'on'}>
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
        <AskForCall profileId={profileId} topic="payment" testID="p1-call" />
      )}
      {toList}
    </>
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
  const asks = useDue(profileId, owner && waiting);

  const s = query.data;
  if (!s) return query.isError ? <ErrorBody error={query.error} onRetry={() => void query.refetch()} /> : <LoadingBody />;

  const standing = firstHireStanding(s);
  const open = standing === 'due' || standing === 'waiting';
  const asked = open ? (s.payment?.amountPaise ?? null) : null;
  // Paid: the amount of the payment itself, when the server sends it.
  const paidPaise = s.paid ? (s.payment?.amountPaise ?? null) : null;
  const pickable = payOn && owner && open && !s.planLocked;
  const chosen = planChosen(s);
  const qrSvg = standing === 'waiting' ? s.payment?.qrSvg : undefined;
  const refundBy = s.paid && s.refund.after && !s.firstPlacement ? formatDayIst(s.refund.after) : null;

  // The open request's own pay page (the server gives it to the owner only): its state, and where the UTR goes.
  const token = standing === 'waiting' ? (asks.data?.due.find((d) => d.kind === 'first_hire')?.payPageToken ?? null) : null;

  let pay: ReactNode = null;
  if (open && !owner) {
    pay = payOn ? (
      <Note tone="info">
        <Txt v="note" color={NOTE_FG.info} testID="p1-owner-only">
          Only the owner of the business can choose the first hire and pay for it.
        </Txt>
      </Note>
    ) : paySwitch === 'off' ? <PayOff profileId={profileId} /> : null;
  } else if (open && !payOn) {
    pay = paySwitch === 'loading' ? <LoadingBody /> : (
      <>
        <PayOff profileId={profileId} />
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
    <>
      <FeeCard title="First hire fee" amount={standing === 'not_asked' || standing === 'at_selection' ? null : paidPaise === null ? firstHireAmount(s) : amountText(paidPaise)} {...STANDING_PILL[standing]}>
        {standing === 'not_asked' ? null : <DL k="Your plan" v={chosen ? PLAN_WORDS[s.plan] : 'Not chosen yet'} last={asked === null} />}
        {asked === null ? null : <DL k="Amount asked" v={amountText(asked)} last />}
      </FeeCard>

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
      {standing === 'sign_first' ? (
        <>
          <Txt v="note">The owner signs the business agreement first. The fee comes after it.</Txt>
          <Btn label="Photos and agreement" onPress={() => nav.go('J9Verify', { for: 'business' })} testID="p1-sign" />
        </>
      ) : null}
      {standing === 'not_asked' ? <Txt v="note">Your agreement does not ask for this fee. Our team can tell you about your next hires.</Txt> : null}
      {standing === 'at_selection' ? <Txt v="note">Nothing is due now. The fee is asked when you select a person.</Txt> : null}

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
    </>
  );
}

// ------------------------------------------------------------------ the page

export default function LiveP1Pay() {
  const nav = useNav();
  const params = useParams();
  const kind = kindOf(params.for);
  const payId = params.pay ?? null;
  const mine = useMyProfile(kind);

  let body: ReactNode;
  if (mine.error) body = <ErrorBody error={mine.error} onRetry={mine.retry} />;
  else if (!mine.profile) body = <LoadingBody />;
  else if (kind === 'job_seeker') body = <JobSeekerBody profileId={mine.profile.id} payId={payId} />;
  else if (kind === 'business' && payId !== null && isBusinessOwner(mine.profile)) body = <OnePayment profileId={mine.profile.id} kind="business" payId={payId} />;
  else if (kind === 'business') body = <BusinessFee profile={mine.profile} />;
  else body = <Txt v="note" testID="p1-partner">There is nothing to pay here. The money for your referrals is under Payouts.</Txt>;

  return (
    <Screen testID="p1-pay-live" header={<Header back title={kind === 'business' && payId === null ? 'Your first hire fee' : 'Your fee'} />}>
      {mine.profile && kind !== 'referral_partner' ? <PayingFor name={mine.profile.displayName} code={mine.profile.code} /> : null}
      {body}
      {mine.profile ? <Btn label="Help" variant="line" onPress={() => nav.go('X2Help')} testID="p1-help" /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  plan: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 2, borderColor: C.line, backgroundColor: C.white },
  planOn: { borderColor: C.blue, backgroundColor: C.soft },
});
