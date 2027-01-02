import { useState } from 'react';
import { Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { setBlueLanguage } from '../i18n';
import { dateOf, dateText } from './forms';
import { Btn, DateField, Otp, Select, Tick, Txt } from './index';
import { sizeFor } from './Txt';

jest.mock('expo-router', () => ({ ...require('@/test/expo-router-mock'), useIsFocused: () => true }));

describe('the building blocks', () => {
  afterEach(() => setBlueLanguage('en'));

  it('draws Laboura in its own lettering inside a sentence, and translates plain words only', async () => {
    setBlueLanguage('kn');
    await render(
      <>
        <Txt testID="a">Welcome to Laboura</Txt>
        <Txt raw testID="b">
          Continue
        </Txt>
      </>,
    );
    expect(screen.getByText('Laboura')).toHaveStyle({ fontFamily: 'LabouraName' });
    expect(screen.getByTestId('a')).not.toHaveTextContent(/Welcome/);
    expect(screen.getByTestId('b')).toHaveTextContent('Continue');
  });

  it('makes big Tamil letters smaller, never English ones', () => {
    expect(sizeFor('latin', 28)).toBe(28);
    expect(sizeFor('ta', 28)).toBeLessThan(sizeFor('kn', 28));
    expect(sizeFor('ta', 12)).toBe(11);
  });

  it('a tick says what it is to a screen reader and waits for a tap', async () => {
    const change = jest.fn();
    await render(<Tick on={false} onChange={change} title="Show my profile" testID="t" />);
    expect(screen.getByTestId('t')).not.toBeChecked();
    await fireEvent.press(screen.getByTestId('t'));
    expect(change).toHaveBeenCalledWith(true);
  });

  it('a busy button sends nothing', async () => {
    const press = jest.fn();
    await render(<Btn label="Pay" busy onPress={press} testID="p" />);
    await fireEvent.press(screen.getByTestId('p'));
    expect(press).not.toHaveBeenCalled();
  });

  it('a date is typed with numbers only', async () => {
    function Page() {
      const [text, setText] = useState('');
      return <DateField value={text} onChange={setText} label="Date of birth" testID="d" />;
    }
    await render(<Page />);
    await fireEvent.changeText(screen.getByTestId('d'), '14082002');
    expect(screen.getByTestId('d').props.value).toBe('14 / 08 / 2002');
    expect(dateOf('14 / 08 / 2002')).toBe('2002-08-14');
    expect(dateOf('31 / 02 / 2002')).toBeNull();
    expect(dateText('2002-08-14')).toBe('14 / 08 / 2002');
  });

  it('a full code is told once', async () => {
    const full = jest.fn();
    await render(<Otp value="12345" onChange={() => undefined} onFull={full} />);
    await fireEvent.changeText(screen.getByTestId('otp'), '12345 6');
    expect(full).toHaveBeenCalledWith('123456');
  });

  it('a list opens from its box and gives the choice back', async () => {
    const pick = jest.fn();
    await render(<Select label="Your work" value={null} options={[{ value: 'cook', label: 'Cook' }]} onChange={pick} testID="s" />);
    await fireEvent.press(screen.getByTestId('s'));
    await fireEvent.press(screen.getByText('Cook'));
    expect(pick).toHaveBeenCalledWith('cook');
  });

  it('keeps what is not text', async () => {
    await render(
      <Txt>
        <Text>inner</Text>
      </Txt>,
    );
    expect(screen.getByText('inner')).toBeTruthy();
  });
});
