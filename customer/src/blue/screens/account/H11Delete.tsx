import { useState } from 'react';
import { View } from 'react-native';
import { say } from '../../data/core';
import { keptWords, useDeleteAccount, type Deleted } from '../../data/useAccount';
import { useHome } from '../../data/useSeeker';
import { ConfirmYou } from '../../shared/ConfirmYou';
import { t } from '../../i18n';
import { money } from '../../i18n/format';
import { back, reset } from '../../nav';
import { C } from '../../theme';
import { Btn, Card, Foot, Hero, Lift, Note, Row, Screen, Tick, Tile, Txt, type IconName } from '../../ui';
import { Loaded, useMessageUs, useWho } from './parts';

function Box({ icon, tone, title, lines }: { icon: IconName; tone?: 'bad'; title: string; lines: string[] }) {
  return (
    <Card gap={8}>
      <Row>
        <Tile n={icon} tone={tone} shape="round" />
        <Txt v="h3" style={{ flex: 1 }}>
          {title}
        </Txt>
      </Row>
      {lines.map((text) => (
        <Row key={text} gap={10} style={{ alignItems: 'flex-start' }}>
          <View style={{ width: 7, height: 7, borderRadius: 4, marginTop: 8, backgroundColor: C.ink }} />
          <Txt style={{ flex: 1, fontSize: 15 }}>{text}</Txt>
        </Row>
      ))}
    </Card>
  );
}

const KEPT: Record<string, string> = { payments: 'Payment records', invoices: 'Invoices', refunds: 'Money back records', payouts: 'Reward records' };

/**
 * H11: what goes, what stays, what is in the way, then "Confirm it is you". The server says all of it; nothing is deleted
 * before the proof.
 */
export default function H11Delete() {
  const { role, profileId } = useWho();
  const del = useDeleteAccount();
  const home = useHome(role === 'job_seeker' ? profileId : '', 'job_seeker');
  const message = useMessageUs();
  const [sure, setSure] = useState(false);
  const [confirming, setConfirming] = useState<'now' | 'team' | null>(null);
  const [after, setAfter] = useState<Deleted | { kind: 'asked' } | null>(null);
  const info = del.data;
  const fee = home.data?.money?.paidPaise || (home.data?.payment.status !== 'not_paid' ? home.data?.payment.amountPaise : 0) || 0;
  const blockers = after?.kind === 'blocked' ? after.blockers : del.blockers;
  const now = info?.canDeleteNow === true && after?.kind !== 'blocked';
  const waiting = info?.openRequest === true || after?.kind === 'team' || after?.kind === 'asked';
  const done = (value: Deleted | { kind: 'asked' }) => {
    setConfirming(null);
    if (value.kind === 'done') reset('S04-Mobile');
    else {
      setAfter(value);
      del.retry();
    }
  };
  return (
    <Screen
      foot={
        <Foot>
          {info && !waiting ? (
            now ? (
              <Btn label="Delete my account" kind="red" disabled={!sure} onPress={() => setConfirming('now')} testID="h11-delete" />
            ) : (
              <Btn label="Ask our team to delete" kind="red" disabled={!sure} onPress={() => setConfirming('team')} testID="h11-ask" />
            )
          ) : null}
          {info?.openRequest && info.canTakeBack ? <Btn label="Keep my account" busy={del.keep.pending} onPress={() => void del.keep.run().then((x) => x.ok && setAfter(null))} testID="h11-keep" /> : null}
          <Btn label="Go back" kind="ghost" onPress={() => back('J49-Settings')} testID="h11-back" />
        </Foot>
      }
    >
      <Hero title="Delete account" back="J49-Settings" right={{ n: 'help', label: 'Message us', to: 'H04-Chat' }} />
      <Lift gap={14}>
        <Loaded of={[del]}>
          {info ? (
            <>
              {waiting ? (
                <Note tone="warn" icon="clock">
                  Your request to delete your account is with our team. They finish it.
                </Note>
              ) : null}
              <Box icon="trash" tone="bad" title="What is deleted" lines={[role === 'business' ? 'Your business details and photo' : 'Your profile, photo and work details', role === 'business' ? 'Your vacancies and interviews' : role === 'referral_partner' ? 'Your partner link and code' : 'Your applications and interviews']} />
              <Box icon="doc" title="What the law makes us keep" lines={keptWords(info).map((k) => KEPT[k] ?? k)} />
              {info.refundOwed ? <Note tone="warn" icon="rupee">We first send your money.</Note> : null}
              {info.guaranteeRunning && !info.refundOwed ? (
                <Note tone="warn">{fee ? t('<b>You will lose your {fee}.</b> You cannot apply with it again, and there is no money back after you delete.', { fee: money(fee) }) : 'You will lose the fee you paid. There is no money back after you delete.'}</Note>
              ) : null}
              {!now && blockers.length ? (
                <Card gap={8}>
                  <Txt v="h3">It cannot be deleted at once</Txt>
                  {blockers.map((b) => (
                    <Row key={b.text} gap={10} style={{ alignItems: 'flex-start' }}>
                      <Tile n="warn" tone="warn" shape="round" size={28} />
                      <Txt raw style={{ flex: 1, fontSize: 15 }}>
                        {say(b)}
                      </Txt>
                    </Row>
                  ))}
                  <Btn label="Message us" kind="ghost" onPress={() => message()} />
                </Card>
              ) : null}
              {waiting ? null : <Tick on={sure} onChange={setSure} title="I understand. I want to delete." testID="h11-sure" />}
              {del.keep.error ? <Note tone="bad">{say(del.keep.error)}</Note> : null}
            </>
          ) : null}
        </Loaded>
      </Lift>
      <ConfirmYou<Deleted>
        open={confirming === 'now'}
        onClose={() => setConfirming(null)}
        purpose="delete_account"
        yes="Delete my account"
        red
        run={(proof) => del.remove.run(proof, sure)}
        onDone={done}
      />
      <ConfirmYou
        open={confirming === 'team'}
        onClose={() => setConfirming(null)}
        purpose="delete_account"
        yes="Ask our team to delete"
        red
        run={(proof) => del.askTeam.run(proof, sure)}
        onDone={() => done({ kind: 'asked' })}
      />
    </Screen>
  );
}
