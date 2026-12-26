import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { v3bQueryKeys } from '@/api/v3b';
import { useNow } from '@/lib/useNow';
import { t2, t2Join } from '../i18n';
import { formatDateKey } from '../i18n/format';
import { useNav } from '../nav';
import { Bar, Btn, C, Card, Col, Header, Icon, Note, NOTE_FG, Panel, Pill, Row, Screen, Seg, Tabs, Txt, ic } from '../ui';
import { AskForCall, ErrorBody, LoadingBody, useMyProfile } from './accountParts';
import { Matches, interviewTold, useMatches } from './matchParts';
import { useShopCheck } from './shopParts';
import { useMeetingsOn } from './payParts';
import { FirstHireNote, NotOpenYet, VACANCY_WORDS, countsLine, payLine, shownStatus } from './bizParts';
import { CalmCard, IconTile, InterviewCard, workIcon } from './designBusiness';

/**
 * The Hiring tab, connected to Laboura's server: every vacancy with its state and how far it got
 * (GET …/hiring), and the interviews (from GET …/home), in plain words, under the design's three tabs:
 * Open (the vacancies still hiring), Interviews (still to come, or waiting for the result) and Done (vacancies filled
 * or closed, and interviews with a result). What waits for the business, the matches first, stands above the tabs.
 * A result of an interview that Laboura's team fixed is not taken here: it needs a code to the owner's number, so the
 * team takes it on a call.
 */

type Tab = 'open' | 'interviews' | 'done';
const TABS: readonly Tab[] = ['open', 'interviews', 'done'];
const TAB_WORDS: Record<Tab, string> = { open: 'Active', interviews: 'Interviews', done: 'Done' };

export default function LiveB5Hiring() {
  const nav = useNav();
  const meetings = useMeetingsOn();
  const api = useCustomerApi();
  const now = useNow();
  const mine = useMyProfile('business');
  const profileId = mine.profile?.id ?? '';
  const hiring = useQuery({ queryKey: v3bQueryKeys.hiring(profileId), queryFn: () => api.hiring(profileId), enabled: !!profileId });
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId });

  // The shop is shown on this page: when that step is done the page opens at its top, where the next step stands.
  const { data: shop } = useShopCheck(profileId);
  const told = interviewTold(useMatches(profileId).matches);
  const data = hiring.data;
  const biz = home.data?.kind === 'business' ? home.data : null;
  const interviews = biz?.interviews ?? [];
  const failed = mine.error ?? (hiring.isError ? hiring.error : null);
  const all = data?.vacancies ?? [];
  const active = all.filter((v) => v.status !== 'closed' && v.status !== 'filled');
  const done = all.filter((v) => v.status === 'closed' || v.status === 'filled');
  const shown = (list: typeof all) => list.map((v) => ({ ...v, status: shownStatus(v.status, biz, meetings) }));
  const openNow = shown(active).filter((v) => v.status === 'open').length;
  const resultDue = interviews.some((iv) => iv.state === 'result_due');
  const waiting = interviews.filter((iv) => iv.state !== 'result_sent');
  const held = interviews.filter((iv) => iv.state === 'result_sent');

  // A result that is asked for opens its own tab first; a tap on a tab stays as it is.
  const [picked, setPicked] = useState<Tab | null>(null);
  const tab = picked ?? (resultDue && !told ? 'interviews' : 'open');
  const counts: Record<Tab, number> = { open: active.length, interviews: waiting.length, done: done.length + held.length };
  const label = (key: Tab) => `${t2(TAB_WORDS[key])} · ${counts[key]}`;
  const numbers = data
    ? [
        { n: openNow, words: 'Vacancies open now' },
        { n: data.interviewsToday, words: 'Interviews today' },
        { n: data.staffUnderGuarantee, words: 'Staff under guarantee' },
      ]
    : [];

  const vacancies = shown(tab === 'done' ? done : active).map((v) => (
    <Card key={v.id} gap={12} onPress={() => nav.go('Q6Vacancy', { vacancyId: v.id })} testID={`b5-vac-${v.id}`}>
      <Row gap={12} align="flex-start">
        <IconTile d={workIcon(v.trade)} tone={tab === 'done' ? 'grey' : 'blue'} />
        <Col gap={4} grow>
          <Row wrap gap={6} style={{ justifyContent: 'space-between' }}>
            <Txt v="h2" style={{ flexShrink: 1 }}>
              {t2Join([v.trade, v.role], ' · ')}
            </Txt>
            <Pill tone={VACANCY_WORDS[v.status].tone}>{VACANCY_WORDS[v.status].pill}</Pill>
          </Row>
          <Txt v="tiny" muted>
            {[v.code, payLine(v), v.startDate ? t2('Start {date}', { date: formatDateKey(v.startDate) }) : null].filter(Boolean).join(' · ')}
          </Txt>
        </Col>
      </Row>
      {v.openings > 0 ? (
        <Col gap={6}>
          <Txt v="tiny" muted w={600}>
            {t2('{n} of {total} filled', { n: v.filled, total: v.openings })}
          </Txt>
          <Bar pct={(v.filled / v.openings) * 100} color={v.filled >= v.openings ? C.green : undefined} />
        </Col>
      ) : null}
      <Row gap={8} style={{ justifyContent: 'space-between' }}>
        <Txt v="tiny" w={600} style={{ flex: 1 }}>
          {countsLine(v, meetings)}
        </Txt>
        <Icon d={ic.chev} size={18} color="#7385A8" sw={2.4} />
      </Row>
    </Card>
  ));

  return (
    <Screen testID="b5-hiring" page={shop?.state ?? ''} header={<Header title="Hiring" sub="Your vacancies and interviews" />} tabs={<Tabs kind="biz" active="hiring" plain />}>
      {failed ? <ErrorBody error={failed} onRetry={() => (mine.error ? mine.retry() : void hiring.refetch())} /> : null}
      {!failed && !data ? <LoadingBody /> : null}
      {!failed && data ? (
        <>
          {/* What waits for the business comes first: on a small phone the numbers would hide it. */}
          {meetings ? <NotOpenYet home={biz} testID="b5-draft" /> : null}
          <Matches side="business" profile={mine.profile} now={now} />
          <FirstHireNote profileId={profileId} testID="b5-first-hire" />
          <Card gap={0} testID="b5-numbers">
            <Row gap={8} align="stretch">
              {numbers.map((x) => (
                <Panel key={x.words} style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 2, paddingVertical: 10, paddingHorizontal: 4 }}>
                  <Txt v="big" center>
                    {String(x.n)}
                  </Txt>
                  <Txt v="tiny" muted center>
                    {x.words}
                  </Txt>
                </Panel>
              ))}
            </Row>
          </Card>

          <Seg options={TABS.map(label)} value={label(tab)} onChange={(next) => setPicked(TABS.find((key) => label(key) === next) ?? null)} />

          {tab === 'open' && active.length === 0 ? (
            <CalmCard d={ic.briefcase} title={all.length === 0 ? 'No vacancies yet. Add one below.' : 'You have no open vacancy'} body="People who suit your vacancies will show under People." testID="b5-none" />
          ) : null}
          {tab === 'interviews' ? null : vacancies}

          {home.isError && tab !== 'open' ? (
            <Txt v="tiny" muted testID="b5-interviews-error">
              The interviews could not be loaded just now. Open a vacancy to see its interviews.
            </Txt>
          ) : null}
          {tab === 'interviews' && biz && waiting.length === 0 ? (
            <CalmCard d={ic.cal} title="No interviews yet" body={meetings ? 'When you and a person both say yes, you pick the time under Both said yes.' : 'When an interview is fixed, its day and time show here.'} testID="b5-no-interviews" />
          ) : null}
          {tab === 'interviews' ? waiting.map((iv) => <InterviewCard key={iv.id} iv={iv} testID={`b5-interview-${iv.id}`} />) : null}
          {tab === 'interviews' && resultDue && !told ? (
            <Col gap={8}>
              <Note tone="warn">
                <Txt v="note" color={NOTE_FG.warn} testID="b5-result-call">
                  Tell Laboura how the interview went. Ask for a call, and our team will note your answer.
                </Txt>
              </Note>
              <AskForCall profileId={profileId} topic="interview" testID="b5-call" />
            </Col>
          ) : null}
          {tab === 'done' ? held.map((iv) => <InterviewCard key={iv.id} iv={iv} past testID={`b5-interview-${iv.id}`} />) : null}
          {tab === 'done' && done.length + held.length === 0 && biz ? <CalmCard d={ic.check} title="Nothing done yet" body="Filled and closed vacancies, and interviews with a result, show here." testID="b5-none-done" /> : null}
          {/* In the page and not fixed under it: on a small phone it took the room of the step that waits. */}
          <Btn label="Add a vacancy" variant={active.length > 0 ? 'line' : undefined} to="B8Setup" params={{ add: '1' }} testID="b5-add" />
        </>
      ) : null}
    </Screen>
  );
}
