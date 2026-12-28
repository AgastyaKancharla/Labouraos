import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Modal } from '../../../../components/Modal';
import { api } from '../../../../lib/api/client';
import { formatMobile } from '../../../../lib/format/phone';
import { useScreenPath, usePortal } from '../../../../portals/PortalContext';
import { ExtraNumbersSection } from '../../ExtraNumbers';
import type { JobSeekerProfile, ProfileStageDot } from './api';
import { dayMonth, fullDate, humanize, pay, when } from './words';
import { EditColumns } from './EditColumns';

/** The seven dots' words. Money words lose the price for a Manager. */
function dotLabel(key: ProfileStageDot['key'], p: JobSeekerProfile): string {
  const price = (kind: 'first' | 'balance', words: string, plain: string) => {
    const amount = p.links.find((l) => l.kind === kind)?.amountPaise;
    return p.viewer.role !== 'manager' && typeof amount === 'number' ? `₹${amount / 100}${words}` : plain;
  };
  switch (key) {
    case 'consent':
      return 'Consent';
    case 'first_payment':
      return price('first', ' paid', 'First payment');
    case 'match':
      return p.header.stage.find((s) => s.key === 'match')?.state === 'blocked' ? 'No match yet' : 'Match';
    case 'interview':
      return 'Interview';
    case 'selected':
      return 'Selected';
    case 'balance':
      return price('balance', '', 'Balance');
    case 'joined':
      return 'Joined';
  }
}

/** The person's selfie where this login may see it (CEO, Manager, Team Lead); otherwise the first letter. */
function Avatar({ profile }: { profile: JobSeekerProfile }) {
  const portal = usePortal();
  const base = portal.key === 'manager' ? '/manager' : portal.key === 'team-lead' ? '/team-lead' : portal.key === 'ceo' ? '/ceo' : null;
  const [open, setOpen] = useState(false);
  const photo = useQuery({
    queryKey: [base, 'job-seeker-selfie', profile.id],
    queryFn: () => api.get<{ kept: boolean; url: string | null }>(`${base}/job-seekers/${profile.id}/selfie`),
    enabled: Boolean(base) && profile.header.hasPhoto,
    staleTime: 4 * 60 * 1000,
    retry: false,
  });
  const url = photo.data?.kept ? photo.data.url : null;
  const initial = <div className="avatar" aria-hidden="true">{profile.header.name.trim().charAt(0).toUpperCase()}</div>;
  if (photo.data && !photo.data.kept) return <div>{initial}<span className="s">Photo no longer kept</span></div>;
  if (!url) return initial;
  return (
    <>
      <button type="button" className="avatar" aria-label={`Enlarge: ${profile.header.name}'s photo`} onClick={() => setOpen(true)}>
        <img src={url} alt="" />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={profile.header.name} width={640}>
        <img src={url} alt={profile.header.name} style={{ width: '100%', height: 'auto', borderRadius: 8 }} />
      </Modal>
    </>
  );
}

const F = ({ label, children, tone }: { label: string; children: ReactNode; tone?: 'red' | 'green' }) => (
  <div className="f">
    <span>{label}</span>
    <b className={tone}>{children}</b>
  </div>
);

export function statusTone(status: string): string {
  if (['active', 'placed'].includes(status)) return 'g';
  if (['deactivated', 'banned', 'closed'].includes(status)) return 'r';
  if (['lead', 'consented'].includes(status)) return 'gy';
  return 'a';
}

export function TopCard({ profile: p, editing, onEdit, actions, onAddHit, footer, callBlocked = null }: { profile: JobSeekerProfile; editing: boolean; onEdit: (on: boolean) => void; actions: ReactNode; onAddHit: () => void; footer?: ReactNode; callBlocked?: string | null }) {
  const to = useScreenPath();
  const portal = usePortal();
  const [numbers, setNumbers] = useState(false);
  const manager = p.viewer.role === 'manager';
  const { header: h, contact: c, wants: w, about: a, matching: m, reach } = p;
  const chatPath = (id: string) => (portal.screens.some((s) => s.id === 'CA18-WhatsApp') ? `${to('CA18-WhatsApp')}?c=${encodeURIComponent(id)}` : null);
  const phone = c.phone.includes('*') ? c.phone : formatMobile(c.phone.replace(/^\+91/, ''));
  const period = w.salaryPeriod === 'daily' ? 'a day' : 'a month';
  const trades = w.trades.map((t) => `${t.trade} · ${t.yearsExperience} yr${t.yearsExperience === 1 ? '' : 's'}`).join(', ');
  const firstPaid = p.payments.find((x) => x.state === 'received' && (x.kind === 'first' || x.kind === 'full'));
  const firstPrice = !manager && firstPaid?.amountPaise !== undefined ? pay(firstPaid.amountPaise, false) : null;
  const firstLink = p.links.find((l) => l.kind === 'first')?.amountPaise;
  const goesBack = !manager && typeof firstLink === 'number' ? pay(firstLink, false) : 'The first payment';
  const lastJob = [a.lastEmployer ?? a.lastRole, a.lastSalaryPaise !== null ? pay(a.lastSalaryPaise, manager) : null].filter(Boolean).join(' · ');
  const fileChat = a.fileInChat ? chatPath(a.fileInChat.chatId) : null;
  const promise = h.promise;
  const hitsText = `${p.hits.count} of ${p.hits.maxHits}`;

  return (
    <section className="c flush" aria-label="Profile" data-testid="profile-top">
      <div className="top">
        <div className="who">
          <Avatar profile={p} />
          <div>
            <div className="row-btns">
              <h2>{h.name}</h2>
              <span className="s" style={{ fontWeight: 700, fontSize: 13 }}>{h.code}</span>
              <span className={`p ${statusTone(h.status)}`} style={{ textTransform: 'uppercase' }}>{h.statusLabel}</span>
              <span className="p gy">{h.hasAppAccount ? 'Has app account' : 'No app account'}</span>
            </div>
            <div className="chips" data-testid="stage-chips">
              {h.stage.map((s) => (
                <span key={s.key} className={`p ${s.state === 'done' ? 'g' : s.state === 'blocked' ? 'r' : 'gy'}`} data-state={s.state}>
                  {s.state === 'done' ? '✓ ' : s.state === 'blocked' ? '✕ ' : ''}
                  {dotLabel(s.key, p)}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="row-btns">{actions}</div>
      </div>

      {editing ? (
        <EditColumns profile={p} onClose={() => onEdit(false)} />
      ) : (
        <div className="grid4" data-testid="profile-columns">
          <div className="col" role="group" aria-label="Contact">
            <h3>Contact</h3>
            <F label="Phone">{phone}{c.sameNumberOnWhatsApp ? ' · same on WhatsApp' : ''}</F>
            {!c.sameNumberOnWhatsApp && c.whatsappPhone && <F label="WhatsApp">{c.whatsappPhone}</F>}
            <F label="Speaks">{c.languages.join(', ') || '—'}</F>
            <F label="Best time to call">{c.bestTime.from} – {c.bestTime.to}</F>
            <F label="Handled by">{c.handledBy ? `${c.handledBy.name} · ${c.handledBy.code}` : 'Nobody yet'}</F>
            <F label="WhatsApp chat with">{c.chat?.with ?? (c.chat ? 'Nobody yet' : 'No chat yet')}</F>
            <F label="Other numbers">
              {c.extraNumbers} of {c.maxExtraNumbers} ·{' '}
              <button type="button" className="lnk" onClick={() => setNumbers(true)}>{c.extraNumbers > 0 ? 'See and add' : '+ Add'}</button>
            </F>
            <F label="Do not call · WhatsApp works">
              <span className={c.doNotCall ? 'red' : undefined}>{c.doNotCall ? 'Yes' : 'No'}</span> · {c.whatsappWorks === null ? 'Not tried' : c.whatsappWorks ? 'Yes' : 'No'}
            </F>
            {c.wrongNumber && <F label="Number" tone="red">Marked as a wrong number</F>}
          </div>
          <div className="col" role="group" aria-label="What they want">
            <h3>What he wants</h3>
            <F label="Work">{trades || '—'}</F>
            <F label="Salary">{`${pay(w.minSalary, manager)} – ${pay(w.maxSalary, manager).replace('₹', '')} ${period}`}</F>
            <F label="Shift · type">{[humanize(w.shiftPreference) || '—', humanize(w.jobType) || '—'].join(' · ')}</F>
            <F label="Home">{[w.locality, w.pincode, w.travelDistanceKm ? `travels ${w.travelDistanceKm} km` : null].filter(Boolean).join(' · ') || '—'}</F>
            <F label="Preferred areas" tone={w.preferredLocalities.length ? undefined : 'red'}>{w.preferredLocalities.join(', ') || 'none saved'}</F>
            <F label="Available from">{dayMonth(w.availableFrom)}</F>
          </div>
          <div className="col" role="group" aria-label="About them">
            <h3>About him</h3>
            <F label="Age · gender">{[a.age, humanize(a.gender), a.dateOfBirth ? `born ${fullDate(a.dateOfBirth)}` : null].filter(Boolean).join(' · ') || '—'}</F>
            <F label="Last job">{lastJob || '—'}</F>
            <F label="Working now">{a.currentlyWorking === null ? '—' : a.currentlyWorking ? 'Yes' : 'No'}</F>
            <F label="Education · skills">{[humanize(a.educationLevel), a.keySkills.join(', ')].filter(Boolean).join(' · ') || '—'}</F>
            <F label="Heard from">{`${humanize(a.heardFrom) || '—'} · registered ${dayMonth(h.registeredAt)}${h.registeredBy ? ` by ${h.registeredBy.name}` : ''}`}</F>
            <F label="Referred by">
              {a.referredBy ? <Link className="lnk" to={to('C-Partner', { id: a.referredBy.id })}>{a.referredBy.name} · {a.referredBy.code}</Link> : '—'}
            </F>
            <F label="CV">
              {a.fileInChat ? <>sent on WhatsApp {dayMonth(a.fileInChat.at)}{fileChat && <> · <Link className="lnk" to={fileChat}>open</Link></>}</> : '—'}
            </F>
          </div>
          <div className="col" role="group" aria-label="Where he is now">
            <h3>Where he is now</h3>
            <F label="Registered">{when(h.registeredAt)}{h.registeredBy ? ` · by ${h.registeredBy.name}` : ''}</F>
            <F label="Active since">{h.activeSince ? `${when(h.activeSince)} · ${firstPrice ? `${firstPrice} paid, ` : ''}${promise?.ofDays ?? 30} days started` : 'Not active yet'}</F>
            <div className="f">
              <span>30-day promise</span>
              <b className={promise ? 'green' : undefined}>{promise ? `Day ${promise.day} of ${promise.ofDays} · ends ${dayMonth(promise.endsAt)}` : 'Not started'}</b>
              {promise && (
                <>
                  <div className="pbar" role="progressbar" aria-label="30-day promise" aria-valuemin={0} aria-valuemax={promise.ofDays} aria-valuenow={promise.day}>
                    <i style={{ width: `${Math.min(100, Math.round((promise.day / promise.ofDays) * 100))}%` }} />
                  </div>
                  <span>{goesBack} goes back if no interview by {dayMonth(promise.endsAt)} · refund still possible: {promise.refundStillPossible ? 'yes' : 'no'}</span>
                </>
              )}
            </div>
            <F label="Matches · interviews">{m.matches ?? 0} · {m.interviews}</F>
            <F label="Hits">
              {hitsText} · <button type="button" className="lnk" onClick={onAddHit}>+ Add hit</button>
            </F>
            <F label="Last we reached him">{reach.lastReached ? `${when(reach.lastReached.at)} · call` : 'Never'}</F>
            <F label="He last wrote" tone={reach.waitingCount ? 'red' : undefined}>
              {reach.lastWroteAt ? `${when(reach.lastWroteAt)}${reach.waitingCount ? ' · no reply yet' : ''}` : '—'}
            </F>
          </div>
        </div>
      )}

      {a.note && (
        <div className="note" data-testid="profile-note">
          <b>Note</b>
          <span style={{ fontSize: 13, flex: 1 }}>{a.note.text}</span>
          <span className="s">{[a.note.by, dayMonth(a.note.at)].filter(Boolean).join(' · ')}</span>
        </div>
      )}
      {footer}
      <Modal open={numbers} onClose={() => setNumbers(false)} title="Other numbers" width={640}>
        {numbers && <ExtraNumbersSection subjectType="job_seeker" subjectId={p.id} canEdit callBlocked={callBlocked} />}
      </Modal>
    </section>
  );
}

