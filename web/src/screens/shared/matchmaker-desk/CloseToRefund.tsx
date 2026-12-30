import { useState } from 'react';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { formatDayMonthIST } from '../../../lib/format/date';
import { useCloseToRefund } from './api';
import { matchesText, type Filters } from './filters';
import { FindBox } from './FindBox';
import { BusinessName, Chat, MatchCallButton, ProfileLink, useRecordLinks } from './parts';

const left = (n: number) => (n === 1 ? '1 day left' : `${n} days left`);

/** Tab 3: paid businesses (15 days) and paid job seekers (30 days), fewest days first. No amounts. */
export function CloseToRefundTab({ filters, onBusiness }: { filters: Filters; onBusiness: (id: string) => void }) {
  const q = useCloseToRefund();
  const links = useRecordLinks();
  const [find, setFind] = useState('');
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <SkeletonCard height={300} />;
  const businesses = q.data.businesses.filter((b) => matchesText(filters.search, b.name, b.code) && matchesText(find, b.name, b.code));
  const seekers = q.data.jobSeekers.filter((s) => matchesText(filters.search, s.name, s.code) && matchesText(find, s.name, s.code, s.area));
  return (
    <>
    <div className="md-findhead">
      <FindBox label="Find in close to refund" placeholder="Name, code or area" value={find} onChange={setFind} />
    </div>
    <div className="md-two">
      <section className="md-box" aria-label="Businesses close to refund">
        <h3 className="md-h3">Businesses · 15 days · {businesses.length}</h3>
        {businesses.length === 0 && <p className="sub">None.</p>}
        {businesses.map((b) => (
          <article key={b.id} className="md-card" aria-label={b.name}>
            <div className="md-head"><b><BusinessName business={b} /></b><span className={`md-pill md-${b.daysLeft <= 7 ? 'r' : 'a'}`}>{left(b.daysLeft)}</span></div>
            <p className="sub">{b.code} · paid {formatDayMonthIST(b.paidAt)} · {b.work.length ? b.work.map((w) => `${w.trade} ×${w.headcount}${w.confirmed ? '' : ' (not confirmed)'}`).join(', ') : 'no open vacancy'}</p>
            <div className="md-actions">
              {b.openVacancies > 0 ? (
                <button type="button" className="btn bs" onClick={() => onBusiness(b.id)}>Open in Call owners</button>
              ) : (
                <>
                  <MatchCallButton subjectType="business" subjectId={b.id} relatedId={b.id} label="Call owner" place={{ tab: 'refund' }} />
                  <Chat kind="business" id={b.id} />
                </>
              )}
              <ProfileLink to={links.business(b.code)} label="Business →" />
            </div>
          </article>
        ))}
      </section>
      <section className="md-box" aria-label="Job seekers close to refund">
        <h3 className="md-h3">Paid job seekers · 30 days · {seekers.length}</h3>
        {seekers.length === 0 && <p className="sub">None.</p>}
        {seekers.map((s) => (
          <article key={s.id} className="md-card" aria-label={s.name}>
            <div className="md-head"><b>{s.name}</b><span className={`md-pill md-${s.daysLeft <= 7 ? 'r' : 'g'}`}>{left(s.daysLeft)}</span></div>
            <p className="sub">{s.code} · {s.trades.join(', ')}{s.area ? ` · ${s.area}` : ''} · {s.hasVacancy ? 'there is a vacancy of this work' : 'no vacancy of this work → tell the field team'}</p>
            <div className="md-actions">
              <Chat kind="job_seeker" id={s.id} />
              <ProfileLink to={links.seeker(s.code)} label="Profile →" />
            </div>
          </article>
        ))}
      </section>
    </div>
    </>
  );
}
