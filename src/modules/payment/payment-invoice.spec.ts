import { buildPaymentInvoice, paymentHasInvoice, PaymentInvoiceSource } from './payment-invoice';
import { isValidPaymentInvoiceToken, paymentInvoicePath, paymentInvoiceToken } from './payment-invoice-link';
import { isValidReceiptToken, receiptToken } from './receipt-link';
import { isValidBypassInvoiceToken } from '../bypass-charge/bypass-invoice-link';
import { renderInvoicePage } from '../placement/invoice-page';

const business = { id: 'b1', code: 'BZ-00001', name: 'Shop <One>', gstNumber: null, address: '1 Main Rd', city: 'Bengaluru' };
const payment = (over: Partial<PaymentInvoiceSource> = {}): PaymentInvoiceSource => ({
  type: 'first_hire_fee', amount: 58_882, invoiceCode: 'INV-00007', invoiceFeePaise: 49_900, invoiceGstPaise: 8_982,
  confirmedAt: new Date('2026-12-04T06:00:00Z'), paidAt: null, createdAt: new Date('2026-12-03T06:00:00Z'), business, ...over,
});

describe('first-hire payment invoice (tax invoice page)', () => {
  it('prints fee, half CGST and half SGST that add up to what was paid', () => {
    const invoice = buildPaymentInvoice(payment(), { gstPercent: 18, companyGstin: '29ABCDE1234F1Z5' });
    const line = invoice.lineItems[0]!;
    expect(line.baseAmountPaise).toBe(49_900);
    expect(line.taxRatePercent).toBe(18);
    expect(line.cgstAmountPaise + line.sgstAmountPaise).toBe(8_982);
    expect(invoice.summary.totalAmountPaise).toBe(58_882);
    expect(invoice.invoiceNumber).toBe('INV-00007');
    const html = renderInvoicePage(invoice);
    expect(html).toContain('Tax invoice');
    expect(html).toContain('GSTIN 29ABCDE1234F1Z5');
    expect(html).toContain('Shop &lt;One&gt;');
    expect(html).toContain('CGST 9%');
  });

  it('before GST is on it is a plain invoice with no tax lines and no GSTIN', () => {
    const invoice = buildPaymentInvoice(payment({ amount: 49_900, invoiceGstPaise: 0 }), { gstPercent: 0 });
    const html = renderInvoicePage(invoice);
    expect(html).toContain('<h1>Invoice</h1>');
    expect(html).not.toContain('CGST');
    expect(html).not.toContain('GSTIN_PENDING');
    expect(invoice.summary.totalAmountPaise).toBe(49_900);
  });

  it('a guarantee upgrade is invoiced on its own; payments without an invoice number open nothing', () => {
    expect(buildPaymentInvoice(payment({ type: 'guarantee_upgrade' }), { gstPercent: 18 }).lineItems[0]!.description).toContain('guarantee');
    expect(paymentHasInvoice(payment({ invoiceCode: null }))).toBe(false);
    expect(paymentHasInvoice(payment({ type: 'placement_fee' }))).toBe(false);
    expect(paymentHasInvoice(payment({ business: null }))).toBe(false);
    expect(() => buildPaymentInvoice(payment({ invoiceCode: null }), { gstPercent: 18 })).toThrow();
  });

  it('the link token opens only that payment\'s invoice, expires, and no other token opens it', () => {
    const now = new Date('2026-12-04T06:00:00Z');
    const token = paymentInvoiceToken('p1', now);
    expect(isValidPaymentInvoiceToken('p1', token, now)).toBe(true);
    expect(isValidPaymentInvoiceToken('p2', token, now)).toBe(false);
    expect(isValidPaymentInvoiceToken('p1', token, new Date('2027-12-04T06:00:00Z'))).toBe(false);
    expect(isValidPaymentInvoiceToken('p1', receiptToken('p1', now), now)).toBe(false);
    expect(isValidReceiptToken('p1', token, now)).toBe(false);
    expect(isValidBypassInvoiceToken('p1', token, now)).toBe(false);
    expect(paymentInvoicePath('p1', now)).toMatch(/^\/payments\/p1\/invoice\?token=/);
  });
});
