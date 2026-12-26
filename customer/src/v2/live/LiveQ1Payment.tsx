import type { ReactNode } from 'react';
import { Linking } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { PaymentsView, ProfileKind, ProfileSummary } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { routes } from '@/navigation/routes';
import { useCompany } from '@/screens/shared/useCompany';
import { openSecureSheet } from '@/sheet/openSheet';
import { t2, t2Join } from '../i18n';
import { formatStampIst } from '../i18n/format';
import { useNav, useParams } from '../nav';
import { Btn, Card, Col, Header, Icon, Li, List, Note, NOTE_FG, Pill, Row, Screen, Sec, Tile, Txt, ic, tileFg, type Tone } from '../ui';
import { ErrorBody, LoadingBody, PAY_OFF_TEXT, amountText, isBusinessOwner, useMyProfile } from './accountParts';
import { CompanyHead, ResultHead } from './designForms';
import { kindOf } from './LiveJ9Verify';
import { PayoutForm } from './PayoutForm';
import { useMeetingsOn, usePaySwitch } from './payParts';
import { paymentWords } from './paymentWords';

/**
 * "My payments", connected (GET /me/profiles/:id/payments): what is due, what was paid with its receipt, the
 * refunds, and where refunds go. For a job seeker, and for the owner of a business (`?for=business`); the
 * server shows a business's payments to nobody else. A partner pays nothing: their money is under Payouts.
 * With nothing due and nothing paid it says so calmly, and says no word about a fee.
 * Nothing is paid here: a payment that is due leads to the fee page, which shows how to pay it (when paying is switched
 * on) and takes the UPI reference number of a payment already made.
 */

type Paid = PaymentsView['paid'][number];
type Refund = PaymentsView['refunds'][number];

/** "12 Dec 2026" (India time); null when the server sent no date or one that cannot be read. */
function dateOf(iso: string | null | undefined): string | null {
  if (!iso || Number.isNaN(new Date(iso).getTime())) return null;
  return formatStampIst(iso).split(',')[0] ?? null;
}

/** How it was paid, from the server's code ("upi_direct"). */
const METHOD_WORDS: Readonly<Record<string, string>> = { upi: 'UPI', upi_direct: 'UPI', gateway_card: 'card', cash: 'cash', bank_transfer: 'bank transfer', other: 'outside the app' };

/** "12 Dec 2026 · UPI · ref. ending 4821": only what the server sent. */
export function paidLine(p: Pick<Paid, 'paidAt' | 'method' | 'referenceLast4'>): string {
  const method = p.method ? t2(METHOD_WORDS[p.method] ?? p.method.replace(/_/g, ' ')) : null;
  return [dateOf(p.paidAt), method, p.referenceLast4 ? t2('ref. ending {last4}', { last4: p.referenceLast4 }) : null].filter(Boolean).join(' · ');
}

/** Where a refund stands, from the server's status. */
export function refundWords(r: Pick<Refund, 'status' | 'dueBy' | 'paidAt' | 'referenceLast4'>): { pill: string; tone: Tone; line: string } {
  if (r.status === 'paid') {
    const day = dateOf(r.paidAt);
    return { pill: 'Paid back', tone: 'green', line: [day ? t2('Paid on {date}', { date: day }) : null, r.referenceLast4 ? t2('ref. ending {last4}', { last4: r.referenceLast4 }) : null].filter(Boolean).join(' · ') };
  }
  const by = dateOf(r.dueBy);
  const line = by ? t2('Expected by {date}', { date: by }) : 'Our team is working on it';
  return r.status === 'approved' ? { pill: 'Being sent', tone: 'blue', line } : { pill: 'Due to you', tone: 'amber', line };
}

/** A receipt or invoice: Laboura's own page in the secure sheet, else the browser (as the present Payments screen opens it). */
async function openPage(url: string): Promise<void> {
  try {
    await openSecureSheet(url);
  } catch {
    await Linking.openURL(url).catch(() => undefined);
  }
}

/** The coloured square in front of a row of money. */
function MoneyTile({ tone, d }: { tone: Tone; d: string }) {
  return (
    <Tile small tone={tone}>
      <Icon d={d} size={18} color={tileFg(tone)} sw={2.4} />
    </Tile>
  );
}

function PaidList({ paid, kind, onReceipt }: { paid: readonly Paid[]; kind: ProfileKind; onReceipt: (paymentId: string) => void }) {
  if (kind === 'job_seeker') {
    return (
      <List>
        {paid.map((p, i) => (
          <Li
            key={p.id}
            left={<MoneyTile tone="green" d={ic.check} />}
            title={paymentWords(p.kind)}
            sub={t2Join([paidLine(p), 'Tap for the receipt'], ' · ')}
            right={<Txt v="money">{amountText(p.amountPaise)}</Txt>}
            chevron
            last={i === paid.length - 1}
            onPress={() => onReceipt(p.id)}
            testID={`q1-paid-${p.id}`}
          />
        ))}
      </List>
    );
  }
  return (
    <>
      {paid.map((p) => {
        const { receiptUrl, invoiceUrl } = p;
        return (
          <Card key={p.id} gap={6} testID={`q1-paid-${p.id}`}>
            <Row gap={12}>
              <MoneyTile tone="green" d={ic.check} />
              <Col grow gap={2}>
                <Txt v="small" w={700}>{paymentWords(p.kind)}</Txt>
                <Txt v="tiny" muted>{paidLine(p)}</Txt>
              </Col>
              <Txt v="money">{amountText(p.amountPaise)}</Txt>
            </Row>
            {receiptUrl || invoiceUrl ? (
              <Row wrap gap={8}>
                {receiptUrl ? <Btn label="Receipt" variant="line" size="sm" onPress={() => void openPage(receiptUrl)} testID={`q1-receipt-${p.id}`} /> : null}
                {invoiceUrl ? <Btn label="Invoice" variant="line" size="sm" onPress={() => void openPage(invoiceUrl)} testID={`q1-invoice-${p.id}`} /> : null}
              </Row>
            ) : null}
          </Card>
        );
      })}
    </>
  );
}

/** Who the money goes to: only when the server names the registered company. */
function Company() {
  const company = useCompany();
  if (!company.cin && !company.registeredOffice) return null;
  return (
    <Card testID="q1-company">
      <CompanyHead />
    </Card>
  );
}

function Payments({ profile, kind }: { profile: ProfileSummary; kind: ProfileKind }) {
  const api = useCustomerApi();
  const router = useRouter();
  const nav = useNav();
  const { activeProfile, setActiveProfileId } = useAuth();
  const paySwitch = usePaySwitch();
  const meetings = useMeetingsOn();
  // With codes on, the person saves the place for a refund here; before that the team does it on a call.
  const codes = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config() }).data?.pinNeedsCode === true;
  const query = useQuery({ queryKey: queryKeys.payments(profile.id), queryFn: () => api.payments(profile.id), refetchOnMount: 'always' });
  const data = query.data;

  // The receipt screen shows the profile that is open now, so this one is opened first.
  const openReceipt = (paymentId: string) => {
    if (activeProfile?.id !== profile.id) setActiveProfileId(profile.id);
    router.push(routes.receipt(paymentId));
  };

  if (!data) return query.isError ? <ErrorBody error={query.error} onRetry={() => void query.refetch()} /> : <LoadingBody />;
  const details = data.payoutDetails;
  const firstHire = !meetings && [...data.due, ...data.paid].some((p) => p.kind === 'first_hire');
  return (
    <>
      {data.due.length > 0 ? (
        <>
          <Sec title="To pay" />
          <List>
            {data.due.map((d, i) => (
              <Li
                key={d.id}
                left={<MoneyTile tone="amber" d={ic.clock} />}
                title={paymentWords(d.kind)}
                sub={paySwitch === 'on' ? 'Not paid yet · Tap to pay by UPI' : 'Not paid yet · Tap to see it'}
                chevron
                onPress={() => nav.go('P1Pay', { for: kind, ...(d.kind === 'first_hire' ? {} : { pay: d.id }) })}
                right={<Txt v="money">{amountText(d.amountPaise)}</Txt>}
                last={i === data.due.length - 1}
                testID={`q1-due-${d.id}`}
              />
            ))}
          </List>
          {paySwitch !== 'off' ? null : (
            <Note tone="info">
              <Txt v="note" color={NOTE_FG.info} testID="q1-pay-off">
                {PAY_OFF_TEXT}
              </Txt>
            </Note>
          )}
        </>
      ) : null}

      {data.paid.length > 0 ? (
        <>
          <Sec title="Paid" />
          <PaidList paid={data.paid} kind={kind} onReceipt={openReceipt} />
        </>
      ) : null}
      {data.due.length === 0 && data.paid.length === 0 ? (
        <ResultHead tone="ok" d={ic.check} title="Nothing to pay now" body="No payments yet. When you pay something, it shows here with its receipt." testID="q1-paid-none" />
      ) : null}

      {data.refunds.length > 0 ? (
        <>
          <Sec title="Refunds" />
          <List>
            {data.refunds.map((r, i) => {
              const words = refundWords(r);
              return (
                <Li
                  key={r.id}
                  left={<MoneyTile tone={words.tone} d={ic.rupee} />}
                  title={amountText(r.amountPaise)}
                  sub={words.line || undefined}
                  right={<Pill tone={words.tone}>{words.pill}</Pill>}
                  last={i === data.refunds.length - 1}
                  testID={`q1-refund-${r.id}`}
                />
              );
            })}
          </List>
        </>
      ) : null}

      <Sec title="Where a refund is sent" />
      <List>
        {details ? (
          <Li left={<MoneyTile tone="blue" d={ic.rupee} />} title={`${details.type === 'bank' ? t2('Bank account') : 'UPI'} · ${details.masked}`} sub="From Laboura's records" last testID="q1-payout" />
        ) : (
          <Li left={<MoneyTile tone="grey" d={ic.rupee} />} title="Not added yet" sub={codes ? 'Add it here, so a refund can reach you.' : 'Adding it needs a code that this app cannot send yet. Our team can help you from Help.'} last testID="q1-payout" />
        )}
      </List>
      {codes ? <PayoutForm profileId={profile.id} onSaved={() => void query.refetch()} /> : null}

      {data.paid.length > 0 || data.due.length > 0 ? <Company /> : null}
      {/* A business sees its first hire page only when the server has a payment for it: with paid interviews it pays under Hiring. */}
      {kind === 'business' && !firstHire ? null : <Btn label={kind === 'business' ? 'See my first hire fee' : 'When do I pay?'} variant="line" onPress={() => nav.go('P1Pay', { for: kind })} testID="q1-fee" />}
      <Btn label="Help with a payment" variant="ghost" onPress={() => nav.go('X2Help')} testID="q1-help" />
    </>
  );
}

export default function LiveQ1Payment() {
  const nav = useNav();
  const kind = kindOf(useParams().for);
  const mine = useMyProfile(kind);

  let body: ReactNode;
  if (mine.error) body = <ErrorBody error={mine.error} onRetry={mine.retry} />;
  else if (!mine.profile) body = <LoadingBody />;
  else if (kind === 'referral_partner') {
    body = (
      <>
        <ResultHead tone="info" d={ic.rupee} title="You pay nothing" body="The money Laboura sends you for your referrals is under Payouts." testID="q1-partner" />
        <Btn label="Open Payouts" onPress={() => nav.replace('R4Payouts')} testID="q1-payouts" />
      </>
    );
  } else if (kind === 'business' && !isBusinessOwner(mine.profile)) {
    body = (
      <Note tone="info">
        <Txt v="note" color={NOTE_FG.info} testID="q1-owner-only">
          Only the owner of the business can see its payments.
        </Txt>
      </Note>
    );
  } else body = <Payments profile={mine.profile} kind={kind} />;

  return (
    <Screen testID="q1-payment-live" header={<Header back title="My payments" sub="What you paid, and your receipts" />}>
      {body}
    </Screen>
  );
}
