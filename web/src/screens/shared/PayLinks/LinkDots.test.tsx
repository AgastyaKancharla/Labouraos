import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { forgetSentLinks } from '../../../components/SendLinkButtons';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { BusinessPayLinks } from './BusinessPayLinks';
import { JobSeekerPayLinks } from './JobSeekerPayLinks';
import { dotStates, type LinkProgress } from './LinkDots';
import { businessLinks, jobSeekerLinks, off } from './testData';

const p = (over: Partial<LinkProgress> = {}): LinkProgress => ({ sentAt: null, openedAt: null, done: false, here: false, ...over });
const at = '2026-11-11T05:30:00Z';
const states = (testId: string) => within(screen.getByTestId(testId)).getAllByRole('listitem').map((li) => li.getAttribute('data-state')).filter(Boolean);

describe('Sent · Opened · last step under every link button (owner, 28 Dec 2026)', () => {
  beforeEach(() => forgetSentLinks());

  it('works out the three dots', () => {
    expect(dotStates(p())).toEqual(['empty', 'empty', 'empty']);
    expect(dotStates(p({ sentAt: at }))).toEqual(['done', 'empty', 'empty']);
    expect(dotStates(p({ sentAt: at, openedAt: at, here: true }))).toEqual(['done', 'done', 'half']);
    expect(dotStates(p({ done: true }))).toEqual(['done', 'done', 'done']);
  });

  it('job seeker: a half dot while on the page; a finished step keeps its ticks after its button has gone', async () => {
    mockApi({
      'GET /job-seekers/js-1/pay-links': jobSeekerLinks({
        consent: off,
        progress: { consent: p({ done: true }), first: p({ sentAt: at, openedAt: at, here: true }), full: p(), balance: p() },
      }),
    });
    signInAs('call_agent');
    renderScreen(<JobSeekerPayLinks jobSeekerId="js-1" />, { portal: 'call-agent', path: '/call-agent' });
    await screen.findByTestId('pay-links');
    expect(states('dots-pay-link-consent')).toEqual(['done', 'done', 'done']);
    expect(states('dots-pay-link-first')).toEqual(['done', 'done', 'half']);
    expect(states('dots-pay-link-full')).toEqual(['empty', 'empty', 'empty']);
  });

  it('business: every button has its dots; after a send the button says when, and when it can be sent again', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /businesses/b-1/pay-links': businessLinks({
        progress: { agreement: p({ sentAt: at }), firstHire: p(), atSelection: [{ ...p(), placementId: 'p1', code: 'PL-1' }], guaranteeUpgrade: p() },
      }),
      'POST /businesses/b-1/journey/resend': { sentBy: 'whatsapp' },
    });
    signInAs('call_agent');
    renderScreen(<BusinessPayLinks businessId="b-1" />, { portal: 'call-agent', path: '/call-agent' });
    await screen.findByTestId('pay-links');
    for (const id of ['agreement', 'firstHire', 'atSelection-PL-1', 'guaranteeUpgrade']) expect(screen.getByTestId(`dots-pay-link-${id}`)).toBeInTheDocument();
    expect(screen.getByTestId('dots-pay-link-agreement')).toHaveTextContent('Signed');
    const box = screen.getByTestId('pay-link-agreement');
    await user.click(within(box).getByRole('button', { name: 'Send on WhatsApp' }));
    expect(await within(box).findByRole('button', { name: /^✓ Sent on WhatsApp \d/ })).toBeDisabled();
    expect(within(box).getByTestId('send-wait')).toHaveTextContent(/^Resend from \d/);
  });
});
