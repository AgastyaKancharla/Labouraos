import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import { scoreboardText as sb, type ScoreboardKey } from '../../../i18n/scoreboard';
import { api } from '../../../lib/api/client';
import { formatDateTimeIST } from '../../../lib/format/date';
import { customPeriod, periodFor, periodRangeLabel } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { humanize } from '../_kit/kit';
import type { ContactChannel, ContactList, ContactRow } from '../Main/scoreboardTypes';

/**
 * The people behind a number of "People who contacted us" (owner, 27 Dec 2026, B09): Home's lines and the Reports table open this
 * page with the days and the filter in the address (?from=&to=&channel=&novelty=&state=&reach=&step=). The server lists with the
 * same function that counts, so the number you tapped is the number of rows here. Counts of people only: no rupees.
 */
const FILTERS = ['channel', 'novelty', 'state', 'reach', 'step'] as const;
const CHANNEL_WORD: Record<ContactChannel, ScoreboardKey> = { whatsapp: 'sb9.whatsapp', call: 'sb9.call', both: 'sb9.both', picked_up_only: 'sb9.pickedUpOnly' };

/** What the filter says in words, for the heading. */
function filterWords(params: URLSearchParams): string {
  const parts: string[] = [];
  const channel = params.get('channel');
  if (channel) parts.push(sb(CHANNEL_WORD[channel as ContactChannel] ?? 'sb9.listTitleAll'));
  const novelty = params.get('novelty');
  if (novelty) parts.push(sb(novelty === 'new' ? 'sb9.new' : 'sb9.cameBefore'));
  const state = params.get('state');
  if (state) parts.push(sb(state === 'answered' ? 'sb9.answered' : 'sb9.waiting'));
  const reach = params.get('reach');
  if (reach) parts.push(sb(`sb9.reach.${reach}` as ScoreboardKey));
  const step = params.get('step');
  if (step) parts.push(step === 'paid' ? sb('sb9.colPaidFirst') : sb('sb9.colRegistered'));
  return parts.join(' · ');
}

export default function CeoContacted() {
  const t = useT();
  const to = useScreenPath();
  const now = useNow(60_000);
  const [params, setParams] = useSearchParams();
  const today = periodFor('today', now);
  const from = params.get('from') ?? today.from;
  const last = params.get('to') ?? from;
  const period = customPeriod(from, last);
  const query = useMemo(() => {
    const q: Record<string, string> = { from: period.from, to: period.to };
    for (const key of FILTERS) {
      const v = params.get(key);
      if (v) q[key] = v;
    }
    return q;
  }, [params, period.from, period.to]);
  const list = useQuery({ queryKey: ['ceo-contacted', query], queryFn: () => api.get<ContactList>('/ceo/scoreboard/contacts', { query }) });
  const what = filterWords(params);
  const rows = list.data?.people ?? [];

  const linkOf = (r: ContactRow): string | null => {
    if (r.record) return r.record.type === 'job_seeker' ? to('PP-Person', { id: r.record.id }) : to('PP-Business', { id: r.record.id });
    return r.phone ? `${to('PP-Phone')}?phone=${encodeURIComponent(r.phone)}` : null;
  };

  return (
    <div className="lb-page" data-testid="ceo-contacted">
      <TopBar
        title={t('screen.C-Contacted')}
        subtitle={what ? sb('sb9.listTitleFor', { what }) : sb('sb9.listTitleAll')}
        period={period}
        onPeriodChange={(p) => {
          const next = new URLSearchParams(params);
          next.set('from', p.from);
          next.set('to', p.to);
          setParams(next);
        }}
      />
      <p>
        <Link to={to('Main')}>{sb('sb9.back')}</Link>
      </p>
      {list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <SkeletonCard height={220} />
      ) : (
        <Card flush>
          <p className="ceo-sub" style={{ padding: '8px 16px' }} data-testid="contacted-count" data-count={list.data.count}>
            {sb('sb9.listIntro', { count: list.data.count, range: periodRangeLabel(period) })}
          </p>
          <div className="scrollx">
            <table>
              <caption className="sr-only">{sb('sb9.listTitleAll')}</caption>
              <thead>
                <tr>
                  <th scope="col">{sb('sb9.colWho')}</th>
                  <th scope="col">{sb('sb9.colHow')}</th>
                  <th scope="col">{sb('sb9.colFirst')}</th>
                  <th scope="col">{sb('sb9.colWhen')}</th>
                  <th scope="col">{sb('sb9.colNew')}</th>
                  <th scope="col">{sb('sb9.colState')}</th>
                  <th scope="col">{sb('sb9.colTold')}</th>
                  <th scope="col">{sb('sb9.colPaid')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const href = linkOf(r);
                  const who = (
                    <>
                      {r.name ?? sb('sb9.noName')}
                      <br />
                      <span className="ceo-sub">{r.phone ?? sb('sb9.unreadable')}</span>
                    </>
                  );
                  return (
                    <tr key={r.id} data-testid="contacted-row">
                      <td>{href ? <Link to={href}>{who}</Link> : who}</td>
                      <td>{sb(CHANNEL_WORD[r.channel])}</td>
                      <td>{sb(`sb9.reach.${r.firstReach}` as ScoreboardKey)}</td>
                      <td>{formatDateTimeIST(r.firstAt)}</td>
                      <td>{r.isNew ? sb('sb9.yesNew') : sb('sb9.yesBefore')}</td>
                      <td>{r.answered ? sb('sb9.yes') : sb('sb9.no')}</td>
                      <td>{r.told === 'no_record' ? sb('sb9.noRecord') : r.told === 'unknown' ? sb('sb9.told.unknown') : humanize(r.told)}</td>
                      <td>{r.paid ? sb('sb9.yes') : sb('sb9.no')}</td>
                    </tr>
                  );
                })}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="ceo-sub">
                      {sb('sb9.listNone')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
