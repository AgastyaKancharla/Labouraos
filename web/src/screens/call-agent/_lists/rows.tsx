import { lastContactLines } from '../../../lib/lastContact';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { api } from '../../../lib/api/client';
import { formatDayMonthIST, formatTimeIST } from '../../../lib/format/date';
import { useScreenPath } from '../../../portals/PortalContext';
import { businessTypeLabel } from '../_registration/businessTypes';
import type { BusinessRowState, MyBusiness, MyPartner, MySeeker, PartnerRowState, SeekerRowState } from './api';
import { CopyLinkButton } from '../_lib/CopyLinkButton';
import { JobSeekerPayLinks } from '../../shared/PayLinks/JobSeekerPayLinks';
import { BusinessPayLinks } from '../../shared/PayLinks/BusinessPayLinks';
import { PayLinksToggle } from '../../shared/PayLinks/PayLinkRow';
import { Avatar, ListRow, maskedLast4, RowAction, RowEnd, toneOf } from './parts';

type T = ReturnType<typeof useT>;
const enc = encodeURIComponent;

// ------------------------------------------------------------------ job seekers

export function seekerStatusText(row: SeekerRowState, t: T): string {
  return t(`cl.js.status.${row.status}` as MessageKey);
}

/** "Cook · Bommanahalli · 1 yr". */
export function seekerTradeLine(s: Pick<MySeeker, 'trade' | 'locality' | 'yearsExperience'>, t: T): string {
  const years = s.yearsExperience ? t(s.yearsExperience === 1 ? 'cl.js.year' : 'cl.js.years', { count: s.yearsExperience }) : null;
  return [s.trade, s.locality, years].filter(Boolean).join(' · ');
}

/** Once paid: "Day 5 of 30 · 2 hits", and the next interview when there is one. */
export function seekerGuaranteeLine(s: Pick<MySeeker, 'guarantee' | 'hits' | 'nextInterviewAt'>, t: T): string {
  const parts: string[] = [];
  if (s.guarantee) {
    parts.push(t('cl.js.dayOf', { day: s.guarantee.day, days: s.guarantee.days }));
    parts.push(t(s.hits === 1 ? 'cl.js.hit' : 'cl.js.hits', { count: s.hits ?? 0 }));
  }
  if (s.nextInterviewAt) parts.push(t('cl.js.nextInterview', { when: `${formatDayMonthIST(s.nextInterviewAt)} ${formatTimeIST(s.nextInterviewAt)}` }));
  return parts.join(' · ');
}

export function SeekerRow({ js }: { js: MySeeker }) {
  const t = useT();
  const to = useScreenPath();
  return (
    <ListRow
      to={to('PP-Person', { id: js.code })}
      leading={<Avatar name={js.name} photoUrl={js.photoUrl} />}
      name={js.name}
      status={seekerStatusText(js.row, t)}
      tone={toneOf(js.row, ['stuck_payment', 'id_stopped', 'closed'])}
      lines={[seekerTradeLine(js, t), seekerGuaranteeLine(js, t), ...lastContactLines(js.lastContact)]}
      small={[js.code, js.phone ?? maskedLast4(js.phoneLast4)].filter(Boolean).join(' · ')}
      trailing={<RowEnd row={js.row} button={<SeekerButton js={js} />} />}
      testId={`seeker-row-${js.code}`}
    />
  );
}

/** Send / Resend link, Send payment link (in place) or Book interview (opens CA06). */
export function SeekerButton({ js }: { js: MySeeker }) {
  const t = useT();
  const to = useScreenPath();
  const row = js.row;
  switch (row.action) {
    case 'registration_link':
    case 'scan_aadhaar': {
      const label = row.status === 'link_not_sent' ? t('cl.js.action.sendLink') : t('cl.js.action.registration_link');
      return (
        <PayLinksToggle label={label} testId={`links-${js.code}`}>
          <JobSeekerPayLinks jobSeekerId={js.id} only={['consent']} fallback={<RowAction name={js.name} label={label} send={(channel) => api.post('/consent/links', { jobSeekerId: js.id, channel, kind: 'registration' })} copy={<CopyLinkButton quiet copyPath="/consent/links/copy" copyBody={{ jobSeekerId: js.id, kind: 'registration' }} testId={`copy-registration-${js.code}`} />} />} />
        </PayLinksToggle>
      );
    }
    case 'terms_link':
      // 2 Dec 2026: his link opens on "We've updated our terms"; bookings wait until he accepts.
      return <RowAction name={js.name} label={t('cl.js.action.terms_link')} send={(channel) => api.post('/consent/links', { jobSeekerId: js.id, channel })} copy={<CopyLinkButton quiet copyPath="/consent/links/copy" copyBody={{ jobSeekerId: js.id, kind: 'registration' }} testId={`copy-terms-${js.code}`} />} />;
    case 'payment_link':
      return (
        <PayLinksToggle label={t('pl.open.payment')} testId={`links-${js.code}`}>
          <JobSeekerPayLinks jobSeekerId={js.id} only={['first', 'full', 'balance']} />
        </PayLinksToggle>
      );
    case 'book_interview':
      return row.vacancyId ? (
        <RowAction name={js.name} label={t('cl.js.action.book_interview')} to={`${to('CA06-BookInterview')}?person=${enc(js.code)}&vacancy=${enc(row.vacancyId)}`} />
      ) : null;
    default:
      return null;
  }
}

// ------------------------------------------------------------------ businesses

export function businessStatusText(row: BusinessRowState, t: T): string {
  // One link for the whole onboarding: the line says where the owner is ("Owner is on: Pay ₹499").
  if (row.status === 'owner_journey' && row.journeyLabel) return row.journeyLabel;
  return t(`cl.biz.status.${row.status}` as MessageKey);
}

/** "Sweet shop · Bellandur". */
export function businessTypeLine(b: Pick<MyBusiness, 'businessType' | 'businessTypeOther' | 'locality'>): string {
  return [businessTypeLabel(b.businessType, b.businessTypeOther), b.locality].filter(Boolean).join(' · ');
}

/** "3 vacancies (1 waiting for owner) · 2 candidates shown · 0 interviews today" (18 Dec 2026: waiting ones counted and said). */
export function businessNumbersLine(b: MyBusiness, t: T): string {
  const waiting = [
    b.vacancies?.waitingForOwner ? t('cl.biz.waitingOwner', { count: b.vacancies.waitingForOwner }) : null,
    b.vacancies?.waitingForCheck ? t('cl.biz.waitingCheck', { count: b.vacancies.waitingForCheck }) : null,
  ].filter(Boolean).join(', ');
  const values = { vacancies: b.openVacancies, shown: b.candidatesShown, interviews: b.interviewsToday };
  return waiting ? t('cl.biz.numbersWaiting', { ...values, waiting }) : t('cl.biz.numbers', values);
}

export function BusinessRow({ b }: { b: MyBusiness }) {
  const t = useT();
  const to = useScreenPath();
  return (
    <ListRow
      to={to('PP-Business', { id: b.code })}
      name={b.name}
      status={businessStatusText(b.row, t)}
      tone={toneOf(b.row, ['suspended', 'agreement_expired'])}
      lines={[
        businessTypeLine(b),
        businessNumbersLine(b, t),
        ...lastContactLines(b.lastContact),
      ]}
      small={b.code}
      trailing={<RowEnd row={b.row} button={<BusinessButton b={b} />} />}
      testId={`business-row-${b.code}`}
    />
  );
}

/**
 * Send agreement link and Resend vacancy link work in place; Finish vacancy (a draft) and Add
 * vacancy open CA09 (which adds a shift when the business has none).
 */
export function BusinessButton({ b }: { b: MyBusiness }) {
  const t = useT();
  const to = useScreenPath();
  const row = b.row;
  switch (row.action) {
    case 'agreement_link': {
      // One link for the whole onboarding: it works for any step the owner is on.
      const label = row.status === 'owner_journey' ? t('cl.biz.action.resend_link') : t('cl.biz.action.agreement_link');
      return (
        <PayLinksToggle label={label} testId={`links-${b.code}`}>
          <BusinessPayLinks businessId={b.id} only={['agreement']} />
        </PayLinksToggle>
      );
    }
    case 'first_hire_link':
      return (
        <PayLinksToggle label={t('cl.biz.action.first_hire_link')} testId={`links-${b.code}`}>
          <BusinessPayLinks businessId={b.id} only={['firstHire']} />
        </PayLinksToggle>
      );
    case 'confirm_vacancy':
      if (!row.vacancyId) return null;
      return row.status === 'vacancy_to_send' ? (
        <RowAction name={b.name} label={t('cl.biz.action.finishVacancy')} to={`${to('CA09-AddVacancy')}?draft=${enc(row.vacancyId)}`} />
      ) : (
        <RowAction name={b.name} label={t('cl.biz.action.resendVacancy')} send={(channel) => api.post(`/vacancies/${enc(row.vacancyId!)}/confirmation-link`, { channel })} copy={<CopyLinkButton quiet copyPath={`/vacancies/${enc(row.vacancyId!)}/confirmation-link/copy`} testId={`copy-vacancy-${b.code}`} />} />
      );
    case 'add_vacancy':
    case 'add_shifts':
      return <RowAction name={b.name} label={t('cl.biz.action.add_vacancy')} to={`${to('CA09-AddVacancy')}?business=${enc(b.code)}`} />;
    default:
      return null;
  }
}

// ------------------------------------------------------------ referral partners

export function partnerStatusText(row: PartnerRowState, t: T): string {
  return t(`cl.ref.status.${row.status}` as MessageKey);
}

export function PartnerRow({ p }: { p: MyPartner }) {
  const t = useT();
  const to = useScreenPath();
  return (
    <ListRow
      to={to('CA04-Profile', { id: p.code })}
      name={p.name}
      status={partnerStatusText(p.row, t)}
      tone={toneOf(p.row, ['id_stopped', 'upi_mismatch'])}
      lines={[[t(p.partnerType === 'business' ? 'cl.ref.business' : 'cl.ref.individual'), p.locality].filter(Boolean).join(' · '), t('cl.ref.referred', { count: p.referred })]}
      small={[p.code, p.phone ?? maskedLast4(p.phoneLast4)].filter(Boolean).join(' · ')}
      trailing={<RowEnd row={p.row} button={<PartnerButton p={p} />} />}
      testId={`partner-row-${p.code}`}
    />
  );
}

/** Send partner link (in place), while the partner's terms, selfie, ID or UPI are not done. */
export function PartnerButton({ p }: { p: MyPartner }) {
  const t = useT();
  return p.row.action === 'partner_terms_link' ? (
    <RowAction name={p.name} label={t('cl.ref.action.partner_terms_link')} send={(channel) => api.post(`/referrals/${enc(p.id)}/terms-links`, { channel })} copy={<CopyLinkButton quiet copyPath={`/referrals/${enc(p.id)}/terms-links/copy`} testId={`copy-partner-${p.code}`} />} />
  ) : null;
}
