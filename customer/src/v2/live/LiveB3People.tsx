import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { SuitablePerson } from '@/api/interest';
import { queryKeys } from '@/api/queryClient';
import type { BusinessHome } from '@/api/types';
import { v3bQueryKeys, type HiringVacancy } from '@/api/v3b';
import { useI18n } from '@/i18n';
import { t2, t2Join } from '../i18n';
import { useNav, useParams } from '../nav';
import { Btn, C, Card, Chip, Col, Header, Icon, Li, List, Note, Pill, Row, Screen, Tabs, Tag, Txt, ic } from '../ui';
import { LoadingBody, useMyProfile } from './accountParts';
import { NotOpenYet, payLine } from './bizParts';
import { CalmCard, Face, IconTile, workIcon } from './designBusiness';
import { TeamLooks, InterestPill, PeopleWaitingCard, ShowMore, distanceWords, isFeatureOff, listProblem, personTitle, shiftName, useJobsAndPeople, useSuitablePeople, yearsWords } from './interestParts';

/**
 * "People for your vacancy", connected (the remade B3People on Laboura's real server): the people who
 * suit one open vacancy by the server's own rules, a page at a time, with the first name, age, work,
 * years, languages, distance and shift, and where "Interested" stands. No photo, surname, number, wanted pay or
 * address is sent, so none is drawn: the first letter of the name stands where the design has the photo. The filters
 * look only through the people loaded so far. Opened without a vacancy, it asks which open one first.
 */

const vacancyTitle = (v: HiringVacancy) => t2Join([v.trade, v.role], ' · ');

function PersonCard({ person, onOpen }: { person: SuitablePerson; onOpen: () => void }) {
  const work = t2Join([person.trade, yearsWords(person.yearsExperience)], ' · ');
  const tags = [distanceWords(person.distanceKm), shiftName(person.shift)].filter((x): x is string => x !== null);
  return (
    <Card gap={12} onPress={onOpen} testID={`b3-person-${person.ref}`}>
      <Row gap={14} align="flex-start">
        <Face name={person.firstName} w={72} h={84} radius={16} />
        <Col gap={5} grow>
          <Txt v="h2">{personTitle(person)}</Txt>
          <InterestPill interest={person.interest} />
          {work ? <Txt v="small">{work}</Txt> : null}
          {person.languages.length > 0 ? (
            <Txt v="tiny" muted>
              {t2('Speaks {languages}', { languages: t2Join(person.languages) })}
            </Txt>
          ) : null}
        </Col>
      </Row>
      {tags.length > 0 ? (
        <Row wrap gap={6}>
          {tags.map((tag) => (
            <Tag key={tag}>{tag}</Tag>
          ))}
        </Row>
      ) : null}
      <Row wrap gap={8} style={st.foot}>
        <Row gap={6} style={st.why}>
          <Icon d={ic.check} size={16} color={C.green} sw={2.4} />
          <Txt v="tiny" color={C.greenText} w={600} style={{ flexShrink: 1 }}>
            Suits this vacancy
          </Txt>
        </Row>
        <Txt v="link">See this person</Txt>
      </Row>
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
    { key: 'keen', label: 'They are interested', fits: (p) => p.interest === 'other_side' },
    { key: 'near', label: t2('Within {n} km', { n: NEAR_KM }), fits: (p) => p.distanceKm !== null && p.distanceKm <= NEAR_KM },
    { key: 'long', label: '5 years or more', fits: (p) => (p.yearsExperience ?? 0) >= 5 },
    ...spoken.map((language) => ({ key: `speaks:${language}`, label: language, fits: (p: SuitablePerson) => p.languages.includes(language) })),
  ];
  return all.filter((f) => {
    const n = people.filter(f.fits).length;
    return n > 0 && n < people.length;
  });
}

/** The white box in the header: for which vacancy these people are, and the way to another one. */
function VacancyBox({ words, onChange }: { words: string; onChange?: () => void }) {
  const inside = (
    <>
      <Icon d={ic.search} size={18} color="#5B6B8C" sw={2} />
      <Txt v="small" muted style={{ flex: 1 }}>
        {words}
      </Txt>
      {onChange ? <Pill tone="blue">Change</Pill> : null}
    </>
  );
  return onChange ? (
    <Pressable onPress={onChange} accessibilityRole="button" style={st.box} testID="b3-change">
      {inside}
    </Pressable>
  ) : (
    <View style={st.box}>{inside}</View>
  );
}

/** Which open vacancy? From the server's own list (GET …/hiring). */
function PickVacancy({ vacancies, home }: { vacancies: HiringVacancy[]; home: BusinessHome | null }) {
  const nav = useNav();
  const open = vacancies.filter((v) => v.status === 'open');
  if (open.length === 0) {
    return (
      <>
        <NotOpenYet home={home} testID="b3-draft" />
        <CalmCard d={ic.users} title="You have no open vacancy" body="People show here for an open vacancy. Add one, or open Hiring to see where your vacancies stand." testID="b3-no-vacancy" />
        <Btn label="Add a vacancy" to="B8Setup" params={{ add: '1' }} testID="b3-add" />
        <Btn label="Go to Hiring" variant="line" to="B5Hiring" testID="b3-hiring" />
      </>
    );
  }
  return (
    <>
      <NotOpenYet home={home} testID="b3-draft" />
      <Txt v="lbl">For which vacancy?</Txt>
      <List>
        {open.map((v, i) => (
          <Li
            key={v.id}
            left={<IconTile small d={workIcon(v.trade)} />}
            title={vacancyTitle(v)}
            sub={[v.code, t2('{n} of {total} filled', { n: v.filled, total: v.openings }), payLine(v)].filter(Boolean).join(' · ')}
            chevron
            last={i === open.length - 1}
            onPress={() => nav.go('B3People', { vacancyId: v.id })}
            testID={`b3-pick-${v.id}`}
          />
        ))}
      </List>
    </>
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
  // Without a vacancy it is the list to pick from; with one it only gives the header its name, so the page works without it.
  const hiring = useQuery({ queryKey: v3bQueryKeys.hiring(profileId), queryFn: () => api.hiring(profileId), enabled: on && profileId !== '' });
  // One open vacancy: straight to its people, with nothing to pick.
  const open = (hiring.data?.vacancies ?? []).filter((v) => v.status === 'open');
  const vacancyId = asked !== '' ? asked : open.length === 1 ? (open[0]?.id ?? '') : '';
  // Only for a vacancy that is not open yet; the page works without it.
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: on && asked === '' && profileId !== '' });
  const business = home.data?.kind === 'business' ? home.data : null;
  const { list, first, people } = useSuitablePeople(profileId, vacancyId, on);
  const [filter, setFilter] = useState('');
  const filters = peopleFilters(people);
  const chosen = filters.find((f) => f.key === filter) ?? null;
  const shown = chosen ? people.filter(chosen.fits) : people;

  const picking = vacancyId === '';
  const off = feature === 'off' || isFeatureOff(list.error);
  const ready = picking ? hiring.data !== undefined : first !== null;
  const failed = mine.error ?? (off || ready ? null : picking ? hiring.error : list.error);
  const vacancy = hiring.data?.vacancies.find((v) => v.id === vacancyId) ?? null;
  const again = () => {
    if (mine.error) mine.retry();
    else if (picking) void hiring.refetch();
    else void list.refetch();
  };

  return (
    <Screen
      testID="b3-people-live"
      tabs={<Tabs kind="biz" active="people" plain />}
      header={
        <Header title={picking ? 'People for your vacancies' : 'People for your vacancy'}>
          {!off && !picking && vacancy ? <VacancyBox words={[vacancyTitle(vacancy), vacancy.code].filter(Boolean).join(' · ')} onChange={open.length > 1 ? () => nav.replace('B3People') : undefined} /> : null}
        </Header>
      }
    >
      {!failed && !off && !picking && asked === '' ? <NotOpenYet home={business} testID="b3-draft" /> : null}
      {failed ? (
        <>
          <Note tone="bad">{listProblem(t, failed)}</Note>
          <Btn label="Try again" variant="line" onPress={again} testID="b3-retry" />
        </>
      ) : off ? (
        <TeamLooks side="business" testID="b3-soon" />
      ) : !ready ? (
        <LoadingBody />
      ) : picking ? (
        <PickVacancy vacancies={hiring.data?.vacancies ?? []} home={business} />
      ) : first === null ? null : first.waiting !== null ? (
        <PeopleWaitingCard waiting={first.waiting} vacancyId={vacancyId} testID="b3-waiting" />
      ) : people.length === 0 ? (
        <CalmCard d={ic.search} title="No one suits this vacancy right now" body="People who suit it will show here. Tap Interested on the ones you like: it is free." testID="b3-empty" />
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
            {first.total === 1 ? '1 person suits this vacancy' : t2('{n} people suit this vacancy', { n: first.total })}
          </Txt>
          {shown.map((person) => (
            <PersonCard key={person.ref} person={person} onOpen={() => nav.go('B4Candidate', { vacancyId, ref: person.ref })} />
          ))}
          <ShowMore list={list} label="Show more people" testID="b3-more" />
          <Note tone="info">Looking and tapping Interested is free. You see the first name now, and the full name when an interview is fixed. Phone numbers are not shown.</Note>
        </>
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, backgroundColor: C.white, borderRadius: 14, paddingVertical: 8, paddingHorizontal: 14, minHeight: 48 },
  foot: { justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: C.lineSoft, paddingTop: 10 },
  why: { flexGrow: 1, flexShrink: 1 },
});
