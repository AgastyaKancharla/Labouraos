import { useState, type ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { queryKeys } from '@/api/queryClient';
import { PIN_PROOF, type KeptItem, type ProfileKind } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { useSignInMode } from '@/screens/shared/useSignInMode';
import { t2, t2Join } from '../i18n';
import { useNav, useParams } from '../nav';
import { Pic, type PicName } from '../pictures';
import { BigIcon, Btn, C, Card, Col, Header, Input, Li, List, NOTE_FG, Note, Screen, Tick, Tile, Txt, ic } from '../ui';
import { ErrorBody, LoadingBody } from './accountParts';
import { ALREADY_ASKED, BlockerRows, TOO_LATE, deleteProblem } from './deletionParts';
import { waitingPaise } from './designPartner';

export { deleteProblem };

/**
 * "Delete my account", connected (the remade X3Delete on Laboura's real server), with the calls of the
 * present app's screen: what the server says first (GET /me/deletion), the tick when deleting ends a
 * refund, the 4-digit PIN as the proof (PIN sign-in), then the real request (POST /me/deletion) and,
 * on Close, the sign-out. It is a request that Laboura's team works by hand: the screen says so, and
 * names no number of days because the server gives none. The sample's "why are you leaving" and
 * "pause my profile" are left out: the app has no call that sends them. A partner with rewards on their way is told the
 * real amount first (GET /me/profiles/:id/home); when it cannot be read, that row is left out.
 *
 * A server that says `canDeleteNow` deletes at once (owner, 28 Dec 2026): with nothing in the way, the PIN and
 * "Delete now" erase it (POST /me/deletion/now); with something in the way, the page names it and the request
 * above stays the way on. A server that does not say it keeps the request page as it was.
 */

const WHO: Record<ProfileKind, string> = { job_seeker: 'Job seeker', business: 'Business', referral_partner: 'Referral partner' };

const KEPT_WORDS: Record<KeptItem, string> = { payments: 'payments', invoices: 'invoices', refunds: 'refunds', payouts: 'payouts' };

const ENDS_REFUND = 'Deleting your account while your guarantee is running ends your refund. You will not get your fee back.';
const REFUND_FIRST = 'Your refund is still owed. It will be paid first, and your account is deleted after it is paid.';

/** "Payments, invoices": what the server says the law makes Laboura keep. */
export function keptLine(kept: readonly KeptItem[]): string {
  const words = kept.map((item) => t2(KEPT_WORDS[item])).join(', ');
  return words ? `${words.charAt(0).toUpperCase()}${words.slice(1)}` : '';
}

/** The three facts before deleting at once: side by side, one under the other on a narrow phone or with large letters. */
function Facts({ rows }: { rows: readonly { pic: PicName; title: string; text: string; testID?: string }[] }) {
  const { width, fontScale } = useWindowDimensions();
  const one = width < 340 || fontScale > 1.15;
  return (
    <View style={{ flexDirection: one ? 'column' : 'row', gap: 8 }}>
      {rows.map((row) => (
        <Card key={row.title} row={one} gap={6} style={[{ padding: 10 }, one ? null : { flex: 1 }]} testID={row.testID}>
          <Pic name={row.pic} size={38} />
          <Col gap={4} style={one ? { flex: 1 } : undefined}>
            <Txt v="small" w={700}>{row.title}</Txt>
            <Txt v="tiny" muted>{row.text}</Txt>
          </Col>
        </Card>
      ))}
    </View>
  );
}

export default function LiveX3Delete() {
  const nav = useNav();
  const router = useRouter();
  const { t } = useI18n();
  const api = useCustomerApi();
  const { signOut, refreshAccount, activeProfile } = useAuth();
  const mode = useSignInMode();
  const info = useQuery({ queryKey: ['deletion-info'], queryFn: () => api.deletionInfo() });
  const partnerId = activeProfile?.kind === 'referral_partner' ? activeProfile.id : '';
  const partnerHome = useQuery({ queryKey: queryKeys.home(partnerId), queryFn: () => api.home(partnerId), enabled: partnerId !== '' });
  const rewards = partnerHome.data?.kind === 'referral_partner' ? waitingPaise(partnerHome.data) : 0;
  const params = useParams();
  // "Delete now" on the waiting page comes straight to the last question.
  const [chosen, setStep] = useState<0 | 1 | 2>(params.now === '1' ? 1 : 0);
  /** How it ended: erased, left for the team to finish, or a request (with something in the way, or on a server that only takes requests). */
  const [ended, setEnded] = useState<'deleted' | 'pending' | 'asked' | 'requested'>('requested');
  const [keptAfter, setKeptAfter] = useState<KeptItem[]>([]);
  const [accepted, setAccepted] = useState(false);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The server asked for the tick when the request was sent (a refund that is owed is not in its first answer).
  const [serverAsksTick, setServerAsksTick] = useState<'ends' | 'owed' | null>(null);
  const [closing, setClosing] = useState(false);
  const [takingBack, setTakingBack] = useState(false);
  const [staying, setStaying] = useState(false);

  const guaranteeRunning = info.data?.guaranteeRunning === true;
  const needTick = guaranteeRunning || serverAsksTick !== null;
  const owedOnly = serverAsksTick === 'owed' && !guaranteeRunning;
  const openRequest = info.data?.openRequest === true;
  const canTakeBack = info.data?.canTakeBack === true;
  const kept = keptLine(info.data?.kept ?? []);
  const atOnce = info.data?.canDeleteNow === true;
  const blockers = info.data?.canDeleteNow === false ? (info.data.blockers ?? []) : [];
  const blocked = blockers.length > 0;
  // A request is open and it cannot be deleted at once: there is no last question to ask.
  const step = chosen === 1 && openRequest && !atOnce ? 0 : chosen;
  const pinReady = /^\d{4}$/.test(pin);
  const canDelete = info.data !== undefined && mode === 'pin' && pinReady && (!needTick || accepted) && !busy;

  const submit = async (): Promise<void> => {
    if (!canDelete) return;
    setBusy(true);
    setProblem(null);
    try {
      const input = { otp: { requestId: PIN_PROOF, code: pin }, acceptGuaranteeLoss: needTick && accepted };
      if (atOnce) {
        const result = await api.deleteNow(input);
        setKeptAfter(result.kept);
        setEnded(result.status === 'done' ? 'deleted' : 'pending');
      } else {
        await api.requestDeletion(input);
        setEnded(blocked ? 'asked' : 'requested');
      }
      setStep(2);
    } catch (err) {
      setPin('');
      if (isApiError(err) && err.code === 'GUARANTEE_WARNING_REQUIRED') {
        const owed = err.field<boolean>('refundOwed') === true && err.field<boolean>('guaranteeRunning') !== true;
        setServerAsksTick(owed ? 'owed' : 'ends');
        setProblem(t2('{problem} Tick the box, then type your PIN again.', { problem: t2(owed ? REFUND_FIRST : ENDS_REFUND) }));
        void info.refetch();
      } else if (isApiError(err) && err.code === 'DELETE_BLOCKED') {
        // Something came in the way meanwhile: the first page reads it again and names it.
        setStep(0);
        void info.refetch();
      } else {
        setProblem(deleteProblem(t, err));
      }
    } finally {
      setBusy(false);
    }
  };

  /** "Keep my account" on an open request: the server takes it back while the team has not started. */
  const takeBack = async (): Promise<void> => {
    if (takingBack) return;
    setTakingBack(true);
    setProblem(null);
    try {
      await api.cancelDeletion();
      setStaying(true);
      await Promise.all([refreshAccount(), info.refetch()]);
    } catch (err) {
      const started = isApiError(err) && err.status === 409;
      setProblem(started ? TOO_LATE : deleteProblem(t, err));
      if (started) void info.refetch();
    } finally {
      setTakingBack(false);
    }
  };

  const close = async (): Promise<void> => {
    if (closing) return;
    setClosing(true);
    // As the present app does after a deletion request: this phone forgets the account.
    await signOut('deleted');
    router.replace(routes.start);
  };

  const toFirst = () => {
    setStep(0);
    setProblem(null);
  };
  const headerBack = () => {
    if (step === 1) toFirst();
    else nav.back();
  };

  let footer: ReactNode;
  if (step === 0) {
    footer = (
      <>
        {info.data && !openRequest && !blocked ? <Btn label="Continue to delete" variant="danger" onPress={() => setStep(1)} testID="x3-continue" /> : null}
        {!openRequest && blocked ? <Btn label="Ask our team to delete it" variant="danger" onPress={() => setStep(1)} testID="x3-ask" /> : null}
        {openRequest && atOnce ? <Btn label="Delete now" variant="danger" onPress={() => setStep(1)} testID="x3-delete-now" /> : null}
        {openRequest && canTakeBack ? <Btn label={takingBack ? 'One moment…' : 'Keep my account'} disabled={takingBack} onPress={() => void takeBack()} testID="x3-take-back" /> : null}
        <Btn label={openRequest || staying ? 'Go back' : 'Keep my account'} variant="line" onPress={nav.back} testID="x3-keep" />
      </>
    );
  } else if (step === 1) {
    footer = (
      <>
        {mode === 'pin' ? <Btn label={busy ? (atOnce ? 'Please wait' : 'Sending…') : atOnce ? 'Delete now' : 'Delete my account'} variant="danger" disabled={!canDelete} onPress={() => void submit()} testID="x3-delete" /> : null}
        <Btn label="Go back" variant="line" onPress={toFirst} testID="x3-go-back" />
      </>
    );
  } else {
    footer = <Btn label={closing ? 'Closing…' : 'Close'} disabled={closing} onPress={() => void close()} testID="x3-close" />;
  }

  return (
    <Screen
      testID="x3-delete-live"
      page={step}
      header={
        <Header
          back={step < 2}
          onBack={headerBack}
          kicker={activeProfile ? WHO[activeProfile.kind] : undefined}
          title="Delete my account"
          right={
            step < 2 ? (
              <Txt v="small" w={600} color={C.white} onPress={() => nav.go('X2Help')} style={{ paddingVertical: 11, paddingHorizontal: 4 }} testID="x3-help">
                Need help?
              </Txt>
            ) : null
          }
        />
      }
      footer={footer}
    >
      {step === 0 ? (
        <>
          {info.isLoading ? <LoadingBody /> : null}
          {info.isError ? <ErrorBody error={info.error} onRetry={() => void info.refetch()} /> : null}
          {info.data ? (
            <>
              {openRequest ? (
                <Note tone="info">
                  <Txt v="note" color={NOTE_FG.info} testID="x3-open-request">
                    {t2Join([ALREADY_ASKED, canTakeBack ? 'You can still take it back: tap Keep my account.' : 'If you changed your mind, talk to Laboura from Help.'], ' ')}
                  </Txt>
                </Note>
              ) : null}
              {staying ? (
                <Note tone="ok">
                  <Txt v="note" color={NOTE_FG.ok} testID="x3-kept-account">
                    Your account stays. Nothing was deleted.
                  </Txt>
                </Note>
              ) : null}
              {problem ? (
                <Note tone="bad">
                  <Txt v="note" color={NOTE_FG.bad} testID="x3-take-back-problem">
                    {problem}
                  </Txt>
                </Note>
              ) : null}
              {blocked ? (
                <>
                  <Note tone="warn">
                    <Txt v="note" color={NOTE_FG.warn} testID="x3-blocked">
                      We cannot delete it right now.
                    </Txt>
                  </Note>
                  <BlockerRows blockers={blockers} />
                </>
              ) : atOnce ? (
                <>
                  <Facts
                    rows={[
                      { pic: 'delete', title: 'Deleted now', text: 'Your profile, photo and details. Calls and messages stop.' },
                      ...(kept ? [{ pic: 'document' as const, title: 'Kept, because the law asks', text: `${kept}.`, testID: 'x3-kept' }] : []),
                      { pic: 'warning', title: 'Cannot be undone', text: 'You can join again later as a new person.' },
                    ]}
                  />
                </>
              ) : (
                <>
                  <Card gap={8}>
                    <Txt v="h2">This asks Laboura to delete your account</Txt>
                    <Txt v="small" muted>You can do this any time. Please read what happens first.</Txt>
                  </Card>
                  <List>
                    <Li left={<Tile small tone="red">✕</Tile>} title="Deleted" sub="Your profile. All calls and messages from Laboura stop." />
                    {kept ? <Li left={<Tile small tone="blue">i</Tile>} title="Kept, because the law asks" sub={kept} testID="x3-kept" /> : null}
                    {rewards > 0 ? (
                      <Li
                        left={<Tile small tone="orange">!</Tile>}
                        title="Check before you delete"
                        sub={t2('{amount} is waiting for you. Talk to Laboura about it first.', { amount: rupees(rewards) })}
                        testID="x3-rewards"
                      />
                    ) : null}
                    <Li left={<Tile small tone="orange">!</Tile>} title="It is not done at once" sub="Our team deletes it within 30 days." last testID="x3-how-long" />
                  </List>
                </>
              )}
              {rewards > 0 && (atOnce || blocked) ? (
                <Note tone="warn">
                  <Txt v="note" color={NOTE_FG.warn} testID="x3-rewards">
                    {t2('{amount} is waiting for you. Talk to Laboura about it first.', { amount: rupees(rewards) })}
                  </Txt>
                </Note>
              ) : null}
              {guaranteeRunning ? (
                <Note tone="bad">
                  <Col gap={4}>
                    <Txt v="small" w={700} color={NOTE_FG.bad}>Your refund guarantee will end</Txt>
                    <Txt v="note" color={NOTE_FG.bad} testID="x3-guarantee">
                      {ENDS_REFUND}
                    </Txt>
                  </Col>
                </Note>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}

      {step === 1 ? (
        <>
          {atOnce ? (
            <Col gap={4}>
              <Txt v="big">Delete your account now?</Txt>
              <Txt v="note">This cannot be undone.</Txt>
            </Col>
          ) : null}
          {needTick ? (
            <Tick on={accepted} onPress={() => setAccepted((old) => !old)}>
              {owedOnly ? 'I understand my account is deleted only after my refund is paid' : 'I understand I lose my refund'}
            </Tick>
          ) : null}
          {mode === null ? <LoadingBody /> : null}
          {mode === 'pin' ? (
            <Input
              label="Enter your PIN to confirm"
              value={pin}
              onChangeText={(text) => setPin(text.replace(/\D/g, '').slice(0, 4))}
              placeholder="4-digit PIN"
              keyboardType="number-pad"
              secure
              maxLength={4}
              testID="x3-pin"
            />
          ) : null}
          {mode === 'otp' ? (
            <>
              <Note tone="warn">
                <Txt v="note" color={NOTE_FG.warn} testID="x3-no-code">
                  Deleting in the app needs a code that we cannot send right now. Nothing was sent. Call or email Laboura from Help and ask us to delete your account.
                </Txt>
              </Note>
              <Btn label="Open Help" variant="line" d={ic.help} onPress={() => nav.go('X2Help')} testID="x3-open-help" />
            </>
          ) : null}
          {problem ? (
            <Note tone="bad">
              <Txt v="note" color={NOTE_FG.bad} testID="x3-problem">
                {problem}
              </Txt>
            </Note>
          ) : null}
          {mode === 'pin' ? <Note tone="warn">After this you are signed out of the app on this phone.</Note> : null}
        </>
      ) : null}

      {step === 2 ? (
        <>
          <BigIcon bg="#EEF1F6" d={ic.check} color="#55678C" />
          {ended === 'deleted' ? (
            <Col gap={8}>
              <Txt v="big" center testID="x3-done">Your account is deleted.</Txt>
              {keptAfter.length ? <Txt v="note" center testID="x3-done-kept">{t2('What we must keep: {things}.', { things: keptLine(keptAfter) })}</Txt> : null}
              <Txt v="note" center>This number can join again as a new person.</Txt>
            </Col>
          ) : ended === 'pending' ? (
            <Txt v="big" center testID="x3-done">Almost done. Our team finishes it within 30 days.</Txt>
          ) : (
            <Col gap={8}>
              <Txt v="big" center testID="x3-done">Request received</Txt>
              <Txt v="note" center>{ended === 'asked' ? 'We delete it when this is finished, within 30 days.' : 'Your account will be deleted. Our team does this by hand, so it is not done at once.'}</Txt>
              {kept ? <Txt v="note" center testID="x3-done-kept">{t2('What we must keep: {things}.', { things: kept })}</Txt> : null}
              <Txt v="note" center>Close signs you out of the app on this phone.</Txt>
            </Col>
          )}
        </>
      ) : null}
    </Screen>
  );
}
