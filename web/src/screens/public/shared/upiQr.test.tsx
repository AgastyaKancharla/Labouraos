import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { I18nProvider } from '../../../i18n/I18nProvider';
import { UpiQr, upiIdOf } from './ui';

/** Owner, 18 Dec 2026: if a UPI app refuses the Pay button, save the QR (scan from gallery) or pay to the UPI ID. */
describe('UpiQr ways round', () => {
  it('reads the UPI ID out of the pay link', () => {
    expect(upiIdOf('upi://pay?ver=01&mode=01&pa=laboura1802%40aubiz&pn=LABOURA&mc=5963&am=499.00')).toBe('laboura1802@aubiz');
    expect(upiIdOf('upi://pay?pn=x')).toBeNull();
    expect(upiIdOf(undefined)).toBeNull();
  });

  it('shows "Save QR to phone" and "Copy UPI ID" under the QR', () => {
    render(
      <I18nProvider>
        <UpiQr svg='<svg xmlns="http://www.w3.org/2000/svg"></svg>' payeeName="LABOURA" reference="PAY-1" upiUri="upi://pay?pa=laboura1802%40aubiz&am=499.00" />
      </I18nProvider>,
    );
    expect(screen.getByRole('button', { name: 'Save QR to phone' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy UPI ID: laboura1802@aubiz' })).toBeInTheDocument();
    expect(screen.getByText(/scan it from the gallery/)).toBeInTheDocument();
  });
});
