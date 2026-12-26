import { StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { v3bQueryKeys, type ReferralTrack } from '@/api/v3b';
import type { ReferralHome } from '@/api/types';
import { rupees } from '@/lib/money';
import { useUnreadCount } from '@/push/unread';
import { asTyped, t2, t2Join } from '../i18n';
import { useNav } from '../nav';
import { Between, Btn, C, Card, Col, Grid, Header, Hero, IconBtn, Li, List, NOTE_FG, Note, Pill, Row, Screen, Stat, Tabs, Tile, Txt, ic, type Tone } from '../ui';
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
        <Row gap={8} align="stretch">
          <Stat value={String(registered.length)} label="referred" />
          <Stat value={String(looking)} label="still looking" />
          <Stat value={String(joined)} label="joined a job" />
        </Row>
      </View>
      {shown.length === 0 ? (
        <Card variant="soft" gap={4}>
          <Txt v="small" muted testID="r2-people-none">
            No one yet. People who register with your code or link show here.
          </Txt>
        </Card>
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
  const unread = useUnreadCount();

  const name = details?.name ?? (profile?.displayName || home?.name || '');
  const reward = rewardOf(home);

  return (
    <Screen
      testID="r2-home"
      tabs={<Tabs kind="ref" active="home" plain />}
      header={
        <Header
          kicker={home ? (home.name ? t2('Hello, {name} · tap your card to change details', { name: home.name }) : 'Tap your card to change details') : 'Referral partner'}
          title={home ? undefined : name ? asTyped(name) : 'Home'}
          right={
            <>
              <IconBtn d={ic.help} label="Help" onPress={() => nav.go('X2Help')} />
              <IconBtn d={ic.bell} label="Alerts" dot={unread > 0} onPress={() => nav.go('X1Alerts')} />
            </>
          }
        >
          {home ? (
            <View testID="r2-card">
              <PartnerCard name={name} code={home.code ?? profile?.code ?? null} role={details?.role} area={details?.area} reward={reward} home={home} onPress={() => nav.go('R6Me')} />
            </View>
          ) : null}
        </Header>
      }
    >
      {partner.error ? <ErrorBody error={partner.error} onRetry={partner.retry} /> : null}
      {!partner.error && !home ? <LoadingBody /> : null}
      {!partner.error && home ? (
        <>
          <DeletionCard />
          <TermsChangedCard kind="referral_partner" needed={home.legal?.needsReconsent === true} />
          {home.paused ? (
            <Card variant="focus" tone="due" gap={8} testID="r2-paused">
              <Pill tone="amber">Paused</Pill>
              <Txt v="title">Your partner account is paused</Txt>
              <Txt v="small" muted>Talk to Laboura to start again.</Txt>
            </Card>
          ) : null}
          <ChecksLine home={home} />

          <Hero gap={12}>
            <Grid cols={2} gap={8}>
              <View style={[styles.box, styles.earned]} testID="r2-earned">
                <Txt v="hs">Earned so far</Txt>
                <Txt v="big" size={28} color={C.white}>{rupees(home.money.paidPaise)}</Txt>
              </View>
              <View style={[styles.box, styles.waiting]} testID="r2-waiting">
                <Txt v="cap" w={700} size={13} color={C.navy}>Waiting for you</Txt>
                <Txt v="big" size={28} color={C.navy}>{rupees(waitingPaise(home))}</Txt>
              </View>
            </Grid>
            <Btn label="Refer someone now" variant="white" onPress={() => nav.go('R3Refer')} testID="r2-refer" />
          </Hero>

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
          <Card row onPress={() => nav.go('X2Help')} style={styles.never} testID="r2-help">
            <Tile tone="red" style={styles.neverTile}>!</Tile>
            <Col grow gap={4}>
              <Txt v="small" w={700}>Never take money from anyone</Txt>
              <Txt v="tiny" muted>Laboura never asks you to collect money. If someone does, tell us in Help.</Txt>
            </Col>
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  box: { flexGrow: 1, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12, justifyContent: 'space-between' },
  earned: { backgroundColor: 'rgba(255,255,255,0.14)' },
  waiting: { backgroundColor: C.gold },
  sec: { marginTop: 8, minHeight: 28 },
  shrink: { flexShrink: 1 },
  link: { paddingVertical: 11, paddingLeft: 10 },
  pill: { maxWidth: '46%', flexShrink: 0 },
  never: { alignItems: 'flex-start', backgroundColor: C.red100, borderColor: C.redLine },
  neverTile: { backgroundColor: C.white },
});
