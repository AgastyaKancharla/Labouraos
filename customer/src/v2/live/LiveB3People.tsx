import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { SuitablePerson } from '@/api/interest';
import { queryKeys } from '@/api/queryClient';
import type { BusinessHome } from '@/api/types';
import { v3bQueryKeys, type HiringVacancy } from '@/api/v3b';
import { useI18n } from '@/i18n';
import { t2, t2Join } from '../i18n';
import { useNav, useParams } from '../nav';
import { Between, Btn, Card, Header, Li, List, Note, Screen, Tabs, Txt } from '../ui';
import { LoadingBody, useMyProfile } from './accountParts';
import { NotOpenYet, payLine } from './bizParts';
import { TeamLooks, InterestPill, PeopleWaitingCard, ShowMore, distanceWords, isFeatureOff, listProblem, personTitle, shiftName, useJobsAndPeople, useSuitablePeople, yearsWords } from './interestParts';

/**
 * "People for your vacancy", connected (the remade B3People on Laboura's real server): the people who
 * suit one open vacancy by the server's own rules, a page at a time, with the first name, age, work,
 * years, languages, distance and shift, and where "Interested" stands. No photo, surname, number or
 * address is sent or drawn. Opened without a vacancy, it asks which open one first.
 */

const vacancyTitle = (v: HiringVacancy) => t2Join([v.trade, v.role], ' · ');

function PersonCard({ person, onOpen }: { person: SuitablePerson; onOpen: () => void }) {
  const work = t2Join([person.trade, yearsWords(person.yearsExperience)], ' · ');
  const more = [distanceWords(person.distanceKm), shiftName(person.shift)].filter(Boolean).join(' · ');
  return (
    <Card gap={6} onPress={onOpen} testID={`b3-person-${person.ref}`}>
      <Between style={{ flexWrap: 'wrap' }}>
        <Txt v="title" style={{ flexShrink: 1 }}>
          {personTitle(person)}
        </Txt>
        <InterestPill interest={person.interest} />
      </Between>
      {work ? <Txt v="small">{work}</Txt> : null}
      {person.languages.length > 0 ? (
        <Txt v="small" muted>
          {t2('Speaks {languages}', { languages: t2Join(person.languages) })}
        </Txt>
      ) : null}
      {more ? (
        <Txt v="small" muted>
          {more}
        </Txt>
      ) : null}
      <Txt v="link" size={14}>
        See this person
      </Txt>
    </Card>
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
        <Card gap={6} testID="b3-no-vacancy">
          <Txt v="h2">You have no open vacancy</Txt>
          <Txt v="small" muted>
            People show here for an open vacancy. Add one, or open Hiring to see where your vacancies stand.
          </Txt>
        </Card>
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
      header={<Header kicker="Business" title={picking ? 'People for your vacancies' : 'People for your vacancy'} sub={!off && vacancy ? [vacancyTitle(vacancy), vacancy.code].filter(Boolean).join(' · ') : undefined} />}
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
        <Card gap={6} testID="b3-empty">
          <Txt v="h2">No one suits this vacancy right now</Txt>
          <Txt v="small" muted>
            People who suit it will show here. Tap Interested on the ones you like: it is free.
          </Txt>
        </Card>
      ) : (
        <>
          <Txt v="small" w={700} testID="b3-count">
            {first.total === 1 ? '1 person suits this vacancy' : t2('{n} people suit this vacancy', { n: first.total })}
          </Txt>
          {people.map((person) => (
            <PersonCard key={person.ref} person={person} onOpen={() => nav.go('B4Candidate', { vacancyId, ref: person.ref })} />
          ))}
          <ShowMore list={list} label="Show more people" testID="b3-more" />
        </>
      )}
    </Screen>
  );
}
