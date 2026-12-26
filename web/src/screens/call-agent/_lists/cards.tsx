import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { hiringText, StatusLine } from '../../../components/RecordCards';
import type { StatusTone as CardTone } from '../../../components/Badge';
import { lastContactLines } from '../../../lib/lastContact';
import { useT } from '../../../i18n/I18nProvider';
import { DeleteProfileMenu } from '../../../components/DeleteProfile/DeleteProfile';
import { useScreenPath } from '../../../portals/PortalContext';
import type { MyBusiness, MyPartner, MySeeker } from './api';
import { Avatar, maskedLast4, RowEnd, toneOf, type StatusTone } from './parts';
import { BusinessButton, businessNumbersLine, businessStatusText, businessTypeLine, partnerStatusText, PartnerButton, SeekerButton, seekerGuaranteeLine, seekerStatusText, seekerTradeLine } from './rows';
import '../../../components/record-cards.css';

/**
 * The call agent's lists as cards (owner, 21 Dec 2026), like the CEO's record cards: a responsive grid, one card per
 * person. The card (name, status, lines) is one link to the profile (CA04); the one next-step button / Done / Waiting
 * sits OUTSIDE that link, so pressing it never navigates. Home's short lists keep using `ListRow`.
 */
const CARD_TONE: Record<StatusTone, CardTone> = { ink: 'blue', red: 'danger', green: 'good', amber: 'warn' };

export function RecordListCard({
  to,
  leading,
  name,
  status,
  tone,
  lines,
  foot,
  trailing,
  testId,
}: {
  to: string;
  leading?: ReactNode;
  name: string;
  status: string;
  tone: StatusTone;
  lines?: Array<string | null | undefined | false>;
  foot?: string | null;
  trailing?: ReactNode;
  testId: string;
}) {
  return (
    <li className="rc-card lb-cl-card" data-testid={testId}>
      <Link className="rc-card__main lb-cl-card__main" to={to}>
        <span className="lb-cl-card__head">
          {leading}
          <span className="rc-card__title">
            <b>{name}</b>
          </span>
        </span>
        <span data-testid="row-status">
          <StatusLine tone={CARD_TONE[tone]}>{status}</StatusLine>
        </span>
        {lines?.filter(Boolean).map((line, i) => (
          <span key={i} className="rc-card__line">
            {line}
          </span>
        ))}
        {foot ? <span className="rc-card__foot">{foot}</span> : null}
      </Link>
      {trailing ? <div className="rc-card__action lb-cl-card__action">{trailing}</div> : null}
    </li>
  );
}

export function SeekerCard({ js }: { js: MySeeker }) {
  const t = useT();
  const to = useScreenPath();
  return (
    <RecordListCard
      to={to('PP-Person', { id: js.code })}
      leading={<Avatar name={js.name} photoUrl={js.photoUrl} />}
      name={js.name}
      status={seekerStatusText(js.row, t)}
      tone={toneOf(js.row, ['stuck_payment', 'id_stopped', 'closed'])}
      lines={[seekerTradeLine(js, t), seekerGuaranteeLine(js, t), ...lastContactLines(js.lastContact)]}
      foot={[js.code, js.phone ?? maskedLast4(js.phoneLast4)].filter(Boolean).join(' · ')}
      trailing={
        <>
          <RowEnd row={js.row} button={<SeekerButton js={js} />} />
          <DeleteProfileMenu kind="job_seeker" id={js.id} code={js.code} name={js.name} />
        </>
      }
      testId={`seeker-row-${js.code}`}
    />
  );
}

export function BusinessCard({ b }: { b: MyBusiness }) {
  const t = useT();
  const to = useScreenPath();
  // An older answer without the trades shows no Hiring line; an empty one says nothing is open.
  const hiring = b.vacancyTrades ? hiringText(b.vacancyTrades) : undefined;
  return (
    <RecordListCard
      to={to('PP-Business', { id: b.code })}
      name={b.name}
      status={businessStatusText(b.row, t)}
      tone={toneOf(b.row, ['suspended', 'agreement_expired'])}
      lines={[
        businessTypeLine(b),
        b.vacancyTrades ? t('cl.biz.hiring', { what: hiring ?? t('cl.biz.hiringNone') }) : null,
        businessNumbersLine(b, t),
        ...lastContactLines(b.lastContact),
      ]}
      foot={b.code}
      trailing={
        <>
          <RowEnd row={b.row} button={<BusinessButton b={b} />} />
          <DeleteProfileMenu kind="business" id={b.id} code={b.code} name={b.name} />
        </>
      }
      testId={`business-row-${b.code}`}
    />
  );
}

export function PartnerCard({ p }: { p: MyPartner }) {
  const t = useT();
  const to = useScreenPath();
  return (
    <RecordListCard
      to={to('CA04-Profile', { id: p.code })}
      name={p.name}
      status={partnerStatusText(p.row, t)}
      tone={toneOf(p.row, ['id_stopped', 'upi_mismatch'])}
      lines={[[t(p.partnerType === 'business' ? 'cl.ref.business' : 'cl.ref.individual'), p.locality].filter(Boolean).join(' · '), t('cl.ref.referred', { count: p.referred })]}
      foot={[p.code, p.phone ?? maskedLast4(p.phoneLast4)].filter(Boolean).join(' · ')}
      trailing={<RowEnd row={p.row} button={<PartnerButton p={p} />} />}
      testId={`partner-row-${p.code}`}
    />
  );
}
