import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { SuitablePerson } from '@/api/interest';
import { queryKeys } from '@/api/queryClient';
import { v3bQueryKeys, type HiringVacancy } from '@/api/v3b';
import { useI18n } from '@/i18n';
import { t2, t2Join } from '../i18n';
import { useNav, useParams } from '../nav';
import { Board, Lamp, Name, Word } from '../board';
import { OnGround } from '../ink';
import { Btn, C, Chip, Header, Note, Row, Screen, Tabs, Txt, ic } from '../ui';
import { LoadingBody, useMyProfile } from './accountParts';
import { NotLiveYet, payLine } from './bizParts';
import { CalmCard, PersonNumbers, RowCard } from './designBusiness';
import { TeamLooks, InterestPill, PeopleWaitingCard, ShowMore, isFeatureOff, listProblem, personTitle, useJobsAndPeople, usePeopleCounts, useSuitablePeople } from './interestParts';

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

/** One person in a full-width row: the name painted big, then the numbers under the same heads for everybody. Who wants the job stands on navy. */
function PersonRow({ person, onOpen }: { person: SuitablePerson; onOpen: () => void }) {
  const keen = person.interest === 'other_side';
  const row = (
    <Pressable onPress={onOpen} accessibilityRole="button" style={[st.row, keen ? st.rowKeen : null]} testID={`b3-person-${person.ref}`}>
      <Row gap={10} wrap>
        <Name size={34} room={230}>{personTitle(person)}</Name>
        <InterestPill interest={person.interest} side="business" />
      </Row>
      <PersonNumbers person={person} />
      {person.languages.length > 0 ? (
        <Txt v="tiny" muted>
          {t2('Speaks {languages}', { languages: t2Join(person.languages) })}
        </Txt>
      ) : null}
      <Txt v="link" style={{ paddingTop: 4 }} testID={`b3-see-${person.ref}`}>See this person</Txt>
    </Pressable>
  );
  return keen ? <OnGround.Provider value="navy">{row}</OnGround.Provider> : row;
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
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={st.bleed} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }} testID="b3-vacancies">
      {rows.map((row) => (
        <Chip key={row.id} label={row.label} on={row.id === value} onPress={() => onPick(row.id)} testID={`b3-pick-${row.id}`} />
      ))}
    </ScrollView>
  );
}

export default function LiveB3People() {
  const nav = useNav();
  const { width } = useWindowDimensions();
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

  return (
    <Screen
      testID="b3-people-live"
      page={vacancyId}
      tabs={<Tabs kind="biz" active="people" plain />}
      header={
        <Header title="People" logo={false} />
      }
    >
      {off || failed ? null : <VacancyChips rows={rows} value={vacancyId} onPick={(id) => { setPicked(id); setFilter(''); }} />}
      {vacancy && !off && !failed ? (
        <Board onPress={() => nav.go('Q6Vacancy', { vacancyId: vacancy.id })} testID="b3-board">
          <Row gap={10} align="flex-end" style={{ justifyContent: 'space-between' }}>
            <Word size={46} room={Math.min(width, 480) - 164} style={{ flexShrink: 1 }}>{t2(vacancy.trade || 'Vacancy')}</Word>
            <Lamp on />
          </Row>
          <Txt w={600} style={{ marginTop: 6 }} testID="b3-count">{[payLine(vacancy), first && first.waiting === null ? t2(total === 1 ? '1 person suits it' : '{n} people suit it', { n: total }) : null].filter(Boolean).join(' · ')}</Txt>
        </Board>
      ) : null}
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
        <CalmCard title="Tell us who you need" body="Add a vacancy. Then you see the people who suit it here." testID="b3-no-vacancy">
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
            <CalmCard title="No one suits this vacancy yet" body="We keep looking. New people show here." testID="b3-empty" />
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
              <View style={st.bleed}>
                {shown.map((person) => (
                <PersonRow key={person.ref} person={person} onOpen={() => nav.go('B4Candidate', { vacancyId, ref: person.ref })} />
                ))}
              </View>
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
  bleed: { marginHorizontal: -16 },
  row: { gap: 8, paddingVertical: 16, paddingHorizontal: 16, borderBottomWidth: 2, borderBottomColor: C.navy },
  rowKeen: { backgroundColor: C.navy },
});
