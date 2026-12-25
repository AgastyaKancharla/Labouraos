import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { v3bQueryKeys, type HiringVacancy } from '@/api/v3b';
import { useNow } from '@/lib/useNow';
import { t2, t2Join } from '../i18n';
import { formatDateKey } from '../i18n/format';
import { useNav } from '../nav';
import { Between, Btn, Card, Col, DL, Header, Li, List, Pill, Screen, Sec, Tabs, Txt } from '../ui';
import { AskForCall, ErrorBody, LoadingBody, useMyProfile } from './accountParts';
import { Matches, interviewTold, useMatches } from './matchParts';
import { useShopCheck } from './shopParts';
import { useMeetingsOn } from './payParts';
import { FirstHireNote, NotOpenYet, VACANCY_WORDS, dayAndTime, interviewWords, payLine, personLine, shownStatus } from './bizParts';

/**
 * The Hiring tab, connected to Laboura's server: every vacancy with its state and how far it got
 * (GET …/hiring), and the interviews Laboura's team has fixed (from GET …/home), in plain words.
 * Today Laboura's team picks the people and fixes the interviews, so nothing here says "Interested",
 * and no result or fee is taken here: a result needs a code to the owner's number, so the team takes it on a call.
 */

/** How far a vacancy got, from the server's own counts. */
export function countsLine(v: HiringVacancy, meetings = false): string {
  const c = v.counts;
  // Paid interviews on: the owner looks at people under People, so only what came of them is counted here.
  if (meetings) {
    if (c.interviews === 0 && c.selected === 0 && c.joined === 0) return t2('No interview yet');
    return [t2(c.interviews === 1 ? '1 interview' : '{n} interviews', { n: c.interviews }), t2('{n} selected', { n: c.selected }), t2('{n} joined', { n: c.joined })].join(' · ');
  }
  if (c.shown === 0 && c.interviews === 0 && c.selected === 0 && c.joined === 0) return t2('No one shown yet');
  return [
    t2(c.shown === 1 ? '1 person shown' : '{n} people shown', { n: c.shown }),
    t2(c.interviews === 1 ? '1 interview' : '{n} interviews', { n: c.interviews }),
    t2('{n} selected', { n: c.selected }),
    t2('{n} joined', { n: c.joined }),
  ].join(' · ');
}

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
  const rows = [...active, ...done].map((v) => ({ ...v, status: shownStatus(v.status, biz, meetings) }));
  const openNow = rows.filter((v) => v.status === 'open').length;
  const resultDue = interviews.some((iv) => iv.state === 'result_due');

  return (
    <Screen testID="b5-hiring" page={shop?.state ?? ''} header={<Header kicker="Business" title="Hiring" sub="Your vacancies and interviews" />} tabs={<Tabs kind="biz" active="hiring" plain />} footer={data ? <Btn label="Add a vacancy" to="B8Setup" params={{ add: '1' }} testID="b5-add" /> : undefined}>
      {failed ? <ErrorBody error={failed} onRetry={() => (mine.error ? mine.retry() : void hiring.refetch())} /> : null}
      {!failed && !data ? <LoadingBody /> : null}
      {!failed && data ? (
        <>
          {/* What waits for the business comes first: on a small phone the numbers would hide it. */}
          {meetings ? <NotOpenYet home={biz} testID="b5-draft" /> : null}
          <Matches side="business" profile={mine.profile} now={now} />
          <FirstHireNote profileId={profileId} testID="b5-first-hire" />
          <Card gap={0} testID="b5-numbers">
            <DL k="Vacancies open now" v={String(openNow)} />
            <DL k="Interviews today" v={String(data.interviewsToday)} />
            <DL k="Staff under guarantee" v={String(data.staffUnderGuarantee)} last />
          </Card>

          <Sec title="Your vacancies" />
          {rows.length === 0 ? (
            <Txt v="note" testID="b5-none">
              No vacancies yet. Add one below.
            </Txt>
          ) : (
            rows.map((v) => (
              <Card key={v.id} gap={6} onPress={() => nav.go('Q6Vacancy', { vacancyId: v.id })} testID={`b5-vac-${v.id}`}>
                <Between>
                  <Txt v="small" w={700} style={{ flexShrink: 1 }}>
                    {t2Join([v.trade, v.role], ' · ')}
                  </Txt>
                  <Pill tone={VACANCY_WORDS[v.status].tone}>{VACANCY_WORDS[v.status].pill}</Pill>
                </Between>
                <Txt v="tiny" muted>
                  {[v.code, t2('{n} of {total} filled', { n: v.filled, total: v.openings }), payLine(v), v.startDate ? t2('Start {date}', { date: formatDateKey(v.startDate) }) : null].filter(Boolean).join(' · ')}
                </Txt>
                <Txt v="tiny" w={600}>
                  {countsLine(v, meetings)}
                </Txt>
                <Txt v="link" size={14}>
                  See this vacancy
                </Txt>
              </Card>
            ))
          )}

          <Sec title="Interviews" />
          {home.isError ? (
            <Txt v="tiny" muted testID="b5-interviews-error">
              The interviews could not be loaded just now. Open a vacancy to see its interviews.
            </Txt>
          ) : null}
          {biz && interviews.length === 0 ? (
            <Txt v="note" testID="b5-no-interviews">
              No interviews fixed yet. When you and a person both say yes, you pick the time under Both said yes.
            </Txt>
          ) : null}
          {interviews.length > 0 ? (
            <List>
              {interviews.map((iv, i) => {
                const words = interviewWords(iv);
                return (
                  <Li
                    key={iv.id}
                    title={personLine({ firstName: iv.candidate.firstName, age: iv.candidate.age, trade: iv.candidate.trade, years: iv.candidate.yearsExperience })}
                    sub={t2Join([dayAndTime(iv.startsAt), iv.trade, iv.vacancyCode], ' · ')}
                    right={<Pill tone={words.tone}>{words.pill}</Pill>}
                    last={i === interviews.length - 1}
                    testID={`b5-interview-${iv.id}`}
                  />
                );
              })}
            </List>
          ) : null}
          {resultDue && !told ? (
            <Col gap={8}>
              <Txt v="tiny" muted testID="b5-result-call">
                Tell Laboura how the interview went. Ask for a call, and our team will note your answer.
              </Txt>
              <AskForCall profileId={profileId} topic="interview" testID="b5-call" />
            </Col>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
