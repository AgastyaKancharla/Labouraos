import { Alert, Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router, searchParams } from '@/test/expo-router-mock';
import { V2Provider, useV2 } from '../store';
import B1Register from './B1Register';
import B8Setup from './B8Setup';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** The five permissions that are needed before "Enter Laboura" works. */
const NEEDED = [
  'Use my business details (name, kind, exact place, my name and mobile number) to find people who fit.',
  'Show my kind of business and area to checked job seekers. They see the name and exact address only after we both say yes and Laboura fixes the interview.',
  'Record my calls made through Laboura, for safety and to settle complaints.',
  'I will not hire people Laboura shows me outside Laboura. If I do, the charges in the agreement apply.',
  'Send me updates on WhatsApp and by phone call.',
];

/** Shows what the sample store remembers about the business check. */
function Probe() {
  const { s } = useV2();
  return <Text>{s.bizVerified ? 'store: business verified' : 'store: business not verified'}</Text>;
}

describe('v2 business sign-up (B1Register)', () => {
  beforeEach(() => {
    searchParams.current = {};
    router.push.mockClear();
  });

  it('step 0: asks the name and the role', async () => {
    await render(<B1Register />);
    expect(screen.getByText('1 of 5')).toBeTruthy();
    expect(screen.getByText('If you are not the owner, we will ask the owner to confirm the business later. You can still look around today.')).toBeTruthy();
  });

  it('step 1: business name and kind, with the picture tiles', async () => {
    searchParams.current = { step: '1' };
    await render(<B1Register />);
    expect(screen.getByText('What kind of business?')).toBeTruthy();
    expect(screen.getByText('Or tap a picture')).toBeTruthy();
    expect(screen.queryByText('Close the list')).toBeNull();
  });

  it('step 1 with the list opened: shows every kind of business in groups', async () => {
    searchParams.current = { step: '1', open: '1' };
    await render(<B1Register />);
    expect(screen.getByText('Close the list')).toBeTruthy();
    expect(screen.getByText('Food and stay')).toBeTruthy();
    expect(screen.getByText('Dental clinic')).toBeTruthy();
    expect(screen.queryByText('Or tap a picture')).toBeNull();
  });

  it('step 1: typing finds a kind, and picking it closes the list', async () => {
    searchParams.current = { step: '1', open: '1' };
    await render(<B1Register />);
    await fireEvent.changeText(screen.getByTestId('b1-search-kind'), 'dent');
    expect(screen.queryByText('Food and stay')).toBeNull();
    expect(screen.getByText('Add "dent"')).toBeTruthy();
    await fireEvent.press(screen.getByText('Dental clinic'));
    expect(screen.getByText('Or tap a picture')).toBeTruthy();
    expect(screen.getByText('Dental clinic')).toBeTruthy();
  });

  it('step 2: where the business is', async () => {
    searchParams.current = { step: '2' };
    await render(<B1Register />);
    expect(screen.getByText('Move the pin to your exact door')).toBeTruthy();
    expect(screen.getByText('Use my location')).toBeTruthy();
  });

  it('step 2: Use my location says it is not in this sample yet', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    searchParams.current = { step: '2' };
    await render(<B1Register />);
    await fireEvent.press(screen.getByTestId('b1-locate'));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0]?.[0]).toBe('Not in this sample yet');
    alertSpy.mockRestore();
  });

  it('step 3: who they need, and skip goes to the permission step', async () => {
    searchParams.current = { step: '3' };
    await render(<B1Register />);
    expect(screen.getByText('Which staff do you need? You add the full details inside the app.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b1-skip'));
    expect(screen.getByText('5 of 5')).toBeTruthy();
  });

  it('step 4: Enter Laboura without the five needed ticks asks for them, with them it makes the Business ID', async () => {
    searchParams.current = { step: '4' };
    await render(<B1Register />);
    expect(screen.getByText('Send me offers and news (optional).')).toBeTruthy();
    expect(screen.queryByText('Please tick this to continue')).toBeNull();

    await fireEvent.press(screen.getByTestId('b1-next'));
    expect(screen.getAllByText('Please tick this to continue').length).toBe(5);
    expect(screen.queryByText('Your Business ID is ready')).toBeNull();

    for (const text of NEEDED) {
      await fireEvent.press(screen.getByText(text));
    }
    expect(screen.queryByText('Please tick this to continue')).toBeNull();

    await fireEvent.press(screen.getByTestId('b1-next'));
    expect(screen.getByText('Your Business ID is ready')).toBeTruthy();
  });

  it('step 5: the Business ID card, not verified yet, and the way on to the profile set-up', async () => {
    searchParams.current = { step: '5' };
    await render(<B1Register />);
    expect(screen.getByText('Your Business ID is ready')).toBeTruthy();
    expect(screen.getByText('Needs: Cook')).toBeTruthy();
    expect(screen.getByText('Not verified yet')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b1-setup'));
    expect(router.push).toHaveBeenCalledWith('/v2/B8Setup');
  });
});

describe('v2 business profile set-up (B8Setup)', () => {
  beforeEach(() => {
    searchParams.current = {};
    router.push.mockClear();
  });

  it('step 0: the three steps', async () => {
    await render(<B8Setup />);
    expect(screen.getByText('Do them in this order. Stop any time, we save every step.')).toBeTruthy();
    expect(screen.getAllByText('To do').length).toBe(2);
    expect(screen.getByText('Do it later')).toBeTruthy();
  });

  it('step 1: the shop photo', async () => {
    searchParams.current = { step: '1' };
    await render(<B8Setup />);
    expect(screen.getByText('Show the front and the name board')).toBeTruthy();
    expect(screen.getByText('Take the photo')).toBeTruthy();
  });

  it('step 2: the owner ID and selfie', async () => {
    searchParams.current = { step: '2' };
    await render(<B8Setup />);
    expect(screen.getByText('You are the manager?')).toBeTruthy();
    expect(screen.getByText('Check the owner')).toBeTruthy();
  });

  it('step 2: Send to the owner on WhatsApp says it is not in this sample yet', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    searchParams.current = { step: '2' };
    await render(<B8Setup />);
    await fireEvent.press(screen.getByTestId('b8-send-owner'));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    alertSpy.mockRestore();
  });

  it('step 3: add a vacancy on one page', async () => {
    searchParams.current = { step: '3' };
    await render(<B8Setup />);
    expect(screen.getByText('Vacancy 4')).toBeTruthy();
    expect(screen.getByText('5 cooks near you ask for up to ₹18,000. Good range.')).toBeTruthy();
  });

  it('step 3: Save this vacancy moves to the check step and the list is one longer', async () => {
    searchParams.current = { step: '3' };
    await render(<B8Setup />);
    await fireEvent.press(screen.getByTestId('b8-next'));
    expect(screen.getByText('4 vacancies · 7 people')).toBeTruthy();
    expect(screen.getByText('Send all 4 vacancies')).toBeTruthy();
    expect(screen.getAllByText('Remove').length).toBe(4);
  });

  it('step 3: the saved vacancy shows the salary, timing and weekly off that were typed', async () => {
    searchParams.current = { step: '3' };
    await render(<B8Setup />);
    await fireEvent.changeText(screen.getByTestId('b8-pay-from'), '14000');
    await fireEvent.changeText(screen.getByTestId('b8-pay-to'), '₹17,500');
    await fireEvent.changeText(screen.getByTestId('b8-timing'), '8 am – 5 pm');
    await fireEvent.changeText(screen.getByTestId('b8-weekly-off'), 'Friday');
    await fireEvent.press(screen.getByTestId('b8-next'));
    expect(screen.getByText('₹14,000–17,500')).toBeTruthy();
    expect(screen.getByText('Full time · Day shift · 8 am – 5 pm')).toBeTruthy();
    expect(screen.getByText('Friday off')).toBeTruthy();
  });

  it('step 3: a vacancy keeps its pay by the day, its start and the experience needed', async () => {
    searchParams.current = { step: '3' };
    await render(<B8Setup />);
    await fireEvent.press(screen.getByText('Each day'));
    await fireEvent.press(screen.getByText('In 1 month'));
    await fireEvent.press(screen.getByLabelText('More experience'));
    await fireEvent.press(screen.getByTestId('b8-next'));
    expect(screen.getByText('SALARY / DAY')).toBeTruthy();
    expect(screen.getByText('Start: in 1 month · 1+ year')).toBeTruthy();
    // Editing it shows the same answers, so saving again keeps them.
    await fireEvent.press(screen.getByTestId('b8-edit-3'));
    await fireEvent.press(screen.getByTestId('b8-next'));
    expect(screen.getByText('Start: in 1 month · 1+ year')).toBeTruthy();
  });

  it('step 4: check all vacancies', async () => {
    searchParams.current = { step: '4' };
    await render(<B8Setup />);
    expect(screen.getByText('3 vacancies · 6 people')).toBeTruthy();
    expect(screen.getByText('Send all 3 vacancies')).toBeTruthy();
    expect(screen.getAllByText('Remove').length).toBe(3);
  });

  it('step 4: Remove on a vacancy lowers the count', async () => {
    searchParams.current = { step: '4' };
    await render(<B8Setup />);
    await fireEvent.press(screen.getByTestId('b8-remove-0'));
    expect(screen.getByText('2 vacancies · 4 people')).toBeTruthy();
    expect(screen.getAllByText('Remove').length).toBe(2);
  });

  it('step 4: with one vacancy for one person the counts read right, and sending it says so', async () => {
    searchParams.current = { step: '4' };
    await render(<B8Setup />);
    await fireEvent.press(screen.getByTestId('b8-remove-0'));
    await fireEvent.press(screen.getByTestId('b8-remove-1'));
    expect(screen.getByText('1 vacancy · 1 person')).toBeTruthy();
    expect(screen.getByText('Send my 1 vacancy')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b8-next'));
    expect(screen.getByText('Your 1 vacancy is live. Job seekers near you can see them.')).toBeTruthy();
    expect(screen.getByText('Needs: 1 person')).toBeTruthy();
  });

  it('step 4: with no vacancy left the send button asks for a vacancy first and does nothing', async () => {
    searchParams.current = { step: '4' };
    await render(<B8Setup />);
    await fireEvent.press(screen.getByTestId('b8-remove-0'));
    await fireEvent.press(screen.getByTestId('b8-remove-0'));
    await fireEvent.press(screen.getByTestId('b8-remove-0'));
    expect(screen.getByText('0 vacancies · 0 people')).toBeTruthy();
    expect(screen.getByText('Add a vacancy first')).toBeTruthy();
    expect(screen.queryByText('Remove')).toBeNull();
    await fireEvent.press(screen.getByTestId('b8-next'));
    expect(screen.getByText('Add a vacancy first')).toBeTruthy();
    expect(screen.queryByText('Your business is verified')).toBeNull();
  });

  it('step 4: Edit opens that vacancy, and saving it keeps the list the same length', async () => {
    searchParams.current = { step: '4' };
    await render(<B8Setup />);
    await fireEvent.press(screen.getByTestId('b8-edit-2'));
    expect(screen.getByText('Vacancy 3')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b8-next'));
    expect(screen.getByText('3 vacancies · 6 people')).toBeTruthy();
    expect(screen.getByText('₹9,000–11,000')).toBeTruthy();
    expect(screen.getByText('Part time · Night shift · 6 pm – 11 pm')).toBeTruthy();
    expect(screen.getByText('Monday off')).toBeTruthy();
  });

  it('step 5, Verified: the card is verified and the store remembers it', async () => {
    searchParams.current = { step: '5' };
    await render(
      <V2Provider>
        <B8Setup />
        <Probe />
      </V2Provider>,
    );
    expect(screen.getByText('Your business is verified')).toBeTruthy();
    expect(screen.getByText('Your 3 vacancies are live. Job seekers near you can see them.')).toBeTruthy();
    expect(screen.getByText('Needs: 6 people')).toBeTruthy();
    expect(screen.getByText('See people for my vacancies')).toBeTruthy();
    expect(await screen.findByText('store: business verified')).toBeTruthy();
  });

  it('step 5, Team lead check: says the details are being checked, and nothing is marked verified', async () => {
    searchParams.current = { step: '5', result: 'Team lead check' };
    await render(
      <V2Provider>
        <B8Setup />
        <Probe />
      </V2Provider>,
    );
    expect(screen.getByText("We're checking your details")).toBeTruthy();
    expect(screen.queryByText('Your business is verified')).toBeNull();
    expect(screen.getByText('Do it later')).toBeTruthy();
    expect(screen.getByText('store: business not verified')).toBeTruthy();
  });
});
