import { useState, type ReactNode } from 'react';
import { useToast } from '../../../../components/Toast';
import { isApiError } from '../../../../lib/api/errors';
import { formatMobile } from '../../../../lib/format/phone';
import { businessTypeWords } from '../../../call-agent/_registration/businessTypes';
import { BusinessSteps } from '../../BusinessSteps';
import { useSaveBusiness, type BusinessProfile } from './api';
import { DOT_TONE, DOT_WORDS, PLAN_WORDS, dayMonth, fullDate, humanize, nowText, salary } from './words';

const F = ({ label, children, missing }: { label: string; children: ReactNode; missing?: boolean }) => (
  <div className="f">
    <span>{label}</span>
    <b className={missing ? 'red' : undefined}>{children}</b>
  </div>
);
const Saved = ({ label, value }: { label: string; value: ReactNode }) => (
  <F label={label} missing={!value}>{value || 'not saved'}</F>
);

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

/** Which vacancies, how many people and what salary (owner, 31 Dec 2026). With none saved: what the owner asked Inyora for. */
function HiringVacancies({ profile: { plan, vacancies } }: { profile: BusinessProfile }) {
  const live = vacancies.filter((v) => v.state !== 'filled');
  const asked = plan.askedOnChat;
  if (live.length === 0) {
    return (
      <>
        <F label="Vacancies" missing>None saved yet</F>
        {asked && (
          <F label="Asked on WhatsApp, not saved yet">
            {asked.work}{asked.people ? ` · ${people(asked.people)}` : ''} · {asked.salaryPaise ? salary(asked.salaryPaise, null, asked.salaryPeriod) : 'salary not told'}
          </F>
        )}
      </>
    );
  }
  return (
    <div className="f" data-testid="hiring-vacancies">
      <span>{`Vacancies · ${plan.vacancies} · ${people(plan.people)} needed`}</span>
      {live.map((v) => (
        <b key={v.id}>
          {v.roleTitle ?? v.trade} · {people(v.headcount)} · {salary(v.salaryMinPaise, v.salaryMaxPaise, v.salaryPeriod)}
        </b>
      ))}
    </div>
  );
}

const phoneText = (phone: string) => (phone.includes('*') ? phone : formatMobile(phone.replace(/^\+91/, '')));

export function TopCard({ profile: p, editing, onEdit, actions, onNumbers, footer }: { profile: BusinessProfile; editing: boolean; onEdit: (on: boolean) => void; actions: ReactNode; onNumbers: () => void; footer?: ReactNode }) {
  const { header: h, contact: c, about: a, plan, promise15 } = p;
  const type = [a.type === 'other' && a.typeOther ? a.typeOther : businessTypeWords(a.type), a.employeeCount ? `${a.employeeCount} staff` : humanize(a.sizeBand)].filter((x) => x && x !== '—').join(' · ');
  const area = [a.area, a.pincode].filter(Boolean).join(' · ');
  return (
    <section className="c flush" aria-label="Profile" data-testid="profile-top">
      <div className="top">
        <div className="who">
          <div className="avatar" aria-hidden="true">{h.name.trim().charAt(0).toUpperCase()}</div>
          <div>
            <div className="row-btns">
              <h2>{h.name}</h2>
              <span className="s" style={{ fontWeight: 700, fontSize: 13 }}>{h.code}</span>
              <span className={`p ${h.verified ? 'g' : 'a'}`}>{h.verified ? 'VERIFIED' : 'NOT VERIFIED'}</span>
              {h.banned && <span className="p r">BANNED</span>}
              {h.suspended && <span className="p r">SUSPENDED</span>}
              {h.paused && <span className="p r">PAUSED</span>}
              <span className={`p ${h.tab === 'needs' ? 'r' : h.tab === 'waiting' ? 'a' : 'g'}`} data-testid="now-line">{nowText(h.now)}</span>
            </div>
            <p className="s" data-testid="header-line">
              {[type, area, c.ownerName ? `Owner ${c.ownerName}` : 'Owner not saved', phoneText(c.phone), PLAN_WORDS[plan.plan]].filter(Boolean).join(' · ')}
            </p>
            <div className="chips" data-testid="dots">
              {h.chips.map((chip) => (
                <span key={chip.key} className={`p ${DOT_TONE[chip.state]}`} data-state={chip.state}>
                  {chip.state === 'done' ? '✓ ' : '○ '}
                  {chip.count ? `${chip.count} ` : ''}
                  {DOT_WORDS[chip.key]}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="row-btns">{actions}</div>
      </div>

      {editing ? (
        <EditForm profile={p} onDone={() => onEdit(false)} />
      ) : (
        <div className="grid4" data-testid="profile-columns">
          <div className="col" role="group" aria-label="Contact">
            <h3>Contact</h3>
            <F label="Phone">{phoneText(c.phone)}{c.whatsappPhone && c.whatsappPhone === c.phone ? ' · same on WhatsApp' : ''}</F>
            {c.whatsappPhone && c.whatsappPhone !== c.phone && <F label="WhatsApp">{phoneText(c.whatsappPhone)}</F>}
            <Saved label="Person we talk to" value={[c.personName, humanize(c.personRole)].filter((x) => x && x !== '—').join(' · ')} />
            <Saved label="Owner" value={c.ownerName} />
            <F label="Speaks">{humanize(c.language) || '—'}</F>
            <F label="Handled by" missing={!c.accountAgent}>{c.accountAgent ? c.accountAgent.name : `No account agent yet${c.addedBy ? ` · added by ${c.addedBy.name}` : ''}`}</F>
            <F label="Other numbers">
              {c.otherNumbers} of 3 · <button type="button" className="lnk" onClick={onNumbers}>{c.otherNumbers > 0 ? 'See and add' : '+ Add'}</button>
            </F>
            {c.doNotCall && <F label="Do not call" missing>Yes</F>}
            {c.wrongNumber && <F label="Number" missing>Marked as a wrong number</F>}
          </div>
          <div className="col" role="group" aria-label="The business">
            <h3>The business</h3>
            <Saved label="Type · size" value={type} />
            <Saved label="Area" value={area} />
            <Saved label="Address" value={a.address} />
            <F label="Papers">{`GST ${a.gstNumber ? '✓' : 'not saved'} · FSSAI ${a.fssaiNumber ? '✓' : 'not saved'}`}</F>
            <Saved label="Hours · working days" value={[a.openingTime && a.closingTime ? `${a.openingTime} – ${a.closingTime}` : null, a.workingDays.map(humanize).join(', ')].filter(Boolean).join(' · ')} />
            <F label="Field visit" missing={!a.visited}>{a.visited ? 'done' : 'not done yet'}</F>
            <F label="Heard from">{[humanize(a.heardFrom), humanize(a.leadChannel)].filter((x) => x && x !== '—').join(' · ') || '—'}</F>
          </div>
          <div className="col" role="group" aria-label="Hiring">
            <h3>Hiring</h3>
            <HiringVacancies profile={p} />
            <F label="Plan">{PLAN_WORDS[plan.plan]}</F>
            {plan.feePercent !== undefined && <F label="Fee">{`${plan.feePercent}% of first month salary + GST (GST ${plan.gstPercent ?? 0}% now)`}</F>}
            <F label="No-bypass">{`${plan.noBypassMonths} months${plan.noBypassPercent !== undefined ? ` · ${plan.noBypassPercent}% if they hire our person directly` : ''}`}</F>
          </div>
          <div className="col" role="group" aria-label="Where it is now">
            <h3>Where it is now</h3>
            <F label="Registered">{dayMonth(h.registeredAt)}{h.registeredBy ? ` · by ${h.registeredBy.name}` : ''}</F>
            <F label="Active since">{h.activeSince ? dayMonth(h.activeSince) : 'Not active yet'}</F>
            {promise15 && (
              <div className="f">
                <span>{promise15.of}-day promise</span>
                <b>
                  {promise15.state === 'running' ? `Day ${promise15.day} of ${promise15.of} · ${promise15.daysLeft} days left`
                    : promise15.state === 'selected' ? 'Kept: someone was selected'
                      : promise15.state === 'refunded' ? 'First payment refunded'
                        : promise15.state === 'refund_due' ? 'Refund due' : 'Kept: turned down the people shown'}
                </b>
                {promise15.state === 'running' && (
                  <>
                    <div className="pbar"><i style={{ width: `${Math.min(100, (promise15.day / promise15.of) * 100)}%` }} /></div>
                    <span>The first payment goes back on {fullDate(promise15.deadline)} if nobody is selected{promise15.autoRefund ? '' : ' (recorded by hand: not queued by itself)'}</span>
                  </>
                )}
              </div>
            )}
            <F label="Last we reached them">{p.reach.lastReachedAt ? dayMonth(p.reach.lastReachedAt) : 'Never'}</F>
            <F label="Last they wrote" missing={p.reach.waitingChats > 0}>
              {p.reach.lastWroteAt ? `${dayMonth(p.reach.lastWroteAt)}${p.reach.waitingChats ? ' · no reply yet' : ''}` : '—'}
            </F>
          </div>
        </div>
      )}

      <div style={{ borderTop: '1px solid #eef2f8', padding: '10px 18px' }} role="group" aria-label="Owner’s steps">
        <span className="l">Owner’s steps</span>
        <BusinessSteps businessId={p.header.id} />
      </div>
      {footer}
    </section>
  );
}

const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** Only the fields PATCH /businesses/:id takes, and only what changed is sent. */
function EditForm({ profile: p, onDone }: { profile: BusinessProfile; onDone: () => void }) {
  const toast = useToast();
  const save = useSaveBusiness(p.header.id);
  const { contact: c, about: a } = p;
  const start = {
    additionalContactName: c.personName ?? '',
    contactRole: c.personRole ?? '',
    ownerName: c.ownerName ?? '',
    name: p.header.name,
    address: a.address ?? '',
    locality: a.area ?? '',
    pincode: a.pincode ?? '',
    openingTime: a.openingTime ?? '',
    closingTime: a.closingTime ?? '',
  };
  const [form, setForm] = useState(start);
  const [days, setDays] = useState<string[]>(a.workingDays);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const field = (key: keyof typeof start, label: string, type = 'text') => (
    <label className="f">
      <span>{label}</span>
      <input className="in" type={type} value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
    </label>
  );
  // The saved spelling of the days is kept ("Mon" or "mon"), so an untouched list is not a change.
  const spelled = (day: string) => a.workingDays.find((d) => d.toLowerCase().startsWith(day)) ?? humanize(day);
  const has = (day: string) => days.some((d) => d.toLowerCase().startsWith(day));
  const submit = async () => {
    const patch: Record<string, unknown> = {};
    for (const key of Object.keys(start) as Array<keyof typeof start>) if (form[key].trim() !== start[key]) patch[key] = form[key].trim();
    if ([...days].sort().join() !== [...a.workingDays].sort().join()) patch.workingDays = days;
    if (Object.keys(patch).length === 0) return onDone();
    setError(null);
    try {
      await save.mutateAsync({ ...patch, reason: note.trim() || 'Changed on the business profile' });
      toast.success('Saved');
      onDone();
    } catch (e) {
      setError(isApiError(e) ? e.message : 'Could not save. Try again.');
    }
  };
  return (
    <div className="grid4" data-testid="edit-form">
      <div className="col">
        <h3>Contact</h3>
        {field('additionalContactName', 'Person we talk to')}
        {field('contactRole', 'Their role')}
        {field('ownerName', 'Owner name')}
      </div>
      <div className="col">
        <h3>The business</h3>
        {field('name', 'Business name')}
        {field('address', 'Address')}
        {field('locality', 'Area')}
        {field('pincode', 'PIN code')}
      </div>
      <div className="col">
        <h3>Hours</h3>
        <div className="two">
          {field('openingTime', 'Opens', 'time')}
          {field('closingTime', 'Closes', 'time')}
        </div>
        <div className="f">
          <span>Working days</span>
          <div className="rad" role="group" aria-label="Working days">
            {WEEK.map((d) => (
              <button key={d} type="button" aria-pressed={has(d)} onClick={() => setDays((list) => (has(d) ? list.filter((x) => !x.toLowerCase().startsWith(d)) : [...list, spelled(d)]))}>
                {humanize(d)}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="col">
        <h3>Save</h3>
        <label className="f">
          <span>Note (optional)</span>
          <input className="in" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="row-btns">
          <button type="button" className="b" onClick={onDone}>Cancel</button>
          <button type="button" className="b pr" disabled={save.isPending} onClick={() => void submit()}>Save changes</button>
        </div>
        {error && <p className="s red" role="alert">{error}</p>}
        <p className="s">The phone number is changed with its own code check. Vacancies are changed in the Vacancies box below.</p>
      </div>
    </div>
  );
}
