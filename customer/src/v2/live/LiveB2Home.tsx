import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { BusinessHome } from '@/api/types';
import { v3bQueryKeys, type StaffMember } from '@/api/v3b';
import { useUnreadCount } from '@/push/unread';
import { useNow } from '@/lib/useNow';
import { useSupport } from '@/screens/shared/useSupport';
import { asTyped, t2 } from '../i18n';
import { useNav } from '../nav';
import { Pic } from '../pictures';
import { Btn, C, Card, Col, Header, Icon, IconBtn, Li, List, Pill, Row, Screen, Sec, Tabs, Txt, ic, tall, tilePic, type Tone } from '../ui';
import { DeletionCard, ErrorBody, LoadingBody, TermsChangedCard, isBusinessOwner, useMyProfile } from './accountParts';
import { BizCard, Face, IconTile, InterviewCard, Ring, RowCard, VacancyCard, isOver, pic, useBusinessFacts, vacancyRows } from './designBusiness';
import { RESULT_DUE, homeNext, type NextStep } from './homeNext';
import { WaitsForYou, useJobsAndPeople, usePeopleCounts } from './interestParts';
import { StepRow, type Step } from './profileCard';
import { guaranteeLine } from './LiveB6Staff';
import { fixedNext, interviewTold, useMatches } from './matchParts';
import { useMeetingsOn } from './payParts';
import { ShopNews, useShopCheck } from './shopParts';

/**
 * The business home, connected to Laboura's server (GET /me/profiles/:id/home) and drawn as the approved design: the
 * business card in the header, the one thing to do next (homeNext), the vacancies with how many people they have, the
 * interviews, the staff and Laboura's help. It is the normal home from the first minute after sign-up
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
    next: 'Do them under Vacancies. Nothing is paid in these steps.',
  };
}

/** The one thing to do next. Everything under it is plain, so nobody has to choose between cards that shout. */
function NextCard({ step }: { step: NextStep }) {
  const nav = useNav();
  const tabs = ['B3People', 'B5Hiring'];
  const go = () => (tabs.includes(step.to) ? nav.replace(step.to, step.params) : nav.go(step.to, step.params));
  return (
    <Card variant="focus" tone={step.tone === 'orange' ? 'due' : step.tone === 'green' ? 'good' : undefined} gap={14} style={step.button ? null : { paddingVertical: 12 }} testID={`b2-next-${step.key}`}>
      <Row gap={12} align={step.button ? 'flex-start' : 'center'}>
        <Pic name={tilePic(step.icon) ?? 'find'} size={40} tile={false} />
        <Col grow>
          {step.button ? (
            <Txt v="h2">{step.title}</Txt>
          ) : (
            <Txt v="h2" size={15.5} style={tall(20) ?? { lineHeight: 20 }}>{step.title}</Txt>
          )}
          {step.line ? <Txt v="rowSub" muted>{step.line}</Txt> : null}
        </Col>
      </Row>
      {step.button ? <Btn label={step.button} size="lg" onPress={go} testID="b2-next" /> : null}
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
      <Icon d={ic.chev} size={20} color={C.chev} sw={2.4} />
    </Card>
  );
}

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
  const counts = usePeopleCounts(profileId, people === 'on');
  const now = useNow();

  const name = data?.name || mine.profile?.displayName || '';
  const code = data?.code ?? mine.profile?.code ?? null;
  const owner = mine.profile !== null && isBusinessOwner(mine.profile);
  const status = data ? businessStatus(data) : null;
  const failed = mine.error ?? (home.isError || (home.data && !data) ? (home.error ?? new Error('not a business home')) : null);
  const stopped = data !== null && (Boolean(data.suspension) || data.tracker.approval === 'paused');

  const rows = vacancyRows(data, hiring.data, meetings);
  const active = rows.filter((row) => !isOver(row));
  const open = active.filter((row) => row.status === 'open');
  const drafts = active.filter((row) => row.status === 'draft' || row.status === 'awaiting_otp');
  const signed = data?.tracker.agreement === 'signed';
  const photoDue = data !== null && data.tracker.approval !== 'approved' && (meetings ? shop.data?.state === 'photo' && shop.data.canDo : !signed && owner);

  // The nearest interview of a match is told above, in what is happening now: it is not said twice.
  const fixed = fixedNext(matches);
  const fixedAt = fixed?.meeting?.startsAt ? Date.parse(fixed.meeting.startsAt) : null;
  const fixedWho = fixed?.person?.name.split(' ')[0] ?? null;
  const interviews = data?.interviews ?? [];
  const coming = interviews.filter((iv) => (iv.state === 'upcoming' || iv.state === 'waiting_for_candidate') && !(Date.parse(iv.startsAt) === fixedAt && iv.candidate.firstName === fixedWho));
  const due = interviewTold(matches) ? [] : interviews.filter((iv) => iv.state === 'result_due');
  const someInterview = coming.length > 0 || due.length > 0 || matches.length > 0;

  // One card, once everything it is chosen from is known: it must not change under the finger.
  const known = hiring.data !== undefined || hiring.isError;
  const step = !stopped && data !== null && known && people === 'on' && (meetings || active.length === open.length)
    ? homeNext({ matches, resultDue: due.length > 0, drafts: drafts.map((row) => row.trade), live: open.flatMap((row) => (row.id ? [{ id: row.id, trade: row.trade }] : [])), counts, now })
    : !stopped && due.length > 0 ? RESULT_DUE() : null;

  // The people who wait for this business's answer are always seen, also when the one next step is something else.
  const wanted = stopped ? null : ([...(counts ?? [])].filter((c) => c.theyInterested > 0 && open.some((row) => row.id === c.vacancyId)).sort((a, b) => b.theyInterested - a.theyInterested)[0] ?? null);
  const wantedWork = open.find((row) => row.id === wanted?.vacancyId)?.trade ?? '';

  // The shop photo, one proof and the agreement stand on Home from the first day (owner, 28 Dec 2026): not first when an
  // interview waits. An older server says nothing of the proof: then the page is as it was.
  const papers = shop.data;
  const toShop = () => nav.go('B8Setup', { shop: '1' });
  const steps: Step[] = stopped || !papers?.proofKinds || !papers.canDo || papers.state === 'failed' || papers.state === 'blocked' ? [] : [
    { id: 'details', title: 'Details', pic: 'document', state: 'done', onPress: toShop, testID: 'b2-step-details' },
    { id: 'photo', title: 'Shop photo', pic: 'camera', state: papers.state === 'done' || papers.state === 'proof' ? 'done' : papers.state === 'call' ? 'checking' : 'todo', onPress: toShop, testID: 'b2-step-photo' },
    ...(papers.proofKinds.length > 0 ? [{ id: 'proof', title: 'Business proof', pic: 'shield' as const, state: papers.proof || papers.state === 'done' ? ('done' as const) : ('todo' as const), onPress: () => nav.go('B8Setup', { proof: '1' }), testID: 'b2-step-proof' }] : []),
    { id: 'agreement', title: 'Agreement', pic: 'sign', state: signed ? 'done' : 'todo', onPress: () => nav.go('J9Verify', { for: 'business' }), testID: 'b2-step-agreement' },
  ];

  const working = (staff.data ?? []).filter((s) => s.state !== 'left' && s.state !== 'replaced');
  const toHiring = () => nav.go('B5Hiring');
  const toStaff = () => nav.go('B6Staff');

  return (
    <Screen
      testID="b2-home"
      tabs={<Tabs kind="biz" active="home" plain />}
      header={
        <Header
          title="Home"
          inline
          right={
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
              verified={data?.tracker.approval === 'approved'}
              chips={[
                ...(hiring.data ? [open.length === 0 ? t2('No live vacancy') : t2(open.length === 1 ? '1 live vacancy' : '{n} live vacancies', { n: open.length })] : []),
                ...(facts.owner ? [`${t2('Owner')}: ${facts.owner}`] : []),
              ]}
              good={hiring.data && open.length > 0 ? t2(open.length === 1 ? '1 live vacancy' : '{n} live vacancies', { n: open.length }) : undefined}
              photoDue={photoDue && !shop.data?.hasPhoto}
              photoUrl={shop.data?.photoUrl ?? null}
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

          {wanted && step?.key !== 'want' ? (
            <WaitsForYou
              pic="person"
              title={t2(wanted.theyInterested === 1 ? '1 person wants your {work} job' : '{n} people want your {work} job', { n: wanted.theyInterested, work: t2(wantedWork) })}
              sub="Look at them and tap Interested. It is free."
              onPress={() => nav.replace('B3People', { vacancyId: wanted.vacancyId })}
              testID="b2-wants-you"
            />
          ) : null}
          {step ? <NextCard step={step} /> : null}
          {stopped ? null : <ShopNews profileId={profileId} />}
          {steps.length > 0 ? (
            <Card gap={12} testID="b2-steps">
              <Txt v="h2">Your business</Txt>
              <StepRow steps={steps} />
              {steps.some((x) => x.state !== 'done') ? <Txt v="tiny" muted>Finish these before your first interview. Job seekers never see your photo or your papers.</Txt> : null}
            </Card>
          ) : null}

          <Sec title="Your vacancies" link={active.length > 0 ? 'See all' : undefined} onLink={active.length > 0 ? () => nav.go('B8Setup') : undefined} />
          {active.slice(0, 2).map((row) => (
            <VacancyCard
              key={row.key}
              trade={row.trade}
              role={row.role}
              openings={row.openings}
              pay={null}
              status={row.status}
              people={counts?.find((c) => c.vacancyId === row.id) ?? null}
              onPress={() => (row.id && row.status !== 'draft' ? nav.go('Q6Vacancy', { vacancyId: row.id }) : nav.go('B8Setup'))}
              testID={`b2-vac-${row.key}`}
            />
          ))}
          <RowCard d={ic.plus} title={active.length > 0 ? 'Add another vacancy' : 'Add a vacancy'} sub="Tell us who you need" onPress={() => nav.go('B8Setup', { add: '1' })} testID="b2-add" />

          <Sec title="Interviews" />
          {coming.slice(0, 2).map((iv) => (
            <InterviewCard key={iv.id} iv={iv} onPress={toHiring} testID={`b2-interview-${iv.id}`} />
          ))}
          <RowCard
            d={ic.cal}
            title={someInterview ? 'Your interviews' : 'No interview yet'}
            sub={someInterview ? 'To do, coming and done' : 'People who said yes too show here.'}
            onPress={toHiring}
            testID="b2-hiring"
          />

          <Sec title="Your staff" />
          {working.slice(0, 2).map((member) => (
            <StaffCard key={member.placementId} member={member} onPress={toStaff} />
          ))}
          <RowCard
            d={ic.user}
            pic="team"
            tone="green"
            title={working.length > 2 ? t2('All {n} people', { n: working.length }) : 'People you hired through Laboura'}
            sub={placed ? undefined : 'Once someone joins, they show here.'}
            onPress={toStaff}
            testID="b2-staff"
          />

          <List>
            {meetings ? null : <Li left={<IconTile d={pic.shop} size={50} />} title="Your shop and the agreement" sub={status.title} chevron onPress={() => nav.go('B8Setup')} testID="b2-setup" />}
            <Li
              left={<IconTile d={pic.talk} size={50} />}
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
