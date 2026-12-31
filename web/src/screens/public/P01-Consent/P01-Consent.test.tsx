import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { hi } from '../../../i18n/hiConsentShort';
import { kn } from '../../../i18n/kn';
import { apiError, mockApi, renderScreen } from '../../../test/utils';
import { legalDocument, openStatus, TOKEN, verifiedInThisTab } from '../shared/testData';
import type { ConsentInShort } from '../shared/api';
import Consent from './index';

const render = () => renderScreen(<Consent />, { portal: 'public', path: `/p/register/${TOKEN}/consent`, route: '/p/register/:token/consent' });

/** Not today's real prices on purpose: the box must show what the server sends. */
const NUMBERS: ConsentInShort = { kind: 'first_part', feePaise: 64900, firstPartPaise: 14900, secondPartPaise: 50000, guaranteeDays: 45, offerReplyHours: 36 };

/** The end of the terms is not on screen until the returned function says so. */
function holdTheEnd() {
  let fire: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
        fire = cb;
      }
      observe() {}
      disconnect() {}
    },
  );
  return () => act(() => fire?.([{ isIntersecting: true }]));
}

describe('P01-Consent', () => {
  it('never pre-ticks a box, needs all five required ones, and saves each purpose with the language', async () => {
    verifiedInThisTab();
    const api = mockApi({
      [`GET /registration/${TOKEN}/status`]: openStatus(),
      'GET /legal/documents/job_seeker_terms': legalDocument(),
      'POST /consent/submit': { success: true },
    });
    render();
    expect(await screen.findByRole('heading', { name: 'Your permission' })).toBeInTheDocument();
    // Job Seeker Terms: "In short" first, then the full text open in a scrolling box (7 Dec; no tap needed).
    expect(screen.getByTestId('legal-in-short')).toHaveTextContent('₹499');
    expect(screen.getByTestId('legal-full')).toBeInTheDocument();
    expect(screen.queryByText('Read the full terms')).not.toBeInTheDocument();
    expect(api.calls('GET /legal/documents/job_seeker_terms')[0]!.query.get('lang')).toBe('en');
    expect(screen.getByText('Step 1 of 4 · Consent')).toBeInTheDocument();
    // Notice 1.3 (rev 211): the line above the ticks, word for word.
    expect(screen.getByTestId('consent-notice')).toHaveTextContent('Your 30 days start only after your government ID is verified. Until then your registration is paused.');
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(6);
    boxes.forEach((box) => expect(box).not.toBeChecked());
    expect(screen.getByRole('checkbox', { name: /Record calls/ })).toBeInTheDocument();
    const agree = screen.getByRole('button', { name: 'I agree — continue' });
    expect(agree).toBeDisabled();
    for (const name of [/Match me to jobs/, /Share my profile/, /Record calls/, /Check my ID/]) {
      await userEvent.click(screen.getByRole('checkbox', { name }));
    }
    expect(agree).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: /Job updates/ }));
    expect(agree).toBeEnabled();
    await userEvent.click(agree);
    expect(api.calls('POST /consent/submit')[0]!.body).toEqual({
      token: TOKEN,
      otpRequestId: 'req-1',
      purposes: ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'job_updates'],
      language: 'en',
      // The hash of the terms text the page showed (the server refuses a text that changed meanwhile).
      textHash: 'abc',
    });
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
  });

  it('in Kannada: Kannada words and the meaning of each box, over the official English; the record language stays English', async () => {
    localStorage.setItem('laboura_link_lang', 'kn');
    try {
      verifiedInThisTab();
      const api = mockApi({
        [`GET /registration/${TOKEN}/status`]: openStatus(),
        'GET /legal/documents/job_seeker_terms': legalDocument(),
        'POST /consent/submit': { success: true },
      });
      render();
      expect(await screen.findByRole('heading', { name: 'ನಿಮ್ಮ ಅನುಮತಿ' })).toBeInTheDocument();
      expect(screen.getByTestId('kannada-terms-summary')).toHaveTextContent('ಇಂಗ್ಲಿಷ್ ಪಠ್ಯವೇ ಅಧಿಕೃತ');
      // The English text and the boxes' official words are still there.
      expect(screen.getByTestId('legal-in-short')).toHaveTextContent('₹499');
      expect(screen.getByTestId('consent-notice')).toHaveTextContent('Your 30 days start only after your government ID is verified.');
      expect(screen.getByTestId('kn-tick-job_matching')).toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: /Match me to jobs/ })).toBeInTheDocument();
      for (const name of [/Match me to jobs/, /Share my profile/, /Record calls/, /Check my ID/, /Job updates/]) {
        await userEvent.click(screen.getByRole('checkbox', { name }));
      }
      await userEvent.click(screen.getByRole('button', { name: 'ನಾನು ಒಪ್ಪುತ್ತೇನೆ — ಮುಂದೆ' }));
      expect(api.calls('POST /consent/submit')[0]!.body).toMatchObject({ language: 'en', textHash: 'abc' });
      expect(api.calls('GET /legal/documents/job_seeker_terms')[0]!.query.get('lang')).toBe('en');
    } finally {
      localStorage.removeItem('laboura_link_lang');
    }
  });

  // 7 Dec (owner): the boxes stay locked until the full terms have been read to the end.
  // 16 Dec (owner): the terms are part of the page, so the ticks unlock when the end of the terms comes on screen.
  it('locks the ticks until the end of the terms comes on screen', async () => {
    verifiedInThisTab();
    let fire: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
    const original = (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver;
    (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = class {
      constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
        fire = cb;
      }
      observe() {}
      disconnect() {}
    };
    try {
      mockApi({
        [`GET /registration/${TOKEN}/status`]: openStatus(),
        'GET /legal/documents/job_seeker_terms': legalDocument(),
      });
      render();
      expect(await screen.findByRole('heading', { name: 'Your permission' })).toBeInTheDocument();
      expect(screen.getByTestId('terms-scroll-hint')).toBeInTheDocument();
      // The terms are in the page, not in a box with its own scrollbar.
      expect(screen.getByTestId('legal-full')).toHaveClass('lb-pub-terms--open');
      screen.getAllByRole('checkbox').forEach((box) => expect(box).toBeDisabled());
      // The end of the terms is not on screen yet: still locked.
      act(() => fire?.([{ isIntersecting: false }]));
      screen.getAllByRole('checkbox').forEach((box) => expect(box).toBeDisabled());
      // The end of the terms comes on screen: unlocked.
      act(() => fire?.([{ isIntersecting: true }]));
      await waitFor(() => screen.getAllByRole('checkbox').forEach((box) => expect(box).toBeEnabled()));
      expect(screen.queryByTestId('terms-scroll-hint')).not.toBeInTheDocument();
    } finally {
      (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = original;
    }
  });

  it('an item he already gave on an earlier link is shown as given and not asked again; only the rest is sent (17 Nov)', async () => {
    verifiedInThisTab();
    const api = mockApi({
      [`GET /registration/${TOKEN}/status`]: openStatus({ consentGiven: ['job_matching', 'profile_sharing', 'aadhaar_verification', 'job_updates'] }),
      'GET /legal/documents/job_seeker_terms': legalDocument(),
      'POST /consent/submit': { success: true },
    });
    render();
    expect(await screen.findByTestId('consent-given-job_matching')).toHaveTextContent('Already given');
    expect(screen.getByText(/they are not asked again/)).toBeInTheDocument();
    // Only call recording (required) and promotions (optional) are asked.
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(2);
    expect(screen.queryByRole('checkbox', { name: /Match me to jobs/ })).toBeNull();
    const agree = screen.getByRole('button', { name: 'I agree — continue' });
    expect(agree).toBeDisabled();
    expect(screen.getByText('Tick the remaining required boxes to continue.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: /Record calls/ }));
    expect(agree).toBeEnabled();
    await userEvent.click(agree);
    expect(api.calls('POST /consent/submit')[0]!.body).toMatchObject({ purposes: ['call_recording'] });
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
  });

  it('sends him back to the start for a fresh code when his code has lapsed', async () => {
    verifiedInThisTab();
    mockApi({ [`GET /registration/${TOKEN}/status`]: { otpRequired: true, maskedPhone: '******2345', language: null, registrationComplete: false } });
    render();
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
    expect(sessionStorage.getItem(`laboura_reg_otp:${TOKEN}`)).toBeNull();
  });

  it('shows a failed save', async () => {
    verifiedInThisTab();
    mockApi({
      [`GET /registration/${TOKEN}/status`]: openStatus(),
      'GET /legal/documents/job_seeker_terms': legalDocument(),
      'POST /consent/submit': apiError(500, 'Internal server error'),
    });
    render();
    for (const box of await screen.findAllByRole('checkbox')) await userEvent.click(box);
    await userEvent.click(screen.getByRole('button', { name: 'I agree — continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side');
  });

  it('under 18 by his date of birth: registration stops at consent, before any payment (rev 211)', async () => {
    verifiedInThisTab();
    mockApi({
      [`GET /registration/${TOKEN}/status`]: openStatus({ stopped: 'under_18' }),
      'GET /legal/documents/job_seeker_terms': legalDocument(),
    });
    render();
    expect(await screen.findByText('Registration stops here.')).toBeInTheDocument();
    expect(screen.getByText(/No payment is taken/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'I agree — continue' })).not.toBeInTheDocument();
  });

  it('owner, 21 Dec 2026: a consent-only link shows no step count, and saving the consent moves on to where the fresh status says (not the selfie)', async () => {
    verifiedInThisTab();
    let saved = false;
    const api = mockApi({
      [`GET /registration/${TOKEN}/status`]: () =>
        saved
          ? openStatus({ currentStep: 'complete', steps: { consent: true, selfie: false, idCheck: false, payment: false }, paymentOnLink: false, selfieIdRequired: false, registered: true })
          : openStatus({ paymentOnLink: false, selfieIdRequired: false }),
      'GET /legal/documents/job_seeker_terms': legalDocument(),
      'POST /consent/submit': () => {
        saved = true;
        return { success: true };
      },
    });
    render();
    expect(await screen.findByRole('heading', { name: 'Your permission' })).toBeInTheDocument();
    // One step: nothing to count.
    expect(screen.queryByText(/Step 1 of/)).not.toBeInTheDocument();
    for (const box of screen.getAllByRole('checkbox').slice(0, 5)) await userEvent.click(box);
    await userEvent.click(screen.getByRole('button', { name: 'I agree — continue' }));
    expect(api.calls('POST /consent/submit')).toHaveLength(1);
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
  });

  it('owner, 21 Dec 2026: on a payment link with them off the bar says "Step 1 of 2"', async () => {
    verifiedInThisTab();
    mockApi({
      [`GET /registration/${TOKEN}/status`]: openStatus({ selfieIdRequired: false }),
      'GET /legal/documents/job_seeker_terms': legalDocument(),
    });
    render();
    expect(await screen.findByText('Step 1 of 2 · Consent')).toBeInTheDocument();
  });

  describe('the short box (30 Dec 2026)', () => {
    const open = (inShort: ConsentInShort | undefined = NUMBERS) => {
      verifiedInThisTab();
      const api = mockApi({
        [`GET /registration/${TOKEN}/status`]: openStatus({ inShort }),
        'GET /legal/documents/job_seeker_terms': legalDocument(),
        'POST /consent/submit': { success: true },
      });
      render();
      return api;
    };
    const lines = async () => within(await screen.findByTestId('consent-short')).getAllByRole('listitem').map((li) => li.textContent);

    it('stands before the terms, in six lines, with the amounts and days the server sent', async () => {
      open();
      const text = (await lines()).join('\n');
      expect(await lines()).toHaveLength(6);
      expect(text).toContain('Pay ₹149 now. Pay ₹500 only when your job is final');
      expect(text).toContain('Total ₹649');
      expect(text).toContain('No job through us in 45 days? You get back everything you paid.');
      expect(text).toContain('do not answer an offer in 36 hours');
      expect(text).toContain('Press “I agree — continue”.');
      expect(screen.getByRole('button', { name: 'I agree — continue' })).toBeInTheDocument();
      const box = screen.getByTestId('consent-short');
      for (const later of ['legal-in-short', 'legal-full']) {
        expect(box.compareDocumentPosition(screen.getByTestId(later)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      }
    });

    it.each([
      ['the free link', { ...NUMBERS, kind: 'consent_only' as const }, 'You pay nothing on this page. The fee is ₹649, paid later: all at once, or ₹149 first and ₹500 only when your job is final.'],
      ['the free link while the terms say "paid once"', { ...NUMBERS, kind: 'consent_only' as const, firstPartPaise: null, secondPartPaise: null }, 'You pay nothing on this page. The fee is ₹649, paid once, later.'],
      ['the full fee link', { ...NUMBERS, kind: 'full' as const }, 'Pay ₹649 now. That is the full fee.'],
      // The terms name no second part then, so the box names none either; what this link asks comes from its status.
      ['the first payment link while the terms say "paid once"', { ...NUMBERS, firstPartPaise: null, secondPartPaise: null }, 'The full fee is ₹649. This link asks you to pay ₹499 now.'],
    ])('%s: its own line about money', async (_name, inShort, expected) => {
      open(inShort);
      expect((await lines())[1]).toContain(expected);
    });

    it('is not there when the server sent no numbers', async () => {
      verifiedInThisTab();
      mockApi({ [`GET /registration/${TOKEN}/status`]: openStatus(), 'GET /legal/documents/job_seeker_terms': legalDocument() });
      render();
      expect(await screen.findByTestId('legal-full')).toBeInTheDocument();
      expect(screen.queryByTestId('consent-short')).not.toBeInTheDocument();
    });

    it('the switch of the page shows it in Kannada and Hindi; the terms and what is recorded stay English', async () => {
      const api = open();
      const box = await screen.findByTestId('consent-short');
      const terms = screen.getByTestId('legal-full').innerHTML;
      const inShort = screen.getByTestId('legal-in-short').innerHTML;
      const shown = () => within(screen.getByTestId('consent-short')).getByRole('heading').textContent;
      const pick = (lang: string) => userEvent.click(within(screen.getByTestId('language-switch')).getAllByRole('button').find((b) => b.lang === lang)!);
      expect(box).toHaveAttribute('lang', 'en');
      for (const [lang, words] of [['kn', kn], ['hi', hi]] as const) {
        await pick(lang);
        expect(screen.getByTestId('consent-short')).toHaveAttribute('lang', lang);
        expect(shown()).toBe(words['pub.short.title']);
        for (const amount of ['₹149', '₹500', '₹649', '45', '36']) expect(screen.getByTestId('consent-short')).toHaveTextContent(amount);
        expect(screen.getByTestId('legal-full').innerHTML).toBe(terms);
        expect(screen.getByTestId('legal-in-short').innerHTML).toBe(inShort);
        expect(localStorage.getItem('laboura_link_lang')).toBe(lang);
      }
      const boxes = screen.getAllByRole('checkbox');
      boxes.forEach((b) => expect(b).not.toBeChecked());
      for (const b of boxes.slice(0, 5)) await userEvent.click(b);
      await userEvent.click(screen.getByRole('button', { name: 'I agree — continue' }));
      expect(api.calls('POST /consent/submit')[0]!.body).toMatchObject({ language: 'en', textHash: 'abc' });
      expect(api.calls('GET /legal/documents/job_seeker_terms').map((c) => c.query.get('lang'))).toEqual(['en']);
    });

    it('starts in the phone language when none was picked, and in the picked one otherwise', async () => {
      const phone = vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['ta-IN', 'hi-IN', 'en-IN']);
      open();
      await waitFor(() => expect(screen.getByTestId('consent-short')).toHaveAttribute('lang', 'hi'));
      expect(localStorage.getItem('laboura_link_lang')).toBeNull();
      cleanup();
      localStorage.setItem('laboura_link_lang', 'kn');
      open();
      expect(await screen.findByTestId('consent-short')).toHaveAttribute('lang', 'kn');
      cleanup();
      localStorage.clear();
      phone.mockReturnValue(['fr-FR']);
      open();
      expect(await screen.findByTestId('consent-short')).toHaveAttribute('lang', 'en');
    });

    it('says how far he is while the terms scroll by; the ticks stay locked until the end itself is on screen, and nothing jumps there', async () => {
      const reachTheEnd = holdTheEnd();
      open();
      const terms = await screen.findByTestId('legal-full');
      let top = window.innerHeight;
      vi.spyOn(terms, 'getBoundingClientRect').mockImplementation(() => ({ top, height: 10_000 }) as DOMRect);
      const scrollTo = (seen: number) => {
        top = window.innerHeight - seen;
        fireEvent.scroll(window);
      };
      expect(screen.queryByTestId('terms-progress')).not.toBeInTheDocument();
      scrollTo(4_000);
      expect(screen.getByTestId('terms-progress')).toHaveTextContent('You are 40% there. Keep scrolling down.');
      scrollTo(20_000);
      expect(screen.getByTestId('terms-progress')).toHaveTextContent('99%');
      screen.getAllByRole('checkbox').forEach((b) => expect(b).toBeDisabled());
      // No button or link in the box or in the hint: a jump would unlock the ticks without the terms passing by.
      for (const id of ['consent-short', 'terms-progress']) {
        expect(within(screen.getByTestId(id)).queryByRole('button')).not.toBeInTheDocument();
        expect(within(screen.getByTestId(id)).queryByRole('link')).not.toBeInTheDocument();
      }
      reachTheEnd();
      await waitFor(() => screen.getAllByRole('checkbox').forEach((b) => expect(b).toBeEnabled()));
      screen.getAllByRole('checkbox').forEach((b) => expect(b).not.toBeChecked());
      expect(screen.queryByTestId('terms-progress')).not.toBeInTheDocument();
    });
  });
});
