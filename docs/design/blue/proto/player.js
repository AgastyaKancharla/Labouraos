// Shows the screens and makes them work: links, state, small controls.
const $ = (id) => document.getElementById(id);
const stage = $('stage');
const NAME = {};
LIST.forEach(([, items]) => items.forEach(([file, title]) => { NAME[file] = title; }));
const code = (file) => file === 'Main' ? 'Start' : file.split('-')[0];
const parsed = {};
let scr = null, root = null, here = '', queued = false, timer = 0;

function template(file) {
  if (!parsed[file]) { const t = document.createElement('template'); t.innerHTML = SCREENS[file]; parsed[file] = t.content; }
  return parsed[file];
}
// {{ a.b }} is looked up in the values of the screen
const look = (path, env) => path.split('.').reduce((v, k) => v == null ? v : v[k], env);
const whole = /^\s*\{\{\s*([\w$.]+)\s*\}\}\s*$/;
const read = (s, env) => { const m = s.match(whole); return m ? look(m[1], env) : s; };
const fill = (s, env) => s.includes('{{') ? s.replace(/\{\{\s*([\w$.]+)\s*\}\}/g, (_, p) => { const v = look(p, env); return v == null ? '' : v; }) : s;
const unitless = /^(opacity|flex|fontWeight|lineHeight|zIndex)$/;
const css = (o) => Object.entries(o).map(([k, v]) => k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()) + ':' + (typeof v === 'number' && v && !unitless.test(k) ? v + 'px' : v)).join(';');
const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

function make(file, props) {
  const C = LOGIC[file];
  const it = C ? new C(props) : { props, state: {}, renderVals: () => ({}) };
  it.file = file; it.kids = {};
  return it;
}
const fresh = []; // parts that move by themselves start once they are on the page
const begin = () => fresh.splice(0).forEach((it) => it.componentDidMount());
function draw(it) {
  const env = it.renderVals(), old = it.kids, out = document.createDocumentFragment();
  notice(it.file, it.props, env);
  it.kids = {};
  walk(template(it.file).childNodes, env, out, it, old, '');
  if (!it.up) { it.up = true; if (it.componentDidMount) fresh.push(it); }
  return out;
}
function walk(nodes, env, out, it, old, path) {
  nodes.forEach((n, i) => {
    const at = path + '/' + i;
    if (n.nodeType === 3) { out.appendChild(document.createTextNode(fill(n.data, env))); return; }
    if (n.nodeType !== 1) return;
    const tag = n.localName;
    if (tag === 'sc-if') { if (read(n.getAttribute('value'), env)) walk(n.childNodes, env, out, it, old, at); return; }
    if (tag === 'sc-for') {
      (read(n.getAttribute('list'), env) || []).forEach((x, k) => walk(n.childNodes, Object.assign({}, env, { [n.getAttribute('as')]: x }), out, it, old, at + ':' + k));
      return;
    }
    if (tag === 'dc-import') {
      const props = {};
      for (const a of n.attributes) if (a.name !== 'name') props[camel(a.name)] = read(a.value, env);
      const file = n.getAttribute('name'), kid = old[at] || make(file, props);
      kid.props = props; it.kids[at] = kid;
      out.appendChild(draw(kid));
      return;
    }
    const el = document.createElementNS(n.namespaceURI, tag);
    el.acts = {};
    for (const a of n.attributes) {
      const v = read(a.value, env);
      if (a.name === 'ref') { if (!it.up && typeof v === 'function') v(el); continue; }
      if (a.name.startsWith('on')) { if (typeof v === 'function') el.acts[a.name.slice(2)] = v; continue; }
      if (a.name === 'style' && v && typeof v === 'object') { el.setAttribute('style', css(v)); continue; }
      if (v == null || (v === false && !a.name.startsWith('aria-'))) continue;
      el.setAttribute(a.name, typeof v === 'string' ? fill(v, env) : String(v));
    }
    walk(n.childNodes, env, el, it, old, at);
    out.appendChild(el);
  });
}
// Changes only what is different, so typing, scrolling and movement carry on
function patch(a, b) {
  const from = [...a.childNodes], to = [...b.childNodes];
  to.forEach((n, i) => {
    const o = from[i];
    if (!o) { a.appendChild(n); return; }
    if (o.nodeName !== n.nodeName || o.nodeType !== n.nodeType || (o.className && o.className.baseVal === undefined && (o.className === 'host') !== (n.className === 'host'))) { a.replaceChild(n, o); return; }
    if (n.nodeType === 3) { if (o.data !== n.data) o.data = n.data; return; }
    if (n.nodeType !== 1) return;
    o.acts = n.acts;
    for (const x of [...o.attributes]) if (!n.hasAttribute(x.name)) o.removeAttribute(x.name);
    for (const x of n.attributes) if (o.getAttribute(x.name) !== x.value) o.setAttribute(x.name, x.value);
    if (o.localName === 'input' && n.hasAttribute('value') && o.value !== n.getAttribute('value')) o.value = n.getAttribute('value');
    patch(o, n);
  });
  from.slice(to.length).forEach((o) => o.remove());
}
function full() { const f = draw(root); adjust(here, f); showPicked(here, f); translate(here, f); nameIt(f); return f; }
// The company name is drawn in its own lettering, in every language
function nameIt(box) {
  const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), all = []; while (w.nextNode()) if (w.currentNode.data.includes('Laboura') && !w.currentNode.parentElement?.closest('.lb')) all.push(w.currentNode);
  all.forEach((n) => { const f = document.createDocumentFragment(); n.data.split('Laboura').forEach((t, i) => { if (i) { const b = document.createElement('span'); b.className = 'lb'; b.textContent = 'Laboura'; f.append(b); } if (t) f.append(t); }); n.replaceWith(f); });
}
function redraw() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; if (root) { patch(scr, full()); settle(); Dots(scr); filled(0); Morph.over(); } });
}
// A part of the card that has just been filled lights up
let onCard = {};
function filled(wait, quiet) {
  const c = scr.querySelector('.live9'), now = {}; let lit = false; if (!c) { onCard = {}; return; }
  c.querySelectorAll('[data-f]').forEach((e) => { now[e.dataset.f] = e.className + e.textContent + e.style.background.length; });
  const n = c.querySelector('.who7>b'); if (n) { n.style.fontSize = ''; for (let z = 20; z > 14 && n.scrollWidth > n.clientWidth + 1; z--) n.style.fontSize = z + 'px'; }
  if (!quiet && !matchMedia('(prefers-reduced-motion: reduce)').matches) c.querySelectorAll('[data-f]').forEach((e) => {
    if (onCard[e.dataset.f] === undefined || onCard[e.dataset.f] === now[e.dataset.f]) return;
    lit = true; (e.closest('.row7 div') || e).animate([{ transform: 'scale(1)', filter: 'brightness(1)' }, { transform: 'scale(1.07)', filter: 'brightness(1.45) drop-shadow(0 0 10px rgba(190,220,255,.95))', offset: .35 }, { transform: 'scale(1)', filter: 'brightness(1)' }], { duration: 520, delay: wait, easing: 'ease-out' });
  });
  if (lit) {
    c.animate([{ transform: 'perspective(900px) rotateX(0) rotateY(0)' }, { transform: 'perspective(900px) rotateX(7deg) rotateY(-7deg)', offset: .35 }, { transform: 'perspective(900px) rotateX(-2deg) rotateY(3deg)', offset: .7 }, { transform: 'perspective(900px) rotateX(0) rotateY(0)' }], { duration: 760, delay: wait, easing: 'ease-out' });
    const s = c.querySelector('.seal7'); if (s) s.animate([{ filter: 'none' }, { filter: 'brightness(1.35) drop-shadow(0 0 12px #A9CBFF)', offset: .35 }, { filter: 'none' }], { duration: 760, delay: wait });
  }
  onCard = now;
}
// A very tall button area scrolls with the page instead of covering it
function settle() { stage.querySelectorAll('.foot').forEach((f) => { f.classList.toggle('flow', f.offsetHeight > 200); }); snug(); }
// Sign-up pages sit a little closer together until the whole page fits this phone, in any language
function snug() {
  const over = () => scr.scrollHeight - scr.clientHeight > 1;
  scr.classList.remove('t1', 't2', 't3');
  if (scr.querySelector('.fit9, .lang8, .mid8:not(.top9)')) ['t1', 't2', 't3'].some((c) => { if (!over()) return true; scr.classList.add(c); return false; });
}

function show(file) {
  if (!SCREENS[file]) file = 'Main';
  clearTimeout(timer);
  const first = !scr;
  if (here !== file) mine.from = here;
  here = file; howFar(file); root = make(file, homeProps(file));
  const lit = scr && scr.querySelector('canvas.dots8'), next = full(), flows = !!(lit && next.querySelector('canvas.dots8')); // the light flows on when both pages have it
  const old = scr; scr = document.createElement('div'); scr.className = 'scr';
  scr.appendChild(next);
  [...stage.children].forEach((x) => { if (x !== old) x.remove(); }); stage.appendChild(scr); settle(); Dots(scr);
  if (!Morph.run(old, scr, flows)) { if (old) old.remove(); if (!first) scr.classList.add(flows ? 'flows' : 'in'); } // no tap: a plain change
  begin(); Morph.over(); filled(flows ? 420 : 0, !flows);
  $('pill').textContent = 'Prototype ' + code(file) + ' ▾';
  $('where').textContent = code(file) + ', ' + (NAME[file] || '');
  document.querySelectorAll('#all button').forEach((b) => b.classList.toggle('on', b.dataset.go === file));
  inEnglish(file); topBar(); scr.addEventListener('scroll', topBar);
  if (file === 'J22-PayChecking') timer = setTimeout(() => { if (here === file) go('J24-PaySuccess'); }, 2800); // the payment company answers
  if (file === 'Main') timer = setTimeout(() => { if (here === 'Main' && !document.body.classList.contains('open')) go('S02-Language'); }, 2900);
}
function go(file) {
  document.body.classList.remove('open');
  if (file === here) { show(file); return; }
  location.hash = file;
}
function toast(t) { const e = $('toast'); e.textContent = say(t); nameIt(e); e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 1900); }

const CHECK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.500L19 7.500"/></svg>';
// Controls on screens that only show a choice: make the choice change
// Other, Other reason and Something else open a box to type in
const OTHERS = ['Other', 'Other reason', 'Something else'], ASK = { R02: 'Type what you do', H03: 'Type what it is about' };
function otherBox(b) {
  const group = b.parentNode; if (!group || !(b.hasAttribute('aria-pressed') || b.hasAttribute('aria-checked') || b.querySelector('.radio')) || b.dataset.lit || scr.querySelector('textarea')) return;
  const old = group.nextElementSibling; if (old && old.classList.contains('type9')) old.remove();
  if (!OTHERS.some((t) => b.textContent.trim() === t || b.textContent.trim() === say(t))) return;
  const d = document.createElement('div'); d.className = 'type9'; const i = document.createElement('input'); i.className = 'inp'; i.placeholder = say(ASK[here.split('-')[0]] || 'Type the reason'); i.setAttribute('aria-label', i.placeholder); i.style.fontWeight = 700; d.append(i); group.after(d); i.focus({ preventScroll: true }); setTimeout(() => d.scrollIntoView({ block: 'center', behavior: 'smooth' }), 80);
}
function small(b) {
  const tick = b.querySelector('.tick');
  if (tick) { const on = tick.classList.toggle('on'); tick.innerHTML = on ? CHECK : ''; if (tick.hasAttribute('aria-checked')) tick.setAttribute('aria-checked', on); return true; }
  const sw = b.classList.contains('sw') ? b : b.querySelector('.sw');
  if (sw) { b.setAttribute('aria-checked', sw.classList.toggle('on')); return true; }
  if (b.querySelector('.radio')) {
    const now = [...b.parentNode.children].find((x) => x !== b && x.querySelector('.radio.on'));
    if (now) { const c = now.className, s = now.getAttribute('style'); now.className = b.className; now.setAttribute('style', b.getAttribute('style') || ''); b.className = c; b.setAttribute('style', s || ''); now.querySelector('.radio').classList.remove('on'); now.setAttribute('aria-pressed', false); }
    b.querySelector('.radio').classList.add('on'); b.setAttribute('aria-pressed', true); return true;
  }
  if (b.hasAttribute('aria-pressed') || b.classList.contains('chip')) {
    const all = [...b.parentNode.children].filter((x) => x.localName === 'button'), on = all.filter((x) => x.getAttribute('aria-pressed') === 'true' || x.classList.contains('on'));
    if (on.length > 1 || (on.length === 1 && on[0] === b && all.length === 1) || !on.length) { b.classList.toggle('on'); b.setAttribute('aria-pressed', b.classList.contains('on')); return true; }
    if (on[0] !== b) { const o = on[0], c = o.className, s = o.getAttribute('style'); o.className = b.className; o.setAttribute('style', b.getAttribute('style') || ''); b.className = c; b.setAttribute('style', s || ''); o.setAttribute('aria-pressed', false); b.setAttribute('aria-pressed', true); }
    return true;
  }
  const count = b.closest('.count');
  if (count) {
    const t = count.querySelector('b'), m = t.textContent.match(/[\d,]+/);
    if (m) { const v = Number(m[0].replace(/,/g, '')), d = (t.textContent.includes('₹') ? 500 : 1) * (b === count.querySelector('button') ? -1 : 1); t.textContent = t.textContent.replace(m[0], Math.max(t.textContent.includes('₹') ? 500 : 0, v + d).toLocaleString('en-IN')); }
    return true;
  }
  return false;
}
stage.addEventListener('click', (e) => {
  for (let el = e.target; el && el !== stage; el = el.parentNode) {
    if (el.localName === 'a' || el.localName === 'button') tapped(here, el);
    if (el.acts && el.acts.click) { e.preventDefault(); el.acts.click(e); return; }
    if (el.localName === 'a' && /^https:\/\/www\.google\.com\/maps\//.test(el.getAttribute('href') || '')) return; // Google Maps opens beside the prototype
    if (el.localName === 'a') {
      e.preventDefault();
      if (here === 'S04-Mobile' && /^S05/.test(el.getAttribute('href') || '')) { const k = stage.querySelector('.ask44 .tick'); if (k && !k.classList.contains('on')) { k.classList.add('miss31'); toast('Tick the box first'); return; } }
      const m = (el.getAttribute('href') || '').match(/^([\w-]+)\.dc\.html$/);
      if (m) go(m[1]); else toast('This works in the real app');
      return;
    }
    if (el.localName === 'button' && el.lang) { useLanguage(el.lang); redraw(); return; }
    if (el.matches('.pull8')) return;
    if (el.localName === 'button') { if (!small(el)) toast('This works in the real app'); else otherBox(el); return; }
    if (el.localName === 'label' && el.querySelector('.tick')) { e.preventDefault(); small(el); return; }
  }
});
for (const kind of ['input', 'change']) stage.addEventListener(kind, (e) => {
  const el = e.target, act = el.acts && (el.acts.input || el.acts.change);
  if (act) act(e);
  if (kind === 'input' && el.closest('.otp') && el.value) { el.value = el.value.slice(-1); const next = el.nextElementSibling; if (next) next.focus(); }
});

LIST.forEach(([title, items]) => {
  const box = document.createElement('div'), h = document.createElement('h2');
  h.textContent = title; box.appendChild(h);
  items.forEach(([file, name]) => { const b = document.createElement('button'), s = document.createElement('span'); b.dataset.go = file; s.textContent = code(file); b.append(s, name); box.appendChild(b); });
  $('all').appendChild(box);
});
$('guide').addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go); });
$('find').addEventListener('input', () => {
  const q = $('find').value.trim().toLowerCase();
  document.querySelectorAll('#all button').forEach((b) => { b.hidden = !!q && !b.textContent.toLowerCase().includes(q); b.style.display = b.hidden ? 'none' : ''; });
  document.querySelectorAll('#all div').forEach((d) => { d.style.display = d.querySelector('button:not([hidden])') ? '' : 'none'; });
});
$('pill').onclick = () => document.body.classList.add('open');
$('shut').onclick = () => { document.body.classList.remove('open'); if (here === 'Main') show('Main'); };

// The screens are drawn 390 wide. On a phone they grow or shrink to fill it
function fit() {
  const w = innerWidth, h = innerHeight, wide = w >= 820, p = $('phone');
  document.body.className = (wide ? 'wide' : 'small') + (document.body.classList.contains('open') && !wide ? ' open' : '');
  if (wide) { const k = Math.min(1, (h - 48) / 844); p.style.height = '844px'; p.style.transform = `translate(${380 + (w - 380 - 390 * k) / 2}px,${(h - 844 * k) / 2}px) scale(${k})`; }
  else { const k = Math.min(w / 390, 1.25); p.style.height = h / k + 'px'; p.style.transform = `translate(${(w - 390 * k) / 2}px,0) scale(${k})`; }
}
addEventListener('resize', fit);
addEventListener('hashchange', () => show(location.hash.slice(1) || 'Main'));
fit();
show(location.hash.slice(1) || 'Main');

// The clock and the battery of the phone: this is why each page starts a little lower
function clock() { $('time').textContent = new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).replace(/ ?[ap]m/i, ''); }
clock(); setInterval(clock, 20000);
// White clock on a blue top, dark clock on a light page, and a dark blue strip once the page moves
function topBar() {
  const moved = scr.scrollTop > 24, blue = here === 'J17-JobDetails' || scr.querySelector('.wal8') || scr.querySelector('.sky8[data-on=night]') || scr.querySelector('.app > .blue, .app > .hero, .app > .first, .app > .top, .app > .lang30, .app .top10, .app .hero, .app .top');
  $('bar').className = moved ? 'solid' : blue ? 'light' : '';
}
