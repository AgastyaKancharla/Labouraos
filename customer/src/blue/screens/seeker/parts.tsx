import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import type { JobSeekerHome } from '@/api/types';
import type { Job } from '../../data/interest';
import type { ApplicationsNow } from '../../data/useApplications';
import { beforeApply } from '../../data/useSeekerPay';
import { matchPercent } from '../../data/words';
import { say } from '../../data/core';
import { go } from '../../nav';
import { C } from '../../theme';
import { Btn, Card, FactGrid, Icon, JobCard, Photo, Row, Tap, toast, Txt } from '../../ui';
import { APPLY_LABEL, applyState, factsOf, rangeOf, titleOf, useApply, whereOf } from './common';

/** A job in a list with its one button: Apply, Answer (a business picked this person), or where it stands. */
export function SeekerJob({ job, apps }: { job: Job; apps: ApplicationsNow }) {
  const apply = useApply(apps);
  const state = applyState(apps, job);
  return (
    <JobCard
      to="J17-JobDetails"
      params={{ job: job.id }}
      title={titleOf(job)}
      work={job.trade}
      pay={rangeOf(job)}
      where={whereOf(job)}
      match={matchPercent(job)}
      facts={factsOf(job)}
      action={{
        label: APPLY_LABEL[state],
        busy: apply.busy,
        onPress: () => {
          if (state === 'apply') void apply.run(job.id);
          else if (state === 'answer') go('J44-BusinessWantsYou', { job: job.id });
          else if (state === 'sent') go('J33b-Waiting', { job: job.id });
          else go('J30-ApplicationSent', { job: job.id });
        },
      }}
      testID={`job-${job.id}`}
    />
  );
}

/** The kept application goes by itself once the payment and the ID check are done; it says "sent" only after the server did. */
export function useSendHeld(apps: ApplicationsNow, home: JobSeekerHome | null): void {
  const tried = useRef<string | null>(null);
  const jobId = apps.held?.jobId ?? null;
  const ready = Boolean(jobId && home && !beforeApply(home));
  const run = apps.sendHeld.run;
  useEffect(() => {
    if (!ready || tried.current === jobId) return;
    tried.current = jobId;
    void run().then((outcome) => {
      if (outcome.ok && outcome.value?.sent) go('J30-ApplicationSent', { job: jobId });
      else if (!outcome.ok && outcome.problem) toast(say(outcome.problem), true);
    });
  }, [ready, jobId, run]);
}

/** The job of the Jobs list (J14): a photo, pay, facts and a button across. The first one has the big photo. */
export function BigJob({ job, apps, big = false }: { job: Job & { mine?: boolean }; apps: ApplicationsNow; big?: boolean }) {
  const apply = useApply(apps);
  const state = applyState(apps, job);
  const facts = factsOf(job);
  const words = (
    <View style={{ flex: 1, gap: 3 }}>
      <Txt lines={2} style={{ fontSize: big ? 21 : 17.5, lineHeight: 1.25, fontWeight: '800' }}>
        {titleOf(job)}
      </Txt>
      <Row gap={4}>
        <Icon n="pin" size={15} color={C.soft} />
        <Txt raw v="small" lines={1} style={{ flex: 1 }}>
          {whereOf(job)}
        </Txt>
      </Row>
      <Txt raw style={{ fontSize: big ? 20 : 17, fontWeight: '800', color: C.royal }}>
        {rangeOf(job)}
      </Txt>
    </View>
  );
  return (
    <Card gap={10} style={{ padding: big ? 10 : 12 }} testID={`job-${job.id}`}>
      <Tap to="J17-JobDetails" params={{ job: job.id }} style={{ flexDirection: big ? 'column' : 'row', gap: big ? 10 : 12 }}>
        <Photo work={job.trade || job.roleTitle} height={big ? 170 : 106} width={big ? '100%' : 103}>
          {matchPercent(job) === null ? null : (
            <View style={{ position: 'absolute', left: 6, bottom: 6, paddingHorizontal: 8, borderRadius: 10, backgroundColor: C.white }}>
              <Txt style={{ fontSize: 12, fontWeight: '800', color: C.good }}>{`${matchPercent(job)}% match`}</Txt>
            </View>
          )}
        </Photo>
        {words}
      </Tap>
      {facts.length ? <FactGrid facts={facts} cols={2} /> : null}
      <Btn
        label={APPLY_LABEL[state]}
        kind={state === 'sent' ? 'soft' : 'primary'}
        busy={apply.busy}
        onPress={() => {
          if (state === 'answer') go('J44-BusinessWantsYou', { job: job.id });
          else if (state === 'sent') go('J33b-Waiting', { job: job.id });
          else if (state === 'waiting') go('J30-ApplicationSent', { job: job.id });
          else if (job.mine === false) go('J17-JobDetails', { job: job.id });
          else void apply.run(job.id);
        }}
      />
    </Card>
  );
}
