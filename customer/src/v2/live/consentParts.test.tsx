import { AccessibilityInfo, Text } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { readToEnd } from '@/test/readToEnd';
import { renderWithApp } from '@/test/render';
import { LegalRead, PermissionTick, firstSentence, useReadGate } from './consentParts';

const BODY = '<section><h2>1. The fee</h2><p>You pay once.</p></section>';
const scroll = (testID: string, y: number, content = 2000) =>
  fireEvent.scroll(screen.getByTestId(testID), { nativeEvent: { contentOffset: { x: 0, y }, layoutMeasurement: { width: 320, height: 400 }, contentSize: { width: 320, height: content } } });

const LONG = 'Businesses may see my first name, photo, age and work. My full name is not shown before an interview is fixed. My phone number is never shown.';
const consent = { purpose: 'profile_sharing', title: '2. Show me to businesses', description: LONG, required: true };

function Gate({ onChanged }: { onChanged?: () => void }) {
  const [hash, setHash] = useState('a');
  const gate = useReadGate(hash, onChanged);
  return (
    <>
      <Text onPress={() => setHash('b')}>new text</Text>
      <LegalRead bodyHtml={BODY} version="1.5" hash={hash} read={gate.read} onReadEnd={gate.markRead} changed={gate.changed} testID="t" />
    </>
  );
}

function Ticks({ locked, onLocked }: { locked?: boolean; onLocked?: () => void }) {
  const [on, setOn] = useState(false);
  return <PermissionTick consent={consent} on={on} locked={locked} onLocked={onLocked} onToggle={() => setOn((x) => !x)} testID="tick" />;
}

describe('the text in its window', () => {
  afterEach(() => jest.restoreAllMocks());

  it('shows the tip, is not read half way, and is read at the last line', async () => {
    const done = jest.fn();
    await renderWithApp(<LegalRead bodyHtml={BODY} hash="a" onReadEnd={done} testID="t" />);
    expect(await screen.findByTestId('t-tip')).toBeTruthy();
    await scroll('t-full', 700);
    expect(done).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('t-tip'));
    await scroll('t-full', 1590);
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith('a');
    expect(screen.queryByTestId('t-tip')).toBeNull();
    expect(screen.getByTestId('t-read')).toHaveTextContent('✓ You reached the end');
  });

  it('a text that fits is read at once', async () => {
    const done = jest.fn();
    await renderWithApp(<LegalRead bodyHtml={BODY} hash="a" onReadEnd={done} testID="t" />);
    const box = await screen.findByTestId('t-full');
    await fireEvent(box, 'layout', { nativeEvent: { layout: { height: 200, width: 320, x: 0, y: 0 } } });
    await fireEvent(box, 'contentSizeChange', 320, 200);
    expect(done).toHaveBeenCalledWith('a');
  });

  it('another text has to be read again', async () => {
    const changed = jest.fn();
    await renderWithApp(<Gate onChanged={changed} />);
    await readToEnd('t-full');
    expect(screen.getByTestId('t-read')).toBeTruthy();
    await fireEvent.press(screen.getByText('new text'));
    expect(screen.queryByTestId('t-read')).toBeNull();
    expect(screen.getByTestId('t-changed')).toHaveTextContent('The terms were updated. Please read again.');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('with a screen reader: a button to read, and a button at the end of the text', async () => {
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
    const done = jest.fn();
    await renderWithApp(<LegalRead bodyHtml={BODY} hash="a" onReadEnd={done} testID="t" />);
    expect(await screen.findByText('Read the full text')).toBeTruthy();
    expect(screen.queryByTestId('t-full')).toBeNull();
    await fireEvent.press(screen.getByTestId('t-toggle'));
    await scroll('t-page-scroll', 1600);
    expect(done).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('t-page-end'));
    expect(done).toHaveBeenCalledWith('a');
  });
});

describe('the permission ticks', () => {
  it('a locked tick does not tick and says why', async () => {
    const locked = jest.fn();
    await renderWithApp(<Ticks locked onLocked={locked} />);
    await fireEvent.press(await screen.findByTestId('tick'));
    expect(screen.getByTestId('tick').props.accessibilityState).toEqual({ checked: false, disabled: true });
    expect(screen.getByText('Read to the end first')).toBeTruthy();
    expect(locked).toHaveBeenCalled();
  });

  it('the first tap on a folded tick opens the whole text and ticks it; a screen reader always hears all of it', async () => {
    await renderWithApp(<Ticks />);
    const tick = await screen.findByTestId('tick');
    expect(screen.queryByText(LONG)).toBeNull();
    expect(screen.getByText(firstSentence(LONG)!)).toBeTruthy();
    expect(tick.props.accessibilityLabel).toBe(`2. Show me to businesses: ${LONG}`);
    await fireEvent.press(tick);
    expect(screen.getByText(LONG)).toBeTruthy();
    expect(screen.getByTestId('tick').props.accessibilityState.checked).toBe(true);
  });
});
