import { StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { v3bQueryKeys, type ReferralTrack } from '@/api/v3b';
import type { ReferralHome } from '@/api/types';
import { rupees } from '@/lib/money';
import { asTyped, t2, t2Join } from '../i18n';
import { useNav } from '../nav';
import { EmptyRack, Name, Numbers } from '../board';
import { HomeTop } from './homeTop';
import { Between, Btn, C, Hero, Li, List, NOTE_FG, Note, Pill, Screen, Tabs, Txt, type Tone } from '../ui';
import { DeletionCard, ErrorBody, LoadingBody, TermsChangedCard } from './accountParts';
import { PartnerCard, usePartnerDetails, waitingPaise } from './designPartner';
import { personStage } from './LiveR4Payouts';
import { checksDone, dayOf, rewardOf, usePartner } from './partnerParts';

/**
 * The referral partner's home, drawn as the design's R2Home, on Laboura's server: the Partner ID card in the header, one
 * small line on what is left before being paid, the money (GET /me/profiles/:id/home), the people referred with their
 * counts (GET …/referrals) and the rule. Every number is the server's. When the people or the saved details cannot be
 * read, that piece is left out and the rest still works. No call button and no sign-up card (owner, 25 Dec 2026).
 */

/** Most people listed on the home; all of them are under Payouts. */
const PEOPLE_SHOWN = 5;

/** What a referred person's reward or work stands at, for the pill on the right. */
export function personPill(person: ReferralTrack): { words: string; tone: Tone } {
  const amount = person.earning ? rupees(person.earning.amountPaise) : '';
  if (person.earning) return person.earning.status === 'paid' ? { words: t2('{amount} paid', { amount }), tone: 'green' } : { words: t2('{amount} coming', { amount }), tone: 'amber' };
  if (person.stage === 'joined' || person.stage === 'not_joined' || person.stage === 'lead_sent') return personStage(person.stage);
  return { words: 'No job yet', tone: 'grey' };
}

/** "Joined a job · Registered Sun 1 Nov", from the server's stage and day. */
export function personSub(person: ReferralTrack): string {
  const day = dayOf(person.referredAt);
  const stage = person.stage === 'joined' || person.stage === 'interview' ? personStage(person.stage).words : null;
  return t2Join([stage, day ? t2(person.kind === 'lead' ? 'Sent {day}' : 'Registered {day}', { day }) : null], ' · ');
}

/** The one small line about the checks: how many are done, and what they hold back. */
function ChecksLine({ home }: { home: ReferralHome }) {
  const nav = useNav();
  const n = checksDone(home);
  const total = Object.keys(home.steps).length;
  const waiting = waitingPaise(home);
  const amount = rupees(waiting);
  const ready = n === total;
  const words = ready
    ? waiting > 0
      ? t2('{n} of {total} checks done. {amount} reaches you after Laboura approves it.', { n, total, amount })
      : t2('{n} of {total} checks done. Your rewards can be paid to you.', { n, total })
    : waiting > 0
      ? t2('{amount} is waiting for you. {n} of {total} checks done. Tap to finish them ›', { amount, n, total })
      : t2('Before you can be paid: {n} of {total} checks done ›', { n, total });
  return (
    <Note tone={ready ? 'ok' : 'warn'} onPress={() => nav.go('R5Ready')}>
      <Txt v="note" color={ready ? NOTE_FG.ok : NOTE_FG.warn} testID="r2-ready">
        {words}
      </Txt>
    </Note>
  );
}

function People({ people }: { people: readonly ReferralTrack[] }) {
  const nav = useNav();
  const registered = people.filter((person) => person.kind !== 'lead');
  const joined = registered.filter((person) => person.stage === 'joined').length;
  const looking = registered.filter((person) => person.stage === 'registered' || person.stage === 'paid' || person.stage === 'interview').length;
  const shown = people.slice(0, PEOPLE_SHOWN);
  return (
    <>
      <Between style={styles.sec}>
        <Txt v="h2" style={styles.shrink}>Your people</Txt>
        <Txt v="link" onPress={() => nav.go('R4Payouts')} style={styles.link} testID="r2-payouts">
          See payouts
        </Txt>
      </Between>
      <View testID="r2-funnel">
        <Numbers items={[{ n: String(registered.length), under: t2('referred') }, { n: String(looking), under: t2('still looking') }, { n: String(joined), under: t2('joined a job') }]} />
      </View>
      {shown.length === 0 ? (
        <EmptyRack line="No one yet. People who register with your code or link show here." testID="r2-people-none" />
      ) : (
        <List>
          {shown.map((person, i) => {
            const pill = personPill(person);
            return (
              <Li
                key={person.id}
                title={person.firstName ? asTyped(person.firstName) : 'Name not shown'}
                sub={personSub(person) || undefined}
                right={
                  <View style={styles.pill}>
                    <Pill tone={pill.tone}>{pill.words}</Pill>
                  </View>
                }
                last={i === shown.length - 1}
                testID={`r2-person-${person.id}`}
              />
            );
          })}
        </List>
      )}
    </>
  );
}

export default function LiveR2Home() {
  const nav = useNav();
  const api = useCustomerApi();
  const partner = usePartner();
  const { home, profile } = partner;
  const profileId = profile?.id ?? '';
  const details = usePartnerDetails(profileId);
  const people = useQuery({ queryKey: v3bQueryKeys.referrals(profileId), queryFn: () => api.referrals(profileId), enabled: profileId !== '' });

  const name = details?.name ?? (profile?.displayName || home?.name || '');
  const reward = rewardOf(home);

  return (
    <Screen testID="r2-home" tabs={<Tabs kind="ref" active="home" plain />} header={<HomeTop name={home?.name ? t2('Hello, {name}', { name: home.name }) : t2('Home')} sub={home ? t2('Referral partner') : null} />}>
      {partner.error ? <ErrorBody error={partner.error} onRetry={partner.retry} /> : null}
      {!partner.error && !home ? <LoadingBody /> : null}
      {!partner.error && home ? (
        <>
          <DeletionCard />
          <TermsChangedCard kind="referral_partner" needed={home.legal?.needsReconsent === true} />
          {home.paused ? (
            <Hero gap={8} testID="r2-paused">
              <Pill tone="orange">Paused</Pill>
              <Txt v="title">Your partner account is paused</Txt>
              <Txt v="hs">Talk to Laboura to start again.</Txt>
            </Hero>
          ) : null}
          <View testID="r2-card">
            <PartnerCard name={name} code={home.code ?? profile?.code ?? null} role={details?.role} area={details?.area} reward={reward} home={home} onPress={() => nav.go('R6Me')} />
          </View>
          <View style={styles.money}>
            <View testID="r2-earned">
              <Txt v="tiny" muted>Earned so far</Txt>
              <Name size={46} room={150}>{rupees(home.money.paidPaise)}</Name>
            </View>
            <View testID="r2-waiting">
              <Txt v="tiny" muted>Waiting for you</Txt>
              <Name size={46} room={150}>{rupees(waitingPaise(home))}</Name>
            </View>
          </View>
          <Btn label="Refer someone now" onPress={() => nav.go('R3Refer')} testID="r2-refer" />
          <ChecksLine home={home} />

          {people.data ? (
            <People people={people.data} />
          ) : (
            <List>
              <Li title="Payouts and your people" sub="What Laboura paid you and what is coming" chevron last onPress={() => nav.go('R4Payouts')} testID="r2-payouts" />
            </List>
          )}

          <Txt v="note" testID="r2-reward">
            {t2Join(
              [
                reward !== null ? t2('You earn {amount} when a person you referred joins a job.', { amount: rupees(reward) }) : 'You earn when a person you referred joins a job.',
                'It is paid after your checks are done and Laboura approves it.',
                'First names only. You never see their number or details.',
              ],
              ' ',
            )}
          </Txt>
          <List>
            <Li chevron last onPress={() => nav.go('X2Help')} testID="r2-help">
              <Txt v="small" w={700} color={C.redText}>Never take money from anyone</Txt>
              <Txt v="tiny" muted>Laboura never asks you to collect money. If someone does, tell us in Help.</Txt>
            </Li>
          </List>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  money: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 28, rowGap: 8 },
  sec: { marginTop: 8, minHeight: 28 },
  shrink: { flexShrink: 1 },
  link: { paddingVertical: 11, paddingLeft: 10 },
  pill: { maxWidth: '46%', flexShrink: 0 },
});
