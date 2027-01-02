// What the prototype remembers from tap to tap, so later screens show the plan, person and job that were picked.
const mine = { plan: '15', person: null, job: null };
const WOMEN = ['Lakshmi', 'Asha', 'Meena', 'Deepa', 'Shanti'];
const PHOTOS = ['Ramesh', 'Imran', 'Lakshmi', 'Kiran', 'Meena', 'Arjun', 'Naveen', 'Asha', 'Deepa', 'Ravi'];
const people = {};

function words(node, change) {
  const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const t = change(w.currentNode.data); if (t !== w.currentNode.data) w.currentNode.data = t; }
}
const byText = (box, sel, text) => [...box.querySelectorAll(sel)].find((e) => e.textContent.trim() === text);
const rowOf = (box, label) => { const e = byText(box, '.sub', label); return e && e.closest('.between'); };

// The business side, for the person who was picked
function forPerson(file, box) {
  const p = mine.person;
  if (!p || p.name === 'Sanketh' || !/^B(2[0-9]|10)/.test(file)) return;
  const years = p.years ? p.years + (p.years === 1 ? ' year' : ' years') : 'new';
  let part = box;
  if (/^B10/.test(file)) { box.querySelectorAll('.meet13, [data-who="Sanketh Prasad"]').forEach((e) => words(e, (t) => t.replace(/Sanketh Prasad|Sanketh/g, p.name))); return; }
  if (file === 'B24-Interviews') {
    [...box.querySelectorAll('article')].forEach((a) => { if (a.querySelector('b').textContent.startsWith(p.name)) a.remove(); });
    part = [...box.querySelectorAll('article')].find((a) => a.textContent.includes('Sanketh'));
    if (!part) return;
  }
  part.querySelectorAll('.got46').forEach((e) => { if (e.textContent !== 'SP') return; if (PHOTOS.includes(p.name)) e.style.backgroundImage = 'url(assets/face/' + p.name.toLowerCase() + '.webp)'; else { e.style.backgroundImage = ''; e.classList.remove('got46'); } });
  words(part, (t) => {
    if (t.trim() === 'SP') return p.name[0];
    let s = t.replace('Delivery, 1 year, 2 km away', `${p.work}, ${years}, ${p.km} km away`).replace('23 years, lives 2 km away', `${p.age} years, lives ${p.km} km away`);
    if (s.trim() === 'Delivery, 1 year') s = `${p.work}, ${years}`;
    if (s.trim() === 'Kannada, Hindi') s = p.langs.join(', ');
    if (file === 'B25-Interview' && s.trim() === '₹15,000') s = p.pay;
    if (p.job) s = s.replace(/Delivery Boy/g, p.job);
    s = s.replace(/Sanketh Prasad|Sanketh/g, p.name);
    if (WOMEN.includes(p.name)) s = s.replace(/\bHe\b/g, 'She').replace(/\bhe\b/g, 'she').replace(/\bhis\b/g, 'her').replace(/\bhim\b/g, 'her');
    return s;
  });
}

// The business side, on the ₹499 plan: one person, no replacement, nothing more to pay
function forPlan(file, box) {
  if (file === 'B20-ChoosePlan' && mine.agreed) box.querySelectorAll('[href^="B20b-"]').forEach((e) => e.setAttribute('href', 'B21-Pay.dc.html'));
  if (file === 'B21-Pay') mine.agreed = true;
  if (!/^B2[12478]/.test(file)) { if (mine.plan !== '499') return; }
  else if (mine.plan === '499') words(box, (t) => t.replace(/₹2,655/g, '₹589').replace('₹2,250 + ₹405', '₹499 + ₹90'));
  else if (mine.person && mine.person.job === 'Stock Helper') words(box, (t) => t.replace(/₹2,655/g, '₹2,301').replace(/₹2,250/g, '₹1,950').replace(/₹405/g, '₹351').replace(/₹15,000/g, '₹13,000'));
  if (mine.plan !== '499') return;
  if (file === 'B20b-BeforeYouPay') box.querySelectorAll('[data-p]').forEach((e) => { e.hidden = e.dataset.p !== '499'; });
  if (file === 'B21-Pay') {
    rowOf(box, 'You picked').querySelector('b').textContent = '₹499, one person'; rowOf(box, 'Monthly pay in your vacancy').remove();
    rowOf(box, '15% of pay').querySelector('b').textContent = '₹499'; rowOf(box, '15% of pay').querySelector('.sub').textContent = 'One person'; rowOf(box, 'GST, 18%').querySelector('b').textContent = '₹90';
    const one = byText(box, 'h3', 'One hire'); one.textContent = 'One person'; one.nextElementSibling.textContent = 'You can call one person for interview for this payment.';
    const rep = byText(box, 'h3', '60 days replacement'); rep.textContent = 'No replacement'; rep.nextElementSibling.textContent = 'If they leave, ₹499 does not give another person.';
  }
  if (file === 'B21b-ScanToPay') words(box, (t) => t.replace('15% with replacement', '₹499 for one person'));
  if (file === 'B22-PaymentDone') { const b = byText(box, 'b', 'Meet more people'); b.textContent = 'One person for this ₹499'; b.nextElementSibling.textContent = 'Nothing more to pay later'; }
  if (file === 'B27-FirstDay') box.querySelector('[data-rep]').remove();
  if (file === 'B28-Hired') { words(box, (t) => t.startsWith('Tell us within 2 days') ? 'We ask you both if the person came' : t); rowOf(box, 'Replacement until').remove(); rowOf(box, 'Replacements left').remove(); }
  if (file === 'B29-NotSelected') box.querySelector('.card.tint').remove();
}

const MON = { long: 'Monday, 4 January 2027', at: '4:00 PM', home: { title: 'Your interview', mon: 'Jan', date: '4', week: 'Mon', sub: '4:00 PM, Fresh Basket Store' } }, TUE = { long: 'Tuesday, 5 January 2027', at: '10:00 AM', home: { title: 'Your interview', mon: 'Jan', date: '5', week: 'Tue', sub: '10:00 AM, Fresh Basket Store' } };
// The job seeker side, for the job that was picked
function forJob(file, box) {
  const j = mine.job;
  const look = mine.look, top = box.querySelector('.job22');
  if (/^J3[34]/.test(file) && look && top) { top.querySelector('h3').textContent = look.h; top.querySelector('p').textContent = look.p; top.querySelector('img').src = look.img; top.querySelector('.pay').textContent = look.pay; }
  if (/^J33c/.test(file) && look && /stock-helper/.test(look.img)) words(box, (t) => t.trim() === 'Sat, 2 Jan, 11:00 AM' ? 'Mon, 4 Jan, 4:00 PM' : t);
  if (/^J35/.test(file) && mine.time) words(box, (t) => t.trim() === 'Saturday, 2 January 2027' ? mine.time.long : t.trim() === '11:00 AM' ? mine.time.at : t);
  if (/^J35/.test(file) && (look || j)) words(box, (t) => t.trim() === 'Delivery Boy interview' ? (look ? look.h : j.t) : t);
  if (/^J18/.test(file) && mine.biz && mine.biz.shot && /Back to my business/.test(box.textContent)) { const i = box.querySelector('.pic23 > img'); if (i) i.src = mine.biz.shot; }
  if (/^J18/.test(file) && j) words(box, (t) => t.trim() === '2 km from you' ? j.km + ' km from you' : t);
  if (look && /^J3[345]/.test(file)) return;
  if (!j || j.t === 'Delivery Boy') return;
  if (/^J3(0|3|4)/.test(file) && box.querySelector('.job22')) { const c = box.querySelector('.job22'); c.querySelector('h3').textContent = j.t; c.querySelector('p').textContent = `${j.area}, ${j.km} km`; c.querySelector('.pay').textContent = j.pay; c.querySelector('img').src = j.img; }
  if (file === 'J31-Applications') {
    const sent = [...box.querySelectorAll('article')].find((a) => a.querySelector('.tag').textContent === 'Sent');
    if (!sent || [...box.querySelectorAll('article h3')].some((h) => h.textContent === j.t)) return;
    const c = sent.cloneNode(true);
    c.querySelector('h3').textContent = j.t; c.querySelector('p').textContent = `${j.area}, ${j.km} km`;
    c.querySelector('img').src = j.img; c.querySelector('img').alt = j.alt; c.querySelector('.pay').textContent = j.pay;
    const first = box.querySelector('article'); first.parentNode.insertBefore(c, first);
    box.querySelectorAll('.num8').forEach((e, i) => { if (i < 2) e.textContent = Number(e.textContent) + 1; });
  }
}
// The page that welcomes the person shows what they typed and picked
function forMe(file, box) {
  const m = mine.me;
  if (!m || !/^J07/.test(file)) return;
  const name = m.name || 'Sanketh Prasad', first = name.split(' ')[0];
  words(box, (t) => { const x = t.trim(); return x === 'Sanketh Prasad' ? name : x === 'Sanketh' ? first : x === 'SP' ? name.split(' ').map((n) => [...n][0]).slice(0, 2).join('').toUpperCase() : x === 'Delivery work, 1 year' && m.work && m.work + m.years !== 'Delivery1 year' ? m.work + ', ' + m.years : x === 'Delivery' && m.work ? m.work : x === 'Jayanagar' && m.area ? m.area : x === '₹15,000' && m.pay ? m.pay : t; });
  if (m.photo) box.querySelectorAll('.av8[data-f]').forEach((e) => { e.style.background = 'url(' + m.photo + ') center/cover'; });
}
// The shop of the owner, for the last page of the business sign-up
function forShop(file, box) {
  const b = mine.biz;
  if (b && b.name && /^(B03|B12b)/.test(file)) words(box, (t) => t.trim() === 'Fresh Basket Store' ? b.name : t);
  if (!b || !/^B(06|10|34|35)/.test(file)) return;
  const own = b.own || 'Prakash Rao', place = b.place || 'Jayanagar', kind = b.kind || 'Grocery';
  words(box, (t) => { const x = t.trim(); return x === 'Hello, Prakash' ? 'Hello, ' + own.split(' ')[0] : x === 'Grocery shop' && kind !== 'Grocery' ? kind : x === 'Well done, Prakash' ? 'Well done, ' + own.split(' ')[0] : x === 'Prakash Rao' ? own : x === 'Welcome to Laboura, Prakash' ? 'Welcome to Laboura, ' + own.split(' ')[0] : x === 'Fresh Basket Store' && b.name ? b.name : x === 'Grocery shop, Jayanagar' ? (kind === 'Grocery' ? 'Grocery shop' : kind) + ', ' + place : x === 'Grocery' ? kind : x === 'Jayanagar' ? place : x === '1 to 5' && b.size ? b.size : t; });
}
// The card on top of the sign-up carries what was typed from page to page
const OWN = { 'J01-AboutYou': 'name', 'J03-Work': 'job', 'J04-Area': 'area', 'J05-PayTime': 'pay shift', 'B01-AboutYou': 'owner', 'B02-YourBusiness': 'shop kind size', 'B03-Location': 'place' };
function forCard(file, box) {
  const c = box.querySelector('.live9, .gold10'); if (!c) return;
  const m = mine.me || {}, b = mine.biz || {}, v = { name: m.name, work: m.work, years: m.work ? (typeof m.years === 'number' ? (m.years === 1 ? '1 year' : m.years + ' years') : m.years) : '', job: m.card, area: m.area, pay: m.pay, shift: m.shift, owner: b.own, shop: b.name, kind: b.kind, size: b.size, place: b.place };
  if (/^J10/.test(file)) { const big = box.querySelector('.big10'); if (big) big.querySelectorAll('[data-g]:not([data-g=face])').forEach((e) => { if (v[e.dataset.g]) e.textContent = v[e.dataset.g]; }); if (m.name) words(box, (t) => t.replace('Hello, Sanketh', 'Hello, ' + m.name.split(' ')[0])); if (m.photo) box.querySelectorAll('.big10 [data-g=face]').forEach((e) => { e.style.background = 'url(' + m.photo + ') center/cover'; }); }
  c.querySelectorAll('[data-f]').forEach((e) => {
    const k = e.dataset.f;
    if (k === 'face') { if (m.photo) e.style.background = 'url(' + m.photo + ') center/cover'; }
    else if (!e.classList.contains('e9') && v[k] && !(OWN[file] || '').split(' ').includes(k)) e.textContent = v[k];
  });
}
// The picture on the card: their own photo, or the 3D picture of their kind of business or work
function forShot(file, box) {
  const m = mine.me || {}, b = mine.biz || {}, biz = /^B/.test(file), mineOwn = biz ? b.shot : m.photo;
  if (/^(B|J)10/.test(file)) {
    if (mineOwn) box.querySelectorAll('.shot16').forEach((e) => { e.style.backgroundImage = 'url(' + mineOwn + ')'; });
    const form = biz ? b.kindLit : m.lit; if (form) box.querySelectorAll('.form16').forEach((e) => e.setAttribute('src', 'assets/dots/' + form + '.webp'));
  }
  if (/^B3[45]/.test(file) && b.shot) box.querySelectorAll('.own16').forEach((e) => { e.style.background = 'url(' + b.shot + ') center/cover'; e.textContent = ''; });
}
// The number decides where the code leads. In the prototype its last digit stands for what the server knows:
// 1 a job seeker added on a call, 2 a business added by our team, 3 two profiles, 4 everything done, any other: new
const KNOWN = { 1: 'S07-WelcomeBack', 2: 'S07b-WelcomeBusiness', 3: 'S07c-PickProfile', 4: 'J10-Home' };
function forNumber(file, box) {
  if (file === 'S04-Mobile') { const i = box.querySelector('#mob'); if (i) { if (mine.number) i.value = mine.number; i.addEventListener('input', () => { mine.number = i.value = i.value.replace(/\D/g, '').slice(0, 10); }); } }
  const n = /^\d{10}$/.test(mine.number || '') ? mine.number : '';
  if (!n || file !== 'S05-Code') return;
  words(box, (t) => t.trim() === '+91 98••• ••210' ? '+91 ' + n.slice(0, 2) + '••• ••' + n.slice(7) : t);
  const to = KNOWN[n[9]]; if (to) box.querySelectorAll('a[href^="S08-"]').forEach((e) => e.setAttribute('href', to + '.dc.html'));
}
// What the shop still has to do: the pin on the map and the photo
const todo = () => { const b = mine.biz || {}; return [b.pin === false && 'pin', b.photo === false && 'photo'].filter(Boolean).join(' '); };
// No job goes live before the shop is on the map. The pages also know when they were opened from Home
function forPin(file, box) {
  const b = mine.biz || {}, to = (from, next) => box.querySelectorAll('[href^="' + from + '"]').forEach((e) => e.setAttribute('href', next + '.dc.html'));
  if (file === 'B12-PostJobPay' && b.pin === false) to('B13-JobPosted', 'B12b-PinFirst');
  if (file === 'B04-ShopPhoto' && /^B10/.test(mine.from)) { to('B06-', 'B10-Home'); to('B03-', 'B10-Home'); box.querySelectorAll('.of5, .line9').forEach((e) => e.remove()); }
  if (/^B10/.test(file) && mine.plan === '499') { const k = box.querySelector('[data-who="Sanketh Prasad"]'); if (k) k.remove(); }
}
// The golden tag comes only when everything is done: details, payment and ID check
function forTag(file, box) {
  if (todo() && file === 'B34-Profile') box.querySelectorAll('.gold8').forEach((e) => { e.className = 'wait8'; e.textContent = 'Not verified yet'; });
  if (!/^(new|checking|paid)$/.test(mine.stage || 'new') || !/^(J45|J11|J46|J49)/.test(file)) return;
  box.querySelectorAll('.av.vf').forEach((e) => e.classList.remove('vf'));
  if (/^J45/.test(file)) { const l = [...box.querySelectorAll('*')].find((e) => !e.children.length && e.textContent.trim() === 'Days left'), r = l && l.parentElement.parentElement; if (r) [...r.children].filter((c) => c.localName === 'a').forEach((c, i) => { const n = [...c.querySelectorAll('*')].find((e) => !e.children.length && /^\d+$/.test(e.textContent.trim())); if (n) n.textContent = ['0', '0', '–'][i] || n.textContent; }); }
  box.querySelectorAll('.gold8').forEach((e) => { e.className = 'wait8'; e.textContent = 'Not verified yet'; });
}
function adjust(file, box) {
  forTag(file, box); forPin(file, box); forNumber(file, box); forShot(file, box);
  forMe(file, box); forShop(file, box); forCard(file, box);
  if (file === 'B20-ChoosePlan') mine.plan = '15';
  forPlan(file, box); forPerson(file, box); forJob(file, box);
}
// Called for every screen part as it is drawn
function notice(file, props, env) {
  const me = mine.me || (mine.me = {});
  if (file === 'J03-Work' && env.picked.length) { const w = env.picked.find((x) => x.name === env.now.name) || env.picked[env.picked.length - 1]; me.work = w.name; me.years = w.years; }
  if (file === 'J03-Work') me.card = env.cardWork;
  if (file === 'J01-AboutYou') { me.name = env.name.trim().slice(0, 40); me.photo = env.photo; }
  if (file === 'J04-Area' && env.area) me.area = env.area.split(',')[0].trim();
  if (file === 'J05-PayTime' && env.pay) { me.pay = env.pay; me.shift = env.cardShift; }
  if (file === 'B02-YourBusiness') Object.assign(mine.biz || (mine.biz = {}), { name: env.board === 'Your business name' ? '' : env.board, kind: env.kindName, size: env.sizeName });
  if (file === 'B04-ShopPhoto' && env.photo) (mine.biz || (mine.biz = {})).shot = env.photo;
  if (file === 'J03-Work' && env.picked.length) me.lit = env.shape;
  if (file === 'B01-AboutYou') (mine.biz || (mine.biz = {})).own = env.name.trim();
  if (file === 'B03-Location') { const b = mine.biz || (mine.biz = {}); b.place = env.place === 'Area' ? '' : env.place; if (env.open) b.pin = true; }
  if (env.people) env.people.forEach((p) => { people[p.name] = p; });
  if (file === 'B17-Applicants' && env.jobs) env.jobs.forEach((j) => { if (j.on) mine.listJob = j.name.replace(/ \d+$/, ''); });
  if (file === 'B19-Person' && !props.self) mine.seen = props.person || null;
  if (file === 'J20-Pay499') mine.job = props.job || null;
  if (file === 'J22-PayChecking' && env.slow && mine.stage === 'new') mine.stage = 'checking';
}
// Called for every tap
function tapped(file, el) {
  const to = el.getAttribute('href') || '';
  if (/^J3[34]/.test(to) && !/^J3[45]/.test(file)) { const c = /^(J31|J33d)/.test(file) && el.closest('article'); if (c) mine.look = { h: c.querySelector('h3').textContent, p: c.querySelector('p.small').textContent, img: c.querySelector('img').getAttribute('src'), pay: c.querySelector('.pay').textContent }; else if (!/^J33/.test(file)) mine.look = null; }
  if (/^J3(1|3)/.test(file) && /^J35/.test(to)) { const s = mine.look && /stock-helper/.test(mine.look.img) || /stock-helper/.test((el.closest('article') || el).innerHTML); mine.time = s ? MON : null; }
  if (/^J34-/.test(file) && /^J35/.test(to)) { const b = stage.querySelector('.time23.on'), i = [...stage.querySelectorAll('.time23')].indexOf(b); mine.time = [null, MON, TUE][i]; }
  const label = el.getAttribute('aria-label') || '', m = label.match(/^(?:Call|Invite) (.+) for interview$/);
  if (file === 'B02-YourBusiness' && el.dataset.lit) { const b = mine.biz || (mine.biz = {}); if (el.matches('.tile8')) b.kindLit = el.dataset.lit; else b.sizeLit = el.dataset.lit; }
  if (/^S07-/.test(file) && /^J05/.test(el.getAttribute('href') || '')) mine.me = { name: 'Sanketh Prasad', work: 'Delivery', years: 1, card: 'Delivery', area: 'Jayanagar' };
  if (/^S07b/.test(file) && /^B03/.test(el.getAttribute('href') || '')) mine.biz = { own: 'Prakash Rao', name: 'Fresh Basket Store', kind: 'Grocery', size: '1 to 5', kindLit: 'store' };
  if (file === 'S05-Code' && /^J10/.test(el.getAttribute('href') || '')) { mine.stage = 'interview'; mine.me = {}; setTimeout(() => toast('Welcome back'), 900); }
  if (file === 'B03-Location' && el.matches('.later13')) (mine.biz || (mine.biz = {})).pin = false;
  if (file === 'B04-ShopPhoto' && el.localName === 'a' && el.closest('.foot')) (mine.biz || (mine.biz = {})).photo = el.matches('.btn');
  if (m) mine.person = Object.assign({ job: mine.listJob }, people[m[1]]);
  else if (/^(Call|Invite) for interview$/.test(el.textContent.trim())) mine.person = mine.seen;
  if (file === 'B20-ChoosePlan') setTimeout(() => {
    const on = stage.querySelector('.radio.on'), b = stage.querySelector('.foot .btn');
    if (!on || !b) return;
    mine.plan = on.closest('.card').textContent.includes('15% of pay') ? '15' : '499';
    b.textContent = 'Continue with ' + (mine.plan === '15' ? '15%' : '₹499');
  });
}
// Home shows the step that the person reached in this prototype
const STAGE = { 'J01-AboutYou': 'new', 'J24-PaySuccess': 'paid', 'S07-WelcomeBack': 'new', 'J30-ApplicationSent': 'applied', 'J35-Interview': 'interview', 'J38-NotSelected': 'applied', 'J39-Selected': 'got' };
const SHOP = { 'B01-AboutYou': 'new', 'S07b-WelcomeBusiness': 'new', 'B24-Interviews': 'busy', 'B26-Result': 'result', 'B28-Hired': 'hired', 'B29-NotSelected': 'busy' };
function howFar(file) {
  if (STAGE[file]) mine.stage = STAGE[file];
  if (file === 'B13-JobPosted' && mine.shop === 'new') mine.shop = 'live'; else if (SHOP[file] && !(file === 'B24-Interviews' && mine.shop === 'new')) mine.shop = SHOP[file];
}
// What a Home page is told when it opens
const homeProps = (file) => file === 'B14-Jobs' ? { stage: /^(new|live)$/.test(mine.shop || '') ? mine.shop : '' } : file === 'J10-Home' && mine.stage ? { stage: mine.stage, when: mine.time ? mine.time.home : null, shot: (mine.me || {}).photo ? 'own' : 'none' } : file === 'B10-Home' ? { stage: mine.shop || 'busy', todo: todo(), shot: mine.biz && mine.biz.name && !mine.biz.shot ? 'none' : 'own' } : {};
