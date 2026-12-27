/** What a piece of the page stands on. Words and buttons ask for it, so white words on a blue board need no colour of their own. */
import { createContext, useContext } from 'react';

export type Ground = 'page' | 'blue' | 'navy';

export const OnGround = createContext<Ground>('page');

/** True on a blue board or a navy plate: words are white there. */
export function useDark(): boolean {
  return useContext(OnGround) !== 'page';
}
