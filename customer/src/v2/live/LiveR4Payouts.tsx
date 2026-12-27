import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { v3bQueryKeys, type EarningsAnswer, type EarningsLine, type ReferralTrack } from '@/api/v3b';
import { rupees } from '@/lib/money';
import { asTyped, t2, t2Join } from '../i18n';
import { formatDateKey } from '../i18n/format';
import { Btn, C, Card, Col, Grid, Header, Li, List, NOTE_FG, Note, Pill, Screen, Sec, Step, Tabs, Tile, TileIcon, Txt, type Tone } from '../ui';
import { ErrorBody, LoadingBody, useMyProfile } from './accountParts';
import { HelpNote, PAYOUT_CALL_TEXT, dayOf, rewardWords } from './partnerParts';
import { PayoutForm } from './PayoutForm';

/**
 * Partner "Payouts", connected to Laboura's server: the money (GET /me/profiles/:id/earnings) and the people
 * referred (GET …/referrals). Every amount is the server's, in rupees from its paise. Payout details (UPI or
 * bank) are shown as the server masks them. Adding or changing them needs a WhatsApp code: while the server sends
 * codes (`pinNeedsCode`) the person does it here (PayoutForm); until then there is no field and the team helps on a call.
 * Drawn as the design's R4Payouts: the two boxes, the stages of the newest reward on its way, the statement, where it is
 * paid and the tax rule of the partner terms. "Add PAN" is left out: the app has no call that sends one.
 */

const NEXT_WORDS: Record<string, string> = {
  team_will_call: "Laboura's team will call them",
  // The server's word is older than the free matching: joining, looking and matching cost a job seeker nothing.
  waiting_for_payment: 'Looking for a job',
  finding_interview: 'Laboura is finding an interview',
  waiting_for_job: 'Waiting to hear about the job',
};

/** Where a referred person stands, from the server's stage, in plain words. */
export function personStage(stage: ReferralTrack['stage']): { words: string; tone: Tone } {
  if (stage === 'joined') return { words: 'Joined a job', tone: 'green' };
  if (stage === 'not_joined') return { words: 'Did not join', tone: 'grey' };
  if (stage === 'interview') return { words: 'Interview', tone: 'blue' };
  if (stage === 'paid') return { words: 'Fee paid', tone: 'blue' };
  if (stage === 'lead_sent') return { words: 'Number sent', tone: 'amber' };
  return { words: 'Registered', tone: 'blue' };
}

/** The line under a referred person's name: what happens next, the reward and since when, as the server says. */
export function personLine(person: ReferralTrack): string {
  const lead = person.kind === 'lead' || person.stage === 'lead_sent';
  const next = person.stage === 'joined' || person.stage === 'not_joined' ? null : lead ? NEXT_WORDS.team_will_call : person.next ? NEXT_WORDS[person.next] : null;
  const reward = person.earning ? `${t2('Reward {amount}', { amount: rupees(person.earning.amountPaise) })} · ${rewardWords(person.earning.status, person.earning.paidAt, person.earning.referenceLast4)}` : null;
  const since = dayOf(person.referredAt);
  return t2Join([next, reward, since ? t2('Since {day}', { day: since }) : null], ' · ');
}

/** Where the newest reward on its way stands: the design's four stages, from the server's status. */
function RewardStages({ line, where }: { line: EarningsLine; where: string | null }) {
  const approved = line.status === 'approved';
  const amount = rupees(line.amountPaise);
  return (
    <Card gap={0} testID="r4-stages">
      <Txt v="title" size={18} style={{ marginBottom: 10 }}>
        {line.firstName ? t2("{name}'s {amount}", { name: line.firstName, amount }) : t2('{amount} for you', { amount })}
      </Txt>
      <Step
        color={C.green}
        title={line.firstName ? t2('{name} joined a job', { name: line.firstName }) : 'A person you referred joined a job'}
        sub={line.joinedOn ? formatDateKey(line.joinedOn) : undefined}
      />
      <Step color={C.green} title="Laboura confirmed the joining" />
      <Step color={approved ? C.green : C.orange} title={approved ? 'Approved by Laboura' : 'Waiting for Laboura to approve'} sub="Laboura's finance team checks each reward" />
      <Step
        color={approved ? C.orange : C.inputLine}
        title={where ? t2('Then paid to {where}', { where }) : 'Then paid to you'}
        sub={where ? 'The payment reference shows here' : 'Laboura needs a UPI ID or bank account before it can pay a reward.'}
        last
      />
    </Card>
  );
}

const LINE_STATE: Record<EarningsLine['status'], string> = { paid: 'Paid', approved: 'Approved', due: 'Coming' };

interface MoneyProps {
  earnings: EarningsAnswer;
  /** "Add" or "Change" next to the payout details; null while they cannot be changed in the app. */
  onChange: (() => void) | null;
  form: ReactNode;
}

function Money({ earnings, onChange, form }: MoneyProps) {
  const coming = earnings.duePaise + earnings.approvedPaise;
  const details = earnings.payoutDetails;
  const changeDay = dayOf(earnings.changePendingUntil);
  const method = details ? t2(details.type === 'bank' ? 'Bank account' : 'UPI') : '';
  const next = earnings.lines.find((line) => line.status !== 'paid');
  const changeLink = onChange ? (
    <Txt v="link" onPress={onChange} style={styles.link} testID="payout-open">
      {details ? 'Change' : 'Add'}
    </Txt>
  ) : undefined;
  return (
    <>
      <Grid cols={2} gap={8}>
        <View style={[styles.box, { backgroundColor: C.green100 }]} testID="r4-paid">
          <Txt v="tiny" w={700} color={C.greenText}>
            PAID THIS YEAR
          </Txt>
          <Txt v="big" size={28} color={C.greenText}>
            {rupees(earnings.paidThisYearPaise)}
          </Txt>
        </View>
        <View style={[styles.box, { backgroundColor: C.orange100 }]} testID="r4-coming">
          <Txt v="tiny" w={700} color={C.orangeText}>
            COMING TO YOU
          </Txt>
          <Txt v="big" size={28} color={C.orangeText}>
            {rupees(coming)}
          </Txt>
        </View>
      </Grid>
      {coming > 0 ? (
        <Txt v="tiny" muted testID="r4-split">
          {t2('{due} waiting for Laboura to approve · {approved} approved, not paid yet', { due: rupees(earnings.duePaise), approved: rupees(earnings.approvedPaise) })}
        </Txt>
      ) : null}

      {next ? <RewardStages line={next} where={details ? `${method} ${details.masked}` : null} /> : null}

      <Sec title="Statement" />
      {earnings.lines.length === 0 ? (
        <Card variant="soft" gap={4}>
          <Txt v="small" muted testID="r4-lines-none">
            No rewards yet. A reward shows here when a person you referred has joined a job.
          </Txt>
        </Card>
      ) : (
        <List>
          {earnings.lines.map((line, i) => (
            <Li
              key={`${line.firstName}-${line.joinedOn ?? ''}-${i}`}
              left={
                line.status === 'paid' ? (
                  <TileIcon pic="done" size={38} />
                ) : (
                  <Tile tone="blue" size={38}>
                    …
                  </Tile>
                )
              }
              title={line.firstName ? t2('{name} joined a job', { name: line.firstName }) : 'A person you referred joined a job'}
              sub={[line.joinedOn ? t2('Joined {date}', { date: formatDateKey(line.joinedOn) }) : null, rewardWords(line.status, line.paidAt, line.referenceLast4)].filter(Boolean).join(' · ')}
              right={
                <Col style={{ alignItems: 'flex-end' }}>
                  <Txt v="small" w={700}>
                    {rupees(line.amountPaise)}
                  </Txt>
                  <Txt v="tiny" muted>
                    {LINE_STATE[line.status]}
                  </Txt>
                </Col>
              }
              last={i === earnings.lines.length - 1}
              testID={`r4-line-${i}`}
            />
          ))}
        </List>
      )}
      <Txt v="tiny" muted>
        {"The year is the Indian financial year, April to March. Laboura's finance team approves and pays each reward."}
      </Txt>

      <Sec title="Where we pay you" />
      <List>
        {details ? (
          <Li
            left={<TileIcon pic="bank" size={38} />}
            title={`${method} · ${details.masked}`}
            sub={changeDay ? t2('A change is waiting. Your new details are used from {day}.', { day: changeDay }) : "From Laboura's records"}
            right={changeLink}
            last
            testID="r4-payout"
          />
        ) : (
          <Li left={<TileIcon pic="bank" size={38} />} title="No payout details yet" sub="Laboura needs a UPI ID or bank account before it can pay a reward." right={changeLink} last testID="r4-payout-none" />
        )}
      </List>
      {onChange ? form : <HelpNote tone="info" text={PAYOUT_CALL_TEXT} testID="r4-payout-help" />}

      <Card variant="soft" gap={6} testID="r4-tax">
        <Txt v="small" w={700}>Tax</Txt>
        <Txt v="tiny" muted>
          If your total for the year crosses the income-tax limit, Laboura deducts TDS and asks for your PAN. You get the certificate from Laboura.
        </Txt>
      </Card>
    </>
  );
}

function People({ people }: { people: readonly ReferralTrack[] }) {
  if (people.length === 0) {
    return (
      <Card variant="soft" gap={4}>
        <Txt v="small" muted testID="r4-people-none">
          No one yet. People who register with your code or link show here.
        </Txt>
      </Card>
    );
  }
  return (
    <>
      <List>
        {people.map((person, i) => {
          const stage = personStage(person.stage);
          const line = personLine(person);
          return (
            <Li
              key={person.id}
              title={person.firstName ? asTyped(person.firstName) : 'Name not shown'}
              sub={line || undefined}
              right={<Pill tone={stage.tone}>{stage.words}</Pill>}
              last={i === people.length - 1}
              testID={`r4-person-${person.id}`}
            />
          );
        })}
      </List>
      <Txt v="tiny" muted>
        First names only. You never see their number or details.
      </Txt>
    </>
  );
}

export default function LiveR4Payouts() {
  const api = useCustomerApi();
  const mine = useMyProfile('referral_partner');
  const profileId = mine.profile?.id ?? '';
  const earnings = useQuery({ queryKey: v3bQueryKeys.earnings(profileId), queryFn: () => api.earnings(profileId), enabled: !!profileId });
  const people = useQuery({ queryKey: v3bQueryKeys.referrals(profileId), queryFn: () => api.referrals(profileId), enabled: !!profileId });
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  // Only for the rule line: the reward is the server's own figure, or the line is left out.
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId });
  const [changing, setChanging] = useState(false);
  const canChange = config.data?.pinNeedsCode === true;
  const rewardPaise = home.data?.kind === 'referral_partner' && home.data.money.rewardPaise > 0 ? home.data.money.rewardPaise : null;

  return (
    <Screen testID="r4-payouts" header={<Header back title="Payouts" sub="Money Laboura sent you" />} tabs={<Tabs kind="ref" active="payouts" plain />}>
      {mine.error ? <ErrorBody error={mine.error} onRetry={mine.retry} /> : null}
      {!mine.error && !mine.profile ? <LoadingBody /> : null}
      {!mine.error && mine.profile ? (
        <>
          {earnings.isError ? <ErrorBody error={earnings.error} onRetry={() => void earnings.refetch()} /> : null}
          {!earnings.isError && !earnings.data ? <LoadingBody /> : null}
          {earnings.data ? (
            <Money
              earnings={earnings.data}
              onChange={canChange ? () => setChanging(true) : null}
              form={
                changing ? (
                  <>
                    {earnings.data.payoutDetails ? (
                      <Note tone="warn">
                        <Txt v="note" color={NOTE_FG.warn} testID="r4-change-note">
                          To change it we send a code to your WhatsApp. New details are used 48 hours after you change them. This protects your money.
                        </Txt>
                      </Note>
                    ) : null}
                    <PayoutForm profileId={profileId} startOpen onSaved={() => void earnings.refetch()} />
                  </>
                ) : null
              }
            />
          ) : null}

          <Sec title="Your people" />
          {people.isError ? <ErrorBody error={people.error} onRetry={() => void people.refetch()} /> : null}
          {!people.isError && !people.data ? <LoadingBody /> : null}
          {people.data ? <People people={people.data} /> : null}

          {rewardPaise !== null ? (
            <Txt v="note" testID="r4-rule">
              {t2('You earn {amount} when a person you referred joins a job.', { amount: rupees(rewardPaise) })}
            </Txt>
          ) : null}
          <Btn label="Refer someone" variant="line" to="R3Refer" testID="r4-refer" />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  box: { flexGrow: 1, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14, justifyContent: 'space-between' },
  link: { paddingVertical: 12, paddingLeft: 10 },
});
