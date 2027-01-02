import { useEffect, useState } from 'react';
import type { OtpProof, StepUpPurpose } from '@/api/types';
import { useNow } from '@/lib/useNow';
import { say, type Outcome, type Problem } from '../data/core';
import { useProof } from '../data/useProof';
import { t } from '../i18n';
import { Btn, ErrorBox, Loading, Otp, Sheet, TextBtn, Txt, Wrong } from '../ui';

interface ConfirmYouProps<R> {
  open: boolean;
  onClose: () => void;
  purpose: StepUpPurpose;
  /** What is about to happen: "Delete my account". */
  title?: string;
  /** The words on the button. */
  yes?: string;
  red?: boolean;
  /** The action itself, with the proof: an `act.run` of a data hook. Right: the sheet closes by `onDone`. Wrong: it says why. */
  run: (proof: OtpProof) => Promise<Outcome<R>>;
  onDone: (value: R) => void;
}

/**
 * "Confirm it is you": the one sheet for everything the server protects (a vacancy goes live, a permission, new terms, another
 * number, deleting the account). The person types their PIN, or the code we send on WhatsApp; which one is the server's word.
 */
export function ConfirmYou<R>(props: ConfirmYouProps<R>) {
  return (
    <Sheet open={props.open} onClose={props.onClose} title={props.title ?? 'Confirm it is you'} testID="confirm-you">
      {props.open ? <Inside {...props} /> : null}
    </Sheet>
  );
}

function Inside<R>({ purpose, yes = 'Confirm', red = false, run, onDone }: ConfirmYouProps<R>) {
  const proof = useProof(purpose);
  const now = useNow(1000);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const { way, asked, digits, resendAt } = proof;
  const send = proof.send.run;
  const wanted = way === 'code' && !asked;
  useEffect(() => {
    // Once, when the sheet opens: later codes only by a tap.
    if (wanted) void send();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);

  if (way === null) return <Loading rows={1} />;
  const wait = resendAt ? Math.max(0, Math.ceil((resendAt - now) / 1000)) : 0;
  const ready = proof.of(typed);
  const confirm = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setProblem(null);
    const outcome = await run(ready);
    setBusy(false);
    if (outcome.ok) onDone(outcome.value);
    else {
      setProblem(outcome.problem);
      setTyped('');
    }
  };
  return (
    <>
      <Txt v="sub">{way === 'pin' ? 'Type your 4-digit PIN.' : 'Type the 6-digit code we sent you on WhatsApp.'}</Txt>
      <Otp value={typed} onChange={setTyped} length={digits} error={problem !== null} label={way === 'pin' ? 'Your PIN' : 'Type the code'} secret={way === 'pin'} testID="confirm-digits" />
      {problem ? <Wrong raw>{say(problem)}</Wrong> : null}
      {proof.send.error ? <ErrorBox words={say(proof.send.error)} /> : null}
      <Btn label={yes} kind={red ? 'red' : 'primary'} busy={busy} disabled={!ready} onPress={() => void confirm()} testID="confirm-yes" />
      {way === 'code' ? <TextBtn label={wait > 0 ? t('Send again in {n} seconds', { n: wait }) : 'Send a new code'} raw={wait > 0} disabled={wait > 0 || proof.send.pending} onPress={() => void send()} testID="confirm-resend" /> : null}
    </>
  );
}
