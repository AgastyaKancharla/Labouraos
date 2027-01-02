/** B13: the vacancy is saved or live, and the first people who suit it. */
import { View } from 'react-native';
import { isOver, useBusiness, VACANCY_WORDS } from '../../data/useBusiness';
import { usePeople } from '../../data/usePeople';
import { useVacancy } from '../../data/useVacancyForm';
import { useSignUpDraft } from '../../state';
import { kmWords, personTitle, yearsWords } from '../../data/words';
import { t } from '../../i18n';
import { replace } from '../../nav';
import { C, G } from '../../theme';
import { Body, Btn, Foot, Gold, Icon, Li, Note, Screen, Stack, TextBtn, Txt, useRoom } from '../../ui';
import { Face, Loaded, useBizMe, useParam } from './parts';

export default function B13JobPosted() {
  const room = useRoom();
  const me = useBizMe();
  const pid = me.profileId;
  const asked = useParam('vacancy');
  const biz = useBusiness(pid);
  // B12b opens this page without the vacancy: then it is the one that is not over.
  const id = asked || biz.vacancies.find((x) => !isOver(x))?.id || '';
  const vacancy = useVacancy(pid, id);
  const { clear } = useSignUpDraft('vacancy');
  const v = vacancy.data;
  const live = v?.status === 'open';
  const people = usePeople(pid, live ? id : '');
  const row = biz.vacancies.find((x) => x.id === id) ?? null;
  const trade = v?.trade ?? row?.trade ?? '';
  const status = v?.status ?? row?.status ?? null;
  const area = typeof biz.details.data?.values.locality === 'string' ? biz.details.data.values.locality : '';
  const total = people.total ?? people.people.length;
  const again = () => {
    void clear();
    replace('B11-PostJob');
  };
  return (
    <Screen
      foot={
        <Foot>
          {live && total > 0 ? <Btn label="See people" to="B17b-PeopleWhoSuit" params={{ vacancy: id }} /> : <Btn label="See my vacancies" to="B14-Jobs" />}
          <TextBtn label="Post another" onPress={again} />
        </Foot>
      }
    >
      <View style={{ paddingTop: room.top + 36, paddingBottom: 30, paddingHorizontal: 24, alignItems: 'center', gap: 12, backgroundImage: G.blue, borderBottomLeftRadius: 32, borderBottomRightRadius: 32 }}>
        <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
          <Icon n="check" size={48} color={C.good} />
        </View>
        <Txt v="h1" center style={{ color: C.white, fontSize: 28 }}>
          {status && status !== 'open' ? 'Vacancy saved' : 'Vacancy posted'}
        </Txt>
        <Txt raw center style={{ color: C.onBlue }}>
          {[trade ? t(trade) : null, area].filter(Boolean).join(', ')}
        </Txt>
      </View>
      <Body gap={12}>
        {!v && !row ? (
          <Loaded load={vacancy} rows={2}>
            {() => null}
          </Loaded>
        ) : null}
        {status && !live ? <Note icon="clock">{status === 'being_checked' ? 'Our team looks at this vacancy first. People show here after that.' : status === 'waiting_for_visit' ? 'It is saved. Our team looks at your business first, then it goes live.' : t(VACANCY_WORDS[status].word)}</Note> : null}
        {live ? (
          <Loaded load={people} rows={3}>
            {() =>
              people.waiting ? (
                <Note icon="clock">{people.waiting.body.text}</Note>
              ) : total === 0 ? (
                <Note icon="clock">No one suits it yet. We tell you when someone does.</Note>
              ) : (
                <>
                  <Stack gap={4}>
                    <Txt v="h2" style={{ fontSize: 24 }}>
                      {t(total === 1 ? '1 person suits this vacancy' : '{n} people suit this vacancy', { n: total })}
                    </Txt>
                    {total > 3 ? <Txt v="sub">Here are the first three.</Txt> : null}
                  </Stack>
                  <View>
                    {people.people.slice(0, 3).map((p, i) => (
                      <Li
                        key={p.ref}
                        left={<Face name={p.firstName} blurred={p.photoBlurredUrl} size={48} />}
                        title={personTitle(p)}
                        raw
                        sub={[yearsWords(p.yearsExperience), kmWords(p.distanceKm)].filter(Boolean).join(', ')}
                        right={p.verified ? <Gold /> : undefined}
                        to="B19-Person"
                        params={{ vacancy: id, ref: p.ref }}
                        last={i === Math.min(3, total) - 1}
                      />
                    ))}
                  </View>
                  <Txt v="small">You see full names and photos after you pay.</Txt>
                </>
              )
            }
          </Loaded>
        ) : null}
      </Body>
    </Screen>
  );
}
