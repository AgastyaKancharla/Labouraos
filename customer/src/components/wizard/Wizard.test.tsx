import { fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Text } from 'react-native';
import { renderWithApp } from '@/test/render';
import { Wizard, type WizardStep } from './Wizard';

function Demo({ onFinish }: { onFinish: () => void }) {
  const [i, setI] = useState(0);
  const [name, setName] = useState('');
  const [exited, setExited] = useState(false);
  const steps: WizardStep[] = [
    {
      key: 'a',
      title: 'One',
      fields: ['name'],
      render: () => (
        <Text testID="step-a" onPress={() => setName('Asha')}>
          A {exited ? 'exited' : ''}
        </Text>
      ),
    },
    { key: 'b', title: 'Two', fields: [], render: () => <Text testID="step-b">B</Text> },
  ];
  return (
    <Wizard title="Demo" steps={steps} index={i} onIndex={setI} validate={() => (name ? {} : { name: 'form.required' })} onTry={() => undefined} onFinish={onFinish} finishLabel="Done" onExit={() => setExited(true)} testID="w" />
  );
}

describe('Wizard', () => {
  it('stays on a step with a problem, moves on when it is fine, and finishes on the last step', async () => {
    const onFinish = jest.fn();
    await renderWithApp(<Demo onFinish={onFinish} />);
    expect(screen.getByText('Step 1 of 2 · One')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('w-next'));
    expect(screen.queryByTestId('step-b')).toBeNull();
    await fireEvent.press(screen.getByTestId('step-a'));
    await fireEvent.press(screen.getByTestId('w-next'));
    expect(screen.getByTestId('step-b')).toBeTruthy();
    expect(screen.getByText('Step 2 of 2 · Two')).toBeTruthy();
    expect(onFinish).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('w-next'));
    expect(onFinish).toHaveBeenCalledTimes(1);
  });
});
