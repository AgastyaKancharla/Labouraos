import { afterEach, describe, expect, it, vi } from 'vitest';
import { stayOnScreen } from './stayOnScreen';

/** jsdom lays nothing out: the panel's box is given, and follows the styles the fit writes. */
function panelAt(left: number, top: number, width: number, height: number) {
  const root = document.createElement('div');
  const panel = document.createElement('div');
  panel.className = 'hm-panel';
  panel.style.position = 'absolute';
  root.appendChild(panel);
  document.body.appendChild(root);
  Object.defineProperty(panel, 'offsetLeft', { get: () => 0 });
  Object.defineProperty(panel, 'offsetTop', { get: () => 0 });
  panel.getBoundingClientRect = () => {
    const x = left + (parseFloat(panel.style.left) || 0);
    const y = top + (parseFloat(panel.style.top) || 0);
    const w = parseFloat(panel.style.width) || width;
    const h = Math.min(height, parseFloat(panel.style.maxHeight) || height);
    return { left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, x, y, toJSON: () => '' };
  };
  return { root, panel };
}

const screen390 = () => {
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(390);
  vi.stubGlobal('innerHeight', 844);
};

describe('stayOnScreen', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it.each([
    ['off the right', 253, 100, 300, 200],
    ['off the left', -2, 100, 230, 200],
    ['wider than the screen', 20, 100, 600, 200],
    ['off the bottom', 20, 500, 300, 900],
    ['no room below', 20, 800, 300, 400],
  ])('keeps a panel %s inside the screen with 8px to spare', (_name, left, top, width, height) => {
    screen390();
    const { root, panel } = panelAt(left, top, width, height);
    const undo = stayOnScreen([root]);
    const box = panel.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(8);
    expect(box.right).toBeLessThanOrEqual(382);
    expect(box.top).toBeGreaterThanOrEqual(8);
    expect(box.bottom).toBeLessThanOrEqual(836);
    undo();
  });

  it('ends a long panel above the phone bottom bar', () => {
    screen390();
    const bar = document.createElement('nav');
    bar.className = 'lb-bottombar';
    bar.getBoundingClientRect = () => ({ top: 784, height: 60 }) as DOMRect;
    document.body.appendChild(bar);
    const { root, panel } = panelAt(20, 445, 230, 390);
    const undo = stayOnScreen([root]);
    expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(776);
    undo();
  });

  it('leaves a panel that already fits alone', () => {
    screen390();
    const { root, panel } = panelAt(20, 100, 300, 200);
    stayOnScreen([root])();
    expect(panel.getAttribute('style')).toBe('position: absolute;');
  });
});
