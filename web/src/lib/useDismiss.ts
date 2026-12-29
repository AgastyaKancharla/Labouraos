import { useContext, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { UNSAFE_LocationContext } from 'react-router-dom';
import { stayOnScreen } from './stayOnScreen';

/**
 * One way to shut every drop-down, pop-up list and menu (owner, 29 Dec 2026: an open filter stayed open when he tapped
 * elsewhere). While `open`, it calls `onDismiss` when: a mouse or finger goes down outside `refs` (the trigger and the
 * panel), Escape is pressed, another drop-down opens, or the page changes. A drop-down inside another one (a search
 * list inside a filter panel) does not shut its parent. It only shuts: what was ticked or picked stays.
 * While open, the panel is also kept inside the screen (stayOnScreen).
 */
export type DismissReason = 'outside' | 'escape' | 'other' | 'navigate';
type Ref = RefObject<Element | null>;

interface Entry {
  elements: () => Element[];
  dismiss: (reason: DismissReason) => void;
}

/** The open ones, oldest first: Escape shuts only the newest. */
const openOnes: Entry[] = [];

const holds = (a: Entry, b: Entry) => a.elements().some((outer) => b.elements().some((inner) => outer.contains(inner)));

export function useDismiss(open: boolean, onDismiss: (reason: DismissReason) => void, refs: Ref | readonly Ref[]): void {
  const latest = useRef({ onDismiss, refs });
  latest.current = { onDismiss, refs };
  // No router (a part drawn on its own): there is no page change to watch.
  const path = useContext(UNSAFE_LocationContext)?.location?.pathname;
  const openedOn = useRef(path);

  // Before the screen is painted, so the page never jumps sideways.
  useLayoutEffect(() => {
    if (!open) return;
    return stayOnScreen([latest.current.refs].flat().flatMap((r) => (r.current ? [r.current] : [])));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const entry: Entry = {
      elements: () => [latest.current.refs].flat().flatMap((r) => (r.current ? [r.current] : [])),
      dismiss: (reason) => latest.current.onDismiss(reason),
    };
    for (const other of [...openOnes]) if (!holds(other, entry) && !holds(entry, other)) other.dismiss('other');
    openOnes.push(entry);

    const onDown = (e: Event) => {
      if (!entry.elements().some((el) => el.contains(e.target as Node))) entry.dismiss('outside');
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || openOnes[openOnes.length - 1] !== entry) return;
      // A dialog on top of this drop-down (one of its own buttons opened it) keeps its Escape.
      const covered = Array.from(document.querySelectorAll('[aria-modal="true"]')).some((modal) => !entry.elements().some((el) => modal.contains(el)));
      if (covered) return;
      // Taken before anything else hears it, so a dialog round the drop-down stays open.
      e.preventDefault();
      e.stopPropagation();
      entry.dismiss('escape');
    };
    // Capture: a row or card that stops the event on its way up cannot keep the drop-down open.
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      openOnes.splice(openOnes.indexOf(entry), 1);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  useEffect(() => {
    if (open && openedOn.current !== path) latest.current.onDismiss('navigate');
    openedOn.current = path;
  }, [path, open]);
}
