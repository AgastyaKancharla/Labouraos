import { useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { StatusPill, type StatusTone } from '../../../components/Badge';
import { ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DayBars } from '../../../components/charts/DayBars';
import { StackedBars } from '../../../components/charts/StackedBars';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { inyoraEn, inyoraTab as w } from '../../../i18n/inyora';
import { formatDateTimeIST, formatDayMonthIST, formatTimeIST, istDateKey, istMinutesOfDay } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import type { Period } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { CountsLine } from '../_kit/CountsLine';
import { useSwitches } from '../C-System/Switches';
import { ContactedButton, LastCallLine } from './Contacted';
import { fill, fmt, PLACES, type InyoraPersonRow, type InyoraReport, type PaymentCard, type PeopleLine, type StoppedKey } from './data';
import { DecidedList, PaymentsToCheck } from './Payments';

type Show = (line: PeopleLine, stop?: StoppedKey) => void;
const TEAM_SHOWN = 5;

export function Overview({ report, payments, team, period, onShow, onSettings }: {
  report: UseQueryResult<InyoraReport>;
  payments: UseQueryResult<{ toCheck: PaymentCard[]; decided: PaymentCard[] }>;
  team: UseQueryResult<{ count: number; people: InyoraPersonRow[] }>;
  period: Period;
  onShow: Show;
  onSettings: () => void;
}) {
  // What the server said after his last decision: it stays on the page, also when no payment is left to check.
  const [note, setNote] = useState<string | null>(null);
  const toCheck = payments.data?.toCheck ?? [];
  const decided = payments.data?.decided ?? [];
  const onTop = toCheck.length > 0 || note !== null;
  const d = report.data;
  return (
    <div className="lb-stack">
      {payments.error && !payments.data && (
        <Card title={w.pay.title}>
          <ErrorState error={payments.error} onRetry={() => void payments.refetch()} compact />
        </Card>
      )}
      {onTop && <PaymentsToCheck toCheck={toCheck} decided={decided} note={note} onNote={setNote} />}
      <NeedsTeam team={team} onShow={onShow} />
      {d ? (
        <>
          <WhatSheDid d={d} onShow={onShow} />
          <WhereNow d={d} onShow={onShow} />
        </>
      ) : report.isPending ? (
        <SkeletonCard height={260} />
      ) : null}
      {d && <Jobs d={d} photos={payments.data ? toCheck.length : null} onShow={onShow} onSettings={onSettings} />}
      {d && <Flow flow={d.flow} period={period} />}
      {!onTop && decided.length > 0 && (
        <Card title={w.pay.title}>
          <DecidedList rows={decided} />
        </Card>
      )}
    </div>
  );
}

function NeedsTeam({ team, onShow }: { team: UseQueryResult<{ count: number; people: InyoraPersonRow[] }>; onShow: Show }) {
  const to = useScreenPath();
  if (team.isPending) return <SkeletonCard height={120} />;
  const people = team.data?.people ?? [];
  return (
    <Card title={w.team.title}>
      <div data-testid="inyora-team">
        {!team.data ? (
          <ErrorState error={team.error} onRetry={() => void team.refetch()} compact />
        ) : people.length === 0 ? (
          <p className="iny-clear">{w.team.none}</p>
        ) : (
          <>
            <p className="iny-text">{w.team.intro}</p>
            <ul className="iny-rows">
              {people.slice(0, TEAM_SHOWN).map((p) => (
                <li key={p.conversationId}>
                  <div className="iny-rows__main">
                    <strong>{p.name ?? inyoraEn.noName}</strong> {p.code && <span className="ceo-sub">{p.code}</span>}
                    <div>{whyText(p.handoverReason)}</div>
                    {p.lastAt && <div className="ceo-sub">{fill(w.team.waitingSince, { when: formatDateTimeIST(p.lastAt) })}</div>}
                    <LastCallLine p={p} />
                  </div>
                  <div className="iny-rows__do">
                    <ContactedButton p={p} />
                    <ButtonLink to={`${to('CA18-WhatsApp')}?c=${p.conversationId}`} aria-label={`${inyoraEn.open}: ${p.name ?? inyoraEn.noName}`}>
                      {inyoraEn.open}
                    </ButtonLink>
                  </div>
                </li>
              ))}
            </ul>
            {team.data.count > TEAM_SHOWN && (
              <button type="button" className="ceo-linkbtn iny-more" onClick={() => onShow('needs_team')}>
                {fill(w.team.more, { n: fmt(team.data.count) })}
              </button>
            )}
          </>
        )}
        <CountsLine>{w.team.counts}</CountsLine>
      </div>
    </Card>
  );
}

export const whyText = (reason: string | null) => (reason && w.why[reason]) || w.whyOther;

/** The path from the first message to paid. Each bar is a share of everyone she talked to, so the drop shows by itself. */
function WhatSheDid({ d, onShow }: { d: InyoraReport; onShow: Show }) {
  const to = useScreenPath();
  const { lines } = d;
  const steps: { line: PeopleLine; name: string; n: number }[] = [
    { line: 'all', name: w.did.talked, n: d.talkedTo },
    { line: 'registered', name: w.did.registered, n: lines.registered },
    { line: 'link_sent', name: w.did.linkSent, n: lines.consent + lines.payment + lines.agreement },
    { line: 'link_finished', name: w.did.linkDone, n: lines.consent_done + lines.payment_done + lines.agreement_done },
    { line: 'paid', name: w.did.paid, n: lines.paid },
  ];
  const share = (n: number) => (d.talkedTo > 0 ? Math.min(100, Math.round((n / d.talkedTo) * 100)) : 0);
  const links = (['consent', 'payment', 'agreement'] as const).filter((kind) => kind !== 'agreement' || lines.agreement > 0);
  const cell = (line: PeopleLine & keyof InyoraReport['lines'], className: string) => (
    <td>
      <button type="button" className={`iny-num ${className}`} data-testid={`inyora-${line}`} aria-label={`${w.people.lines[line]}: ${fmt(lines[line])}`} onClick={() => onShow(line)}>
        {fmt(lines[line])}
      </button>
    </td>
  );
  return (
    <Card title={w.did.title}>
      {d.talkedTo === 0 && <p className="iny-text">{w.did.nobody}</p>}
      <ol className="iny-steps" aria-label={w.did.stepsLabel}>
        {steps.map((s, i) => (
          <li key={s.line}>
            <button type="button" className="iny-step" data-testid={`inyora-step-${s.line}`} onClick={() => onShow(s.line)}>
              <span className="iny-step__no" aria-hidden="true">{i + 1}</span>
              <span className="iny-step__name">{s.name}</span>
              <span className="iny-step__n">
                <strong>{fmt(s.n)}</strong>
                {i > 0 && d.talkedTo > 0 && <span className="ceo-sub">{fill(w.did.ofAll, { p: share(s.n) })}</span>}
              </span>
              <span className="track iny-step__bar" aria-hidden="true">
                <span className="fill iny-fill" style={{ display: 'block', width: `${share(s.n)}%` }} />
              </span>
            </button>
          </li>
        ))}
      </ol>
      <h3 className="iny-h3">{w.did.linksHead}</h3>
      <table className="iny-links">
        <thead>
          <tr>
            <th scope="col"><span className="sr-only">{w.did.linksHead}</span></th>
            <th scope="col">{w.did.colSent}</th>
            <th scope="col">{w.did.colDone}</th>
            <th scope="col">{w.did.colNotDone}</th>
          </tr>
        </thead>
        <tbody>
          {links.map((kind) => (
            <tr key={kind}>
              <th scope="row">{w.did[kind]}</th>
              {cell(kind, '')}
              {cell(`${kind}_done`, 'iny-good')}
              {cell(`${kind}_not_done`, '')}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="iny-facts">
        <Link to={to('C-Payments')} className="iny-fact" data-testid="inyora-received">
          <span>{w.did.received}</span>
          <strong>{formatINR(d.receivedPaise)}</strong>
        </Link>
        <button type="button" className="iny-fact" data-testid="inyora-messages-in" onClick={() => onShow('all')}>
          <span>{w.did.messagesIn}</span>
          <strong>{fmt(d.messages.in)}</strong>
        </button>
        <button type="button" className="iny-fact" data-testid="inyora-messages-out" onClick={() => onShow('all')}>
          <span>{w.did.messagesOut}</span>
          <strong>{fmt(d.messages.out)}</strong>
        </button>
      </div>
      <CountsLine>{w.did.counts}</CountsLine>
    </Card>
  );
}

function WhereNow({ d, onShow }: { d: InyoraReport; onShow: Show }) {
  const stopped = d.stoppedAt.filter((s) => s.count > 0).sort((a, b) => b.count - a.count);
  return (
    <div className="two-col">
      <Card title={w.now.title}>
        <div className="iny-places">
          {PLACES.map((place) => (
            <button key={place} type="button" className="iny-place" data-testid={`inyora-place-${place}`} onClick={() => onShow(place)}>
              <span>{inyoraEn[place]}</span>
              <strong className={place === 'paid' ? 'iny-good' : ''}>{fmt(d.lines[place])}</strong>
            </button>
          ))}
        </div>
        <p className="s1-check" data-testid="inyora-check">
          {fill(w.now.check, { sum: PLACES.map((place) => fmt(d.lines[place])).join(' + '), total: fmt(d.talkedTo) })}
        </p>
        <CountsLine>{w.now.counts}</CountsLine>
      </Card>
      <Card title={fill(w.now.stoppedHead, { n: fmt(d.lines.quiet) })}>
        {stopped.length === 0 ? (
          <p className="iny-text">{w.now.nobodyStopped}</p>
        ) : (
          <>
            <p className="iny-text">{w.now.stoppedNote}</p>
            <div className="iny-bars" data-testid="inyora-stopped">
              <StackedBars
                label={fill(w.now.stoppedHead, { n: fmt(d.lines.quiet) })}
                empty={w.now.nobodyStopped}
                totalName={inyoraEn.quiet}
                parts={[{ name: inyoraEn.quiet, tone: 'royal' }]}
                rows={stopped.map((s) => ({ name: w.stopped[s.key] ?? s.key, parts: [s.count], onClick: () => onShow('quiet', s.key) }))}
              />
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

/** "About 4 hours left": only from what she really did in the last hour, never a guess when she began with nobody. */
export function waitingLeft(canAnswer: number, startedLastHour: number): string | null {
  if (startedLastHour <= 0 || canAnswer <= 0) return null;
  const hours = canAnswer / startedLastHour;
  if (hours < 1) return w.jobs.waitingLeftLess;
  const whole = Math.round(hours);
  return whole === 1 ? w.jobs.waitingLeftOne : fill(w.jobs.waitingLeft, { h: fmt(whole) });
}

function Jobs({ d, photos, onShow, onSettings }: { d: InyoraReport; photos: number | null; onShow: Show; onSettings: () => void }) {
  const to = useScreenPath();
  const switches = useSwitches();
  const value = (key: string) => switches.data?.switches.find((s) => s.key === key)?.value;
  const { mode } = d.switches;
  const chats = `${to('CA18-WhatsApp')}?f=waiting`;
  const j = w.jobs;
  const main: [StatusTone, string] = mode === 'on' ? ['good', j.on] : mode === 'test' ? ['warn', j.test] : ['danger', j.off];
  // A job of its own switch runs only while she is on for real people: "On" beside a bot that is off would be untrue.
  const state = (on: boolean | null): [StatusTone, string] => (on === null ? ['muted', j.unknown] : on && mode === 'on' ? ['good', j.on] : ['muted', j.off]);
  const blocked = (on: boolean | null) => (on && mode !== 'on' ? ` ${mode === 'test' ? j.sheIsTest : j.sheIsOff}` : '');
  const photosValue = value('sales_bot_photos');
  const photosOn = photosValue === undefined ? null : photosValue !== 'off';
  const { answersWaiting, reminds } = d.switches;
  const { canAnswer, tooOld, startedLastHour } = d.backlog;
  const people = value('sales_bot_people');
  const limit = people && /^\d+$/.test(people) ? ` ${fill(j.newLimit, { n: fmt(Number(people)) })}` : '';
  const speed = startedLastHour === 0 ? j.waitingNone : startedLastHour === 1 ? j.waitingSpeedOne : fill(j.waitingSpeed, { n: fmt(startedLastHour) });
  const left = waitingLeft(canAnswer, startedLastHour);
  const waitingText = answersWaiting && mode === 'on' ? [speed, left].filter(Boolean).join(' ') : answersWaiting ? blocked(true).trim() : j.waitingOff;
  return (
    <Card
      title={j.title}
      aside={
        <button type="button" className="ceo-linkbtn" onClick={onSettings}>
          {j.settings}
        </button>
      }
    >
      <ul className="iny-jobs" data-testid="inyora-jobs">
        <Job id="new" title={j.newTitle} state={main} number={d.talkedTo} says={j.newNumber} text={(mode === 'on' ? j.newOn : j.newOff) + limit} onOpen={() => onShow('all')} />
        <Job id="waiting" title={j.waitingTitle} state={state(answersWaiting)} number={canAnswer} says={j.waitingNumber} text={waitingText} href={chats} />
        <Job id="old" title={j.oldTitle} state={['muted', j.notBuilt]} number={tooOld} says={j.oldNumber} text={j.oldText} href={chats} />
        <Job id="quiet" title={j.quietTitle} state={state(reminds)} number={d.lines.quiet} says={j.quietNumber} text={(reminds ? j.quietOn : j.quietOff) + blocked(reminds)} onOpen={() => onShow('quiet')} />
        <Job id="photos" title={j.photosTitle} state={photosOn === null ? ['muted', j.unknown] : state(photosOn)} number={photos} says={j.photosNumber} text={(photosOn === null ? '' : photosOn ? j.photosOn : j.photosOff) + blocked(photosOn)} />
      </ul>
      <CountsLine>{j.counts}</CountsLine>
    </Card>
  );
}

function Job({ id, title, state, number, says, text, href, onOpen }: { id: string; title: string; state: [StatusTone, string]; number: number | null; says: string; text: string; href?: string; onOpen?: () => void }) {
  const count = (
    <>
      <strong>{number === null ? '—' : fmt(number)}</strong> {says}
    </>
  );
  return (
    <li data-testid={`inyora-job-${id}`}>
      <div className="iny-job__head">
        <strong>{title}</strong>
        <StatusPill tone={state[0]}>{state[1]}</StatusPill>
      </div>
      {href ? (
        <Link to={href} className="iny-job__n">{count}</Link>
      ) : onOpen ? (
        <button type="button" className="ceo-linkbtn iny-job__n" onClick={onOpen}>{count}</button>
      ) : (
        <span className="iny-job__n iny-job__n--plain">{count}</span>
      )}
      <p className="iny-text">{text}</p>
    </li>
  );
}

/** Two small charts, not one: messages are many times the people, and on one scale the people would vanish. */
function Flow({ flow, period }: { flow: InyoraReport['flow']; period: Period }) {
  const today = istDateKey(useNow());
  const c = w.chart;
  const hourly = flow.by === 'hour';
  const every = Math.max(1, Math.ceil(flow.points.length / 5));
  const columns = flow.points.map((p, i) => {
    const at = new Date(p.at);
    if (hourly) {
      const minutes = istMinutesOfDay(at);
      const until = new Date(at.getTime() + 3_600_000);
      return { full: fill(c.hourOf, { day: formatDayMonthIST(at), from: formatTimeIST(at), to: formatTimeIST(until) }), short: minutes % 360 === 0 ? formatTimeIST(at).replace(':00', '') : '' };
    }
    const day = formatDayMonthIST(at);
    return { full: istDateKey(at) === today ? fill(c.today, { day }) : day, short: (flow.points.length - 1 - i) % every === 0 ? day : '' };
  });
  const chart = (name: string, meaning: string, empty: string, values: number[]) => (
    <div>
      <h3 className="iny-h3">{name}</h3>
      <DayBars key={`${period.from}:${period.to}`} label={name} empty={empty} days={flow.points.map((p) => p.at)} columns={columns} height={110} series={[{ name, values, tone: 'royal', meaning }]} />
    </div>
  );
  return (
    <Card title={hourly ? c.hour : c.day}>
      <div className="iny-charts" data-testid="inyora-flow">
        {chart(c.newPeople, c.newMeaning, c.emptyPeople, flow.points.map((p) => p.newPeople))}
        {chart(c.messages, c.messagesMeaning, c.emptyMessages, flow.points.map((p) => p.messagesOut))}
      </div>
      <CountsLine>{c.counts}</CountsLine>
    </Card>
  );
}
