import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { SuitablePerson } from '@/api/interest';
import { queryKeys } from '@/api/queryClient';
import type { BusinessHome } from '@/api/types';
import { v3bQueryKeys, type StaffMember } from '@/api/v3b';
import { useNow } from '@/lib/useNow';
import { useSupport } from '@/screens/shared/useSupport';
import { asTyped, t2 } from '../i18n';
import { useNav } from '../nav';
import { Btn, Col, Hero, Pill, Screen, Sec, Tabs, Txt, type Tone } from '../ui';
import { Name, Rack, RateLink, Slat } from '../board';
import { DeletionCard, ErrorBody, LoadingBody, TermsChangedCard, isBusinessOwner, useMyProfile } from './accountParts';
import { BoardRow, InterviewCard, PersonNumbers, VacancyBoard, isOver, useBusinessFacts, vacancyRows } from './designBusiness';
import { RESULT_DUE, homeNext, type NextStep } from './homeNext';
import { HomeTop } from './homeTop';
import { distanceWords, personTitle, useJobsAndPeople, usePeopleCounts, useSuitablePeople, yearsWords } from './interestParts';
import { guaranteeLine } from './LiveB6Staff';
import { fixedNext, interviewTold, useMatches } from './matchParts';
import { useMeetingsOn } from './payParts';
import { ShopNews } from './shopParts';

/**
 * The business home, connected to Laboura's server (GET /me/profiles/:id/home) and drawn as the approved design
 * (the Wanted Board, owner, 27 Dec 2026): the vacancy is a hanging board, what needs an answer is the navy plate under it with
 * the page's one gold button (homeNext), then two more people, the interviews, the staff and the ways on. It is the normal home from the first minute after sign-up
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

/** The one thing to do next: the only gold button on the page. What needs an answer is a navy plate; a board that is not lit has its words and button under it. */
function NextPlate({ step }: { step: NextStep }) {
  const nav = useNav();
  const tabs = ['B3People', 'B5Hiring'];
  const go = () => (tabs.includes(step.to) ? nav.replace(step.to, step.params) : nav.go(step.to, step.params));
  if (step.key === 'draft' || step.key === 'add' || step.button === null) {
    return (
      <Col gap={6} style={{ paddingTop: 2 }} testID={`b2-next-${step.key}`}>
        <Txt v="title" size={24}>{step.title}</Txt>
        {step.line ? <Txt>{step.line}</Txt> : null}
        {step.button ? <Btn label={step.button} onPress={go} style={{ marginTop: 8 }} testID="b2-next" /> : null}
      </Col>
    );
  }
  return (
    <Hero gap={10} testID={`b2-next-${step.key}`}>
      {step.tone === 'orange' ? <Pill tone="orange">Needs you now</Pill> : null}
      <Name size={38}>{t2(step.title)}</Name>
      {step.line ? <Txt muted>{step.line}</Txt> : null}
      <Btn label={step.button} onPress={go} style={{ marginTop: 4 }} testID="b2-next" />
    </Hero>
  );
}

/** One person who wants the job, or suits it, waiting under the board: the name painted big, three numbers, one button. */
function PersonPlate({ person, onOpen }: { person: SuitablePerson; onOpen: () => void }) {
  return (
    <Hero gap={10} testID="b2-next-want">
      <Pill tone="orange">Wants this job</Pill>
      <Name>{personTitle(person)}</Name>
      <PersonNumbers person={person} />
      <Btn label="See this person" onPress={onOpen} style={{ marginTop: 4 }} testID="b2-next" />
    </Hero>
  );
}

/** One person who works here through Laboura, with the days of the guarantee when the server counts them. */
function StaffSlat({ member, onPress }: { member: StaffMember; onPress: () => void }) {
  const name = member.firstName ? asTyped(member.firstName) : t2('A person');
  const line = [member.trade ? t2(member.trade) : null, guaranteeLine(member)?.split(' · ')[0]].filter(Boolean).join(' · ');
  return <Slat title={name} line={line || null} onPress={onPress} testID={`b2-staff-${member.placementId}`} />;
}

export default function LiveB2Home() {
  const nav = useNav();
  const api = useCustomerApi();
  const mine = useMyProfile('business');
  const people = useJobsAndPeople();
  const meetings = useMeetingsOn();
  const phone = useSupport().phone;
  const profileId = mine.profile?.id ?? '';
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId });
  const data = home.data?.kind === 'business' ? home.data : null;
  const hiring = useQuery({ queryKey: v3bQueryKeys.hiring(profileId), queryFn: () => api.hiring(profileId), enabled: data !== null });
  const placed = data !== null && data.counts.workersPlaced + data.counts.placements > 0;
  const staff = useQuery({ queryKey: v3bQueryKeys.staff(profileId), queryFn: () => api.staff(profileId), enabled: placed });
  const facts = useBusinessFacts(profileId);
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

  const working = (staff.data ?? []).filter((s) => s.state !== 'left' && s.state !== 'replaced');
  const toHiring = () => nav.go('B5Hiring');
  const toStaff = () => nav.go('B6Staff');

  // The board of the step comes first: what the page asks for stands right under it.
  const boards = [...drafts.filter(() => step?.key === 'draft'), ...open, ...active.filter((row) => row.status !== 'open' && !(step?.key === 'draft' && drafts.includes(row)))];
  const topId = step?.params?.vacancyId ?? null;
  const ordered = topId ? [...boards].sort((x, y) => Number(y.id === topId) - Number(x.id === topId)) : boards;
  const front = ordered[0] ?? null;
  const seen = useSuitablePeople(profileId, front?.status === 'open' && front.id ? front.id : '', people === 'on');
  const suited = seen.people.filter((p) => p.interest !== 'both').sort((x, y) => Number(y.interest === 'other_side') - Number(x.interest === 'other_side'));
  const keen = step?.key === 'want' && suited[0]?.interest === 'other_side' ? suited[0] : null;
  const others = suited.filter((p) => p !== keen);
  const openPerson = (person: SuitablePerson) => nav.go('B4Candidate', { vacancyId: front?.id ?? '', ref: person.ref });
  const suitNow = counts?.find((c) => c.vacancyId === front?.id)?.suit ?? seen.first?.total ?? 0;

  return (
    <Screen
      testID="b2-home"
      tabs={<Tabs kind="biz" active="home" plain />}
      header={<HomeTop name={name ? asTyped(name) : t2('Home')} sub={[facts.area ? asTyped(facts.area) : null, code].filter(Boolean).join(' · ') || null} onPress={() => (owner ? nav.go('J2fSalaryNudge', { for: 'business' }) : nav.replace('B7Account'))} testID="b2-card" />}
    >
      {failed ? <ErrorBody error={failed} onRetry={() => (mine.error ? mine.retry() : void home.refetch())} /> : null}
      {!failed && !status ? <LoadingBody /> : null}
      {!failed && status ? (
        <>
          <DeletionCard />
          <TermsChangedCard kind="business" needed={data?.legal?.needsReconsent === true} />
          {stopped ? (
            <Hero gap={8} testID="b2-stopped">
              <Pill tone={status.tone}>{status.pill}</Pill>
              <Name size={38}>{t2(status.title)}</Name>
              <Txt muted>{status.next}</Txt>
            </Hero>
          ) : null}

          {ordered.length > 0 ? (
            <BoardRow count={ordered.length}>
              {ordered.map((row) => (
                <VacancyBoard
                  key={row.key}
                  trade={row.trade}
                  role={row.role}
                  openings={row.openings}
                  pay={row.pay}
                  status={row.status}
                  onPress={() => (row.id && row.status !== 'draft' ? nav.go('Q6Vacancy', { vacancyId: row.id }) : nav.go('B8Setup'))}
                  testID={`b2-vac-${row.key}`}
                />
              ))}
            </BoardRow>
          ) : null}

          {keen ? <PersonPlate person={keen} onOpen={() => openPerson(keen)} /> : step ? <NextPlate step={step} /> : null}
          {stopped ? null : <ShopNews profileId={profileId} />}

          {others.length > 0 ? (
            <>
              <Sec title={t2(keen ? '{n} more suit this vacancy' : '{n} suit this vacancy', { n: Math.max(others.length, suitNow - (keen ? 1 : 0)) })} link="See all" onLink={() => nav.replace('B3People', { vacancyId: front?.id ?? '' })} />
              <Rack>
                {others.slice(0, 2).map((person) => (
                  <Slat key={person.ref} title={personTitle(person)} line={[yearsWords(person.yearsExperience), distanceWords(person.distanceKm)].filter(Boolean).join(' · ') || null} onPress={() => openPerson(person)} testID={`b2-person-${person.ref}`} />
                ))}
              </Rack>
            </>
          ) : null}

          {coming.length > 0 ? <Sec title="Interviews" link="See all" onLink={toHiring} /> : null}
          {coming.slice(0, 2).map((iv) => (
            <InterviewCard key={iv.id} iv={iv} onPress={toHiring} testID={`b2-interview-${iv.id}`} />
          ))}

          {working.length > 0 ? (
            <>
              <Sec title="Your staff" link="See all" onLink={toStaff} />
              <Rack>
                {working.slice(0, 2).map((member) => (
                  <StaffSlat key={member.placementId} member={member} onPress={toStaff} />
                ))}
              </Rack>
            </>
          ) : null}

          <View style={{ marginTop: 6 }}>
            {step?.key === 'add' ? null : <RateLink k={active.length > 0 ? 'Add another vacancy' : 'Add a vacancy'} onPress={() => nav.go('B8Setup', { add: '1' })} testID="b2-add" />}
            {active.length > 1 ? <RateLink k="Your vacancies" v={String(active.length)} onPress={() => nav.go('B8Setup')} testID="b2-vacancies" /> : null}
            <RateLink k={someInterview ? 'Your interviews' : 'No interview yet'} onPress={toHiring} testID="b2-hiring" />
            <RateLink k={working.length > 2 ? t2('All {n} people', { n: working.length }) : 'People you hired through Laboura'} onPress={toStaff} testID="b2-staff" />
            {meetings ? null : <RateLink k="Your shop and the agreement" onPress={() => nav.go('B8Setup')} testID="b2-setup" />}
            <RateLink k="Talk to Laboura" v={phone ?? undefined} onPress={() => nav.go('X2Help')} testID="b2-help" />
          </View>
        </>
      ) : null}
    </Screen>
  );
}
