import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Keyboard, StyleSheet, Text } from 'react-native';
import { FitScroll, MIN_FIT, fitScale, scroll, useTopOn } from './fit';
import { Header, Screen } from './ui';

const layout = (width: number, height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height } } });

/** The shrink now applied to the content (1 when none). */
function shrinkOf(testID: string): number {
  const style = StyleSheet.flatten(screen.getByTestId(`${testID}-content`).props.style) as { transform?: { scale?: number }[] } | undefined;
  return style?.transform?.[0]?.scale ?? 1;
}

describe('fitScale: a screen a little taller than the phone shrinks to fit', () => {
  it('leaves a screen that already fits', () => {
    expect(fitScale(600, 700)).toBe(1);
    expect(fitScale(700, 700)).toBe(1);
    expect(fitScale(700.8, 700)).toBe(1);
  });

  it('shrinks a screen that is a little too tall, and the result fits', () => {
    const scale = fitScale(760, 700);
    expect(scale).toBeLessThan(1);
    expect(scale).toBeGreaterThanOrEqual(MIN_FIT);
    expect(760 * scale).toBeLessThanOrEqual(700);
  });

  it('keeps the scroll of a screen that is much longer than the phone', () => {
    expect(fitScale(700 / MIN_FIT + 20, 700)).toBe(1);
    expect(fitScale(2400, 700)).toBe(1);
  });

  it('does nothing before the sizes are known', () => {
    expect(fitScale(0, 700)).toBe(1);
    expect(fitScale(700, 0)).toBe(1);
  });
});

describe('FitScroll', () => {
  it('shrinks the content once it knows the phone is a little short, and gives the scroll nothing extra', async () => {
    await render(
      <FitScroll testID="fit">
        <Text>Last small line</Text>
      </FitScroll>,
    );
    expect(shrinkOf('fit')).toBe(1);
    await fireEvent(screen.getByTestId('fit'), 'layout', layout(360, 700));
    await fireEvent(screen.getByTestId('fit-content'), 'layout', layout(360, 760));
    const scale = shrinkOf('fit');
    expect(scale).toBe(fitScale(760, 700));
    expect(scale).toBeLessThan(1);
    expect(screen.getByText('Last small line')).toBeTruthy();
  });

  it('leaves a long screen alone', async () => {
    await render(
      <FitScroll testID="fit">
        <Text>A long list</Text>
      </FitScroll>,
    );
    await fireEvent(screen.getByTestId('fit'), 'layout', layout(360, 700));
    await fireEvent(screen.getByTestId('fit-content'), 'layout', layout(360, 1900));
    expect(shrinkOf('fit')).toBe(1);
  });

  it('does not jump when the keyboard makes the room shorter', async () => {
    await render(
      <FitScroll testID="fit">
        <Text>A form</Text>
      </FitScroll>,
    );
    await fireEvent(screen.getByTestId('fit'), 'layout', layout(360, 700));
    await fireEvent(screen.getByTestId('fit-content'), 'layout', layout(360, 680));
    expect(shrinkOf('fit')).toBe(1);
    const open = jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
    await fireEvent(screen.getByTestId('fit'), 'layout', layout(360, 640));
    expect(shrinkOf('fit')).toBe(1);
    open.mockReturnValue(false);
    await fireEvent(screen.getByTestId('fit'), 'layout', layout(360, 640));
    expect(shrinkOf('fit')).toBeLessThan(1);
    open.mockRestore();
  });

  it('stays one real screen part on Android, shrunk or not: a box being typed in never loses the keyboard', async () => {
    await render(
      <FitScroll testID="fit">
        <Text>A form with an error line</Text>
      </FitScroll>,
    );
    const inner = screen.getByTestId('fit-content');
    expect(inner.props.collapsable).toBe(false);
    expect(inner.parent?.props.collapsable).toBe(false);
  });

  it('with grow, the content is at least as tall as the phone', async () => {
    await render(
      <FitScroll testID="fit" grow>
        <Text>Short page</Text>
      </FitScroll>,
    );
    await fireEvent(screen.getByTestId('fit'), 'layout', layout(360, 700));
    const style = StyleSheet.flatten(screen.getByTestId('fit-content').props.style) as { minHeight?: number };
    expect(style.minHeight).toBe(700);
  });
});

describe('a next step put into the same page opens at the top (small phone, 26 Dec 2026)', () => {
  const Step = ({ n }: { n: number }) => {
    useTopOn(n);
    return <Text>step</Text>;
  };
  const scrolls = () => jest.spyOn(scroll, 'up').mockImplementation(() => undefined);
  afterEach(() => jest.restoreAllMocks());

  it('goes up when the page or a step inside it changes, and stays where it is otherwise', async () => {
    const up = scrolls();
    const page = (p: number, n: number) => (
      <FitScroll page={p}>
        <Step n={n} />
      </FitScroll>
    );
    const { rerender } = await render(page(1, 1));
    up.mockClear();
    await rerender(page(1, 1));
    expect(up).not.toHaveBeenCalled();
    await rerender(page(2, 1));
    expect(up).toHaveBeenCalledTimes(1);
    await rerender(page(2, 2));
    expect(up).toHaveBeenCalledTimes(2);
  });

  it('a card or a payment goes up only when its state changes, not when it is first known', async () => {
    const up = scrolls();
    const Pay = ({ state }: { state: string | null }) => {
      useTopOn(state, false);
      return <Text>pay</Text>;
    };
    const page = (state: string | null) => <FitScroll><Pay state={state} /></FitScroll>;
    const { rerender } = await render(page(null));
    await rerender(page('pending'));
    expect(up).not.toHaveBeenCalled();
    await rerender(page('confirming'));
    expect(up).toHaveBeenCalledTimes(1);
  });

  it('a screen with a new title is a new step', async () => {
    const up = scrolls();
    const { rerender } = await render(<Screen header={<Header title="Salary you want" />}><Text>a</Text></Screen>);
    up.mockClear();
    await rerender(<Screen header={<Header title="When can you work?" />}><Text>b</Text></Screen>);
    expect(up).toHaveBeenCalledTimes(1);
  });
});

describe('a page top with more in it, like the ID card on Home', () => {
  it('moves away with the page, while a plain top stays', async () => {
    await render(
      <Screen testID="home" header={<Header><Text>My ID card</Text></Header>}>
        <Text>Jobs for you</Text>
      </Screen>,
    );
    expect(within(screen.getByTestId('home-body')).getByText('My ID card')).toBeTruthy();
    await screen.rerender(
      <Screen testID="home" header={<Header title="Jobs" />}>
        <Text>Jobs for you</Text>
      </Screen>,
    );
    expect(within(screen.getByTestId('home-body')).queryByText('Jobs')).toBeNull();
    expect(screen.getByText('Jobs')).toBeTruthy();
  });
});
