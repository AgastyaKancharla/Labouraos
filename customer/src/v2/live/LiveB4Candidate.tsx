import { useI18n } from '@/i18n';
import { t2Join } from '../i18n';
import { useParams } from '../nav';
import { Btn, Card, Col, DL, Header, Note, Screen, Txt } from '../ui';
import { LoadingBody, useMyProfile } from './accountParts';
import {
  TeamLooks,
  InterestButtons,
  InterestCard,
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

/**
 * One person for one vacancy, connected (the remade B4Candidate on Laboura's real server): what the
 * server sends about them, "I'm interested", and taking it back until they also say yes. There is no
 * phone number, surname, address or photo, and no payment: Laboura's team calls both sides and fixes
 * the interview.
 */
export default function LiveB4Candidate() {
  const { t } = useI18n();
  const params = useParams();
  const vacancyId = params.vacancyId ?? '';
  const who = params.ref ?? '';
  const named = vacancyId !== '' && who !== '';
  const mine = useMyProfile('business');
  const profileId = mine.profile?.id ?? '';
  const feature = useJobsAndPeople();
  const { list, first, people } = useSuitablePeople(profileId, vacancyId, feature === 'on' && named);
  const interest = usePersonInterest(profileId, vacancyId);

  const found = people.find((row) => row.ref === who) ?? null;
  const kept = interest.kept?.ref === who ? interest.kept : null;
  const looking = useKeepLooking(list, named && first !== null && first.waiting === null && found === null && kept === null);
  const person = found ?? kept;

  const off = feature === 'off' || isFeatureOff(list.error);
  const failed = mine.error ?? (!off && person === null && !looking ? list.error : null);
  const problem = interest.error === null ? null : <ProblemLine text={interestProblem(t, interest.error, 'business')} testID="b4-problem" />;
  const header = <Header back kicker="For your vacancy" title={person ? personTitle(person) : 'Person'} />;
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
        <Txt v="note" testID="b4-no-person">
          Open a person from People for your vacancies to see them here.
        </Txt>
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
          <PeopleWaitingCard waiting={first.waiting} vacancyId={vacancyId} testID="b4-waiting" />
        ) : (
          <Txt v="note" testID="b4-gone">
            This person is not in the list for this vacancy any more.
          </Txt>
        )}
      </Screen>
    );
  }

  const years = yearsWords(person.yearsExperience);
  const distance = distanceWords(person.distanceKm);
  const shift = shiftName(person.shift);
  const facts: { k: string; v: string }[] = [
    ...(person.trade ? [{ k: 'Work', v: person.trade }] : []),
    ...(years ? [{ k: 'Experience', v: years }] : []),
    ...(person.languages.length > 0 ? [{ k: 'Speaks', v: t2Join(person.languages) }] : []),
    ...(distance ? [{ k: 'Distance', v: distance }] : []),
    ...(shift ? [{ k: 'Shift', v: shift }] : []),
  ];
  // While the vacancy is waiting (closed, full, fee due…) nothing new can be said; taking back still can.
  const canSay = first !== null && first.waiting === null;

  return (
    <Screen
      testID="b4-candidate-live"
      header={header}
      footer={
        person.interest === 'both' || (!canSay && person.interest !== 'you') ? undefined : (
          <InterestButtons interest={person.interest} canSay={canSay} busy={interest.busy} onSay={() => interest.say(person)} onTakeBack={() => interest.takeBack(person)} testID="b4" />
        )
      }
    >
      {problem}
      <InterestCard interest={person.interest} side="business" testID="b4-state" />
      {person.interest === 'both' ? <Btn label="See the next step" to="B5Hiring" testID="b4-next" /> : null}
      {facts.length > 0 ? (
        <Card gap={0} testID="b4-facts">
          <Col>
            {facts.map((fact, i) => (
              <DL key={fact.k} k={fact.k} v={fact.v} last={i === facts.length - 1} />
            ))}
          </Col>
        </Card>
      ) : null}
      <Txt v="note" testID="b4-no-number">
        Interested is free. Phone numbers are not shown. When you both say yes, you pick the interview time and pay for the position.
      </Txt>
    </Screen>
  );
}
