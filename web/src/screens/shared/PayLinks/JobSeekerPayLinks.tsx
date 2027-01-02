import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SendChannel } from '../../../components/SendLinkButtons';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { ChatLinkRow, PayLinkRow, useLinkDots, usePayLinkLabel, type PayLinkButtonData } from './PayLinkRow';
import { LinkDots, type LinkProgress } from './LinkDots';
import { ToNumberPicker } from './ToNumberPicker';

export type JobSeekerLink = 'consent' | 'first' | 'full' | 'balance';

export interface JobSeekerPayLinksData {
  consent: PayLinkButtonData;
  first: PayLinkButtonData;
  full: PayLinkButtonData;
  balance: PayLinkButtonData;
  otherPayer: PayLinkButtonData;
  progress?: Record<JobSeekerLink, LinkProgress>;
}

const TITLE: Record<JobSeekerLink, string> = { consent: 'Registration link', first: 'First payment link', full: 'Full payment link', balance: 'Balance link' };
const lastStepOf = (link: JobSeekerLink) => (link === 'consent' ? 'Consent' : 'Paid') as 'Consent' | 'Paid';

/** The kind each button asks the server for. */
const KIND = { consent: 'registration', first: 'first_payment', full: 'full_payment', balance: 'balance' } as const;
const ORDER: JobSeekerLink[] = ['consent', 'first', 'full', 'balance'];

export const jobSeekerPayLinksKey = (id: string) => ['pay-links', 'job_seeker', id] as const;

/**
 * Owner, 28 Dec 2026: a job seeker's links, one button each (consent, first payment, full payment, balance). The server
 * says which show and where each may go; each has Send and Copy.
 */
export function JobSeekerPayLinks({ jobSeekerId, only, fallback, chat, onSent }: {
  jobSeekerId: string;
  /** Only these buttons (a list row that is about one step). */
  only?: JobSeekerLink[];
  /** Shown when none of the asked buttons applies (e.g. updated terms to accept). */
  fallback?: ReactNode;
  /** In a WhatsApp chat: the send goes through the chat, to the chat's own number. */
  chat?: { send: (kind: (typeof KIND)[JobSeekerLink]) => void; busy?: boolean };
  onSent?: (res: unknown, link: JobSeekerLink) => void;
}) {
  const t = useT();
  const label = usePayLinkLabel();
  const queryClient = useQueryClient();
  const dots = useLinkDots();
  const [picked, setPicked] = useState<Partial<Record<JobSeekerLink, string>>>({});
  const links = useQuery({
    queryKey: jobSeekerPayLinksKey(jobSeekerId),
    queryFn: () => api.get<JobSeekerPayLinksData>(`/job-seekers/${encodeURIComponent(jobSeekerId)}/pay-links`),
    enabled: Boolean(jobSeekerId),
    retry: false,
    // The dots move while the person works through the link.
    refetchInterval: dots ? 5000 : false,
  });
  if (links.isLoading) return null;
  if (!links.data) return <>{fallback}</>;
  const data = links.data;
  const rows = ORDER.filter((link) => (!only || only.includes(link)) && data[link]?.show);
  // A finished step's button goes; its dots (the green ticks) stay.
  const finished = dots && !chat
    ? ORDER.filter((link) => (!only || only.includes(link)) && !data[link]?.show).flatMap((link) => {
        const p = data.progress?.[link];
        return p && (p.done || p.sentAt || p.openedAt) ? [<LinkDots key={link} title={TITLE[link]} progress={p} last={lastStepOf(link)} testId={`dots-pay-link-${link}`} />] : [];
      })
    : [];
  if (rows.length === 0) {
    if (only) return <>{finished}{fallback}</>;
    return <>{finished}<p className="sub" data-testid="profile-links-done">{t('reg.links.done')}</p></>;
  }
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: jobSeekerPayLinksKey(jobSeekerId) });
    void queryClient.invalidateQueries({ queryKey: ['profile-stuck', 'job_seeker', jobSeekerId] });
  };
  const send = (link: JobSeekerLink, channel: SendChannel, to: string | undefined) => {
    const target = to ? { to } : {};
    return link === 'balance'
      ? api.post('/two-part-fee/balance-link', { jobSeekerId, channel, ...target })
      : api.post('/consent/links', { jobSeekerId, channel, kind: KIND[link], ...target });
  };
  // 'payment' is the full fee's name on the copy route.
  const copyOf = (link: JobSeekerLink) =>
    link === 'balance'
      ? { path: '/two-part-fee/balance-link/copy', body: { jobSeekerId } }
      : { path: '/consent/links/copy', body: { jobSeekerId, kind: link === 'full' ? 'payment' : KIND[link] } };
  return (
    <div className="reg-links" data-testid="pay-links">
      {finished}
      {rows.map((link) => {
        const button = data[link];
        const words = label(`pl.${link}`, button.amountPaise);
        if (chat) return <ChatLinkRow key={link} testId={`pay-link-${link}`} label={words} data={button} busy={chat.busy} onSend={() => chat.send(KIND[link])} copy={copyOf(link)} />;
        const options = button.toNumbers.map((n) => ({ key: n.key, label: t('pl.number', { label: n.label, last4: n.last4 }) }));
        // The WhatsApp number first when one is saved apart from the main number.
        const to = picked[link] ?? (options.find((o) => o.key === 'whatsapp') ?? options[0])?.key;
        return (
          <PayLinkRow
            key={link}
            testId={`pay-link-${link}`}
            progress={data.progress?.[link]}
            lastStep={lastStepOf(link)}
            label={words}
            data={button}
            memoryKey={`pay-link:${link}:${jobSeekerId}:${to ?? ''}`}
            run={(channel) => send(link, channel, to)}
            copy={copyOf(link)}
            onSent={(res) => {
              refresh();
              onSent?.(res, link);
            }}
            to={
              <ToNumberPicker
                options={options}
                value={to ?? ''}
                onChange={(key) => setPicked((p) => ({ ...p, [link]: key }))}
                subjectType="job_seeker"
                subjectId={jobSeekerId}
                onSaved={refresh}
              />
            }
          />
        );
      })}
    </div>
  );
}
