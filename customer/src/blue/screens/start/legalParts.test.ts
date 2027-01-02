import { legalParts } from './legalParts';

describe('the parts of a legal text', () => {
  it('cuts at the headings and keeps every word', () => {
    const parts = legalParts('<p>Start.</p><section><h3>1. Who we are</h3><p>Laboura &amp; you.</p></section><h3>2. Money</h3><ul><li>One</li><li>Two</li></ul>');
    expect(parts).toEqual([
      { title: '', body: 'Start.' },
      { title: '1. Who we are', body: 'Laboura & you.' },
      { title: '2. Money', body: '• One\n• Two' },
    ]);
  });
  it('a text without headings is one part', () => {
    expect(legalParts('<p>All of it</p>')).toEqual([{ title: '', body: 'All of it' }]);
  });
});
