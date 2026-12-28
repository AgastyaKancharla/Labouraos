import { useEffect, useRef, useState, type RefObject } from 'react';

/**
 * Owner, 28 Dec 2026: Save never silently blocks. Every missing field is red (a field with an error, or a block marked
 * `data-missing`); after a press on Save the page goes to the first one and puts the cursor in it.
 */
export function useGoToMissing(): { ref: RefObject<HTMLDivElement | null>; go: () => void } {
  const ref = useRef<HTMLDivElement | null>(null);
  const [presses, setPresses] = useState(0);
  useEffect(() => {
    if (presses === 0) return;
    const first = ref.current?.querySelector<HTMLElement>('.lb-field--invalid, [data-missing="true"]');
    if (!first) return;
    first.scrollIntoView?.({ block: 'center' });
    const box = 'input:not([type="hidden"]):not([readonly]):not(.lb-native-hidden), select:not(.lb-native-hidden), textarea, button';
    first.querySelector<HTMLElement>(box)?.focus({ preventScroll: true });
  }, [presses]);
  return { ref, go: () => setPresses((n) => n + 1) };
}
