import { renderReceiptPage } from './receipt-page';

describe('Receipt page opened from the SMS link', () => {
  it('shows "received" only for money the bank confirmed', () => {
    const received = renderReceiptPage({
      paymentCode: 'PAY-00042', amountPaise: 49900, status: 'succeeded', confirmedAt: new Date('2026-11-09T05:50:00Z'), type: 'activation',
    });
    expect(received).toContain('₹499');
    expect(received).toContain('Received by the bank');
    expect(received).toContain('no GST added');
    const pending = renderReceiptPage({ paymentCode: 'PAY-00043', amountPaise: 49900, status: 'pending', confirmedAt: null, type: 'activation' });
    expect(pending).toContain('Not received yet');
    expect(pending).not.toContain('Received by the bank');
  });

  it('an interview fee from the app says so, with GST inside it, and an older registration keeps its words', () => {
    const base = { paymentCode: 'PAY-00044', amountPaise: 49900, status: 'succeeded', confirmedAt: new Date('2026-12-26T05:50:00Z') };
    const fee = renderReceiptPage({ ...base, type: 'activation', forInterviews: true });
    expect(fee).toContain('Interview fee, for up to 3 interviews · ₹499, GST included');
    expect(fee).not.toContain('registration');
    expect(renderReceiptPage({ ...base, type: 'activation' })).toContain('Laboura registration · ₹499 · no GST added');
    expect(renderReceiptPage({ ...base, type: 'position_fee' })).toContain('Interview fee for a position');
  });

  // 7 Dec: a proper receipt with who paid, how, the company and "Print or save as PDF".
  it('shows who paid, what for, how, the bank reference tail, the company details and a print button', () => {
    const html = renderReceiptPage({
      paymentCode: 'PAY-00021', amountPaise: 49900, status: 'succeeded', confirmedAt: new Date('2026-12-06T18:55:00Z'), type: 'activation',
      payerName: 'Anil <b>Kumar</b>', payerCode: 'JS-00015', payerPhoneMasked: '******3531', method: 'upi_direct', bankReferenceLast4: '0021',
      company: { legalName: 'LABOURA Private Limited', registeredOffice: 'JP Nagar, Bengaluru', cin: 'U00000KA2026PTC000000', gstin: null, supportLine: 'Questions: 9000000000' },
    });
    expect(html).toContain('Receipt no.');
    expect(html).toContain('PAY-00021');
    expect(html).toContain('JS-00015');
    expect(html).toContain('******3531');
    expect(html).toContain('UPI');
    expect(html).toContain('…0021');
    expect(html).toContain('LABOURA Private Limited');
    expect(html).toContain('CIN U00000KA2026PTC000000');
    expect(html).not.toContain('GSTIN');
    expect(html).toContain('Print or save as PDF');
    // Nothing typed by a person is let through as markup.
    expect(html).toContain('Anil &lt;b&gt;Kumar&lt;/b&gt;');
    expect(html).not.toContain('<b>Kumar</b>');
  });
});
