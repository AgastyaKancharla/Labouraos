import { createContext, useEffect, useState } from 'react';
import { Dimensions, Keyboard, type KeyboardEvent } from 'react-native';

/** Less than this left above the keyboard, and the page's blue top, bottom button and tabs make way for the box being typed in. */
export const TIGHT_ROOM = 460;

export type KeyboardRoom = 'closed' | 'open' | 'tight';

/** The keyboard of the phone: closed, open with room to spare, or open on a small phone. */
export function useKeyboardRoom(): KeyboardRoom {
  const [room, setRoom] = useState<KeyboardRoom>('closed');
  useEffect(() => {
    const shown = (e?: KeyboardEvent) => setRoom(Dimensions.get('window').height - (e?.endCoordinates?.height ?? 0) < TIGHT_ROOM ? 'tight' : 'open');
    const listeners = [Keyboard.addListener('keyboardDidShow', shown), Keyboard.addListener('keyboardDidHide', () => setRoom('closed'))];
    return () => listeners.forEach((l) => l.remove());
  }, []);
  return room;
}

/** True inside a page whose room above the keyboard is tight. */
export const Tight = createContext(false);

interface Box { top: number; bottom: number }

/**
 * How far a page must still scroll so that the box being typed in, and what stands right under it (its button, the first
 * answers of a search), are in sight above the keyboard, without pushing the box's own label off the top.
 */
export function scrollFor(box: Box, page: Box, under = 90, label = 40): number {
  const missing = box.bottom + under - page.bottom;
  const spare = box.top - label - page.top;
  return Math.max(0, Math.min(missing, spare));
}
