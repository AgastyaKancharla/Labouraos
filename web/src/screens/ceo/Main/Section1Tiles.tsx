import type { MouseEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { scoreboardText as sb, type ScoreboardKey } from '../../../i18n/scoreboard';
import { formatINR } from '../../../lib/format/money';
import type { Period } from '../../../lib/period';
import { useScreenPath } from '../../../portals/PortalContext';
import type { LeadsBox, Section1, Section1Box } from './scoreboardTypes';
import './Section1Tiles.css';

/**
 * Section 1 of the CEO Home, exactly as the owner LOCKED it on 27 Dec 2026: seven tiles, their rows, words and check lines.
 * Do not add, remove or reword anything here without his yes. What a number counts is in the box a tile opens when tapped
 * (HomeEight.tsx), never on the tile.
 *
 * Every number is a link to the list behind it: the lead lists and the section 1 lists (GET /ceo/scoreboard/contacts), else the
 * page the number already opened (Money, Bank money, Calls, Staff).
 */
export type TileId = 'leads' | 'job-seekers' | 'businesses' | 'money' | 'chats' | 'calls' | 'staff';

export interface Section1Data {
  leads?: LeadsBox;
  section1?: Section1;
  moneyPaise?: number;
  /** probablyCounted*: the part of paise/count that is probably in Money received already (paid outside). */
  bank?: { count: number; paise: number; probablyCountedPaise?: number; probablyCountedCount?: number };
  calls?: { callsMade: number; madePickedUp: number; incomingPickedUp: number; missedRings: number };
  staffStarted?: { started: number; expected: number };
  /** Shown when the server sends no "of how many" figure. */
  signedIn?: number;
}

const fmt = (n: number) => n.toLocaleString('en-IN');

/** One number as a link. The label is read out with it. */
function N({ to, n, id, label, className }: { to: string; n: number | undefined; id: string; label: string; className?: string }) {
  const value = n === undefined ? '—' : fmt(n);
  return (
    <Link to={to} className={className} data-testid={id} aria-label={`${label} ${value}`}>
      {value}
    </Link>
  );
}

/** A whole row that opens its list. */
function Row({ to, label, n, id, className = '' }: { to: string; label: string; n: number | undefined; id: string; className?: string }) {
  return (
    <Link to={to} className={`s1-row ${className}`} data-testid={id}>
      <span>{label}</span>
      <strong>{n === undefined ? '—' : fmt(n)}</strong>
    </Link>
  );
}

function Tile({ id, title, open, onToggle, children }: { id: TileId; title: string; open: TileId | null; onToggle: (id: TileId) => void; children: ReactNode }) {
  // Tapping the tile (anywhere that is not a number) opens the box that says what its numbers count.
  const tap = (e: MouseEvent<HTMLElement>) => {
    if (!(e.target as HTMLElement).closest('a, button')) onToggle(id);
  };
  return (
    <section className="stage s1-tile" data-testid={`h8-${id}-box`} aria-label={title} onClick={tap}>
      <button type="button" className="s1-lab" aria-expanded={open === id} aria-controls="h8-tile-box" onClick={() => onToggle(id)}>
        {title}
      </button>
      {children}
    </section>
  );
}

export function Section1Tiles({ data, period, open, onToggle }: { data: Section1Data; period: Period; open: TileId | null; onToggle: (id: TileId) => void }) {
  const to = useScreenPath();
  const days = `from=${period.from}&to=${period.to}`;
  const list = (filter = '') => `${to('C-Contacted')}?${days}${filter ? `&${filter}` : ''}`;
  const box = (name: Section1Box, line?: string) => list(`box=${name}${line ? `&line=${line}` : ''}`);
  const { leads, section1, bank, calls } = data;
  const js = section1?.jobSeekers;
  const bz = section1?.businesses;
  const rings = calls ? calls.missedRings + calls.incomingPickedUp : undefined;
  const staff = data.staffStarted;
  const bankPaise = bank ? bank.paise - (bank.probablyCountedPaise ?? 0) : 0;
  const bankCount = bank ? bank.count - (bank.probablyCountedCount ?? 0) : 0;
  const shared = { open, onToggle };

  const check = (parts: Array<[number, string] | string>, id: string) => (
    <div className="s1-check" data-testid={id}>
      {parts.map((p, i) =>
        typeof p === 'string' ? (
          p
        ) : (
          <Link key={i} to={p[1]}>
            {fmt(p[0])}
          </Link>
        ),
      )}
    </div>
  );

  return (
    <div className="s1-grid" data-testid="h8-grid">
      <Tile id="leads" title={sb('s1.leads')} {...shared}>
        <N to={list()} n={leads?.leads} id="h8-leads-total" label={sb('s1.leads')} className="s1-big" />
        {leads && (
          <>
            <Row to={list('line=whatsapp')} label={sb('s1.whatsapp')} n={leads.whatsapp.total} id="h8-leads-whatsapp" className="s1-row--head s1-row--top" />
            <Row to={list('line=wa_answered')} label={sb('s1.answered')} n={leads.whatsapp.answered} id="h8-leads-wa-answered" className="s1-in s1-good" />
            <Row to={list('line=wa_waiting')} label={sb('s1.notAnswered')} n={leads.whatsapp.notAnswered} id="h8-leads-wa-waiting" className="s1-in s1-bad" />
            <Row to={list('line=calls')} label={sb('s1.calls')} n={leads.calls.total} id="h8-leads-calls" className="s1-row--head s1-row--top" />
            <Row to={list('line=calls_answered')} label={sb('s1.answered')} n={leads.calls.answered} id="h8-leads-calls-answered" className="s1-in s1-good" />
            <Row to={list('line=not_called_back')} label={sb('s1.notAnswered')} n={leads.calls.notCalledBack} id="h8-leads-calls-waiting" className="s1-in s1-bad" />
            <Row to={list('line=both')} label={sb('s1.both')} n={leads.both} id="h8-leads-both" className="s1-row--head s1-row--top" />
            {check([[leads.whatsapp.total, list('line=whatsapp')], ' + ', [leads.calls.total, list('line=calls')], ' − ', [leads.both, list('line=both')], ' = ', [leads.leads, list()]], 'h8-leads-check')}
            <div className="s1-split">
              <Row to={list()} label={sb('s1.allLeads')} n={leads.leads} id="h8-leads-all" className="s1-row--head" />
              <Row to={list('state=answered')} label={sb('s1.answered')} n={leads.answered} id="h8-leads-answered" className="s1-in s1-good" />
              <Row to={list('state=waiting')} label={sb('s1.notAnswered')} n={leads.notAnswered} id="h8-leads-not-answered" className="s1-in s1-bad" />
            </div>
            <div className="s1-sub">{sb('s1.callsAnsweredNote')}</div>
          </>
        )}
      </Tile>

      <Tile id="job-seekers" title={sb('s1.jobSeekers')} {...shared}>
        <N to={box('job_seekers')} n={js?.registered} id="h8-js-total" label={sb('s1.jobSeekers')} className="s1-big" />
        <div className="s1-sub">{sb('s1.registered')}</div>
        {js && (
          <>
            <Row to={box('job_seekers', 'paid')} label={sb('s1.paid')} n={js.paid} id="h8-js-paid" className="s1-good" />
            <Row to={box('job_seekers', 'paid_99')} label={sb('s1.paid99')} n={js.paid99} id="h8-js-paid99" className="s1-in" />
            <Row to={box('job_seekers', 'paid_400')} label={sb('s1.paid400')} n={js.paid400} id="h8-js-paid400" className="s1-in" />
            <Row to={box('job_seekers', 'paid_499')} label={sb('s1.paid499')} n={js.paid499} id="h8-js-paid499" className="s1-in" />
            <div className="s1-sub s1-sub--strong">{sb('s1.stuckAt')}</div>
            <Row to={box('job_seekers', 'consent')} label={sb('s1.consent')} n={js.consentNotDone} id="h8-js-consent" />
            <Row to={box('job_seekers', 'payment')} label={sb('s1.payment')} n={js.paymentNotPaid} id="h8-js-payment" />
            <Row to={box('job_seekers', 'banned')} label={sb('s1.banned')} n={js.banned} id="h8-js-banned" />
            {check([[js.paid, box('job_seekers', 'paid')], ' + ', [js.consentNotDone, box('job_seekers', 'consent')], ' + ', [js.paymentNotPaid, box('job_seekers', 'payment')], ' + ', [js.banned, box('job_seekers', 'banned')], ' = ', [js.registered, box('job_seekers')]], 'h8-js-check')}
          </>
        )}
      </Tile>

      <Tile id="businesses" title={sb('s1.businesses')} {...shared}>
        <N to={box('businesses')} n={bz?.registered} id="h8-bz-total" label={sb('s1.businesses')} className="s1-big" />
        <div className="s1-sub">{sb('s1.registered')}</div>
        {bz && (
          <>
            <div className="s1-sub s1-sub--strong">{sb('s1.fee')}</div>
            <Row to={box('businesses', 'paid')} label={sb('s1.paid')} n={bz.paid} id="h8-bz-paid" className="s1-in s1-good" />
            <Row to={box('businesses', 'not_paid')} label={sb('s1.notPaid')} n={bz.notPaid} id="h8-bz-not-paid" className="s1-in s1-bad" />
            {check([[bz.paid, box('businesses', 'paid')], ' + ', [bz.notPaid, box('businesses', 'not_paid')], ' = ', [bz.registered, box('businesses')]], 'h8-bz-fee-check')}
            <div className="s1-sub s1-sub--strong">{sb('s1.vacancy')}</div>
            <Row to={box('businesses', 'confirmed')} label={sb('s1.confirmed')} n={bz.confirmed} id="h8-bz-confirmed" className="s1-in" />
            <Row to={box('businesses', 'not_confirmed')} label={sb('s1.notConfirmed')} n={bz.notConfirmed} id="h8-bz-not-confirmed" className="s1-in" />
            <Row to={box('businesses', 'no_vacancy')} label={sb('s1.noVacancy')} n={bz.noVacancy} id="h8-bz-no-vacancy" className="s1-in" />
            {check([[bz.confirmed, box('businesses', 'confirmed')], ' + ', [bz.notConfirmed, box('businesses', 'not_confirmed')], ' + ', [bz.noVacancy, box('businesses', 'no_vacancy')], ' = ', [bz.registered, box('businesses')]], 'h8-bz-vacancy-check')}
            <div className="s1-sub">
              <Link to={box('businesses', 'worker_joined')} data-testid="h8-bz-joined">
                {sb('s1.workerJoined', { n: fmt(bz.workerJoined) })}
              </Link>
            </div>
            <div className="s1-sub" data-testid="h8-bz-line">
              {sb('s1.signed')} <N to={box('businesses', 'signed')} n={bz.agreementSigned} id="h8-bz-signed" label={sb('s1.signed')} /> {sb('s1.of')} <Link to={box('businesses')}>{fmt(bz.registered)}</Link>
              {' · '}
              {sb('s1.openVacancies')} <N to={box('open_vacancies')} n={bz.openVacancies} id="h8-bz-open" label={sb('s1.openVacancies')} />
              {' · '}
              {sb('s1.peopleNeeded')} <N to={box('open_vacancies')} n={bz.peopleNeeded} id="h8-bz-needed" label={sb('s1.peopleNeeded')} />
            </div>
          </>
        )}
      </Tile>

      <Tile id="money" title={sb('s1.money')} {...shared}>
        <div className="s1-sub">{sb('s1.moneyReceived')}</div>
        <Link to={to('C-Reports')} className="s1-big" data-testid="h8-money-received">
          {data.moneyPaise === undefined ? '—' : formatINR(data.moneyPaise)}
        </Link>
        {/* Nothing is invented: no figure from the server, no bank lines. */}
        {bank && (
          <>
            <div className="s1-sub s1-row--top">{sb('s1.bankNotLinked')}</div>
            <Link to={to('C-Payments')} className="s1-mid" data-testid="h8-bank-not-linked">
              {formatINR(bankPaise)}
            </Link>
            <div className="s1-sub">
              <Link to={to('C-Payments')} data-testid="h8-bank-credits">
                {bankCount === 1 ? sb('s1.bankCredit') : sb('s1.bankCredits', { count: fmt(bankCount) })}
              </Link>
            </div>
          </>
        )}
      </Tile>

      <Tile id="chats" title={sb('s1.chats')} {...shared}>
        <N to={list('line=whatsapp')} n={leads?.whatsapp.total} id="h8-chats-total" label={sb('s1.chats')} className="s1-big" />
        <div className="s1-sub">{sb('s1.wrote')}</div>
        {leads && (
          <>
            <Row to={list('line=wa_answered')} label={sb('s1.answered')} n={leads.whatsapp.answered} id="h8-chats-answered" className="s1-good" />
            <Row to={list('line=wa_waiting')} label={sb('s1.waitingReply')} n={leads.whatsapp.notAnswered} id="h8-chats-waiting" className="s1-bad" />
            {check([[leads.whatsapp.answered, list('line=wa_answered')], ' + ', [leads.whatsapp.notAnswered, list('line=wa_waiting')], ' = ', [leads.whatsapp.total, list('line=whatsapp')]], 'h8-chats-check')}
          </>
        )}
        <div className="s1-sub">
          <Link to={`${to('CA18-WhatsApp')}?f=waiting`} data-testid="h8-chats-holders">
            {sb('s1.chatsTap')}
          </Link>
        </div>
      </Tile>

      <Tile id="calls" title={sb('s1.calls')} {...shared}>
        {leads && (
          <>
            <Row to={list('line=calls')} label={sb('s1.incoming')} n={leads.calls.total} id="h8-calls-incoming" className="s1-row--head" />
            <div className="s1-sub s1-in" data-testid="h8-calls-rang">
              {sb('s1.rang')} <N to={box('rings')} n={rings} id="h8-calls-rings" label={sb('s1.rang')} /> {sb('s1.times')}
            </div>
            <Row to={list('line=calls_answered')} label={sb('s1.answered')} n={leads.calls.answered} id="h8-calls-answered" className="s1-in s1-good" />
            <div className="s1-sub s1-in2" data-testid="h8-calls-answered-how">
              <Link to={list('line=picked_up')} data-testid="h8-calls-picked">
                {fmt(leads.calls.pickedUp)} {sb('s1.pickedUpWord')}
              </Link>
              {' + '}
              <Link to={list('line=called_back')} data-testid="h8-calls-called-back">
                {fmt(leads.calls.calledBack)} {sb('s1.calledBackWord')}
              </Link>
            </div>
            <Row to={list('line=not_called_back')} label={sb('s1.waitingCallBack')} n={leads.calls.notCalledBack} id="h8-calls-waiting" className="s1-in s1-bad" />
            {check([[leads.calls.answered, list('line=calls_answered')], ' + ', [leads.calls.notCalledBack, list('line=not_called_back')], ' = ', [leads.calls.total, list('line=calls')]], 'h8-calls-check')}
          </>
        )}
        <Row to={box('calls_made')} label={sb('s1.outgoing')} n={calls?.callsMade} id="h8-calls-made" className="s1-row--head s1-row--top" />
        <Row to={box('calls_made', 'picked_up')} label={sb('s1.pickedUp')} n={calls?.madePickedUp} id="h8-calls-made-picked" className="s1-in s1-good" />
        <Row to={box('calls_made', 'not_picked_up')} label={sb('s1.notPickedUp')} n={calls ? calls.callsMade - calls.madePickedUp : undefined} id="h8-calls-made-not-picked" className="s1-in s1-bad" />
      </Tile>

      <Tile id="staff" title={sb('s1.staff')} {...shared}>
        <Link to={to('C-Att-Live')} className="s1-big" data-testid="h8-staff">
          {staff ? sb('sb8.staffValue', { started: staff.started, expected: staff.expected }) : (data.signedIn ?? '—')}
        </Link>
        <div className="s1-sub">{sb('s1.staffStarted')}</div>
      </Tile>
    </div>
  );
}

/** The words of a tile, by id (the box under the grid is headed with them). */
export const TILE_TITLE: Record<TileId, ScoreboardKey> = {
  leads: 's1.leads',
  'job-seekers': 's1.jobSeekers',
  businesses: 's1.businesses',
  money: 's1.money',
  chats: 's1.chats',
  calls: 's1.calls',
  staff: 's1.staff',
};
