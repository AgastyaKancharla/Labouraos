import { accents, colors, headerGradient, heroGradient, radius, shadow, swoosh, tones } from './tokens';

/** WCAG 2.1 relative luminance and contrast ratio of two #RRGGBB colours. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/*
 * Since 27 Dec 2026 the app has its own look (the "Wanted Board" in Laboura's brand colours), so this no longer pins the
 * office software's palette. It pins the app's own colours, that nothing has a gradient or a shadow, and that every pair of
 * words and ground can be read.
 */
describe("the app's own palette (the same values as C in v2/ui.tsx)", () => {
  it('has the brand colours, one job each', () => {
    expect(colors.blue).toBe('#035CC4');
    expect(colors.navy).toBe('#032267');
    expect(colors.ink).toBe(colors.navy);
    expect(colors.gold).toBe('#F5C718');
    expect(colors.goldRaw).toBe('#F5C718');
    expect(colors.orangeRaw).toBe('#F56C07');
    expect(colors.green).toBe('#15805A');
    expect(colors.tomato).toBe('#B3202A');
    expect(colors.redRaw).toBe('#B3202A');
    expect(colors.bg).toBe('#FFFFFF');
  });

  it('is flat: no gradient, no shadow, no round corner', () => {
    expect(new Set(headerGradient).size).toBe(1);
    expect(new Set(heroGradient.colors).size).toBe(1);
    expect(new Set(swoosh.colors).size).toBe(1);
    for (const one of Object.values(shadow)) expect(one).toEqual({});
    for (const corner of Object.values(radius)) expect(corner).toBeLessThanOrEqual(5);
  });

  it('the words of the look can be read on their ground', () => {
    // Navy on white, on gold (the main button) and on orange (the tag); white on a board and on a plate.
    expect(contrast(colors.navy, colors.white)).toBeGreaterThanOrEqual(7);
    expect(contrast(colors.navy, colors.gold)).toBeGreaterThanOrEqual(7);
    expect(contrast(colors.navy, colors.orangeRaw)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.white, colors.blue)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.white, colors.navy)).toBeGreaterThanOrEqual(7);
    expect(contrast(colors.navSoft, colors.navy)).toBeGreaterThanOrEqual(7);
    expect(contrast(colors.soft, colors.white)).toBeGreaterThanOrEqual(7);
    expect(contrast(colors.tomato, colors.tomato100)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(Object.entries(accents))('%s: text colour is readable on white and on its light background', (_name, a) => {
    expect(contrast(a.fg, colors.white)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(a.fg, a.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(Object.entries(accents))('%s: the drawing on a strong colour stands out (3:1 for graphics)', (_name, a) => {
    expect(contrast(a.on, a.raw)).toBeGreaterThanOrEqual(3);
  });

  it.each(Object.entries(tones))('tag tone %s: the words are readable on their ground', (_name, t) => {
    expect(contrast(t.fg, t.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('gold and orange are never a colour for words on white (too faint)', () => {
    for (const raw of [colors.goldRaw, colors.orangeRaw]) {
      expect(contrast(raw, colors.white)).toBeLessThan(4.5);
      expect(Object.values(accents).map((a) => a.fg)).not.toContain(raw);
    }
  });
});
