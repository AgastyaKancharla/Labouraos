import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { BusinessHome } from '@/api/types';
import { v3bQueryKeys, type StaffMember } from '@/api/v3b';
import { useUnreadCount } from '@/push/unread';
import { useSupport } from '@/screens/shared/useSupport';
import { asTyped, t2 } from '../i18n';
import { useNav } from '../nav';
import { Between, Btn, C, Card, Col, Header, Icon, IconBtn, Li, List, Pill, Row, Screen, Sec, Tabs, Txt, ic, type Tone } from '../ui';
import { DeletionCard, ErrorBody, LoadingBody, TermsChangedCard, isBusinessOwner, useMyProfile } from './accountParts';
import { NotOpenYet, countsLine } from './bizParts';
import { BizCard, CalmCard, Face, IconTile, InterviewCard, Ring, RowCard, VacancyLines, isOver, pic, useBusinessFacts, vacancyRows, vacancyTitle, type VacancyRow } from './designBusiness';
import { useJobsAndPeople, useSuitablePeople } from './interestParts';
import { guaranteeLine } from './LiveB6Staff';
import { MatchNews, fixedNext, interviewTold, useMatches } from './matchParts';
import { useMeetingsOn } from './payParts';
import { ShopNews, useShopCheck } from './shopParts';

/**
 * The business home, connected to Laboura's server (GET /me/profiles/:id/home) and drawn as the approved design: the
 * business card in the header, what is happening now, what needs an answer, the next interviews, the staff, the
 * vacancies with their real counts, and Laboura's help. It is the normal home from the first minute after sign-up
 * (owner, 25 Dec 2026: no status card in the way, and no call button; the call-back is under Help). A business on hold
 * or paused is told so at the top. The vacancies' own pages and counts come from GET …/hiring, the staff from
 * GET …/staff and the card's address from GET …/details: when one of them does not come, only its part is left out.
 */

export interface HomeStatus {
  tone: Tone;
  pill: string;
  title: string;
  next: string;
}

/** Where the business stands, from the server's own tracker. */
export function businessStatus(home: BusinessHome): HomeStatus {
  if (home.suspension) return { tone: 'red', pill: 'On hold', title: 'Your business account is on hold', next: 'Talk to Laboura to know why and what to do next.' };
  const tracker = home.tracker;
  if (tracker.approval === 'paused') return { tone: 'amber', pill: 'Paused', title: 'Your business is paused', next: 'Talk to Laboura to start again.' };
  if (tracker.approval === 'approved') {
    return { tone: 'green', pill: 'Checked', title: 'Your business is checked', next: 'Add your vacancies below. People who fit show under People.' };
  }
  if (tracker.visit === 'booked') return { tone: 'blue', pill: 'Visit booked', title: 'A Laboura visit to your shop is booked', next: 'After the visit, Laboura checks your business.' };
  if (tracker.agreement === 'signed') return { tone: 'blue', pill: 'Signed', title: 'Your agreement is signed', next: 'Laboura calls you if anything else is needed.' };
  return {
    tone: 'amber',
    pill: 'Not checked yet',
    title: 'Left to do: your photos and the agreement',
    next: 'Do them under Set up and vacancies. Nothing is paid in these steps.',
  };
}

/** People to look at now: how many the server found for the one open vacancy, or the way to pick a vacancy. */
function PeopleNews({ profileId, open, on }: { profileId: string; open: readonly VacancyRow[]; on: boolean }) {
  const nav = useNav();
  const only = open.length === 1 ? (open[0] ?? null) : null;
  const { first, people } = useSuitablePeople(profileId, only?.id ?? '', on);
  const total = first !== null && first.waiting === null ? first.total : 0;
  // Counted only when every person of the list is here: half a list would give a wrong number.
  const keen = people.length >= total ? people.filter((p) => p.interest === 'other_side').length : 0;
  const go = () => nav.replace('B3People');
  if (only === null || total === 0) {
    return (
      <Card gap={12} testID="b2-people-card">
        <Row gap={12} align="flex-start">
          <IconTile d={ic.users} />
          <Col gap={4} grow>
            <Txt v="h2">People for your vacancies</Txt>
            <Txt v="small" muted>People who suit your open vacancies</Txt>
          </Col>
        </Row>
        <Btn label="See people" variant="line" onPress={go} testID="b2-people" />
      </Card>
    );
  }
  return (
    <Card variant="focus" gap={14} testID="b2-people-card">
      <Pill tone="blue">What is happening now</Pill>
      <Row gap={12} align="flex-start">
        <IconTile d={ic.users} />
        <Col gap={4} grow>
          <Txt v="title">{t2(total === 1 ? '1 person suits your {work} vacancy' : '{n} people suit your {work} vacancy', { n: total, work: t2(only.trade) })}</Txt>
          {keen > 0 ? <Txt v="small" muted>{t2(keen === 1 ? '1 of them is interested in your vacancy' : '{n} of them are interested in your vacancy', { n: keen })}</Txt> : null}
        </Col>
      </Row>
      <Row gap={0} style={{ paddingLeft: 4 }}>
        {people.slice(0, 5).map((p) => (
          <Face key={p.ref} name={p.firstName} w={44} h={44} radius={22} style={{ marginRight: -8, borderWidth: 3, borderColor: C.white }} />
        ))}
      </Row>
      <Btn label="See people" size="lg" onPress={go} testID="b2-people" />
      <Txt v="tiny" muted center>Looking and tapping Interested is free.</Txt>
    </Card>
  );
}

/** How far the vacancy that moves most got: filled places in the ring, and the server's own counts beside it. */
function VacancyNow({ row, meetings }: { row: VacancyRow; meetings: boolean }) {
  if (!row.counts || !row.openings || row.filled === null) return null;
  return (
    <Card gap={14} testID="b2-now">
      <Txt v="h2">{vacancyTitle(row)}</Txt>
      <Row gap={16}>
        <Ring size={92} edge={10} color={row.filled >= row.openings ? C.green : C.blue}>
          <Txt v="title">{`${row.filled}/${row.openings}`}</Txt>
          <Txt v="cap" muted>filled</Txt>
        </Ring>
        <Col gap={6} grow>
          <Txt v="small" w={700}>{countsLine({ counts: row.counts }, meetings)}</Txt>
          <Txt v="tiny" muted>See every step under Hiring.</Txt>
        </Col>
      </Row>
    </Card>
  );
}

/** One person who works here through Laboura: the days of the guarantee in the ring, when the server counts them. */
function StaffCard({ member, onPress }: { member: StaffMember; onPress: () => void }) {
  const g = member.guarantee;
  const name = member.firstName ? asTyped(member.firstName) : t2('A person');
  const line = guaranteeLine(member);
  return (
    <Card row onPress={onPress} testID={`b2-staff-${member.placementId}`}>
      {g && g.plan === 'guarantee' && g.day !== null && !member.guaranteeEnded ? (
        <Ring size={56} edge={6} color={C.green}>
          <Txt v="cap" w={700}>{`${Math.max(0, Math.min(g.day, g.of))}/${g.of}`}</Txt>
        </Ring>
      ) : (
        <Face name={member.firstName} w={56} h={56} radius={28} />
      )}
      <Col gap={4} grow>
        <Txt v="small" w={700}>{[name, member.trade ? t2(member.trade) : null].filter(Boolean).join(' · ')}</Txt>
        {line ? <Txt v="tiny" muted>{line}</Txt> : null}
      </Col>
      <Icon d={ic.chev} size={18} color="#7385A8" sw={2.4} />
    </Card>
  );
}

/** Only what the app itself holds to while paid interviews are on (contract §26). */
const PROTECT: readonly { title: string; body: string; d: string }[] = [
  { title: 'You look first', body: 'Looking and tapping Interested is free.', d: ic.search },
  { title: 'ID check before the interview', body: "The person's government ID is checked before your interview is fixed.", d: ic.shield },
  { title: 'Numbers stay private', body: 'Calls between you and the person go through Laboura.', d: ic.lock },
];

export default function LiveB2Home() {
  const nav = useNav();
  const api = useCustomerApi();
  const mine = useMyProfile('business');
  const people = useJobsAndPeople();
  const meetings = useMeetingsOn();
  const phone = useSupport().phone;
  const unread = useUnreadCount();
  const profileId = mine.profile?.id ?? '';
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId });
  const data = home.data?.kind === 'business' ? home.data : null;
  const hiring = useQuery({ queryKey: v3bQueryKeys.hiring(profileId), queryFn: () => api.hiring(profileId), enabled: data !== null });
  const placed = data !== null && data.counts.workersPlaced + data.counts.placements > 0;
  const staff = useQuery({ queryKey: v3bQueryKeys.staff(profileId), queryFn: () => api.staff(profileId), enabled: placed });
  const facts = useBusinessFacts(profileId);
  const shop = useShopCheck(profileId);
  const { matches } = useMatches(profileId);

  const name = data?.name || mine.profile?.displayName || '';
  const code = data?.code ?? mine.profile?.code ?? null;
  const owner = mine.profile !== null && isBusinessOwner(mine.profile);
  const status = data ? businessStatus(data) : null;
  const failed = mine.error ?? (home.isError || (home.data && !data) ? (home.error ?? new Error('not a business home')) : null);
  const stopped = data !== null && (Boolean(data.suspension) || data.tracker.approval === 'paused');

  const rows = vacancyRows(data, hiring.data, meetings);
  const active = rows.filter((row) => !isOver(row));
  const open = active.filter((row) => row.status === 'open');
  const moving = active.find((row) => row.counts !== null && row.counts.interviews + row.counts.selected + row.counts.joined > 0) ?? null;
  const signed = data?.tracker.agreement === 'signed';
  const photoDue = data !== null && data.tracker.approval !== 'approved' && (meetings ? shop.data?.state === 'photo' && shop.data.canDo : !signed && owner);

  // The nearest interview of a match is told above, in what is happening now: it is not said twice.
  const fixed = fixedNext(matches);
  const fixedAt = fixed?.meeting?.startsAt ? Date.parse(fixed.meeting.startsAt) : null;
  const fixedWho = fixed?.person?.name.split(' ')[0] ?? null;
  const interviews = data?.interviews ?? [];
  const coming = interviews.filter((iv) => (iv.state === 'upcoming' || iv.state === 'waiting_for_candidate') && !(Date.parse(iv.startsAt) === fixedAt && iv.candidate.firstName === fixedWho));
  const due = interviewTold(matches) ? [] : interviews.filter((iv) => iv.state === 'result_due');
  const someInterview = coming.length > 0 || due.length > 0 || fixed !== null;

  const working = (staff.data ?? []).filter((s) => s.state !== 'left' && s.state !== 'replaced');
  const toHiring = () => nav.go('B5Hiring');
  const toStaff = () => nav.go('B6Staff');

  return (
    <Screen
      testID="b2-home"
      tabs={<Tabs kind="biz" active="home" plain />}
      header={
        <Header
          sub={owner ? 'Tap the card to change your details' : undefined}
          left={
            <>
              <IconBtn d={ic.help} label="Help" onPress={() => nav.go('X2Help')} />
              <IconBtn d={ic.bell} label="Alerts" dot={unread > 0} onPress={() => nav.go('X1Alerts')} />
            </>
          }
        >
          {name ? (
            <BizCard
              name={name}
              code={code}
              kind={facts.kind}
              area={facts.area}
              street={facts.street}
              verified={data?.tracker.approval === 'approved'}
              chips={[
                ...(hiring.data ? [open.length === 0 ? t2('No open vacancy') : t2(open.length === 1 ? '1 open vacancy' : '{n} open vacancies', { n: open.length })] : []),
                ...(facts.owner ? [`${t2('Owner')}: ${facts.owner}`] : []),
              ]}
              photoDue={photoDue}
              edit={owner ? 'Edit' : undefined}
              onPress={() => (owner ? nav.go('J2fSalaryNudge', { for: 'business' }) : nav.replace('B7Account'))}
              testID="b2-card"
            />
          ) : null}
        </Header>
      }
    >
      {failed ? <ErrorBody error={failed} onRetry={() => (mine.error ? mine.retry() : void home.refetch())} /> : null}
      {!failed && !status ? <LoadingBody /> : null}
      {!failed && status ? (
        <>
          <DeletionCard />
          <TermsChangedCard kind="business" needed={data?.legal?.needsReconsent === true} />
          {stopped ? (
            <Card variant="focus" tone="due" gap={8} testID="b2-stopped">
              <Pill tone={status.tone}>{status.pill}</Pill>
              <Txt v="title">{status.title}</Txt>
              <Txt v="small" muted>
                {status.next}
              </Txt>
            </Card>
          ) : null}

          <MatchNews side="business" profileId={profileId} testID="b2-match" />
          {meetings && !stopped ? <NotOpenYet home={data} testID="b2-draft" /> : null}
          {stopped ? null : <ShopNews profileId={profileId} />}
          {people === 'off' ? (
            <CalmCard d={ic.users} title="People who suit you will show here" body="People who suit your vacancies will show here. Your interviews are under Hiring." testID="b2-people-off" />
          ) : (
            <PeopleNews profileId={profileId} open={open} on={people === 'on'} />
          )}
          {moving ? <VacancyNow row={moving} meetings={meetings} /> : null}

          {due.length > 0 ? (
            <>
              <Between style={{ marginTop: 8, minHeight: 28 }}>
                <Txt v="h2">Also needs you</Txt>
                <Pill tone="red">{String(due.length)}</Pill>
              </Between>
              <List>
                {due.map((iv, i) => (
                  <Li
                    key={iv.id}
                    left={<IconTile small d={pic.ask} tone="amber" />}
                    title={iv.candidate.firstName ? t2('How did the interview with {name} go?', { name: iv.candidate.firstName }) : 'How did the interview go?'}
                    sub="Tell us: Selected or Not selected."
                    chevron
                    last={i === due.length - 1}
                    onPress={toHiring}
                    testID={`b2-due-${iv.id}`}
                  />
                ))}
              </List>
            </>
          ) : null}

          <Sec title="Interviews" />
          {coming.slice(0, 3).map((iv) => (
            <InterviewCard key={iv.id} iv={iv} onPress={toHiring} testID={`b2-interview-${iv.id}`} />
          ))}
          <RowCard
            d={ic.cal}
            title={someInterview ? 'Hiring' : 'No interviews yet'}
            sub={someInterview ? 'Your vacancies, the people shown and interviews' : 'When an interview is fixed, its day and time show here.'}
            onPress={toHiring}
            testID="b2-hiring"
          />

          <Sec title="Your staff" />
          {working.slice(0, 2).map((member) => (
            <StaffCard key={member.placementId} member={member} onPress={toStaff} />
          ))}
          <RowCard
            d={ic.user}
            tone="green"
            title={working.length > 2 ? t2('All {n} people', { n: working.length }) : 'People you hired through Laboura'}
            sub={placed ? undefined : 'Once someone joins, they show here.'}
            onPress={toStaff}
            testID="b2-staff"
          />

          <Sec title="Your vacancies" link="Manage" onLink={() => nav.go('B8Setup')} />
          <List>
            <VacancyLines rows={active.slice(0, 4)} meetings={meetings} last={false} testID="b2-vac" />
            <Li left={<IconTile small d={ic.plus} />} chevron last onPress={() => nav.go('B8Setup', { add: '1' })} testID="b2-add">
              <Txt v="small" w={700} color={C.blue}>
                {active.length > 0 ? 'Add another vacancy' : 'Add a vacancy'}
              </Txt>
              <Txt v="tiny" muted>Tell us who you need</Txt>
            </Li>
          </List>

          {meetings ? (
            <>
              <Sec title="How Laboura protects you" />
              <Card variant="soft" gap={14} testID="b2-protect">
                {PROTECT.map((item) => (
                  <Row key={item.title} gap={12} align="flex-start">
                    <IconTile small d={item.d} tone="green" />
                    <Col grow>
                      <Txt v="small" w={700}>{item.title}</Txt>
                      <Txt v="tiny" muted>{item.body}</Txt>
                    </Col>
                  </Row>
                ))}
              </Card>
            </>
          ) : null}

          <List>
            <Li left={<IconTile small d={pic.shop} />} title="Set up and vacancies" sub={meetings ? 'Your vacancies, your shop and the agreement' : status.title} chevron onPress={() => nav.go('B8Setup')} testID="b2-setup" />
            <Li
              left={<IconTile small d={pic.talk} />}
              title="Talk to Laboura"
              sub={phone ? [phone, code ? t2('ID {code}', { code }) : null].filter(Boolean).join(' · ') : 'Help, phone and email'}
              chevron
              last
              onPress={() => nav.go('X2Help')}
              testID="b2-help"
            />
          </List>
        </>
      ) : null}
    </Screen>
  );
}
