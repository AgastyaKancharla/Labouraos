import type { ReactNode } from 'react';
import { B } from '../ui';
import { t2, type V2Vars } from './index';

/** A sentence with bold words: `rich('We keep only your <b>area</b>.')`, in the app's language. Goes inside <Txt>. */
export function rich(text: string, vars?: V2Vars, boldColor?: string): ReactNode[] {
  return t2(text, vars)
    .split(/(<b>.*?<\/b>)/)
    .filter((part) => part !== '')
    .map((part, i) => {
      const bold = /^<b>(.*)<\/b>$/.exec(part);
      return bold ? (
        <B key={i} color={boldColor}>
          {bold[1]}
        </B>
      ) : (
        part
      );
    });
}
