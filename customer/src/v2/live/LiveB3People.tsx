import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { SuitablePerson } from '@/api/interest';
import { queryKeys } from '@/api/queryClient';
import { v3bQueryKeys, type HiringVacancy } from '@/api/v3b';
import { useI18n } from '@/i18n';
import { t2, t2Join } from '../i18n';
import { useNav, useParams } from '../nav';
import { Btn, C, Card, Chip, Col, Header, Note, Row, Screen, Sec, Tabs, Tag, Txt, ic } from '../ui';
import { wantsLine } from './extras';
import { LoadingBody, useMyProfile } from './accountParts';
import { NotLiveYet } from './bizParts';
import { CalmCard, Face, RowCard } from './designBusiness';
import { NoteTags, TeamLooks, hasNote, splitFits, InterestPill, PeopleWaitingCard, ShowMore, distanceWords, isFeatureOff, listProblem, personTitle, shiftName, useJobsAndPeople, usePeopleCounts, useSuitablePeople, yearsWords } from './interestParts';

/**
 * "People for your vacancy", connected (the remade B3People on Laboura's real server): the people who
 * suit one open vacancy by the server's own rules, a page at a time, with the first name, age, work,
 * years, languages, distance and shift, and where "Interested" stands. No photo, surname, number, wanted pay or
 * address is sent, so none is drawn: the first letter of the name stands where the design has the photo. The filters
 * look only through the people loaded so far.
 *
 * This tab is always people, never a list of vacancies (owner, 27 Dec 2026: he could not tell it from Hiring): the vacancy
 * is a button in the header. Once both sides said yes a person moves to Interviews.
 */

const vacancyTitle = (v: HiringVacancy) => t2Join([v.trade, v.role], ' · ');

function PersonCard({ person, onOpen }: { person: SuitablePerson; onOpen: () => void }) {
  const work = t2Join([person.trade, yearsWords(person.yearsExperience)], ' · ');
  const tags = [hasNote(person, 'distance') ? null : distanceWords(person.distanceKm), hasNote(person, 'shift') ? null : shiftName(person.shift)].filter((x): x is string => x !== null);
  return (
    <Card gap={10} onPress={onOpen} testID={`b3-person-${person.ref}`}>
      <Row gap={14} align="flex-start">
        <Face name={person.firstName} w={72} h={84} radius={16} />
        <Col gap={5} grow>
          <Txt v="h2">{personTitle(person)}</Txt>
          <InterestPill interest={person.interest} side="business" />
          {work ? <Txt v="small">{work}</Txt> : null}
          {person.languages.length > 0 ? (
            <Txt v="tiny" muted>
              {t2('Speaks {languages}', { languages: t2Join(person.languages) })}
            </Txt>
          ) : null}
        </Col>
      </Row>
      {tags.length > 0 ? (
        <Row wrap gap={6} style={{ marginTop: 2 }}>
          {tags.map((tag) => (
            <Tag key={tag}>{tag}</Tag>
          ))}
        </Row>
      ) : null}
      {wantsLine(person.wants) ? <Txt v="small" testID={`b3-wants-${person.ref}`}>{wantsLine(person.wants)}</Txt> : null}
      <NoteTags notes={person.notes} side="business" testID={`b3-note-${person.ref}`} />
      <Btn label="See this person" variant="line" size="sm" block onPress={onOpen} testID={`b3-see-${person.ref}`} />
    </Card>
  );
}

interface PeopleFilter {
  key: string;
  label: string;
  fits: (person: SuitablePerson) => boolean;
}

const NEAR_KM = 3;

/** The filters that really divide the people on the screen: one that fits all of them, or none, is not offered. */
export function peopleFilters(people: readonly SuitablePerson[]): PeopleFilter[] {
  // Three people are read faster than three filters.
  if (people.length < 4) return [];
  const spoken = [...new Set(people.flatMap((p) => p.languages))];
  const all: PeopleFilter[] = [
    { key: 'keen', label: 'Wants this job', fits: (p) => p.interest === 'other_side' },
    { key: 'near', label: t2('Within {n} km', { n: NEAR_KM }), fits: (p) => p.distanceKm !== null && p.distanceKm <= NEAR_KM },
    { key: 'long', label: '5 years or more', fits: (p) => (p.yearsExperience ?? 0) >= 5 },
    ...spoken.map((language) => ({ key: `speaks:${language}`, label: language, fits: (p: SuitablePerson) => p.languages.includes(language) })),
  ];
  return all.filter((f) => {
    const n = people.filter(f.fits).length;
    return n > 0 && n < people.length;
  });
}

/** For which vacancy: one button each, the live ones with how many people they have. Never a page of its own. */
function VacancyChips({ rows, value, onPick }: { rows: readonly { id: string; label: string }[]; value: string; onPick: (id: string) => void }) {
  if (rows.length < 2) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 14 }} testID="b3-vacancies">
      {rows.map((row) => {
        const on = row.id === value;
        return (
          <Pressable key={row.id} onPress={() => onPick(row.id)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[st.tab, on ? { backgroundColor: C.white } : null]} testID={`b3-pick-${row.id}`}>
            <Txt v="small" w={700} color={on ? C.blue : C.white}>{row.label}</Txt>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export default function LiveB3People() {
  const nav = useNav();
  const { t } = useI18n();
  const api = useCustomerApi();
  const asked = useParams().vacancyId ?? '';
  const mine = useMyProfile('business');
  const profileId = mine.profile?.id ?? '';
  const feature = useJobsAndPeople();
  const on = feature === 'on';
  const hiring = useQuery({ queryKey: v3bQueryKeys.hiring(profileId), queryFn: () => api.hiring(profileId), enabled: on && profileId !== '' });
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: on && profileId !== '' });
  const counts = usePeopleCounts(profileId, on);
  const live = (hiring.data?.vacancies ?? []).filter((v) => v.status === 'open');
  const drafts = home.data?.kind === 'business' ? home.data.vacancies.filter((v) => v.status === 'draft') : [];
  const [picked, setPicked] = useState('');
  // The vacancy that was opened, else the one most people want, else the one most people suit, else the newest.
  const best = [...(counts ?? [])].filter((c) => live.some((v) => v.id === c.vacancyId)).sort((a, b) => b.theyInterested - a.theyInterested || b.suit - a.suit)[0];
  const known = (id: string) => live.some((v) => v.id === id) || drafts.some((v) => v.id === id);
  const vacancyId = picked && known(picked) ? picked : asked || best?.vacancyId || live[0]?.id || drafts[0]?.id || '';
  const draft = drafts.find((v) => v.id === vacancyId) ?? null;
  const { list, first, people } = useSuitablePeople(profileId, draft ? '' : vacancyId, on);
  const [filter, setFilter] = useState('');
  // Both said yes: this person is under Interviews from now on, so nobody stands in two places.
  const toSee = people.filter((p) => p.interest !== 'both').sort((a, b) => Number(b.interest === 'other_side') - Number(a.interest === 'other_side'));
  const agreed = people.length - toSee.length;
  const filters = peopleFilters(toSee);
  const chosen = filters.find((f) => f.key === filter) ?? null;
  const shown = chosen ? toSee.filter(chosen.fits) : toSee;

  const off = feature === 'off' || isFeatureOff(list.error);
  const listed = hiring.data !== undefined && !home.isLoading;
  const none = listed && vacancyId === '';
  const ready = none || draft !== null || first !== null;
  const failed = mine.error ?? (off || ready ? null : (list.error ?? (vacancyId === '' ? hiring.error : null)));
  const vacancy = live.find((v) => v.id === vacancyId) ?? null;
  const again = () => {
    if (mine.error) mine.retry();
    else if (vacancyId === '') void hiring.refetch();
    else void list.refetch();
  };
  const countOf = (id: string) => counts?.find((c) => c.vacancyId === id)?.suit ?? null;
  const rows = [
    ...live.map((v) => ({ id: v.id, label: [vacancyTitle(v), countOf(v.id)].filter((x) => x !== null).join(' · ') })),
    ...drafts.map((v) => ({ id: v.id, label: [t2(v.trade || 'Vacancy'), t2('not live')].join(' · ') })),
  ];
  const total = first ? Math.max(0, first.total - agreed) : 0;
  const [fitting, more] = splitFits(shown);
  const mixed = toSee.some((p) => p.fits === false);
  const card = (person: SuitablePerson) => <PersonCard key={person.ref} person={person} onOpen={() => nav.go('B4Candidate', { vacancyId, ref: person.ref })} />;

  return (
    <Screen
      testID="b3-people-live"
      page={vacancyId}
      tabs={<Tabs kind="biz" active="people" plain />}
      header={
        <Header title="People" sub={vacancy ? t2('Job seekers for your {work} vacancy', { work: t2(vacancy.trade) }) : 'Job seekers who suit your vacancies'}>
          {off || failed ? null : <VacancyChips rows={rows} value={vacancyId} onPick={(id) => { setPicked(id); setFilter(''); }} />}
        </Header>
      }
    >
      {failed ? (
        <>
          <Note tone="bad">{listProblem(t, failed)}</Note>
          <Btn label="Try again" variant="line" onPress={again} testID="b3-retry" />
        </>
      ) : off ? (
        <TeamLooks side="business" testID="b3-soon" />
      ) : !ready ? (
        <LoadingBody />
      ) : none ? (
        <CalmCard d={ic.users} title="Tell us who you need" body="Add a vacancy. Then you see the people who suit it here." testID="b3-no-vacancy">
          <Btn label="Add a vacancy" block to="B8Setup" params={{ add: '1' }} testID="b3-add" />
        </CalmCard>
      ) : draft ? (
        <NotLiveYet trade={draft.trade || null} testID="b3-draft" />
      ) : first === null ? null : first.waiting !== null ? (
        <PeopleWaitingCard waiting={first.waiting} testID="b3-waiting" />
      ) : (
        <>
          {agreed > 0 ? (
            <RowCard d={ic.check} tone="green" title={agreed === 1 ? '1 person also said yes' : t2('{n} people also said yes', { n: agreed })} sub="See them under Interviews" onPress={() => nav.replace('B5Hiring')} testID="b3-agreed" />
          ) : null}
          {toSee.length === 0 ? (
            <CalmCard d={ic.search} title="No one suits this vacancy yet" body="We keep looking. New people show here." testID="b3-empty" />
          ) : (
            <>
              {filters.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} testID="b3-filters">
                  <Chip label="All" on={chosen === null} onPress={() => setFilter('')} />
                  {filters.map((f) => (
                    <Chip key={f.key} label={f.label} on={chosen?.key === f.key} onPress={() => setFilter(f.key)} />
                  ))}
                </ScrollView>
              ) : null}
              <Txt v="small" w={700} testID="b3-count">
                {mixed ? (total === 1 ? '1 person in this work' : t2('{n} people in this work', { n: total })) : total === 1 ? '1 person suits this vacancy' : t2('{n} people suit this vacancy', { n: total })}
              </Txt>
              {mixed && fitting.length > 0 ? <Sec title="Fit best" /> : null}
              {fitting.map(card)}
              {more.length > 0 ? <Sec title="More people in this work" /> : null}
              {more.map(card)}
              <ShowMore list={list} label="Show more people" testID="b3-more" />
              <Note tone="info">Looking and tapping Interested is free. You see the first name now, and the full name when an interview is fixed. Phone numbers are not shown.</Note>
            </>
          )}
        </>
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  tab: { minHeight: 44, borderRadius: 22, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
});
