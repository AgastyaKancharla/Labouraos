import './person-page.css';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { ErrorState } from '../../../components/ErrorState';
import { SendLinkButtons } from '../../../components/SendLinkButtons';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { ProfileTop, type ProfileFact } from '../../../components/profile';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { formatDateTimeIST } from '../../../lib/format/date';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { useAskCallTeam } from '../../call-agent/CA-CallRequests/api';
import { CopyLinkButton } from '../../call-agent/_lib/CopyLinkButton';
import { ProfileLinkButtons } from '../../call-agent/_lib/ProfileLinkButtons';
import { StartWhatsAppButton } from '../../call-agent/_lib/StartWhatsApp';
import { useCallActions } from '../../call-agent/_lib/useCallActions';
import { signInHelpState } from '../App-SignInHelp/help';
import { useBusinessJourney, businessJourneyKey } from '../BusinessJourneyCard';
import { StuckBox } from '../StuckBox';
import { DeleteProfileButton } from '../../../components/DeleteProfile/DeleteProfile';
import { useTimeline, type PersonTarget, type TimelineFilter, type TimelineHeader } from './api';
import { Timeline } from './Timeline';
import { ManualHitButton } from '../../../hits/ManualHitButton';
import { PaymentProofBox } from '../PaymentProofBox';

const VIA: Record<string, string> = { call: 'call', chat: 'WhatsApp chat', missed: 'missed call' };

/** The stage in words: Lead / Consented, ₹99 paid or not, ₹499 paid or not (a business: agreement, ₹499). */
export function StageChips({ header }: { header: TimelineHeader }) {
  const s = header.stage;
  if (!s) return null;
  const chips: Array<{ text: string; on: boolean }> =
    header.kind === 'job_seeker'
      ? [
          { text: s.consented ? 'Consented' : 'Lead', on: Boolean(s.consented) },
          { text: s.paid99 ? '₹99 paid' : '₹99 not paid', on: Boolean(s.paid99) },
          { text: s.paid499 ? '₹499 paid' : '₹499 not paid', on: Boolean(s.paid499) },
        ]
      : [
          { text: s.agreementSigned ? 'Agreement signed' : 'Agreement not signed', on: Boolean(s.agreementSigned) },
          { text: s.paid499 ? '₹499 paid' : '₹499 not paid', on: Boolean(s.paid499) },
        ];
  return (
    <span className="pp-chips" data-testid="stage-chips">
      {chips.map((c) => (
        <span key={c.text} className={`tag ${c.on ? 'tg' : 'tn'}`}>{c.text}</span>
      ))}
    </span>
  );
}

/** A business's one link: send it or copy it, the same buttons as its journey card. */
function BusinessLinkButtons({ businessId }: { businessId: string }) {
  const queryClient = useQueryClient();
  const journey = useBusinessJourney(businessId);
  const v = journey.data;
  if (!v || !v.canResend) return null;
  return (
    <div className="reg-links" data-testid="business-links">
      <SendLinkButtons
        label={v.linkState === 'not_sent' ? 'Send link' : 'Resend link'}
        testId="person-send-business-link"
        memoryKey={`business-journey:${businessId}`}
        run={(channel) => api.post(`/businesses/${encodeURIComponent(businessId)}/journey/resend`, { channel })}
        onSent={() => void queryClient.invalidateQueries({ queryKey: businessJourneyKey(businessId) })}
      />
      <CopyLinkButton businessId={businessId} testId="person-copy-business-link" />
    </div>
  );
}

/** ONE row of buttons: Call, WhatsApp, Send link, Ask call team to ring. A button that does not fit this person or this login is left out, with the reason when it helps. */
function ButtonRow({ header }: { header: TimelineHeader }) {
  const portal = usePortal();
  const to = useScreenPath();
  const toast = useToast();
  const { call, placing } = useCallActions();
  const ask = useAskCallTeam();
  const canCall = portal.screens.some((s) => s.id === 'CA05-OnCall');
  const canChat = portal.screens.some((s) => s.id === 'CA18-WhatsApp');
  const canSend = portal.key === 'call-agent' || portal.key === 'ceo';
  const record = header.kind === 'phone' || !header.id ? null : { kind: header.kind, id: header.id };
  const chat = header.chat;
  // App sign-in help (25 Dec 2026): only the Team Lead, Manager and CEO portals have the screen; the server checks the role.
  const signInHelp = record && portal.screens.some((s) => s.id === 'App-SignInHelp') ? signInHelpState(header.phone) : null;
  return (
    <div className="pp-buttons" data-testid="person-buttons">
      {record && canCall && (
        <Button variant="primary" loading={placing} onClick={() => call({ subjectType: record.kind, subjectId: record.id, purpose: 'general' })} data-testid="person-call">
          ☎ Call
        </Button>
      )}
      {chat?.id && canChat && (
        <Link className="btn bs lb-btn" to={`${to('CA18-WhatsApp')}?c=${encodeURIComponent(chat.id)}`} data-testid="person-whatsapp">
          💬 WhatsApp
        </Link>
      )}
      {chat && !chat.id && <span className="pp-note" data-testid="chat-with">Chat is with {chat.with ?? 'another agent'}</span>}
      {!chat && record && canCall && <StartWhatsAppButton kind={record.kind} id={record.id} />}
      {record && canSend && (record.kind === 'job_seeker' ? <ProfileLinkButtons jobSeekerId={record.id} /> : <BusinessLinkButtons businessId={record.id} />)}
      {chat?.id && (
        <Button
          loading={ask.isPending}
          data-testid="person-ask-call-team"
          onClick={() => ask.mutate(chat.id!, { onSuccess: (r) => toast.success(r.alreadyAsked ? 'The call team was already asked to ring this person.' : 'Call team asked to ring. Nothing was sent to the person.'), onError: (e) => toast.error(isApiError(e) ? e.message : 'Could not ask the call team. Try again.') })}
        >
          Ask call team to ring
        </Button>
      )}
      {signInHelp && (
        <Link className="btn bs lb-btn" to={to('App-SignInHelp')} state={signInHelp} data-testid="person-app-sign-in">
          App sign-in help
        </Link>
      )}
      {record && <DeleteProfileButton kind={record.kind} id={record.id} code={header.code ?? ''} />}
    </div>
  );
}

function Details({ header, editTo }: { header: TimelineHeader; editTo: string | null }) {
  if (header.details.length === 0 && !editTo) return null;
  return (
    <section className="card pp-details" aria-label="Details" data-testid="person-details">
      <div className="pp-timeline__head">
        <h2 className="pp-h2">Details</h2>
        {editTo && <Link className="pp-edit" to={editTo} data-testid="open-full-profile">Open full profile</Link>}
      </div>
      <dl className="pp-dl">
        {header.details.map((d) => (
          <div key={d.label} className="pp-dl__row">
            <dt>{d.label}</dt>
            <dd>{d.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** One page for a job seeker, a business or a number: the top block, one row of buttons, the timeline and the details. */
export function PersonPageView({ target }: { target: PersonTarget }) {
  const portal = usePortal();
  const to = useScreenPath();
  const [filter, setFilter] = useState<TimelineFilter>('all');
  const q = useTimeline(target, filter);
  const header = q.data?.pages[0]?.header ?? null;
  const events = q.data?.pages.flatMap((p) => p.events) ?? [];
  const isSeeker = header?.kind === 'job_seeker';
  const editTo = !header?.id
    ? null
    : portal.key === 'call-agent'
      ? to('CA04-Profile', { id: header.id })
      : to(isSeeker ? 'C-JobSeeker' : 'C-Business', { id: header.id });
  const title = header?.name ?? (target.kind === 'phone' ? 'Caller' : 'Person');

  const facts: ProfileFact[] = header
    ? [
        { label: 'Phone', value: header.phone, testId: 'fact-phone' },
        { label: header.kind === 'business' ? 'Needs' : 'Trade', value: header.trade },
        { label: 'Area', value: header.area },
        { label: 'Owner', value: header.owner?.name ?? (header.id ? 'Nobody yet' : null) },
        { label: 'Last contact', value: header.lastContactAt ? `${formatDateTimeIST(header.lastContactAt)} (${VIA[header.lastContactVia ?? 'call']})` : header.id ? 'No contact yet' : null },
      ]
    : [];

  return (
    <div className="lb-page lb-ca pp-page" data-testid="person-page">
      <TopBar title={title} titleHidden />
      {q.error && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {!header && !q.error && <SkeletonCard height={260} />}
      {header && (
        <>
          {header.registeredAs && (
            <div className="warn" role="status" data-testid="registered-as">
              This number is saved as {header.registeredAs.name} ({header.registeredAs.code}).{' '}
              <Link to={to(header.registeredAs.kind === 'job_seeker' ? 'PP-Person' : 'PP-Business', { id: header.registeredAs.id })}>Open their page</Link>
            </div>
          )}
          <ProfileTop
            name={title}
            code={header.code ?? undefined}
            status={<StageChips header={header} />}
            facts={facts}
            next={header.id && header.kind !== 'phone' ? <StuckBox kind={header.kind} id={header.id} linksBelow={header.kind === 'job_seeker'} /> : <p className="pp-muted">Not registered. {header.registeredAs ? '' : 'Call or chat, then register them from the console.'}</p>}
            actions={<ButtonRow header={header} />}
            testId="person-top"
          />
          {isSeeker && header.id && <ManualHitButton jobSeekerId={header.id} code={header.code} />}
          {header.id && (header.kind === 'job_seeker' || header.kind === 'business') && <PaymentProofBox subjectType={header.kind} subjectId={header.id} />}
          <Timeline
            events={events}
            filter={filter}
            onFilter={setFilter}
            hasMore={Boolean(q.hasNextPage)}
            loadingMore={q.isFetchingNextPage}
            onMore={() => void q.fetchNextPage()}
            loading={q.isFetching && events.length === 0}
          />
          <Details header={header} editTo={editTo} />
        </>
      )}
    </div>
  );
}
