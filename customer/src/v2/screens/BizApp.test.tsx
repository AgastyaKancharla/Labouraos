import { Alert, Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router, searchParams } from '@/test/expo-router-mock';
import { V2Provider, useV2 } from '../store';
import B2Home from './B2Home';
import B3People from './B3People';
import B4Candidate from './B4Candidate';
import B5Hiring from './B5Hiring';
import B6Staff from './B6Staff';
import B7Account from './B7Account';
import Q6Vacancy from './Q6Vacancy';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** Shows what the sample store remembers about the business. */
function Probe() {
  const { s } = useV2();
  return <Text>{`store: ${s.bizPaid ? 'paid' : 'not paid'}, ${s.bizUsed} used`}</Text>;
}

describe('v2 business app', () => {
  beforeEach(() => {
    searchParams.current = {};
    router.push.mockClear();
  });

  // ---------------------------------------------------------------- B2Home

  it('home: someone new is asked to complete the profile', async () => {
    await render(<B2Home />);
    expect(screen.getByText('Until these are done, people show without photos and your vacancies stay hidden.')).toBeTruthy();
    expect(screen.getByText('Not verified yet')).toBeTruthy();
  });

  it('home: the shop photo button opens the profile steps', async () => {
    await render(<B2Home />);
    await fireEvent.press(screen.getByTestId('b2-setup'));
    expect(router.push).toHaveBeenCalledWith('/v2/B8Setup');
  });

  it('home, just posted: shows the matching people', async () => {
    searchParams.current = { state: 'Just posted' };
    await render(<B2Home />);
    expect(screen.getByText('5 cooks match your vacancy')).toBeTruthy();
    expect(screen.getByText('VERIFIED')).toBeTruthy();
  });

  it('home, hiring: shows who said yes and what needs a reply', async () => {
    searchParams.current = { state: 'Hiring' };
    await render(<B2Home />);
    expect(screen.getByText('Rahul said yes. We are fixing the interview.')).toBeTruthy();
    expect(screen.getByText('How did the interview with Sunil go?')).toBeTruthy();
    expect(screen.getByText('Confirmed by Ravi')).toBeTruthy();
  });

  it('home, staff joined: asks whether Ravi is still working', async () => {
    searchParams.current = { state: 'Staff joined' };
    await render(<B2Home />);
    expect(screen.getByText('Is Ravi still working with you?')).toBeTruthy();
    expect(screen.getByText('Ravi joined on 12 Dec')).toBeTruthy();
  });

  it('home takes its state from the sample store when none is given', async () => {
    await render(
      <V2Provider start={{ bizVerified: true }}>
        <B2Home />
      </V2Provider>,
    );
    expect(screen.getByText('5 cooks match your vacancy')).toBeTruthy();
  });

  it('home: a business that has paid sees the hiring state', async () => {
    await render(
      <V2Provider start={{ bizVerified: true, bizPaid: true }}>
        <B2Home />
      </V2Provider>,
    );
    expect(screen.getByText('Rahul said yes. We are fixing the interview.')).toBeTruthy();
  });

  // ---------------------------------------------------------------- B3People

  it('people: shows the people under the top salary', async () => {
    await render(<B3People />);
    expect(screen.getByText('You see the photo, work and salary for free. The name shows after you both say yes. Then Laboura fixes the interview.')).toBeTruthy();
    expect(screen.getByText('5 people')).toBeTruthy();
    expect(screen.getByText('1 more cook ask up to ₹22,000. Raise your top to see them.')).toBeTruthy();
  });

  it('people: lowering the top salary lowers the people count', async () => {
    await render(<B3People />);
    await fireEvent.press(screen.getByLabelText('Lower'));
    expect(screen.getByText('4 people')).toBeTruthy();
    expect(screen.getByText('₹19,000')).toBeTruthy();
    expect(screen.getByText('2 more cooks ask up to ₹21,000. Raise your top to see them.')).toBeTruthy();
  });

  it('people: nobody at a low salary, and raising it brings someone back', async () => {
    await render(<B3People />);
    for (let i = 0; i < 6; i += 1) {
      await fireEvent.press(screen.getByLabelText('Lower'));
    }
    expect(screen.getByText('Nobody at this salary yet')).toBeTruthy();
    expect(screen.getByText('0 people')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b3-raise'));
    expect(screen.getByText('1 people')).toBeTruthy();
  });

  it('people: a person card opens the profile', async () => {
    await render(<B3People />);
    await fireEvent.press(screen.getByTestId('b3-person-p2'));
    expect(router.push).toHaveBeenCalledWith('/v2/B4Candidate');
  });

  it('people: Change on the search says it is not in this sample yet', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await render(<B3People />);
    await fireEvent.press(screen.getByTestId('b3-change'));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0]?.[0]).toBe('Not in this sample yet');
    alertSpy.mockRestore();
  });

  // ---------------------------------------------------------------- B4Candidate

  it('person profile: shows the person without a name', async () => {
    await render(<B4Candidate />);
    expect(screen.getByText('Cook, 26')).toBeTruthy();
    expect(screen.getByText('The name shows after you both say yes. Numbers stay hidden.')).toBeTruthy();
    expect(screen.getByText('How it works')).toBeTruthy();
    expect(screen.getByText('You choose how to pay on the next step')).toBeTruthy();
  });

  it('person profile: interested, choose how to pay, pay, then waiting', async () => {
    await render(<B4Candidate />);
    await fireEvent.press(screen.getByTestId('b4-cta'));
    expect(screen.getByText('Choose how you pay')).toBeTruthy();
    expect(screen.getByText('Pay ₹3,540')).toBeTruthy();
    expect(screen.getByText('Placement service fee ₹3,000 + GST ₹540 · GST invoice on WhatsApp')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b4-plan-flat'));
    expect(screen.getByText('Pay ₹588.82')).toBeTruthy();
    expect(screen.getByText('Placement service fee ₹499 + GST ₹89.82 · GST invoice on WhatsApp')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b4-pay'));
    expect(screen.getByText('Waiting for their yes')).toBeTruthy();
    expect(screen.getByText('Paid ₹588.82 · receipt LB-B-2612-00418 sent on WhatsApp')).toBeTruthy();
    expect(screen.getByText('Name shows when they say yes')).toBeTruthy();
    expect(screen.queryByTestId('b4-cta')).toBeNull();
  });

  it('person profile: a business that already paid goes straight to waiting', async () => {
    await render(
      <V2Provider start={{ bizVerified: true, bizPaid: true, bizPlan: 'pct', bizUsed: 1 }}>
        <B4Candidate />
      </V2Provider>,
    );
    await fireEvent.press(screen.getByTestId('b4-cta'));
    expect(screen.getByText('Waiting for their yes')).toBeTruthy();
    expect(screen.getByText('Paid ₹3,540 · receipt LB-B-2612-00418 sent on WhatsApp')).toBeTruthy();
  });

  it('person profile: a business that already paid has nothing to pay, and Interested uses one of its 3 people', async () => {
    await render(
      <V2Provider start={{ bizVerified: true, bizPaid: true, bizPlan: 'pct', bizUsed: 1 }}>
        <B4Candidate />
        <Probe />
      </V2Provider>,
    );
    expect(screen.getByText('Already paid for this vacancy. Nothing to pay now.')).toBeTruthy();
    expect(screen.queryByText('You choose how to pay on the next step')).toBeNull();
    expect(screen.getByText('store: paid, 1 used')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b4-cta'));
    expect(screen.getByText('Waiting for their yes')).toBeTruthy();
    expect(await screen.findByText('store: paid, 2 used')).toBeTruthy();
  });

  it('person profile: a business that used its 3 people cannot say Interested', async () => {
    await render(
      <V2Provider start={{ bizVerified: true, bizPaid: true, bizPlan: 'pct', bizUsed: 3 }}>
        <B4Candidate />
        <Probe />
      </V2Provider>,
    );
    expect(screen.getByText('You have used your 3 people')).toBeTruthy();
    expect(screen.getByText('If none worked out, choose your money back or 3 more people in Hiring.')).toBeTruthy();
    expect(screen.queryByText("I'm interested")).toBeNull();
    await fireEvent.press(screen.getByTestId('b4-cta'));
    expect(screen.queryByText('Waiting for their yes')).toBeNull();
    expect(screen.getByText('store: paid, 3 used')).toBeTruthy();
  });

  // ---------------------------------------------------------------- B5Hiring

  it('hiring: shows the open people', async () => {
    await render(<B5Hiring />);
    expect(screen.getByText('Said yes 20 min ago. Laboura calls you both today to fix the interview.')).toBeTruthy();
    expect(screen.getByText('Our team fixes the time with Rahul. Numbers stay hidden.')).toBeTruthy();
  });

  it('hiring: tell us how it went, not suitable shows the reasons', async () => {
    await render(<B5Hiring />);
    await fireEvent.press(screen.getByTestId('b5-outcome'));
    expect(screen.getByText('How did it go with Sunil?')).toBeTruthy();
    expect(screen.getByText('Choose one above')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b5-out-ns'));
    expect(screen.getByText('Salary too high')).toBeTruthy();
    expect(screen.getByText('Save and see the next person')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b5-out-prob'));
    expect(screen.getByText('Asked for money')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b5-out-hired'));
    expect(screen.getByText('Confirm hire')).toBeTruthy();
    expect(screen.getByText('Joining date')).toBeTruthy();
  });

  it('hiring: the Done tab shows the people who are finished', async () => {
    await render(<B5Hiring />);
    await fireEvent.press(screen.getByText('Done · 2'));
    expect(screen.getByText('You said: salary too high · 17 Dec')).toBeTruthy();
  });

  it('hiring: times that suit me opens the interview sheet', async () => {
    await render(<B5Hiring />);
    await fireEvent.press(screen.getByTestId('b5-times'));
    expect(screen.getByText('Interview with Rahul')).toBeTruthy();
    expect(screen.getByText('Send to Laboura')).toBeTruthy();
  });

  // ---------------------------------------------------------------- B6Staff

  it('staff: shows the hired people and the open claim', async () => {
    await render(<B6Staff />);
    expect(screen.getByText('How the 60-day cover works')).toBeTruthy();
    expect(screen.getByText('Replacement 1 of 2')).toBeTruthy();
  });

  it('staff: they left opens the replacement sheet', async () => {
    await render(<B6Staff />);
    await fireEvent.press(screen.getByTestId('b6-left'));
    expect(screen.getByText('Ravi left?')).toBeTruthy();
    expect(screen.getByText('Day 9 of 60 · you have 2 free replacements.')).toBeTruthy();
  });

  // ---------------------------------------------------------------- B7Account

  it('account: shows the business and its active vacancies', async () => {
    await render(<B7Account />);
    expect(screen.getByText('Suresh (Owner) · ID BZ-00412')).toBeTruthy();
    expect(screen.getByText('Replacement 1 of 2 · free')).toBeTruthy();
  });

  it('account: the Filled tab shows the filled vacancy', async () => {
    await render(<B7Account />);
    await fireEvent.press(screen.getByText('Filled · 1'));
    expect(screen.getByText('Ravi Kumar joined 12 Dec')).toBeTruthy();
  });

  it('account: delete my account opens its screen', async () => {
    await render(<B7Account />);
    await fireEvent.press(screen.getByTestId('b7-delete'));
    expect(router.push).toHaveBeenCalledWith('/v2/X3Delete?who=Business');
  });

  it('account: Log out forgets the sample state and opens the first screen', async () => {
    await render(
      <V2Provider start={{ bizVerified: true, bizPaid: true, bizUsed: 2 }}>
        <B7Account />
        <Probe />
      </V2Provider>,
    );
    expect(screen.getByText('store: paid, 2 used')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b7-logout'));
    expect(await screen.findByText('store: not paid, 0 used')).toBeTruthy();
    expect(router.push).toHaveBeenCalledWith('/v2/S1Welcome');
  });

  it('account: Change PIN says it is not in this sample yet', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await render(<B7Account />);
    await fireEvent.press(screen.getByTestId('b7-pin'));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    alertSpy.mockRestore();
  });

  // ---------------------------------------------------------------- Q6Vacancy

  it('edit vacancy: the salary can only go up', async () => {
    await render(<Q6Vacancy />);
    expect(screen.getByText('Can only go up')).toBeTruthy();
    expect(screen.queryByText('Keep it open 30 more days · free')).toBeNull();
  });

  it('edit vacancy, ending soon: offers 30 more days', async () => {
    searchParams.current = { expiring: '1' };
    await render(<Q6Vacancy />);
    expect(screen.getByText('Keep it open 30 more days · free')).toBeTruthy();
  });

  it('edit vacancy: Save changes says it is not in this sample yet', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await render(<Q6Vacancy />);
    await fireEvent.press(screen.getByTestId('q6-save'));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    alertSpy.mockRestore();
  });
});
