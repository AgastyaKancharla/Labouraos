import { Pressable, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { JobSeekerHome, PaymentsView } from '@/api/types';
import { t2 } from '../i18n';
import { useNav, type V2Route } from '../nav';
import { Pic, type PicName } from '../pictures';
import { Btn, C, Card, Icon, Row, Txt, ic } from '../ui';
import { amountText } from './accountParts';

/**
 * "Your profile" on the job seeker's Home: what is done and what is left, in one row of four small pictures (owner, 28 Dec 2026), and under them the fee once
 * money has been received. A person who has paid nothing is shown no fee. Every amount is the server's own; the app
 * never adds or takes away.
 */

export type TileState = 'done' | 'todo' | 'add' | 'checking';

export interface ProfileTile {
  id: 'details' | 'permission' | 'photo' | 'idcheck';
  title: string;
  pic: PicName;
  state: TileState;
  to: V2Route;
}

const STATE_WORDS: Record<TileState, string> = { done: 'Done', todo: 'Do now', add: 'Add now', checking: 'Being checked' };

export function profileTiles(home: JobSeekerHome, detailsMissing: boolean, checking: boolean): ProfileTile[] {
  const of = (done: boolean): TileState => (done ? 'done' : 'todo');
  return [
    { id: 'details', title: 'Details', pic: 'document', state: detailsMissing ? 'add' : 'done', to: 'J2fSalaryNudge' },
    { id: 'permission', title: 'Permission', pic: 'sign', state: of(home.steps.consent === 'done'), to: 'J9Verify' },
    { id: 'photo', title: 'Photo', pic: 'camera', state: of(home.steps.selfie === 'done'), to: 'J9Verify' },
    { id: 'idcheck', title: 'ID check', pic: 'idcard', state: home.steps.idCheck === 'done' ? 'done' : checking ? 'checking' : 'todo', to: 'J9Verify' },
  ];
}

export interface MoneyRow {
  paidPaise: number;
  /** Only from the server: null on an older server. */
  leftPaise: number | null;
  pay: { paymentId: string; amountPaise: number } | null;
}

/** Null: no money has been received, so nothing about money is drawn. */
export function moneyRow(home: JobSeekerHome, due: PaymentsView['due']): MoneyRow | null {
  const money = home.money;
  if (money) {
    if (money.state === 'unpaid') return null;
    const first = money.state === 'first';
    return { paidPaise: money.paidPaise, leftPaise: first && money.leftPaise > 0 ? money.leftPaise : null, pay: first ? money.balanceRequest : null };
  }
  if (home.payment.status !== 'paid') return null;
  const asked = due.find((d) => d.kind === 'job_seeker_fee');
  return { paidPaise: home.payment.amountPaise, leftPaise: null, pay: asked ? { paymentId: asked.id, amountPaise: asked.amountPaise } : null };
}

const LOOK: Record<TileState, { fill: string; ink: string }> = {
  done: { fill: C.tintGood, ink: C.greenText },
  todo: { fill: C.tint, ink: C.blue },
  add: { fill: C.tint, ink: C.blue },
  checking: { fill: C.tintDue, ink: C.amberText },
};

export interface Step {
  id: string;
  title: string;
  pic: PicName;
  state: TileState;
  /** Where the step is done. */
  onPress: () => void;
  testID: string;
}

function StepTile({ step }: { step: Step }) {
  const left = step.state === 'todo' || step.state === 'add';
  const { fill, ink } = LOOK[step.state];
  return (
    <Pressable
      onPress={left ? step.onPress : undefined}
      disabled={!left}
      accessible
      accessibilityRole={left ? 'button' : 'text'}
      accessibilityLabel={`${t2(step.title)}: ${t2(STATE_WORDS[step.state])}`}
      style={({ pressed }) => [styles.step, pressed ? { opacity: 0.7 } : null]}
      testID={step.testID}
    >
      <View style={[styles.disc, { backgroundColor: fill }]}>
        <Pic name={step.pic} size={30} tile={false} />
        {step.state === 'done' ? (
          <View style={styles.tick}>
            <Icon d={ic.check} size={11} color={C.white} sw={4} />
          </View>
        ) : null}
      </View>
      <Txt v="tiny" w={700} center>
        {step.title}
      </Txt>
      {step.state === 'done' ? null : (
        <Txt v="tiny" w={700} color={ink} center>
          {STATE_WORDS[step.state]}
        </Txt>
      )}
    </Pressable>
  );
}

/** What is done and what is left, in one row of small pictures: the job seeker's and the business's Home. */
export function StepRow({ steps }: { steps: readonly Step[] }) {
  return (
    <Row gap={4} align="flex-start">
      {steps.map((step) => (
        <StepTile key={step.id} step={step} />
      ))}
    </Row>
  );
}

export function ProfileCard({ profileId, home, detailsMissing, checking }: { profileId: string; home: JobSeekerHome; detailsMissing: boolean; checking: boolean }) {
  const api = useCustomerApi();
  const nav = useNav();
  // An older server sends no `money`: what Laboura has asked for is then read from the person's payments.
  const asked = useQuery({ queryKey: queryKeys.payments(profileId), queryFn: () => api.payments(profileId), enabled: !home.money && home.payment.status === 'paid', retry: false });
  const tiles = profileTiles(home, detailsMissing, checking);
  const money = moneyRow(home, asked.data?.due ?? []);
  if (home.money?.state === 'full' && tiles.every((tile) => tile.state === 'done')) return null;
  const pay = money?.pay ?? null;
  return (
    <Card gap={12} testID="j2-profile">
      <Txt v="h2">Your profile</Txt>
      <StepRow steps={tiles.map((tile) => ({ ...tile, onPress: () => nav.go(tile.to), testID: `j2-profile-${tile.id}` }))} />
      {money ? (
        <View style={{ gap: 8 }} testID="j2-money">
          <Row gap={8} align="stretch">
            <Row gap={6} style={[styles.sum, { backgroundColor: C.tintGood }]}>
              <Icon d={ic.check} size={16} color={C.greenText} sw={3} />
              <Txt v="small" w={700} color={C.greenText} style={{ flexShrink: 1 }}>
                {t2('Paid {amount}', { amount: amountText(money.paidPaise) })}
              </Txt>
            </Row>
            {money.leftPaise !== null ? (
              <Row style={[styles.sum, { backgroundColor: C.tintDue }]}>
                <Txt v="small" w={700} color={C.amberText} style={{ flexShrink: 1 }}>
                  {t2('{amount} left', { amount: amountText(money.leftPaise) })}
                </Txt>
              </Row>
            ) : null}
          </Row>
          {money.leftPaise !== null ? (
            <Txt v="tiny" muted>
              You pay the rest when you get the job.
            </Txt>
          ) : null}
          {pay ? <Btn label={t2('Pay {amount} now', { amount: amountText(pay.amountPaise) })} onPress={() => nav.go('P1Pay', { pay: pay.paymentId })} testID="j2-money-pay" /> : null}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  step: { flex: 1, minWidth: 0, alignItems: 'center', gap: 4 },
  disc: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  tick: { position: 'absolute', right: -3, bottom: -1, width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: C.white, backgroundColor: C.greenText, alignItems: 'center', justifyContent: 'center' },
  sum: { flex: 1, minHeight: 44, borderRadius: 12, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 8 },
});
