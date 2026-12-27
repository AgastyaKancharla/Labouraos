import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { Text } from './words';

const lettering = (word: string) => StyleSheet.flatten(screen.getByText(word).props.style)?.fontFamily;

describe('the name in the logo lettering (owner, 28 Dec 2026)', () => {
  it('is drawn in its own letters inside any sentence, and the sentence stays whole', async () => {
    await render(<Text testID="s">Talk to Laboura now</Text>);
    expect(screen.getByTestId('s')).toHaveTextContent('Talk to Laboura now');
    expect(lettering('Laboura')).toBe('LabouraName');
  });

  it('leaves an address alone', async () => {
    await render(<Text testID="s">hello@laboura.com</Text>);
    expect(screen.queryByText('laboura')).toBeNull();
    expect(screen.getByTestId('s')).toHaveTextContent('hello@laboura.com');
  });
});
