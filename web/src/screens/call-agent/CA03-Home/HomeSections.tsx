import { Link } from 'react-router-dom';
import { useT } from '../../../i18n/I18nProvider';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import type { HomeData, WaitingRow, WorkItem } from '../_lib/api';
import { personRef, whenShort } from '../_lib/format';

/** Rows shown in each section before "and N more" (the full list is in My work today and the WhatsApp tab). */
const SHOWN = 5;

/**
 * The five "what is waiting for me" sections at the top of the call agent Home (owner decision, 9 Dec 2026):
 * Missed calls, WhatsApp waiting, New app sign-ups, Follow-ups due, and Waiting for you (given to the agent
 * while off shift: his own people's messages and partner leads that came in before he signed in).
 * Every number comes from data Home already has plus `whatsapp` (additive fields of GET /call-work/home).
 */
export function HomeSections({ data }: { data: HomeData }) {
  const t = useT();
  const to = useScreenPath();
  const now = useNow(60_000);
  const missed = data.work.items.filter((i) => i.kind === 'missed_call');
  const newCallers = data.newCallers ?? [];
  const missedCount = missed.length + newCallers.length;
  const signups = data.work.items.filter((i) => i.category === 'app_signups');
  const followUps = data.work.items.filter((i) => i.category === 'follow_ups');
  const waiting = data.whatsapp?.waiting ?? [];
  const waitingForYou = data.whatsapp?.waitingForYou ?? [];

  const waRow = (row: WaitingRow) => (
    <Link key={`${row.kind}:${row.id}`} className="qc" to={row.kind === 'referral_lead' ? `${to('CA18-WhatsApp')}?tab=leads` : to('CA18-WhatsApp')} data-testid="wa-row">
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="nm">{row.name}</div>
        <div className="sub">{row.kind === 'referral_lead' ? t('ca.sections.partnerLead') : t('ca.sections.whatsapp')} · {row.maskedPhone}</div>
      </div>
      <span className="tag tn">{t('ca.sections.since', { time: whenShort(row.waitingSince, now, t) })}</span>
    </Link>
  );

  // A compact row (name, trade · phone, due time); the full row with its reason is in My work today below.
  const itemRow = (item: WorkItem) => (
    <Link key={item.key} className="qc" to={to('CA04-Profile', { id: personRef(item) })} data-testid="section-row">
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="nm">{item.name}</div>
        <div className="sub">{[item.trade, item.maskedPhone].filter(Boolean).join(' · ')}</div>
      </div>
      <span className="tag tn">{whenShort(item.dueAt, now, t)}</span>
    </Link>
  );

  const more = (total: number) => (total > SHOWN ? <span className="sub">{t('ca.sections.more', { count: total - SHOWN })}</span> : null);
  const empty = <p className="sub">{t('ca.sections.empty')}</p>;

  return (
    <div className="grid2 lb-ca-sections" aria-label={t('ca.sections.title')} data-testid="home-sections" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(280px,100%),1fr))' }}>
      <section className="card" aria-labelledby="ca-sec-forme" data-testid="sec-waiting-for-you">
        <div className="lbl" id="ca-sec-forme">{t('ca.sections.forYou', { count: waitingForYou.length })}</div>
        {waitingForYou.length === 0 ? empty : waitingForYou.slice(0, SHOWN).map(waRow)}
        {more(waitingForYou.length)}
        {waitingForYou.length > 0 && <span className="sub">{t('ca.sections.forYouNote')}</span>}
      </section>
      <section className="card" aria-labelledby="ca-sec-missed" data-testid="sec-missed-calls">
        <div className="lbl" id="ca-sec-missed">{t('ca.sections.missed', { count: missedCount })}</div>
        {missedCount === 0 && empty}
        {missed.slice(0, SHOWN).map(itemRow)}
        {newCallers.slice(0, Math.max(0, SHOWN - missed.length)).map((c) => (
          <Link key={c.callbackTaskId} className="qc" to={`${to('CA17b-UnknownCaller')}?task=${encodeURIComponent(c.callbackTaskId)}`}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="nm">{t('ca.newCallers.row', { phone: c.maskedPhone })}</div>
            </div>
            <span className="tag tn">{t('ca.newCallers.when', { time: whenShort(c.lastCalledAt, now, t) })}</span>
          </Link>
        ))}
        {more(missedCount)}
      </section>
      <section className="card" aria-labelledby="ca-sec-wa" data-testid="sec-whatsapp-waiting">
        <div className="lbl" id="ca-sec-wa">{t('ca.sections.whatsappWaiting', { count: waiting.length })}</div>
        {waiting.length === 0 ? empty : waiting.slice(0, SHOWN).map(waRow)}
        {more(waiting.length)}
      </section>
      <section className="card" aria-labelledby="ca-sec-signups" data-testid="sec-app-signups">
        <div className="lbl" id="ca-sec-signups">{t('ca.sections.signups', { count: signups.length })}</div>
        {signups.length === 0 ? empty : signups.slice(0, SHOWN).map(itemRow)}
        {more(signups.length)}
      </section>
      <section className="card" aria-labelledby="ca-sec-followups" data-testid="sec-follow-ups">
        <div className="lbl" id="ca-sec-followups">{t('ca.sections.followUps', { count: followUps.length })}</div>
        {followUps.length === 0 ? empty : followUps.slice(0, SHOWN).map(itemRow)}
        {more(followUps.length)}
      </section>
    </div>
  );
}
