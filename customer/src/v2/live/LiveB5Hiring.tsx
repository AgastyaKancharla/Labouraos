import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { v3bQueryKeys, type HiringVacancy } from '@/api/v3b';
import { formatDateKey } from '@/components/form';
import { useNav } from '../nav';
import { Between, Btn, Card, Col, DL, Header, Li, List, Pill, Screen, Sec, Tabs, Txt } from '../ui';
import { AskForCall, ErrorBody, LoadingBody, useMyProfile } from './accountParts';
import { FirstHireNote, VACANCY_WORDS, dayAndTime, interviewWords, payLine, peopleWord, personLine, shownStatus } from './bizParts';

/**
 * The Hiring tab, connected to Laboura's server: every vacancy with its state and how far it got
 * (GET …/hiring), and the interviews Laboura's team has fixed (from GET …/home), in plain words.
 * Today Laboura's team picks the people and fixes the interviews, so nothing here says "Interested",
 * and no result or fee is taken here: those need a code or a payment, which this version does not have.
 */

/** How far a vacancy got, from the server's own counts. */
export function countsLine(v: HiringVacancy): string {
  const c = v.counts;
  if (c.shown === 0 && c.interviews === 0 && c.selected === 0 && c.joined === 0) return 'No one shown yet';
  return [
    `${c.shown} ${peopleWord(c.shown)} shown`,
    `${c.interviews} ${c.interviews === 1 ? 'interview' : 'interviews'}`,
    `${c.selected} selected`,
    `${c.joined} joined`,
  ].join(' · ');
}

export default function LiveB5Hiring() {
  const nav = useNav();
  const api = useCustomerApi();
  const mine = useMyProfile('business');
  const profileId = mine.profile?.id ?? '';
  const hiring = useQuery({ queryKey: v3bQueryKeys.hiring(profileId), queryFn: () => api.hiring(profileId), enabled: !!profileId });
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId });

  const data = hiring.data;
  const biz = home.data?.kind === 'business' ? home.data : null;
  const interviews = biz?.interviews ?? [];
  const failed = mine.error ?? (hiring.isError ? hiring.error : null);
  const all = data?.vacancies ?? [];
  const active = all.filter((v) => v.status !== 'closed' && v.status !== 'filled');
  const done = all.filter((v) => v.status === 'closed' || v.status === 'filled');
  const rows = [...active, ...done].map((v) => ({ ...v, status: shownStatus(v.status, biz) }));
  const openNow = rows.filter((v) => v.status === 'open').length;
  const resultDue = interviews.some((iv) => iv.state === 'result_due');

  return (
    <Screen testID="b5-hiring" header={<Header kicker="Business" title="Hiring" sub="Your vacancies and interviews" />} tabs={<Tabs kind="biz" active="hiring" plain />} footer={data ? <Btn label="Add a vacancy" to="B8Setup" params={{ add: '1' }} testID="b5-add" /> : undefined}>
      {failed ? <ErrorBody error={failed} onRetry={() => (mine.error ? mine.retry() : void hiring.refetch())} /> : null}
      {!failed && !data ? <LoadingBody /> : null}
      {!failed && data ? (
        <>
          <Card gap={0} testID="b5-numbers">
            <DL k="Vacancies open now" v={String(openNow)} />
            <DL k="Interviews today" v={String(data.interviewsToday)} />
            <DL k="Staff under guarantee" v={String(data.staffUnderGuarantee)} last />
          </Card>
          <FirstHireNote profileId={profileId} testID="b5-first-hire" />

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
                    {`${v.trade}${v.role ? ` · ${v.role}` : ''}`}
                  </Txt>
                  <Pill tone={VACANCY_WORDS[v.status].tone}>{VACANCY_WORDS[v.status].pill}</Pill>
                </Between>
                <Txt v="tiny" muted>
                  {[v.code, `${v.filled} of ${v.openings} filled`, payLine(v), v.startDate ? `Start ${formatDateKey(v.startDate)}` : null].filter(Boolean).join(' · ')}
                </Txt>
                <Txt v="tiny" w={600}>
                  {countsLine(v)}
                </Txt>
                <Txt v="link" size={14}>
                  Open this vacancy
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
              {"No interviews fixed yet. Laboura's team fixes them with you and the person."}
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
                    sub={[dayAndTime(iv.startsAt), iv.trade, iv.vacancyCode].filter(Boolean).join(' · ')}
                    right={<Pill tone={words.tone}>{words.pill}</Pill>}
                    last={i === interviews.length - 1}
                    testID={`b5-interview-${iv.id}`}
                  />
                );
              })}
            </List>
          ) : null}
          {resultDue ? (
            <Col gap={8}>
              <Txt v="tiny" muted testID="b5-result-soon">
                Giving the result of an interview needs a code, so it is not in this version of the app yet. Ask Laboura for a call and tell us how it went.
              </Txt>
              <AskForCall profileId={profileId} topic="interview" testID="b5-call" />
            </Col>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
