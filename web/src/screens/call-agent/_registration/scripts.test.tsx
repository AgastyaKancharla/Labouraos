import { cleanup, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import RegisterBusiness from '../CA13-BusinessLead';
import { businessScript, jobSeekerConsentScript, referralScript, type ScriptTerms } from './scripts';

/**
 * The read-aloud scripts quote ₹499, the placement-fee percentage, GST and
 * the other guarantee numbers from Settings (PricingPolicy), never fixed text.
 */
const GUIDE: ScriptTerms = {
  activationFeePaise: 49900,
  referralPayoutPaise: 20000,
  placementFeePercent: 50,
  gstPercent: 18,
  jobSeekerGuaranteeDays: 30,
  replacementWindowDays: 60,
  maxFreeReplacements: 2,
  noBypassMonths: 12,
  noBypassPenaltyPercent: 50,
  firstHireFeePaise: 49900,
  firstHireRefundDays: 15,
  firstHireRefundTurnDowns: 2,
};
const CHANGED: ScriptTerms = {
  activationFeePaise: 59900,
  referralPayoutPaise: 25000,
  placementFeePercent: 40,
  gstPercent: 12,
  jobSeekerGuaranteeDays: 45,
  replacementWindowDays: 90,
  maxFreeReplacements: 3,
  noBypassMonths: 18,
  noBypassPenaltyPercent: 25,
  firstHireFeePaise: 59900,
  firstHireRefundDays: 20,
  firstHireRefundTurnDowns: 3,
};

describe('call scripts read their figures from Settings', () => {
  it('job seeker consent script: the fee and the guarantee days, in English only (rev 193)', () => {
    expect(jobSeekerConsentScript(GUIDE)).toContain('pay ₹499 and then check your ID. Your 30 days start only after your government ID is verified. If we don’t offer you a suitable job within those 30 days, you get your ₹499 back.');
    const changed = jobSeekerConsentScript(CHANGED);
    expect(changed).toContain('₹599');
    expect(changed).toContain('45');
    expect(changed).not.toContain('₹499');
    expect(changed).not.toMatch(/\p{Script=Kannada}|\p{Script=Devanagari}/u);
  });

  it('business script: placement fee %, GST %, replacement window and no-bypass terms', () => {
    expect(businessScript(GUIDE)).toContain('50% of their first month’s salary plus 18% GST');
    const changed = businessScript(CHANGED);
    expect(changed).toContain('40% of their first month’s salary plus 12% GST. If they leave within 90 days, we replace them free, up to 3 times.');
    // 2 Dec 2026: the bypass charge is one percent of the salary: 40% fee × (100 + 25) / 100 = 50%.
    expect(changed).toContain('within 18 months, you pay 50% of their first month’s salary');
    expect(changed).not.toMatch(/18%|full fee/);
  });

  it('3 Dec 2026: the ₹499 first hire or the guarantee; a shop is checked from its photos, a household gets a visit', () => {
    const shop = businessScript(CHANGED);
    expect(shop).toContain('your first hire is ₹599, paid after you sign the agreement. It covers one person, with no replacement.');
    expect(shop).toContain('If nobody is selected within 20 days, you get the ₹599 back, unless you turn down 3 suitable people.');
    expect(shop).toContain('Every hire after the first is 40% plus 12% GST, with the guarantee.');
    expect(shop).toContain('take a selfie and a photo of your shop');
    expect(shop).toContain('no visit is needed');
    expect(shop).not.toContain('field agent will visit');
    const home = businessScript(CHANGED, { household: true });
    expect(home).toContain('A field agent will visit your home');
    expect(home).not.toContain('photo of your shop');
    // GST off (0%): not said at all.
    expect(businessScript({ ...CHANGED, gstPercent: 0 })).not.toMatch(/GST/);
    // A Manager gets no rupee figures.
    expect(businessScript({ ...CHANGED, firstHireFeePaise: undefined })).not.toContain('₹');
  });

  it('referral script: the reward amount', () => {
    expect(referralScript(GUIDE)).toContain('you get ₹200 by UPI');
    expect(referralScript(CHANGED)).toContain('₹250');
    expect(referralScript(CHANGED)).not.toContain('₹200');
  });

  it('a Manager gets no rupee figures, so the amounts are named in words', () => {
    const blind = { ...GUIDE, activationFeePaise: undefined, referralPayoutPaise: undefined };
    for (const text of [jobSeekerConsentScript(blind), referralScript(blind)]) {
      expect(text).not.toContain('₹');
    }
    expect(jobSeekerConsentScript(blind)).toContain('pay the registration fee');
  });

  it('the CA13 screen reads out what Settings says, and follows a change', async () => {
      const render = async (terms: ScriptTerms) => {
      mockApi({
        'GET /trades': [],
        'GET /screens/call-registration/options': { city: 'Bengaluru', areas: [], scriptTerms: terms },
      });
      signInAs('call_agent');
      renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
    };

    await render(GUIDE);
    expect(await screen.findByText(/Every later hire is 50% of the first month's salary plus 18% GST/)).toBeInTheDocument();
    cleanup();

    await render(CHANGED);
    expect(await screen.findByText(/Every later hire is 40% of the first month's salary plus 12% GST/)).toBeInTheDocument();
    expect(screen.queryByText(/Every later hire is 50% of the first month's salary plus/)).not.toBeInTheDocument();
  });
});
