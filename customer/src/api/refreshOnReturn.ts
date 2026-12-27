import { AppState } from 'react-native';
import { focusManager } from '@tanstack/react-query';

/** Back in the app from another one: what is on the screen and older than a minute is asked for again (owner, 28 Dec 2026: a new "Interested" must show on Home). */
export function refreshOnReturn(): () => void {
  const watch = AppState.addEventListener('change', (state) => focusManager.setFocused(state === 'active'));
  return () => watch.remove();
}
