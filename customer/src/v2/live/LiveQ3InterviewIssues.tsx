import { useState } from 'react';
import { View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { useI18n } from '@/i18n';
import { callUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { useParams } from '../nav';
import { t2 } from '../i18n';
import { Option } from '../board';
import { Btn, C, Header, NOTE_FG, Note, Screen, Txt, ic, solid } from '../ui';
import { Part, Saying } from './stamp';
import { useMyProfile } from './accountParts';
import { plainError } from './jobSeekerForm';
import { whenIst } from './journeyParts';

/**
 * "Interview day" problems, connected: the police number, Laboura's own number, and a real request to Laboura's team with
 * what happened. The app does not follow anyone's location and promises no number of minutes, so nothing here says so.
 * `note` is what the team reads, in English.
 */
interface Issue { words: string; note: string }
const ISSUES: Record<'job_seeker' | 'business', readonly Issue[]> = {
  job_seeker: [
    { words: 'The place is closed or nobody is there', note: 'Interview day: the place is closed or nobody is there' },
    { words: 'The business cancelled', note: 'Interview day: the business cancelled' },
    { words: 'They asked me for money', note: 'URGENT, interview day: the business asked the job seeker for money' },
    { words: 'I feel unsafe here', note: 'URGENT, interview day: the job seeker feels unsafe' },
    { words: 'The work is different from the job', note: 'Interview day: the work is different from the job' },
    { words: 'Something else', note: 'Interview day: another problem' },
  ],
  business: [
    { words: 'The person did not come', note: 'Interview day: the person did not come' },
    { words: 'I have to cancel or change the time', note: 'Interview day: the business has to cancel or change the time' },
    { words: 'The person asked me for money', note: 'URGENT, interview day: the person asked the business for money' },
    { words: 'I feel unsafe here', note: 'URGENT, interview day: the business feels unsafe' },
    { words: 'Something else', note: 'Interview day: another problem' },
  ],
};

export default function LiveQ3InterviewIssues() {
  const api = useCustomerApi();
  const { t } = useI18n();
  const params = useParams();
  const side = params.for === 'business' ? 'business' : 'job_seeker';
  // The interview's own time, when the page it was opened from has one.
  const at = params.at && !Number.isNaN(Date.parse(params.at)) ? whenIst(params.at) : null;
  const mine = useMyProfile(side);
  const phone = useSupport().phone;
  const [issue, setIssue] = useState<Issue | null>(null);
  const send = useMutation({ mutationFn: (note: string) => api.requestCallback({ profileId: mine.profile?.id ?? null, topic: 'interview', when: 'now', from: null, to: null, note }) });
  return (
    <Screen testID="q3-live" header={<Header back title="Interview day" sub={at ?? 'Tell us about a problem'} />}>
      <Btn label="Call 112 (police)" variant="danger" size="lg" d={ic.warn} style={{ minHeight: 64 }} onPress={() => openUrl('tel:112')} testID="q3-call-112" />
      <Txt v="small">In danger right now? Call 112 first. For anything else tell us here, and our team calls you back.</Txt>
      {send.isSuccess ? (
        <Saying title="We have your message">
          <Txt v="hs" testID="q3-sent">Our team has your message and will call you back. If it is urgent, call Laboura now.</Txt>
        </Saying>
      ) : (
        <Part>
          <Txt v="h2" accessibilityRole="header">What happened?</Txt>
          <View accessibilityRole="radiogroup" style={{ borderTopWidth: 1.5, borderTopColor: C.line }}>
            {ISSUES[side].map((x) => <Option key={x.words} title={t2(x.words)} on={issue === x} onPress={() => setIssue(x)} />)}
          </View>
          {send.isError ? <Note tone="bad">{plainError(t, send.error)}</Note> : null}
          <Btn label={send.isPending ? 'Sending…' : 'Tell Laboura'} disabled={issue === null || send.isPending} onPress={() => issue && send.mutate(issue.note)} testID="q3-send" />
        </Part>
      )}
      {phone ? <Btn label="Call Laboura" variant="line" d={solid.phone} onPress={() => openUrl(callUrl(phone))} testID="q3-call-laboura" /> : null}
      <Note tone="warn"><Txt v="note" color={NOTE_FG.warn}>Never pay the other side for an interview or a job. Pay only Laboura.</Txt></Note>
    </Screen>
  );
}
