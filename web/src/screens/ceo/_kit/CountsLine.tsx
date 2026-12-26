import type { ReactNode } from 'react';

/**
 * The one grey line under every number tile on the CEO screens (owner, 27 Dec 2026, "Plain words"): it says in one plain
 * sentence what the number counts, so a new staff member can read the screen without help. Same size, same grey, same place
 * everywhere (the last line of the tile). The words themselves live in `i18n/tileWords.ts`, so a line is changed once.
 * `data-counts` is how the tests find it.
 */
export function CountsLine({ children }: { children: ReactNode }) {
  if (children === undefined || children === null || children === '') return null;
  return (
    <span className="ceo-counts" data-counts="">
      {children}
    </span>
  );
}
