import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { setV2Language } from './i18n';
import { Seg } from './ui';

const basis = (name: string) => (StyleSheet.flatten(screen.getByRole('button', { name }).props.style) as { flexBasis?: string }).flexBasis;

describe('a bar of four choices', () => {
  afterEach(() => setV2Language('en'));

  it('stays one row while its words fit, and stands two in a row when a word is long', async () => {
    const { rerender } = await render(<Seg options={['Day', 'Night', 'Both', 'Any shift']} value="Day" onChange={() => undefined} />);
    expect(basis('Day')).not.toBe('46%');
    await rerender(<Seg options={['Day', 'Night', 'ಬದಲಾಗುತ್ತದೆ', 'Any shift']} value="Day" onChange={() => undefined} />);
    expect(basis('Day')).toBe('46%');
    await rerender(<Seg options={['Day', 'Night', 'Changes', 'Any shift']} value="Day" onChange={() => undefined} />);
    expect(basis('Day')).toBe('46%');
  });
});
