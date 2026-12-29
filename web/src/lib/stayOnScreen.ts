/**
 * Keeps an open drop-down, filter or menu panel fully inside the screen (owner, 29 Dec 2026: on a phone, panels ran off
 * the right edge and the page scrolled sideways). Called by useDismiss, which every drop-down already uses: on open the
 * panel is measured and, only when it sticks out, narrowed, moved sideways, made to scroll inside itself or opened upward.
 */
const GAP = 8;
/** Less room than this below the trigger, and the panel opens upward when that side has more. */
const ROOM = 200;

/** Every panel that hangs off a trigger. A new kind of drop-down adds its class here. RowMenu places itself. */
const PANELS = '.dd, .hm-panel, .menu-list, .lb-bell__panel, .lb-search__list, .lb-combo__list, .area-picker-panel, .lb-drafts-chip__panel, .lb-att-menu, .lb-qa__sheet, .fb-found';

const SET = ['left', 'right', 'top', 'bottom', 'width', 'min-width', 'max-width', 'max-height', 'overflow', 'box-sizing'];

function fit(panel: HTMLElement): void {
  // Back to the stylesheet's own place before measuring again (the scroll position inside the panel is kept).
  const scrolled = panel.scrollTop;
  if (panel.dataset.onScreen) {
    for (const name of SET) panel.style.removeProperty(name);
    delete panel.dataset.onScreen;
  }
  const style = getComputedStyle(panel);
  if (style.position !== 'absolute' && style.position !== 'fixed') return;
  let box = panel.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const vw = document.documentElement.clientWidth || window.innerWidth;
  // On a phone the bottom bar covers the foot of the screen: a panel ends above it.
  const bar = document.querySelector('.lb-bottombar')?.getBoundingClientRect();
  const vh = bar?.height ? Math.min(window.innerHeight, bar.top) : window.innerHeight;
  const wide = box.width > vw - GAP * 2;
  if (!wide && box.left >= GAP && box.right <= vw - GAP && box.top >= GAP && box.bottom <= vh - GAP) return;

  const set = (name: string, value: string) => panel.style.setProperty(name, value);
  panel.dataset.onScreen = 'true';
  const width = Math.min(box.width, vw - GAP * 2);
  // The width is pinned: moving a panel stretched between left and right would otherwise change it.
  set('box-sizing', 'border-box');
  set('min-width', '0');
  set('max-width', `${vw - GAP * 2}px`);
  set('width', `${width}px`);
  if (wide) set('overflow', 'auto');
  box = panel.getBoundingClientRect();

  const dx = box.left < GAP ? GAP - box.left : Math.min(0, vw - GAP - box.right);
  if (dx) {
    set('left', `${panel.offsetLeft - (parseFloat(style.marginLeft) || 0) + dx}px`);
    set('right', 'auto');
  }

  if (box.top >= GAP && box.bottom <= vh - GAP) return;
  let height = Math.min(box.height, vh - GAP * 2);
  let top = box.top;
  if (box.top < GAP) {
    // Opens upward and is too tall: keep its lower edge, cut the top.
    height = Math.min(height, box.bottom - GAP);
    top = box.bottom - height;
  } else {
    const below = vh - GAP - box.top;
    const trigger = panel.parentElement?.getBoundingClientRect();
    const above = trigger ? trigger.top - 4 - GAP : 0;
    const enough = Math.min(box.height, ROOM);
    if (below >= enough) height = Math.min(height, below);
    else if (trigger && above >= enough) {
      height = Math.min(height, above);
      top = trigger.top - 4 - height;
    } else top = vh - GAP - height;
  }
  set('max-height', `${height}px`);
  set('overflow', 'auto');
  if (top !== box.top) {
    set('top', `${panel.offsetTop - (parseFloat(style.marginTop) || 0) + top - box.top}px`);
    set('bottom', 'auto');
  }
  panel.scrollTop = scrolled;
}

/** Fits every panel in `roots` now, and again when its rows change or the screen is resized. Returns the undo. */
export function stayOnScreen(roots: Element[]): () => void {
  const fitAll = () => {
    for (const root of roots) {
      const panels = Array.from(root.querySelectorAll<HTMLElement>(PANELS));
      if (root instanceof HTMLElement && root.matches(PANELS)) panels.push(root);
      panels.forEach(fit);
    }
  };
  fitAll();
  const changed = new MutationObserver(fitAll);
  for (const root of roots) changed.observe(root, { childList: true, subtree: true, characterData: true });
  window.addEventListener('resize', fitAll);
  return () => {
    changed.disconnect();
    window.removeEventListener('resize', fitAll);
  };
}
