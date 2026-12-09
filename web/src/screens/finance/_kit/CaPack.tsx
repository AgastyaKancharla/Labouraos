import { useState } from 'react';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { useToast } from '../../../components/Toast';
import { apiBlob } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { MonthPicker, monthName, previousMonthKey } from '../../ceo/_kit/month';
import { ServerDownload } from './download';
import { Note } from './kit';
import { istMonthKey } from './payroll';

/**
 * The month-end pack for the CA (Finance and the CEO): pick a month, download the invoices as one ZIP of
 * PDFs and the sheets, then put them in the shared Google Drive folder. Nothing is sent from here. Every
 * download is logged by the server (finance.ca_pack_downloaded).
 */
export function CaPackCard({ now }: { now: Date }) {
  const thisMonth = istMonthKey(now);
  const [month, setMonth] = useState(() => previousMonthKey(`${thisMonth}-01`));
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const zipName = `invoices-${month}.zip`;
  const sheets = [
    { key: 'register', title: 'Invoices register', what: 'Every invoice with the CGST / SGST / IGST split', path: '/finance/ca-pack/invoices-register.csv', file: `invoices-register-${month}.csv` },
    { key: 'receipts', title: 'Receipts and bank credits', what: 'Each payment received, matched to its bank credit, and credits not matched', path: '/finance/ca-pack/receipts.csv', file: `receipts-bank-match-${month}.csv` },
    { key: 'refunds', title: 'Refunds and credit notes', what: 'Refunds paid, the invoice each is against, and the credit note position', path: '/finance/ca-pack/refunds.csv', file: `refunds-credit-notes-${month}.csv` },
    { key: 'payouts', title: 'Referral payouts and rewards', what: 'Paid to referral partners and job seekers', path: '/finance/ca-pack/payouts.csv', file: `payouts-${month}.csv` },
  ];
  const downloadZip = async () => {
    setBusy(true);
    try {
      const blob = await apiBlob(`/finance/ca-pack/invoices.zip?month=${encodeURIComponent(month)}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = zipName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      toast.success(`${zipName} downloaded`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'The download failed. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Month-end pack for the CA">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <MonthPicker value={month} onChange={setMonth} label="Month for the pack" max={thisMonth} />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <Button onClick={() => void downloadZip()} loading={busy}>Download all invoices (ZIP of PDFs)</Button>
          <span>Every invoice issued in {monthName(month)}, one PDF each, with the register inside.</span>
        </div>
        <table>
          <caption className="sr-only">Sheets for the CA</caption>
          <thead>
            <tr>
              <th scope="col">Sheet</th>
              <th scope="col">What's in it</th>
              <th scope="col" />
            </tr>
          </thead>
          <tbody>
            {sheets.map((f) => (
              <tr key={f.key}>
                <td className="fin-strong">{f.title}</td>
                <td>{f.what}</td>
                <td style={{ textAlign: 'right' }}>
                  <ServerDownload label="Download" size="compact" path={f.path} query={{ month }} filename={f.file} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Note>Save these in the shared Google Drive folder for the CA · nothing is emailed from here · each download is logged · a business refund has no credit note yet: the sheet says so until the CA confirms the GST treatment</Note>
      </div>
    </Card>
  );
}
