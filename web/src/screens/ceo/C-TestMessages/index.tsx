import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DataTable, type Column } from '../../../components/DataTable';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { formatDateTimeIST } from '../../../lib/format/date';
import { humanize } from '../_kit/kit';
import { SearchSelect } from '../../../components/fields/SearchSelect';

/**
 * Test messages (test site only, 4 Dec 2026): every message the pretend WhatsApp / SMS sender
 * "sent" — also the ones jobs send by themselves, like the owner's result request at the end of
 * an interview — newest first, with "Open link" for each link in it. CEO only; the API answers
 * 404 when the server is not in test mode (and the menu hides this screen).
 *
 * Safety list (5 Dec 2026, TEST_SAFE_RECIPIENTS): with real WhatsApp / calls on the test site, a
 * message, code or call to a number not on the list is not sent; it shows here marked
 * "held: not on the safety list", and the screen says how many numbers are on the list.
 */
interface Row {
  id: string;
  at: string;
  channel: string;
  template: string;
  recipientLast4: string | null;
  subject: { type: string; id: string; code: string | null };
  related: { type: string; id: string | null; code: string | null } | null;
  variables: Record<string, unknown>;
  links: { name: string; url: string }[];
  /** "held: not on the safety list" when the safety list held it back; else null. */
  held?: string | null;
}
interface Response {
  safetyList?: { on: boolean; numbers: number };
  templates: string[];
  rows: Row[];
}

const CHANNELS: Record<string, string> = { sms: 'SMS', whatsapp: 'WhatsApp', otp: 'Code (OTP)', call: 'Call' };

function record(r: Row): string {
  const parts = [r.subject.code ?? humanize(r.subject.type)];
  if (r.related && r.related.code && r.related.code !== r.subject.code) parts.push(r.related.code);
  return parts.join(' · ');
}

export default function TestMessages() {
  const [template, setTemplate] = useState('');
  const [code, setCode] = useState('');
  const query = useQuery({
    queryKey: ['ceo', 'test-messages', template, code.trim()],
    queryFn: () => api.get<Response>('/ceo/test-messages', { query: { template: template || undefined, code: code.trim() || undefined } }),
    refetchInterval: 15_000,
    retry: false,
  });
  const notTestMode = isApiError(query.error) && query.error.status === 404;

  const columns: Column<Row>[] = [
    { key: 'at', header: 'Sent', cell: (r) => formatDateTimeIST(r.at), csv: (r) => r.at },
    {
      key: 'template',
      header: 'Message',
      cell: (r) => (
        <div>
          <div style={{ fontWeight: 600 }}>{r.template}</div>
          <div className="ceo-cell-sub">{CHANNELS[r.channel] ?? r.channel}</div>
          {r.held ? <div className="ceo-cell-sub" style={{ color: 'var(--amber)', fontWeight: 600 }} data-testid="test-message-held">{r.held}</div> : null}
        </div>
      ),
      csv: (r) => (r.held ? `${r.template} (${r.held})` : r.template),
    },
    { key: 'to', header: 'To', cell: (r) => (r.recipientLast4 ? `••••${r.recipientLast4}` : '—'), csv: (r) => r.recipientLast4 },
    { key: 'record', header: 'Record', cell: record, csv: record },
    {
      key: 'details',
      header: 'Details',
      hideOnPhone: true,
      cell: (r) => Object.entries(r.variables).filter(([, v]) => !r.links.some((l) => l.url === v)).map(([k, v]) => `${k}: ${String(v)}`).join(' · ') || '—',
    },
    {
      key: 'links',
      header: '',
      cell: (r) => (
        <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
          {r.links.map((l, i) => (
            <a key={`${l.name}-${i}`} className="btn2 p" href={l.url} target="_blank" rel="noopener noreferrer" data-testid="test-message-link">
              {r.links.length > 1 ? `Open ${l.name}` : 'Open link'}
            </a>
          ))}
        </span>
      ),
    },
  ];

  return (
    <div className="lb-page">
      <TopBar title="Test messages" subtitle="Test site only: every WhatsApp and SMS the pretend sender sent in the last 7 days, and everything the safety list held back, newest first. Open a link to act as the person." />
      {query.data?.safetyList?.on ? (
        <div className="panel" style={{ padding: '10px 18px', marginBottom: 10 }} data-testid="safety-list-on">
          Safety list on: {query.data.safetyList.numbers} {query.data.safetyList.numbers === 1 ? 'number' : 'numbers'}. Real WhatsApp, SMS, codes and calls go only to them; the rest are held and shown here.
        </div>
      ) : null}
      {notTestMode ? (
        <div className="panel" style={{ padding: 18 }} data-testid="not-test-mode">This screen works only on the test site.</div>
      ) : (
        <div className="panel" style={{ padding: '6px 18px 14px' }}>
          <DataTable
            columns={columns}
            rows={query.data?.rows}
            rowKey={(r) => r.id}
            caption="Messages sent in test mode"
            loading={query.isPending}
            error={query.error}
            onRetry={() => void query.refetch()}
            emptyTitle="No test messages match."
            toolbar={
              <span style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
                <SearchSelect aria-label="Message template" value={template} onChange={(e) => setTemplate(e.target.value)}>
                  <option value="">All messages</option>
                  {(query.data?.templates ?? []).map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </SearchSelect>
                <input aria-label="Record code" placeholder="JS-, BZ- or interview code" value={code} onChange={(e) => setCode(e.target.value)} />
              </span>
            }
          />
        </div>
      )}
    </div>
  );
}
