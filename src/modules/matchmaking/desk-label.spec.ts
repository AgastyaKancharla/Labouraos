import { workLabel } from './desk-fit';

describe('the kinds of work on the desk', () => {
  it('a Salesman vacancy can be found under its listed trade', () => {
    expect(workLabel('Retail staff', ['Salesman', 'Retail staff', 'salesman '])).toBe('Retail staff (Salesman)');
    expect(workLabel('Cook', ['cook'])).toBe('Cook');
  });
});
