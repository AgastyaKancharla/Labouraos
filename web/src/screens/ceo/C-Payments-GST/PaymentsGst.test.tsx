import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import PaymentsGst from '.';

const NOW = new Date('2026-11-11T06:30:00Z');
const common = { 'GET /login-codes/pending': [], 'GET /review-flags': [], 'GET /refunds/due': [] };

describe('C-Payments-GST (money totals audit, 4 Dec 2026)', () => {
  it('shows the GST to pay as FN-Tax does: refunds do not reduce it, paid no-bypass charges are in it', async () => {
    mockApi({
      ...common,
      'GET /ceo/payments/gst': {
        rows: [
          { id: 'pl1', code: 'PL-1', invoiceCode: 'INV-00001', business: { id: 'b1', code: 'BZ-1', name: 'Green Leaf Café' }, gstin: null, feePaise: 300000, gstPaise: 54000, totalPaise: 354000, paidAt: '2026-11-05T06:00:00Z', status: 'refunded' },
          { id: 'pl2', code: 'PL-2', invoiceCode: 'INV-00002', business: { id: 'b1', code: 'BZ-1', name: 'Green Leaf Café' }, gstin: null, feePaise: 200000, gstPaise: 36000, totalPaise: 236000, paidAt: '2026-11-06T06:00:00Z', status: 'paid' },
        ],
        total: 2,
        page: 1,
        pageSize: 25,
        summary: { collectedPaise: 90000, bypassGstPaise: 20250, bypassInvoices: 1, toPayPaise: 110250, creditNotes: 1, refundedFeePaise: 300000, invoices: 2, due: { gstr1: '2026-12-11', gstr3b: '2026-12-20' } },
      },
    });
    signInAs('ceo');
    renderScreen(<PaymentsGst />, { portal: 'ceo', path: '/ceo/payments/gst', now: NOW });
    expect(await screen.findByText('INV-00001')).toBeInTheDocument();
    expect(screen.getByText('GST on these invoices')).toBeInTheDocument();
    expect(screen.getByText('₹900')).toBeInTheDocument();
    expect(screen.getByText('GST to pay')).toBeInTheDocument();
    expect(screen.getByText('₹1,102.50')).toBeInTheDocument();
    expect(screen.getByText(/incl\. ₹202\.50 on 1 no-bypass charge · 1 business refund: fee only, GST still owed/)).toBeInTheDocument();
    // No "after credit notes" figure any more, and the column does not claim a fixed 18%.
    expect(screen.queryByText(/To pay after/)).toBeNull();
    expect(screen.queryByText('GST 18%')).toBeNull();
    // A refunded fee has no credit note yet: the row says so (Codex review on PR #260).
    expect(screen.getByText('Refunded · GST still owed')).toBeInTheDocument();
    expect(screen.queryByText(/credit note/i)).toBeNull();
  });

  it('counts the first-hire invoices (the business ₹499, a guarantee added later) in the GST to pay (owner, 4 Dec 2026)', async () => {
    mockApi({
      ...common,
      'GET /ceo/payments/gst': {
        rows: [],
        total: 0,
        page: 1,
        pageSize: 25,
        summary: { collectedPaise: 0, bypassGstPaise: 0, bypassInvoices: 0, firstHireGstPaise: 8982, firstHireInvoices: 1, guaranteeGstPaise: 45018, guaranteeInvoices: 1, toPayPaise: 54000, creditNotes: 0, refundedFeePaise: 0, invoices: 0, due: { gstr1: '2026-12-11', gstr3b: '2026-12-20' } },
      },
    });
    signInAs('ceo');
    renderScreen(<PaymentsGst />, { portal: 'ceo', path: '/ceo/payments/gst', now: NOW });
    // C2-31: the ₹499 and the guarantee-added invoices are named apart, as the rows are.
    expect(await screen.findByText('incl. ₹89.82 on 1 ₹499 first-hire invoice · incl. ₹450.18 on 1 guarantee-added invoice')).toBeInTheDocument();
  });
});
