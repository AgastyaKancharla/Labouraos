import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { SuitablePerson } from '@/api/interest';
import { v3bQueryKeys, type VacancyView } from '@/api/v3b';
import { useI18n } from '@/i18n';
import { t2, t2Join } from '../i18n';
import { useNav, useParams } from '../nav';
import { workPic, type PicName } from '../pictures';
import { Btn, C, Card, Fact, Header, Icon, Note, Num, Row, Screen, Sec, Txt, ic } from '../ui';
import { extraWords } from './extras';
import { LoadingBody, useMyProfile } from './accountParts';
import { CalmCard, Face, pic, workIcon } from './designBusiness';
import {
  TeamLooks,
  InterestButtons,
  NoteTags,
  InterestCard,
  InterestPill,
  PeopleWaitingCard,
  ProblemLine,
  distanceWords,
  interestProblem,
  isFeatureOff,
  listProblem,
  personTitle,
  shiftName,
  useJobsAndPeople,
  useKeepLooking,
  usePersonInterest,
  useSuitablePeople,
  yearsWords,
} from './interestParts';
import { useMeetingsOn, usePaySwitch } from './payParts';

/**
 * One person for one vacancy, connected (the remade B4Candidate on Laboura's real server), in the order of the design:
 * who it is, the facts, why they fit, how it goes on, and "I'm interested" at the bottom, which can be taken back until
 * they also say yes. There is no phone number, surname, address, photo, wanted pay or work history: the server sends
 * none. "Why this person fits" says only what the vacancy itself and the person's own answers prove.
 */

/** What of this vacancy the person meets, from the two answers side by side. Nothing is guessed. */
export function whyFits(person: SuitablePerson, vacancy: Pick<VacancyView, 'trade' | 'experienceYears'> | null): string[] {
  if (!vacancy) return [];
  const why: string[] = [];
  if (person.trade !== '' && person.trade === vacancy.trade) why.push(t2('Does the work you need: {work}', { work: t2(person.trade) }));
  const needed = vacancy.experienceYears;
  if (needed !== null && needed > 0 && person.yearsExperience !== null && person.yearsExperience >= needed) {
    why.push(t2('Has the experience you asked for: {years}', { years: yearsWords(person.yearsExperience) ?? '' }));
  }
  if (needed === 0) why.push(t2('You said that new people are fine'));
  return why;
}

const HOW_FREE: readonly string[] = ['You tap Interested. It is free, and you can take it back until they also say yes.', 'If they also say yes, you pick the times for the interview under Interviews.', 'You meet, and then you tell us: Selected or Not selected.'];
const HOW_PAID: readonly string[] = ['You tap Interested. It is free, and you can take it back until they also say yes.', 'If they also say yes, you pick the times for the interview and pay for the position under Interviews.', 'You meet, and then you tell us: Selected or Not selected.'];

export default function LiveB4Candidate() {
  const nav = useNav();
  const { t } = useI18n();
  const api = useCustomerApi();
  const meetings = useMeetingsOn();
  const payOn = usePaySwitch() === 'on';
  const params = useParams();
  const vacancyId = params.vacancyId ?? '';
  const who = params.ref ?? '';
  const named = vacancyId !== '' && who !== '';
  const mine = useMyProfile('business');
  const profileId = mine.profile?.id ?? '';
  const feature = useJobsAndPeople();
  const { list, first, people } = useSuitablePeople(profileId, vacancyId, feature === 'on' && named);
  const interest = usePersonInterest(profileId, vacancyId);
  // Only for "Why this person fits": the page works without it.
  const vacancy = useQuery({ queryKey: v3bQueryKeys.vacancy(profileId, vacancyId), queryFn: () => api.vacancyView(profileId, vacancyId), enabled: feature === 'on' && named && profileId !== '' });

  const found = people.find((row) => row.ref === who) ?? null;
  const kept = interest.kept?.ref === who ? interest.kept : null;
  const looking = useKeepLooking(list, named && first !== null && first.waiting === null && found === null && kept === null);
  const person = found ?? kept;

  const off = feature === 'off' || isFeatureOff(list.error);
  const failed = mine.error ?? (!off && person === null && !looking ? list.error : null);
  const problem = interest.error === null ? null : <ProblemLine text={interestProblem(t, interest.error, 'business')} testID="b4-problem" />;
  // The person's name stands on the card under it, as in the design.
  const header = person ? <Header back left={<Txt v="kicker" style={{ flexShrink: 1 }}>For your vacancy</Txt>} /> : <Header back kicker="For your vacancy" title="Person" />;
  const toPeople = <Btn label="See the people who suit" variant="line" to="B3People" params={vacancyId ? { vacancyId } : undefined} testID="b4-to-people" />;

  if (off && !mine.error) {
    return (
      <Screen testID="b4-candidate-live" header={header}>
        {problem}
        <TeamLooks side="business" testID="b4-soon" />
      </Screen>
    );
  }
  if (!named) {
    return (
      <Screen testID="b4-candidate-live" header={header} footer={toPeople}>
        <CalmCard d={ic.user} title="Open a person from People for your vacancies to see them here." testID="b4-no-person" />
      </Screen>
    );
  }
  if (failed) {
    const again = () => {
      if (mine.error) mine.retry();
      else if (list.isFetchNextPageError) void list.fetchNextPage();
      else void list.refetch();
    };
    return (
      <Screen testID="b4-candidate-live" header={header}>
        <Note tone="bad">{listProblem(t, failed)}</Note>
        <Btn label="Try again" variant="line" onPress={again} testID="b4-retry" />
      </Screen>
    );
  }
  if (person === null) {
    if (first === null || looking) {
      return (
        <Screen testID="b4-candidate-live" header={header}>
          {problem}
          <LoadingBody />
        </Screen>
      );
    }
    return (
      <Screen testID="b4-candidate-live" header={header} footer={toPeople}>
        {problem}
        {first.waiting !== null ? (
          <PeopleWaitingCard waiting={first.waiting} testID="b4-waiting" />
        ) : (
          <CalmCard d={ic.user} title="This person is not in the list for this vacancy any more." testID="b4-gone" />
        )}
      </Screen>
    );
  }

  const years = yearsWords(person.yearsExperience);
  const distance = distanceWords(person.distanceKm);
  const shift = shiftName(person.shift);
  const facts: { k: string; v: string; d: string; pic?: PicName }[] = [
    ...(person.trade ? [{ k: 'Work', v: person.trade, d: workIcon(person.trade), pic: workPic(person.trade) }] : []),
    ...(years ? [{ k: 'Experience', v: years, d: ic.star }] : []),
    ...(person.wants?.length ? [{ k: 'Wants', v: t2Join(person.wants.map(extraWords)), d: ic.check }] : []),
    ...(person.languages.length > 0 ? [{ k: 'Speaks', v: t2Join(person.languages), d: pic.words }] : []),
    ...(distance ? [{ k: 'Distance', v: distance, d: ic.pin }] : []),
    ...(shift ? [{ k: 'Shift', v: shift, d: ic.clock }] : []),
  ];
  const why = person.fits === false ? [] : whyFits(person, vacancy.data ?? null);
  const summary = t2Join([person.trade, years, distance], ' · ');
  // While the vacancy is waiting (closed, full…) nothing new can be said; taking back still can.
  const canSay = first !== null && first.waiting === null;
  const undecided = person.interest === 'none' || person.interest === 'other_side';

  return (
    <Screen
      testID="b4-candidate-live"
      header={header}
      footer={
        person.interest === 'both' || (!canSay && person.interest !== 'you') ? undefined : (
          <>
            <InterestButtons interest={person.interest} canSay={canSay} busy={interest.busy} onSay={() => interest.say(person)} onTakeBack={() => interest.takeBack(person)} testID="b4" />
            {undecided ? (
              <Txt v="tiny" muted center>
                Interested is free. You can take it back until they also say yes.
              </Txt>
            ) : null}
          </>
        )
      }
    >
      {problem}
      <Card variant="lift" gap={8} style={{ alignItems: 'center' }} testID="b4-who">
        <Face name={person.firstName} w={104} h={116} radius={22} />
        <Txt v="big" center style={{ marginTop: 4 }}>
          {personTitle(person)}
        </Txt>
        {summary ? (
          <Txt v="small" muted center>
            {summary}
          </Txt>
        ) : null}
        <Row wrap gap={6} style={{ justifyContent: 'center' }}>
          <InterestPill interest={person.interest} side="business" />
        </Row>
        <Row gap={8} style={{ alignSelf: 'stretch', marginTop: 6, padding: 12, borderRadius: 14, backgroundColor: C.soft }}>
          <Icon d={ic.lock} size={18} color={C.greyDark} sw={2} />
          <Txt v="tiny" color={C.greyDark} w={600} style={{ flex: 1 }} testID="b4-no-number">
            The full name shows when an interview is fixed. Phone numbers are not shown.
          </Txt>
        </Row>
      </Card>

      <InterestCard interest={person.interest} side="business" testID="b4-state" />
      <NoteTags notes={person.notes} side="business" testID="b4-notes" />
      {person.interest === 'both' ? <Btn label="See the next step" size="lg" to="B5Hiring" testID="b4-next" /> : null}

      {facts.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }} testID="b4-facts">
          {/* Two beside each other as in the design; one under the other where a phone is too narrow for the words. A box alone in its line takes the whole width. */}
          {facts.map((fact) => (
            <View key={fact.k} style={{ flexGrow: 1, flexBasis: 150 }}>
              <Fact label={fact.k} value={fact.v} d={fact.d} pic={fact.pic} />
            </View>
          ))}
        </View>
      ) : null}

      {why.length > 0 ? (
        <>
          <Sec title="Why this person fits" />
          <Card gap={10} testID="b4-why">
            {why.map((line) => (
              <Row key={line} gap={10} align="flex-start">
                <Icon d={ic.check} size={18} color={C.green} sw={2.6} />
                <Txt v="small" style={{ flex: 1 }}>
                  {line}
                </Txt>
              </Row>
            ))}
          </Card>
        </>
      ) : null}

      {meetings && undecided && canSay ? (
        <Card variant="soft" gap={12} testID="b4-how">
          <Txt v="h2">How it goes on</Txt>
          {(payOn ? HOW_PAID : HOW_FREE).map((line, i) => (
            <Row key={line} gap={10} align="flex-start">
              <Num>{String(i + 1)}</Num>
              <Txt v="small" style={{ flex: 1 }}>
                {line}
              </Txt>
            </Row>
          ))}
        </Card>
      ) : null}
      <Txt v="link" center onPress={() => nav.go('X2Help', { report: `${vacancyId.slice(0, 8)} · ${person.ref.slice(0, 8)}` })} style={{ paddingVertical: 11 }} testID="b4-report">Report this person</Txt>
    </Screen>
  );
}
