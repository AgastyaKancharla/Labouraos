import { useState, type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { errorText } from '@/api/errorText';
import { PIN_PROOF, type KeptItem } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';
import { useSignInMode } from '@/screens/shared/useSignInMode';
import { t2, t2Join } from '../i18n';
import { useNav } from '../nav';
import { BigIcon, Btn, C, Card, Col, Header, Input, Li, List, NOTE_FG, Note, Screen, Tick, Tile, Txt, ic } from '../ui';
import { ErrorBody, LoadingBody } from './accountParts';
import { plainError } from './jobSeekerForm';

/**
 * "Delete my account", connected (the remade X3Delete on Laboura's real server), with the calls of the
 * present app's screen: what the server says first (GET /me/deletion), the tick when deleting ends a
 * refund, the 4-digit PIN as the proof (PIN sign-in), then the real request (POST /me/deletion) and,
 * on Close, the sign-out. It is a request that Laboura's team works by hand: the screen says so, and
 * names no number of days because the server gives none. The sample's "why are you leaving" and
 * "pause my profile" are left out: the app has no call that sends them.
 */

type Translate = Parameters<typeof errorText>[0];

const KEPT_WORDS: Record<KeptItem, string> = { payments: 'payments', invoices: 'invoices', refunds: 'refunds', payouts: 'payouts' };

const ALREADY_ASKED = 'Your request to delete your account is already being handled.';
const ENDS_REFUND = 'Deleting your account while your guarantee is running ends your refund. You will not get your fee back.';
const REFUND_FIRST = 'Your refund is still owed. It will be paid first, and your account is deleted after it is paid.';

/** "Payments, invoices": what the server says the law makes Laboura keep. */
export function keptLine(kept: readonly KeptItem[]): string {
  const words = kept.map((item) => t2(KEPT_WORDS[item])).join(', ');
  return words ? `${words.charAt(0).toUpperCase()}${words.slice(1)}` : '';
}

/** Why the request was refused, in the person's words. The server's own wording is never shown. */
export function deleteProblem(t: Translate, err: unknown): string {
  if (isApiError(err) && !err.isNetworkError) {
    if (err.code === 'PIN_INVALID') return typeof err.field<number>('attemptsLeft') === 'number' ? errorText(t, err) : 'Wrong PIN. Please try again.';
    if (err.code === 'DELETION_PENDING') return ALREADY_ASKED;
    if (err.code === 'STEP_UP_REQUIRED') return 'We could not check your PIN. Please try again.';
  }
  return plainError(t, err);
}

export default function LiveX3Delete() {
  const nav = useNav();
  const router = useRouter();
  const { t } = useI18n();
  const api = useCustomerApi();
  const { signOut, refreshAccount } = useAuth();
  const mode = useSignInMode();
  const info = useQuery({ queryKey: ['deletion-info'], queryFn: () => api.deletionInfo() });
  const [step, setStep] = useState<0 | 1 | 2>(0);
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
  const pinReady = /^\d{4}$/.test(pin);
  const canDelete = mode === 'pin' && pinReady && (!needTick || accepted) && !busy;

  const submit = async (): Promise<void> => {
    if (!canDelete) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.requestDeletion({ otp: { requestId: PIN_PROOF, code: pin }, acceptGuaranteeLoss: needTick && accepted });
      setStep(2);
    } catch (err) {
      setPin('');
      if (isApiError(err) && err.code === 'GUARANTEE_WARNING_REQUIRED') {
        const owed = err.field<boolean>('refundOwed') === true && err.field<boolean>('guaranteeRunning') !== true;
        setServerAsksTick(owed ? 'owed' : 'ends');
        setProblem(t2('{problem} Tick the box, then type your PIN again.', { problem: t2(owed ? REFUND_FIRST : ENDS_REFUND) }));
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
      setProblem(started ? 'Our team has already started on it, so it cannot be taken back here. Talk to Laboura from Help.' : deleteProblem(t, err));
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
        {info.data && !openRequest ? <Btn label="Continue to delete" variant="danger" onPress={() => setStep(1)} testID="x3-continue" /> : null}
        {openRequest && canTakeBack ? <Btn label={takingBack ? 'One moment…' : 'Keep my account'} disabled={takingBack} onPress={() => void takeBack()} testID="x3-take-back" /> : null}
        <Btn label={openRequest || staying ? 'Go back' : 'Keep my account'} variant="line" onPress={nav.back} testID="x3-keep" />
      </>
    );
  } else if (step === 1) {
    footer = (
      <>
        {mode === 'pin' ? <Btn label={busy ? 'Sending…' : 'Delete my account'} variant="danger" disabled={!canDelete} onPress={() => void submit()} testID="x3-delete" /> : null}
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
              <Card gap={8} style={{ borderLeftWidth: 6, borderLeftColor: C.red }}>
                <Txt v="h2">This asks Laboura to delete your account</Txt>
                <Txt v="small" muted>You can do this any time. Please read what happens first.</Txt>
              </Card>
              <List>
                <Li left={<Tile small tone="red">✕</Tile>} title="Deleted" sub="Your profile. All calls and messages from Laboura stop." />
                {kept ? <Li left={<Tile small tone="blue">i</Tile>} title="Kept, because the law asks" sub={kept} testID="x3-kept" /> : null}
                <Li left={<Tile small tone="orange">!</Tile>} title="It is not done at once" sub="Our team deletes each account by hand after you ask." last testID="x3-how-long" />
              </List>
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
          <Col gap={8}>
            <Txt v="big" center testID="x3-done">Request received</Txt>
            <Txt v="note" center>Your account will be deleted. Our team does this by hand, so it is not done at once.</Txt>
            {kept ? <Txt v="note" center testID="x3-done-kept">{t2('What we must keep: {things}.', { things: kept })}</Txt> : null}
            <Txt v="note" center>Close signs you out of the app on this phone.</Txt>
          </Col>
        </>
      ) : null}
    </Screen>
  );
}
