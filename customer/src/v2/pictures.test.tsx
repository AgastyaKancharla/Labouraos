import { BUSINESS_KIND_WORDS } from './live/businessKinds';
import { KIND_PIC, PIC_NAMES, WORK_PIC, kindPic, workPic } from './pictures';

const source = require('fs').readFileSync(require('path').join(__dirname, 'pictures.tsx'), 'utf8') as string;

test('every kind of work and of business points at a picture', () => {
  for (const name of [...Object.values(WORK_PIC), ...Object.values(KIND_PIC)]) expect(PIC_NAMES).toContain(name);
});

test('every kind of business the app knows has its picture', () => {
  for (const kind of Object.keys(BUSINESS_KIND_WORDS)) expect(KIND_PIC).toHaveProperty([kind]);
});

test('a work or a kind nobody listed still has a picture', () => {
  expect(PIC_NAMES).toContain(workPic('Something else'));
  expect(kindPic('something_else')).toBe('shop');
});

test('every shape says what it is, where, and its colours', () => {
  const shapes = source.match(/'[PCR]\|[^']*'/g) ?? [];
  expect(shapes.length).toBeGreaterThan(200);
  for (const shape of shapes) {
    const parts = shape.slice(1, -1).split('|');
    expect(parts).toHaveLength(3);
    expect(parts[2]?.split(',')).toHaveLength(3);
  }
});
