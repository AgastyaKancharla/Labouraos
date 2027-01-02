/** B17: who applied for a vacancy. B17b: who suits it and did not apply. B18: nobody yet. */
import { useState } from 'react';
import { Share, View } from 'react-native';
import type { Match } from '@/api/meetings';
import { useBusiness, VACANCY_WORDS } from '../../data/useBusiness';
import { stateOf, useMeetings } from '../../data/useMeetings';
import { usePeople, usePeopleCounts } from '../../data/usePeople';
import type { Person } from '../../data/interest';
import { useFlags } from '../../data/useFlags';
import { kmWords, matchPercent, noteWords, payWords, shiftWords, yearsWords } from '../../data/words';
import { t } from '../../i18n';
import { day } from '../../i18n/format';
import { go, useScreenName } from '../../nav';
import { C } from '../../theme';
import { Body, Btn, Card, Chip, Chips, Empty, Gold, IconBtn, Loading, Note, Row, Screen, Seg, Select, Stack, Tap, TextBtn, Top, Txt, ErrorBox } from '../../ui';
import { Face, Loaded, Problems, useBizMe, useParam } from './parts';

type Sort = 'match' | 'near' | 'exp';

const sorted = (list: Person[], by: Sort) =>
  [...list].sort((a, b) => (by === 'near' ? (a.distanceKm ?? 1e6) - (b.distanceKm ?? 1e6) : by === 'exp' ? (b.yearsExperience ?? -1) - (a.yearsExperience ?? -1) : (matchPercent(b) ?? -1) - (matchPercent(a) ?? -1)));

export default function B17Applicants() {
  const me = useBizMe();
  const pid = me.profileId;
  const biz = useBusiness(pid);
  const counts = usePeopleCounts(pid);
  const wanted = useParam('vacancy');
  const [picked, setPicked] = useState('');
  const live = biz.vacancies.filter((v) => v.status === 'open');
  const most = [...live].sort((a, b) => (counts.of(b.id)?.suit ?? 0) - (counts.of(a.id)?.suit ?? 0))[0];
  const id = picked || wanted || live.find((v) => (counts.of(v.id)?.theyInterested ?? 0) > 0)?.id || most?.id || '';
  const row = biz.vacancies.find((v) => v.id === id);
  const startSuit = useScreenName() === 'B17b-PeopleWhoSuit';
  const [tab, setTab] = useState<'applied' | 'suit'>(startSuit ? 'suit' : 'applied');
  const count = counts.of(id);
  return (
    <Screen tabs={['biz', 'people']} top={<Top title="People who applied" back="B10-Home" right={{ n: 'cal', label: 'Interviews', to: 'B24-Interviews' }} />}>
      <Body gap={12}>
        {!biz.home.data || biz.hiring.loading ? <Loading kind="card" rows={2} /> : null}
        {biz.hiring.error ? <ErrorBox error={biz.hiring.error} onRetry={biz.hiring.retry} /> : null}
        {biz.home.data && !biz.hiring.loading && !biz.hiring.error && !id ? (
          <Empty shape="paper" title={biz.vacancies.length ? 'No live vacancy now' : 'Who do you need?'} sub="People show here when a vacancy is live." action={<Btn label={biz.vacancies.length ? 'See my vacancies' : 'Post a vacancy, free'} to={biz.vacancies.length ? 'B14-Jobs' : 'B11-PostJob'} />} />
        ) : null}
        {live.length > 1 && id ? <Select label="Vacancy" value={id} options={live.map((v) => ({ value: v.id, label: v.role || v.trade, raw: true }))} onChange={setPicked} testID="b17-vacancy" /> : null}
        {id && biz.home.data ? (
          <List
            key={id}
            profileId={pid}
            vacancyId={id}
            title={row ? row.role || row.trade : ''}
            trade={row?.trade ?? ''}
            pay={row ? payWords(row) : null}
            status={row && row.status !== 'open' ? VACANCY_WORDS[row.status].word : null}
            applicants={count ? count.theyInterested + count.both : 0}
            tab={tab}
            setTab={setTab}
          />
        ) : null}
      </Body>
    </Screen>
  );
}

interface ListProps {
  profileId: string;
  vacancyId: string;
  title: string;
  trade: string;
  pay: string | null;
  status: string | null;
  applicants: number;
  tab: 'applied' | 'suit';
  setTab: (tab: 'applied' | 'suit') => void;
}

function List({ profileId, vacancyId, title, trade, pay, status, applicants, tab, setTab }: ListProps) {
  const [sort, setSort] = useState<Sort>('match');
  const [gone, setGone] = useState<Person | null>(null);
  const people = usePeople(profileId, vacancyId, { applicants });
  const meetings = useMeetings(profileId);
  const { flags } = useFlags();
  const shown = sorted((tab === 'applied' ? people.applied : people.suit).filter((p) => p.ref !== gone?.ref), sort);
  const match = (ref: string) => meetings.find({ vacancyId, ref });
  const no = async (p: Person) => {
    const out = await people.sayNo.run(p.ref, true);
    if (out.ok) setGone(p);
  };
  const undo = async () => {
    if (!gone) return;
    const out = await people.sayNo.run(gone.ref, false);
    if (out.ok) setGone(null);
  };
  const choose = async (p: Person) => {
    const args = { vacancy: vacancyId, ref: p.ref };
    // They asked first: say yes, then the plan.
    if (p.interest === 'other_side') {
      const out = await people.sayYes.run(p.ref);
      if (out.ok) go('B20-ChoosePlan', args);
    } else if (p.interest === 'both' || flags.payToApply || match(p.ref)?.invited) go('B20-ChoosePlan', args);
    else await people.sayYes.run(p.ref);
  };
  return (
    <>
      <View>
        <Txt raw v="h2">
          {title}
        </Txt>
        <Txt raw v="small">
          {[trade !== title ? t(trade) : null, pay, status ? t(status) : null].filter(Boolean).join(', ')}
        </Txt>
      </View>
      <Seg
        options={[
          { value: 'applied', label: 'People who applied' },
          { value: 'suit', label: 'Suits the job' },
        ]}
        value={tab}
        onChange={(v) => setTab(v as 'applied' | 'suit')}
      />
      {people.waiting ? (
        <Empty shape="paper" title={people.waiting.title.text} sub={people.waiting.body.text} action={<Btn label={people.waiting.to === 'H04-Chat' ? 'Message us' : people.waiting.to === 'B15-OneJob' ? 'Open the vacancy' : 'See my vacancies'} to={people.waiting.to} params={{ vacancy: vacancyId }} />} />
      ) : (
        <Loaded load={people} rows={3}>
          {() => (
            <Stack gap={12}>
              {shown.length > 1 ? (
                <Chips>
                  <Chip on={sort === 'match'} onPress={() => setSort('match')}>Best match</Chip>
                  <Chip on={sort === 'near'} onPress={() => setSort('near')}>Nearest</Chip>
                  <Chip on={sort === 'exp'} onPress={() => setSort('exp')}>Most experience</Chip>
                </Chips>
              ) : null}
              <Problems problem={people.sayNo.error ?? people.sayYes.error ?? people.takeBack.error} />
              {gone ? (
                <Card kind="tint" row gap={10}>
                  <Txt raw v="small" style={{ flex: 1 }}>
                    {t('{name} is off this list. We did not tell {name}.', { name: gone.firstName || t('A person') })}
                  </Txt>
                  <TextBtn label="Undo" onPress={() => void undo()} />
                </Card>
              ) : null}
              {shown.map((p, i) => (
                <PersonCard key={p.ref} p={p} vacancyId={vacancyId} match={match(p.ref)} best={i === 0 && sort === 'match'} busy={people.sayYes.pending || people.sayNo.pending} onNo={() => void no(p)} onYes={() => void choose(p)} onBack={() => void people.takeBack.run(p.ref)} />
              ))}
              {shown.length === 0 && !people.looking ? <Nobody tab={tab} vacancyId={vacancyId} title={title} pay={pay} suit={people.suit.length} more={people.more.has} onSuit={() => setTab('suit')} /> : null}
              {people.looking ? <Loading rows={1} kind="card" /> : null}
              {people.more.error ? <ErrorBox error={people.more.error} onRetry={people.more.load} /> : null}
              {tab === 'suit' && people.more.has ? <Btn kind="ghost" label="See more people" busy={people.more.loading} onPress={people.more.load} /> : null}
              {shown.length > 0 ? <Txt v="small" center>You see full names and photos after you pay.</Txt> : null}
            </Stack>
          )}
        </Loaded>
      )}
    </>
  );
}

function Nobody({ tab, vacancyId, title, pay, suit, more, onSuit }: { tab: 'applied' | 'suit'; vacancyId: string; title: string; pay: string | null; suit: number; more: boolean; onSuit: () => void }) {
  const share = () => {
    const words = [t('We need {work}.', { work: t(title) }), pay, t('Look on the Laboura app.')].filter(Boolean).join(' ');
    void Share.share({ message: words }).catch(() => undefined);
  };
  return (
    <Stack gap={10}>
      <Empty shape="paper" title={tab === 'applied' ? 'No one applied yet' : 'No one suits it yet'} sub={tab === 'applied' ? 'We tell you when someone does.' : 'We tell you when someone near you suits it.'} />
      {tab === 'applied' && (suit > 0 || more) ? <Btn label="See people who suit the job" onPress={onSuit} /> : null}
      <Note icon="info">More people come when the pay is higher, or when you look farther.</Note>
      <Btn kind="ghost" icon="edit" label="Edit the vacancy" to="B11-PostJob" params={{ vacancy: vacancyId }} />
      <Btn kind="ghost" icon="share" label="Share the vacancy" onPress={share} />
    </Stack>
  );
}

interface CardProps {
  p: Person;
  vacancyId: string;
  match: Match | null;
  best: boolean;
  busy: boolean;
  onNo: () => void;
  onYes: () => void;
  onBack: () => void;
}

function PersonCard({ p, vacancyId, match, best, busy, onNo, onYes, onBack }: CardProps) {
  const percent = matchPercent(p);
  const warn = (code: string) => p.notes.find((n) => n.code === code);
  const facts = [
    { text: kmWords(p.distanceKm), off: warn('distance') },
    { text: shiftWords(p.shift), off: warn('shift') },
    { text: p.wantedPayPaise ? t('Asks for {pay}', { pay: `₹${Math.round(p.wantedPayPaise / 100).toLocaleString('en-IN')}` }) : null, off: warn('pay') },
    { text: p.availableFrom ? t('Can start from {day}', { day: day(`${p.availableFrom.slice(0, 10)}T06:00:00Z`) }) : null, off: warn('start') },
  ].filter((f) => f.text || f.off);
  const started = match !== null && stateOf(match) !== 'none';
  const invited = p.interest === 'you';
  const name = [p.firstName || t('A person'), p.age].filter(Boolean).join(', ');
  return (
    <View style={{ borderRadius: 20, borderWidth: best ? 2 : 1.5, borderColor: best ? C.royal : C.line, backgroundColor: C.white, padding: 14, gap: 10 }} testID={`b17-card-${p.ref}`}>
      <Tap to="B19-Person" params={{ vacancy: vacancyId, ref: p.ref }} label={name} style={{ gap: 10 }}>
        <Row gap={12} style={{ alignItems: 'center' }}>
          <Face name={p.firstName} blurred={p.photoBlurredUrl} size={64} square />
          <View style={{ flex: 1, gap: 3 }}>
            <Txt raw v="h3">
              {name}
            </Txt>
            <Txt raw v="small">
              {yearsWords(p.yearsExperience) ?? ''}
            </Txt>
            {p.verified ? <Gold /> : null}
          </View>
          {percent !== null ? (
            <View style={{ alignItems: 'center' }}>
              <Txt raw style={{ fontSize: 20, fontWeight: '800', color: C.royal }}>{`${percent}%`}</Txt>
              <Txt v="small">match</Txt>
            </View>
          ) : null}
        </Row>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {facts.map((f, i) => (
            <View key={i} style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, backgroundColor: f.off ? C.warnBg : C.sky }}>
              <Txt raw v="small" style={{ color: f.off ? C.warn : C.ink }}>
                {f.off ? noteWords(f.off, 'business') : f.text}
              </Txt>
            </View>
          ))}
        </View>
      </Tap>
      <Row gap={8}>
        {started ? null : <IconBtn n="close" label="Not this person" onPress={onNo} />}
        <View style={{ flex: 1 }}>
          {started ? (
            <Btn kind="ghost" label="See the interview" to="B25-Interview" params={{ vacancy: vacancyId, ref: p.ref }} />
          ) : p.picked ? (
            <Btn label="Pick interview times" to="B23-InterviewTime" params={{ vacancy: vacancyId, ref: p.ref }} />
          ) : invited && !match?.invited ? (
            <Btn kind="ghost" label="Invited, waiting. Take back" disabled={busy} onPress={onBack} />
          ) : (
            <Btn label={p.interest === 'none' ? 'Invite' : 'Call for interview'} disabled={busy} onPress={onYes} testID={`b17-yes-${p.ref}`} />
          )}
        </View>
      </Row>
    </View>
  );
}
