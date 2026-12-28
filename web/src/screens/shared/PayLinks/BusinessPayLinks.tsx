import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SendChannel } from '../../../components/SendLinkButtons';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { ChatLinkRow, PayLinkRow, useLinkDots, usePayLinkLabel, type PayLinkButtonData } from './PayLinkRow';
import { LinkDots, type LinkProgress } from './LinkDots';
import { ToNumberPicker } from './ToNumberPicker';

export type BusinessLink = 'agreement' | 'firstHire' | 'atSelection' | 'guaranteeUpgrade';

export interface BusinessPayLinksData {
  agreement: PayLinkButtonData;
  firstHire: PayLinkButtonData;
  atSelection: { placementId: string; code: string; kind: 'balance' | 'full' | 'upgrade_diff'; amountPaise?: number }[];
  guaranteeUpgrade: (PayLinkButtonData & { placementId: string; code: string }) | null;
  progress?: {
    agreement: LinkProgress;
    firstHire: LinkProgress;
    atSelection: (LinkProgress & { placementId: string; code: string })[];
    guaranteeUpgrade: LinkProgress;
  };
}

const AT_SELECTION_KEY = { balance: 'pl.atBalance', full: 'pl.atFull', upgrade_diff: 'pl.atUpgrade' } as const;

export const businessPayLinksKey = (id: string) => ['pay-links', 'business', id] as const;

/** Owner, 28 Dec 2026: a business's links, one button each, sent only to its own saved numbers, with a Copy beside it. */
export function BusinessPayLinks({ businessId, only, placementId, fallback, chat, onSent }: {
  businessId: string;
  only?: BusinessLink[];
  /** Only this placement's fee (a list row about one selection). */
  placementId?: string;
  fallback?: ReactNode;
  /** In a WhatsApp chat: the agreement and first-hire links go through the chat. */
  chat?: { send: (kind: 'agreement' | 'first_hire') => void; busy?: boolean };
  onSent?: (res: unknown, link: BusinessLink) => void;
}) {
  const t = useT();
  const label = usePayLinkLabel();
  const queryClient = useQueryClient();
  const dots = useLinkDots();
  const [picked, setPicked] = useState<Partial<Record<BusinessLink, string>>>({});
  const links = useQuery({
    queryKey: businessPayLinksKey(businessId),
    queryFn: () => api.get<BusinessPayLinksData>(`/businesses/${encodeURIComponent(businessId)}/pay-links`),
    enabled: Boolean(businessId),
    retry: false,
    refetchInterval: dots ? 5000 : false,
  });
  if (links.isLoading) return null;
  if (!links.data) return <>{fallback}</>;
  const data = links.data;
  const wanted = (link: BusinessLink) => !only || only.includes(link);
  const agreement = wanted('agreement') && data.agreement?.show ? data.agreement : null;
  const firstHire = wanted('firstHire') && data.firstHire?.show ? data.firstHire : null;
  const atSelection = wanted('atSelection') && !chat ? (data.atSelection ?? []).filter((p) => !placementId || p.placementId === placementId) : [];
  const upgrade = wanted('guaranteeUpgrade') && !chat && data.guaranteeUpgrade?.show ? data.guaranteeUpgrade : null;
  // A finished step's button goes; its dots (the green ticks) stay.
  const progress = dots && !chat ? data.progress : undefined;
  const started = (p: LinkProgress | undefined): p is LinkProgress => Boolean(p && (p.done || p.sentAt || p.openedAt));
  const finished = [
    ...(wanted('agreement') && !agreement && started(progress?.agreement)
      ? [<LinkDots key="agreement" title="Business agreement" progress={progress!.agreement} last="Signed" testId="dots-pay-link-agreement" />] : []),
    ...(wanted('firstHire') && !firstHire && started(progress?.firstHire)
      ? [<LinkDots key="firstHire" title="First hire payment" progress={progress!.firstHire} last="Paid" testId="dots-pay-link-firstHire" />] : []),
    ...(wanted('atSelection') ? (progress?.atSelection ?? []).filter((p) => (!placementId || p.placementId === placementId) && started(p) && !atSelection.some((a) => a.placementId === p.placementId))
      .map((p) => <LinkDots key={p.placementId} title={`Fee at selection ${p.code}`} progress={p} last="Paid" testId={`dots-pay-link-atSelection-${p.code}`} />) : []),
    ...(wanted('guaranteeUpgrade') && !upgrade && started(progress?.guaranteeUpgrade)
      ? [<LinkDots key="upgrade" title="Guarantee upgrade" progress={progress!.guaranteeUpgrade} last="Paid" testId="dots-pay-link-guaranteeUpgrade" />] : []),
  ];
  if (!agreement && !firstHire && atSelection.length === 0 && !upgrade) return <>{finished}{fallback}</>;

  const base = `/businesses/${encodeURIComponent(businessId)}`;
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: businessPayLinksKey(businessId) });
    void queryClient.invalidateQueries({ queryKey: ['profile-stuck', 'business', businessId] });
  };
  const done = (link: BusinessLink) => (res: unknown) => {
    refresh();
    onSent?.(res, link);
  };
  /** The usual number (the server picks it) or one of the saved extra numbers. */
  const numbers = (link: 'agreement' | 'firstHire', button: PayLinkButtonData) => {
    const extras = button.toNumbers.filter((n) => n.key !== 'main' && n.key !== 'whatsapp');
    const main = button.toNumbers.find((n) => n.key === 'main');
    const usual = main && button.toNumbers.length === 1 ? t('pl.number', { label: main.label, last4: main.last4 }) : t('pl.usualNumber');
    const options = [{ key: '', label: usual }, ...extras.map((n) => ({ key: n.key, label: t('pl.number', { label: n.label, last4: n.last4 }) }))];
    const value = picked[link] ?? '';
    return {
      value,
      picker: <ToNumberPicker options={options} value={value} onChange={(key) => setPicked((p) => ({ ...p, [link]: key }))} subjectType="business" subjectId={businessId} onSaved={refresh} />,
    };
  };
  const sendTo = (purpose: 'agreement' | 'payment', route: string, to: string) => (channel: SendChannel) =>
    to ? api.post(`${base}/send-to-other-number`, { purpose, extraNumberId: to, channel }) : api.post(`${base}${route}`, { channel });
  const agreementCopy = { path: `${base}/journey/copy` };
  const firstHireCopy = { path: `${base}/first-hire/payment-request/copy` };
  const usualOnly = <p className="sub">{`${t('pl.goesTo')} ${t('pl.usualNumber')}`}</p>;

  const agreementTo = agreement ? numbers('agreement', agreement) : null;
  const firstHireTo = firstHire ? numbers('firstHire', firstHire) : null;
  return (
    <div className="reg-links" data-testid="pay-links">
      {finished}
      {agreement && (chat ? (
        <ChatLinkRow testId="pay-link-agreement" label={label('pl.agreement')} data={agreement} busy={chat.busy} onSend={() => chat.send('agreement')} copy={agreementCopy} />
      ) : (
        <PayLinkRow testId="pay-link-agreement" progress={data.progress?.agreement} lastStep="Signed" label={label('pl.agreement')} data={agreement} to={agreementTo!.picker} copy={agreementCopy}
          memoryKey={`pay-link:agreement:${businessId}:${agreementTo!.value}`} run={sendTo('agreement', '/journey/resend', agreementTo!.value)} onSent={done('agreement')} />
      ))}
      {firstHire && (chat ? (
        <ChatLinkRow testId="pay-link-firstHire" label={label('pl.firstHire', firstHire.amountPaise)} data={firstHire} busy={chat.busy} onSend={() => chat.send('first_hire')} copy={firstHireCopy} />
      ) : (
        <PayLinkRow testId="pay-link-firstHire" progress={data.progress?.firstHire} label={label('pl.firstHire', firstHire.amountPaise)} data={firstHire} to={firstHireTo!.picker} copy={firstHireCopy}
          memoryKey={`pay-link:firstHire:${businessId}:${firstHireTo!.value}`} run={sendTo('payment', '/first-hire/payment-request', firstHireTo!.value)} onSent={done('firstHire')} />
      ))}
      {atSelection.map((p) => (
        <PayLinkRow key={p.placementId} testId={`pay-link-atSelection-${p.code}`} progress={data.progress?.atSelection.find((x) => x.placementId === p.placementId)} label={label(AT_SELECTION_KEY[p.kind], p.amountPaise, { code: p.code })}
          data={{ canSend: true, reason: null }} to={usualOnly} copy={{ path: `/placements/${encodeURIComponent(p.placementId)}/resend-payment/copy` }} memoryKey={`pay-link:atSelection:${p.placementId}`}
          run={(channel) => api.post(`/placements/${encodeURIComponent(p.placementId)}/resend-payment`, { channel })} onSent={done('atSelection')} />
      ))}
      {upgrade && (
        <PayLinkRow testId="pay-link-guaranteeUpgrade" progress={data.progress?.guaranteeUpgrade} label={label('pl.guarantee', upgrade.amountPaise)} data={upgrade} to={usualOnly} copy={{ path: `/placements/${encodeURIComponent(upgrade.placementId)}/guarantee-upgrade/copy` }}
          memoryKey={`pay-link:guarantee:${upgrade.placementId}`}
          run={(channel) => api.post(`/placements/${encodeURIComponent(upgrade.placementId)}/guarantee-upgrade`, { channel })} onSent={done('guaranteeUpgrade')} />
      )}
    </div>
  );
}
