// Shows the job seeker side in the language that was picked.
const OWN_NAME = { en: 'English', kn: 'ಕನ್ನಡ', hi: 'हिन्दी', te: 'తెలుగు', ta: 'தமிழ்', ml: 'മലയാളം' };
// Screens that are fully translated. The others stay in English for now.
const DONE = ['Main', 'S02', 'S04', 'S04b', 'S05', 'S07', 'S07c', 'S07d', 'S08', 'S10', 'J01', 'J03', 'J03b', 'J04', 'J04b', 'J05', 'J07', 'J07b', 'J07c', 'J10', 'J10b', 'J10c', 'J10d', 'J10e', 'J10f', 'J10g', 'J10z', 'J11', 'J12', 'J13', 'J14', 'J15', 'J17', 'J18', 'J18b', 'J10h', 'J10i', 'J20', 'J20b', 'J20d', 'J20e', 'J20c', 'J21', 'J22', 'J22b', 'J24', 'J25', 'J26', 'J28', 'J30', 'J31', 'J33', 'J33b', 'J33c', 'J34', 'J34b', 'J34c', 'J34d', 'J33d', 'J35', 'J35b', 'J35c', 'J37', 'J39', 'J44', 'J45', 'J49'];
const NAMES = ['Fresh Basket Store', 'Sanketh', 'Sanketh Prasad', 'Laboura', 'WhatsApp'];
let lang = 'en', book = {}, told = false;

function useLanguage(to) {
  lang = to; book = {}; told = false;
  WORDS.en.forEach((line, i) => { book[line] = WORDS[to][i]; });
  book[''] = '';
  for (const k of Object.keys(book)) if (!(k.toLowerCase() in book)) book[k.toLowerCase()] = book[k];
}
const known = (t) => book[t] || book[t.toLowerCase()];
const put = (line, v) => book[line].replace(/\{(\w)\}/g, (_, k) => v[k]);
// One part between commas: a known word, a date, a time, an amount or a name
function part(p) {
  if (known(p)) return known(p);
  if (NAMES.includes(p) || /^[₹\d:.,\s–-]*( ?(AM|PM|km))?$/.test(p)) return p;
  const d = p.match(/^(\d{1,2}) (Dec|Jan|January)( \d{4})?$/);
  if (d) return `${d[1]} ${book[d[2]]}${d[3] || ''}`;
  const y = p.match(/^(\d+)\+? years?$/);
  if (y) return y[1] === '1' ? book['1 year'] : put('{n} years', { n: p.match(/^[\d+]+/)[0] });
  const w = p.match(/^(.+) work$/);
  if (w && w[1] in book) return put('{w} work, {y}', { w: book[w[1]], y: '' }).replace(/, $/, '');
  return null;
}
const RULES = [
  [/^(\d+) jobs?$/, (m) => m[1] === '1' ? book['1 job'] : put('{n} jobs', { n: m[1] })],
  [/^(\d+) jobs?, nearest first$/, (m) => put('{n} jobs, nearest first', { n: m[1] })],
  [/^(\d+) jobs?, highest pay first$/, (m) => put('{n} jobs, highest pay first', { n: m[1] })],
  [/^(\d+) jobs?, newest first$/, (m) => put('{n} jobs, newest first', { n: m[1] })],
  [/^(\d+) areas? in (\d+) km$/, (m) => put('{n} areas in {k} km', { n: m[1], k: m[2] })],
  [/^(\d+) jobs within (\d+) km$/, (m) => put('{n} jobs within {k} km', { n: m[1], k: m[2] })],
  [/^(\d+) jobs? open near you today$/, (m) => put('{n} jobs open near you today', { n: m[1] })],
  [/^(\d+) jobs suit you$/, (m) => put('{n} jobs suit you', { n: m[1] })],
  [/^(\d+) sent$/, (m) => put('{n} sent', { n: m[1] })],
  [/^(\d+) jobs? in (.+)$/, (m) => put('{n} jobs in {a}', { n: m[1], a: part(m[2]) || m[2] })],
  [/^Jobs in (.+)$/, (m) => put('Jobs in {a}', { a: part(m[1]) || m[1] })],
  [/^Show (\d+) jobs?$/, (m) => put('Show {n} jobs', { n: m[1] })],
  [/^Show (\d+) more jobs$/, (m) => put('Show {n} more jobs', { n: m[1] })],
  [/^No .*job like this today$/, () => put('{n} jobs', { n: 0 })],
  [/^Tell me about new (.+) jobs$/, (m) => put('Tell me about new {w} jobs', { w: part(m[1]) || m[1] })],
  [/^(.+), (\d+) km away$/, (m) => put('{a}, {n} km away', { a: part(m[1]) || m[1], n: m[2] })],
  [/^(.+)[.,] (\d+) km from you$/, (m) => put('{a}. {n} km from you', { a: line(m[1]) || m[1], n: m[2] })],
  [/^(\d+) km from you$/, (m) => put('{n} km from you', { n: m[1] })],
  [/^(\d+) (?:people|person) needed$/, (m) => m[1] === '1' ? book['1 person needed'] : put('{n} people needed', { n: m[1] })],
  [/^About ₹(\d+) a day$/, (m) => put('About ₹{n} a day', { n: m[1] })],
  [/^(\d+) of 35 jobs pays? this$/, (m) => put('{n} of 35 jobs pay this', { n: m[1] })],
  [/^Usual for Delivery: (.+)$/, (m) => put('Usual for Delivery: {x}', { x: m[1] })],
  [/^(Day shift|Night shift|Any shift), (.+), (₹[\d,]+) or more$/, (m) => put('{s}, {t}, {x} or more', { s: book[m[1]], t: book[m[2]], x: m[3] })],
  [/^(.+) jobs$/, (m) => part(m[1]) && put('{w} jobs', { w: part(m[1]) })],
  [/^Add (.+)$/, (m) => `${m[1]}: ${book.Add}`],
];
function line(t) {
  if (known(t)) return known(t);
  for (const [r, f] of RULES) { const m = t.match(r); if (m) return f(m) || null; }
  const bits = t.split(', ').map(part);
  return bits.every((b) => b !== null) ? bits.join(', ') : null;
}
const missed = new Set();
function say(t) { return line(t) || t; }
function translate(file, box) {
  stage.lang = 'en';
  if (lang === 'en' || !DONE.includes(file === 'Main' ? 'Main' : file.split('-')[0])) return;
  stage.lang = lang;
  const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const n = w.currentNode, t = n.data.trim();
    if (!/[A-Za-z]{2}/.test(t) || n.parentNode.closest('[lang]') || (file === 'J45-Profile' && n.parentNode.closest('.host'))) continue;
    const s = line(t.replace(/\s+/g, ' '));
    if (s === null) missed.add(file + ': ' + t); else n.data = n.data.replace(t, () => s);
  }
  box.querySelectorAll('h1').forEach((h) => { if (h.textContent.trim() === 'Laboura') h.classList.add('brand'); });
  box.querySelectorAll('[placeholder]').forEach((e) => { e.placeholder = say(e.placeholder); e.setAttribute('placeholder', e.placeholder); });
}
// The six tiles, and the places that show the name of the language
function showPicked(file, box) {
  if (file === 'S02-Language') {
    const was = box.querySelector('button[lang][aria-pressed="true"]'), now = box.querySelector(`button[lang="${lang}"]`);
    if (was && now && was !== now) {
      for (const k of ['background', 'color', 'borderColor']) { const x = was.style[k]; was.style[k] = now.style[k]; now.style[k] = x; }
      now.prepend(was.querySelector('span')); was.setAttribute('aria-pressed', 'false'); now.setAttribute('aria-pressed', 'true');
    }
    if (mine.from === 'J49-Settings' || mine.from === 'J11-Menu') box.querySelector('.foot .btn').setAttribute('href', mine.from + '.dc.html');
  }
  if (lang !== 'en' && (file === 'S04-Mobile' || file === 'J49-Settings')) words(box, (t) => t.trim() === 'English' ? t.replace('English', OWN_NAME[lang]) : t);
}
function inEnglish(file) {
  if (lang === 'en' || told || DONE.includes(file === 'Main' ? 'Main' : file.split('-')[0])) return;
  told = true; toast(say('This page is only in English for now'));
}
useLanguage('en');
