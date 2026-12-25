import { useState, type ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { FirstHirePayment, FirstHirePlan, FirstHireStatus, JobSeekerHome, ProfileSummary } from '@/api/types';
import { useI18n } from '@/i18n';
import { isPayOn } from '../connected';
import { t2 } from '../i18n';
import { formatDateKey, formatDayIst } from '../i18n/format';
import { useNav, useParams } from '../nav';
import { Between, Btn, C, Card, Col, DL, Header, Icon, Note, NOTE_FG, Pill, Row, Screen, Txt, ic, type Tone } from '../ui';
import { AskForCall, ErrorBody, LoadingBody, PAY_OFF_TEXT, amountText, isBusinessOwner, useMyProfile } from './accountParts';
import { bizProblem } from './bizParts';
import { kindOf } from './LiveJ9Verify';

/**
 * "Pay the fee", connected: what is due, from the server only.
 * - Job seeker: the amount and where the payment stands (`home.payment`). Paying itself is the server's own step
 *   in "Finish your sign-up" (J9Verify), with its terms.
 * - Business (`?for=business`): the first hire (GET …/first-hire): the plan, the amount, where it stands and the
 *   refund rule with the server's own numbers.
 *
 * Paying is switched off unless `isPayOn()`: the page then only reads. No payment request is made, and a UPI link or
 * QR code the server may send for an open request is not shown. Switched on, the business's owner chooses the plan and
 * pays by UPI as in the present First hire screen. "Paid" always comes from the server, never from a tap.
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
  confirming: { pill: 'Waiting for the bank', tone: 'blue' },
  paid: { pill: 'Paid', tone: 'green' },
};

/** The days that follow the payment, as the server reports them; null when it reports none to say. */
export function daysLine(g: JobSeekerHome['guarantee']): string | null {
  if (g.status === 'waiting_id') return t2('Your {n} days start when your ID check is done.', { n: g.totalDays });
  if (g.status === 'running' && g.endsOn) return t2('Your {n} days end on {date}.', { n: g.totalDays, date: formatDateKey(g.endsOn) });
  return null;
}

function JobSeekerFee({ profileId }: { profileId: string }) {
  const api = useCustomerApi();
  const nav = useNav();
  const payOn = isPayOn();
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), refetchOnMount: 'always' });
  const js = home.data?.kind === 'job_seeker' ? home.data : null;
  if (!js) return home.isError || home.data ? <ErrorBody error={home.error} onRetry={() => void home.refetch()} /> : <LoadingBody />;
  const { status, amountPaise } = js.payment;
  const days = status === 'paid' ? daysLine(js.guarantee) : null;
  return (
    <>
      <FeeCard title="Registration fee" amount={amountPaise > 0 ? amountText(amountPaise) : null} {...FEE_STATE[status]}>
        {days ? (
          <Txt v="small" muted testID="p1-days">
            {days}
          </Txt>
        ) : null}
      </FeeCard>
      {status === 'confirming' ? (
        <>
          <Note tone="warn">{"Do not pay again. It shows as paid here once Laboura's bank confirms it."}</Note>
          <Btn label={home.isFetching ? 'Checking…' : 'Check again'} variant="line" disabled={home.isFetching} onPress={() => void home.refetch()} testID="p1-check" />
        </>
      ) : null}
      {status === 'not_paid' && payOn ? (
        <>
          <Txt v="note">
            {"First come your permission, your selfie and Laboura's terms, if they are not done yet. Then you see how to pay by UPI. It counts as paid only when Laboura's bank confirms it."}
          </Txt>
          <Btn label="Go to the payment" size="lg" onPress={() => nav.go('J9Verify')} testID="p1-go" />
        </>
      ) : null}
      {status === 'not_paid' && !payOn ? <PayOff profileId={profileId} /> : null}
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

interface UpiPayProps {
  payment: FirstHirePayment;
  qrSvg: string;
  amount: string;
  checking: boolean;
  onCheck: () => void;
}

/** The server's own UPI request: its QR code and its link. Opening the UPI app changes nothing here; the bank does. */
function UpiPay({ payment, qrSvg, amount, checking, onCheck }: UpiPayProps) {
  const [noUpiApp, setNoUpiApp] = useState(false);
  const { upiUri } = payment;
  const open = async (uri: string) => {
    setNoUpiApp(false);
    try {
      await Linking.openURL(uri);
    } catch {
      setNoUpiApp(true);
    }
  };
  return (
    <Card variant="focus" gap={12} testID="p1-qr">
      <Txt v="h2" center>
        {t2('Scan to pay {amount}', { amount })}
      </Txt>
      <View style={styles.qr} accessible accessibilityLabel={t2('UPI QR code for {amount}', { amount })}>
        <SvgXml xml={qrSvg} width={220} height={220} />
      </View>
      {upiUri ? <Btn label="Pay with a UPI app" onPress={() => void open(upiUri)} testID="p1-upi" /> : null}
      {noUpiApp ? <Note tone="warn">No UPI app opened. Scan the QR code from another phone.</Note> : null}
      <Txt v="note" center testID="p1-waiting">
        Waiting for the bank. If you have paid, do not pay again: it shows here once the bank confirms it.
      </Txt>
      <Btn label={checking ? 'Checking…' : 'Check again'} variant="line" disabled={checking} onPress={onCheck} testID="p1-check" />
    </Card>
  );
}

function BusinessFee({ profile }: { profile: ProfileSummary }) {
  const api = useCustomerApi();
  const client = useQueryClient();
  const nav = useNav();
  const { t } = useI18n();
  const payOn = isPayOn();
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
      // The last gate: with paying switched off nothing here reaches the server.
      if (!isPayOn()) throw new Error('Paying is switched off');
      return action === 'pay' ? api.payFirstHire(profileId) : api.chooseFirstHirePlan(profileId, action);
    },
    onSuccess: (next) => {
      client.setQueryData(queryKeys.firstHire(profileId), next);
      void client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
      void client.invalidateQueries({ queryKey: queryKeys.payments(profileId) });
    },
  });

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

  let pay: ReactNode = null;
  if (open && payOn && !owner) {
    pay = (
      <Note tone="info">
        <Txt v="note" color={NOTE_FG.info} testID="p1-owner-only">
          Only the owner of the business can choose the first hire and pay for it.
        </Txt>
      </Note>
    );
  } else if (open && !payOn) pay = <PayOff profileId={profileId} />;
  else if (open && s.payment && qrSvg) {
    pay = <UpiPay payment={s.payment} qrSvg={qrSvg} amount={asked === null ? firstHireAmount(s) : amountText(asked)} checking={query.isFetching} onCheck={() => void query.refetch()} />;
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
  const kind = kindOf(useParams().for);
  const mine = useMyProfile(kind);

  let body: ReactNode;
  if (mine.error) body = <ErrorBody error={mine.error} onRetry={mine.retry} />;
  else if (!mine.profile) body = <LoadingBody />;
  else if (kind === 'job_seeker') body = <JobSeekerFee profileId={mine.profile.id} />;
  else if (kind === 'business') body = <BusinessFee profile={mine.profile} />;
  else body = <Txt v="note" testID="p1-partner">There is nothing to pay here. The money for your referrals is under Payouts.</Txt>;

  return (
    <Screen testID="p1-pay-live" header={<Header back title={kind === 'business' ? 'Your first hire fee' : 'Your fee'} />}>
      {body}
      {mine.profile ? <Btn label="Help" variant="line" onPress={() => nav.go('X2Help')} testID="p1-help" /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  plan: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 2, borderColor: C.line, backgroundColor: C.white },
  planOn: { borderColor: C.blue, backgroundColor: C.soft },
  qr: { alignItems: 'center', paddingVertical: 8 },
});
