import { useMemo, type ReactNode } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { ApplicationsNow, Application } from '../../data/useApplications';
import { useApplications } from '../../data/useApplications';
import { say, type Problem } from '../../data/core';
import type { Job } from '../../data/interest';
import { useHome } from '../../data/useSeeker';
import { amount, extraWords, hoursWords, payWords, shiftWords } from '../../data/words';
import { t } from '../../i18n';
import { go, replace, useParams, type ScreenName } from '../../nav';
import { useProfile } from '../../state';
import { C } from '../../theme';
import { Body, Btn, Card, ErrorBox, Icon, Loading, Otp, Photo, Row, Screen, Stack, Tap, toast, Top, Txt, Wrong, type IconName } from '../../ui';
import type { SeekerPay } from '../../data/useSeekerPay';

/** What the job seeker's pages share. */

/** The signed-in job seeker, their home and their applications. */
export function useMine() {
  const { id, error: profileError, retry: retryProfile } = useProfile('job_seeker');
  const profileId = id ?? '';
  const home = useHome(profileId, 'job_seeker');
  const apps = useApplications(profileId, { home: home.data });
  return { profileId, home, apps, profileError, retryProfile };
}

/** "Jayanagar, 2 km away" */
export function whereOf(j: { area: string | null; distanceKm?: number | null }): string {
  return [j.area ? t(j.area) : null, j.distanceKm === null || j.distanceKm === undefined ? null : t('{n} km away', { n: Math.max(1, Math.round(j.distanceKm)) })].filter(Boolean).join(', ');
}

/** "₹15,000 – ₹20,000", only what the server sent. */
export function rangeOf(j: { salaryMinPaise: number | null; salaryMaxPaise: number | null }): string {
  return [j.salaryMinPaise, j.salaryMaxPaise].filter((x, i, all): x is number => x !== null && all.indexOf(x) === i).map(amount).join(' – ');
}
export const monthly = (j: { salaryMinPaise: number | null; salaryMaxPaise: number | null }): string | null => payWords({ ...j, salaryPeriod: 'monthly' });

export const titleOf = (j: { trade: string; roleTitle: string | null }): string => j.roleTitle || j.trade || 'Job';

/** The small facts of a job: only what is there. */
export function factsOf(j: Job): { n: IconName; text: string; raw?: boolean }[] {
  const hours = hoursWords(j.workingHours);
  const shift = shiftWords(j.shift);
  const extras = j.extras.map(extraWords).join(', ');
  return [
    ...(hours ? [{ n: 'clock' as const, text: hours, raw: true }] : []),
    ...(shift ? [{ n: 'sun' as const, text: shift, raw: true }] : []),
    ...(j.weeklyOff ? [{ n: 'cal' as const, text: t('Weekly off: {day}', { day: t(j.weeklyOff) }), raw: true }] : []),
    ...(extras ? [{ n: 'gift' as const, text: extras, raw: true }] : []),
  ];
}

/** The job on top of a page: small picture, name, place and pay. */
export function JobRow({ job, to, params }: { job: { trade: string; roleTitle: string | null; area: string | null; distanceKm?: number | null; salaryMinPaise: number | null; salaryMaxPaise: number | null }; to?: ScreenName; params?: Record<string, string> }) {
  const inside = (
    <>
      <Photo work={job.trade || job.roleTitle} width={66} height={66} />
      <View style={{ flex: 1 }}>
        <Txt v="b" lines={2}>
          {titleOf(job)}
        </Txt>
        <Txt v="small" raw lines={1}>
          {whereOf(job)}
        </Txt>
        <Txt raw style={{ fontSize: 15, fontWeight: '800', color: C.royal }}>
          {rangeOf(job)}
        </Txt>
      </View>
      {to ? <Icon n="chev" size={18} color={C.arrow} /> : null}
    </>
  );
  return (
    <Card row to={to} params={params} gap={12} style={{ padding: 12 }}>
      {inside}
    </Card>
  );
}

/** A page with a title that is still loading, or did not load. */
export function Waits({ title, load, tabs, back }: { title: string; load: { loading: boolean; error: Problem | null; retry: () => void; reason?: { text: string } | null }; tabs?: readonly ['js', 'home' | 'jobs' | 'apps' | 'profile']; back?: ScreenName | null }) {
  return (
    <Screen top={<Top title={title} back={back} />} tabs={tabs}>
      <Body>
        {load.error ? <ErrorBox words={say(load.error)} onRetry={load.retry} /> : load.loading ? <Loading rows={4} /> : <Txt v="sub">{load.reason?.text ?? 'This is not open in the app yet.'}</Txt>}
        {load.error?.help ? <Btn kind="ghost" icon="chat" label="Message us" to="H04-Chat" /> : null}
      </Body>
    </Screen>
  );
}

/** What was asked for is not there (a closed job, a finished interview): say so and offer the way on. */
export function Gone({ title, words, to = 'J31-Applications', label = 'My Applications' }: { title: string; words: string; to?: ScreenName; label?: string }) {
  return (
    <Screen top={<Top title={title} back="J10-Home" />}>
      <Body center>
        <Txt v="sub" center>
          {words}
        </Txt>
        <Btn label={label} onPress={() => replace(to)} style={{ alignSelf: 'stretch' }} />
      </Body>
    </Screen>
  );
}

export const HELP = { n: 'help' as const, label: 'Message us', to: 'H04-Chat' as const };

/** Apply, or "Yes, I want this job": sent, or the page that comes first. Never says sent before the server did. */
export function useApply(apps: ApplicationsNow) {
  const run = async (jobId: string) => {
    const outcome = await apps.applyTo.run(jobId);
    if (!outcome.ok) {
      const problem = apps.applyTo.error ?? outcome.problem;
      if (problem) toast(say(problem), true);
      return;
    }
    if (outcome.value.sent) go('J30-ApplicationSent', { job: jobId });
    else go(outcome.value.to, { job: jobId });
  };
  return { run, busy: apps.applyTo.pending, error: apps.applyTo.error };
}

/** "Applied" and no second apply where the person already did. */
export function applyState(apps: ApplicationsNow, job: Job): 'apply' | 'answer' | 'sent' | 'waiting' {
  if (job.interest === 'other_side') return 'answer';
  if (job.interest === 'you' || job.interest === 'both') return 'sent';
  return apps.held?.jobId === job.id || apps.all.some((a) => a.jobId === job.id && a.state === 'held') ? 'waiting' : 'apply';
}
export const APPLY_LABEL = { apply: 'Apply', answer: 'Answer', sent: 'Sent', waiting: 'Not sent yet' } as const;

/** The job of this page: the one in the address, else the one that waits to be sent. */
export function useJobId(apps: ApplicationsNow): string | undefined {
  const { job } = useParams();
  return job ?? apps.held?.jobId ?? apps.all.find((a) => a.state === 'held')?.jobId ?? undefined;
}

/** The application of this job: by the address, else the newest of the wanted states. */
export function useApplication(apps: ApplicationsNow, states: readonly Application['state'][]): Application | null {
  const { job, meeting, id } = useParams();
  return useMemo(() => {
    const rows = apps.all;
    if (meeting) return rows.find((a) => a.match?.meeting?.id === meeting) ?? null;
    if (id) return rows.find((a) => a.entry?.interviewId === id || a.match?.meeting?.id === id) ?? null;
    if (job) return rows.find((a) => a.jobId === job) ?? null;
    return rows.find((a) => states.includes(a.state)) ?? null;
  }, [apps.all, job, meeting, id, states]);
}

export function useFormOptions() {
  const api = useCustomerApi();
  return useQuery({ queryKey: ['form-options'], queryFn: () => api.formOptions(), staleTime: 5 * 60_000 });
}

/** The person's own link asks for a WhatsApp code before it opens (older servers). */
export function LinkCode({ pay, typed, setTyped }: { pay: SeekerPay; typed: string; setTyped: (v: string) => void }) {
  const { asked, send, verify } = pay.code;
  return (
    <Stack>
      <Txt v="h2">Confirm it is you</Txt>
      {asked ? (
        <>
          <Txt v="sub">Type the 6-digit code we sent you on WhatsApp.</Txt>
          <Otp value={typed} onChange={setTyped} onFull={(code) => void verify.run(code)} error={verify.error !== null} />
          {verify.error ? <Wrong raw>{say(verify.error)}</Wrong> : null}
        </>
      ) : (
        <Txt v="sub">We send a code to your WhatsApp to open this safely.</Txt>
      )}
      {send.error ? <ErrorBox words={say(send.error)} /> : null}
      <Row>
        <Btn sm kind={asked ? 'ghost' : 'primary'} label={asked ? 'Send a new code' : 'Send the code'} busy={send.pending} onPress={() => void send.run()} />
      </Row>
    </Stack>
  );
}

/** A small "nothing to show here" block inside a page. */
export function Quiet({ children }: { children: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', gap: 12, paddingVertical: 24 }}>
      <Txt v="sub" center>
        {children as string}
      </Txt>
    </View>
  );
}

export { Tap };
