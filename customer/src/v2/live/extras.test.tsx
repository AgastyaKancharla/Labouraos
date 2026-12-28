import { fireEvent, screen } from '@testing-library/react-native';
import { toSuitablePeople } from '@/api/interest';
import { fakeApi, renderWithApp } from '@/test/render';
import { kindFromName } from './businessKinds';
import { ExtrasPicker, GivesTags, wantsLine } from './extras';

const all = ['food', 'accommodation', 'pf_esi', 'health_insurance', 'yearly_bonus', 'overtime', 'paid_leave', 'transport'];

describe('food, a place to stay, PF… on both sides (owner, 28 Dec 2026)', () => {
  it('six first, the rest behind "More"; a second tap takes one back; nothing from a server without the list', async () => {
    const onChange = jest.fn();
    const first = await renderWithApp(<ExtrasPicker label="What else do you want?" offered={all} values={['food']} onChange={onChange} testID="x" />, { api: fakeApi() });
    expect(screen.queryByText('Transport')).toBeNull();
    await fireEvent.press(screen.getByTestId('x-more'));
    await fireEvent.press(screen.getByText('Transport'));
    expect(onChange).toHaveBeenLastCalledWith(['food', 'transport']);
    await fireEvent.press(screen.getByText('Food'));
    expect(onChange).toHaveBeenLastCalledWith([]);
    await first.unmount();
    await renderWithApp(<ExtrasPicker label="What else do you want?" offered={[]} values={[]} onChange={onChange} testID="x" />, { api: fakeApi() });
    expect(screen.queryByText('What else do you want?')).toBeNull();
  });

  it('what the person wants is marked on a job, and the business reads what a person wants', async () => {
    await renderWithApp(<GivesTags gives={['uniform', 'food']} wants={['food']} />, { api: fakeApi() });
    expect(screen.getByText('✓ Food')).toBeTruthy();
    expect(screen.getByText('Uniform')).toBeTruthy();
    expect(wantsLine(['food', 'accommodation'])).toBe('Wants: Food, Place to stay');
    expect(wantsLine([])).toBeNull();
    expect(toSuitablePeople({ people: [{ ref: 'r', wants: ['food'] }, { ref: 's' }] }, 1).people.map((p) => p.wants)).toEqual([['food'], undefined]);
  });

  it('the name on the board says the kind, only one the server offers', () => {
    expect(kindFromName('Thilak resturant', ['restaurant'])).toBe('restaurant');
    expect(kindFromName('Sri Lakshmi Provision Store', ['grocery_kirana'])).toBe('grocery_kirana');
    expect(kindFromName('Thilak resturant', ['bakery'])).toBeNull();
    expect(kindFromName('Asha Enterprises', ['restaurant'])).toBeNull();
  });
});
