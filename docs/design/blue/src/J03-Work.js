const MAIN = [['Delivery', 'delivery-rider'], ['Driver', 'driver'], ['Cook', 'cook'], ['Housekeeping', 'housekeeping-staff'], ['Security', 'security-guard'], ['Sales', 'sales-staff'], ['Helper', 'kitchen-helper'], ['Waiter', 'waiter'], ['Electrician', 'electrician']];
const REST = [['Beautician', 'beautician'], ['Billing', 'counter-billing'], ['Carpenter', 'carpenter'], ['Cleaner', 'cleaner'], ['Data entry', 'data-entry'], ['Forklift driver', 'forklift-operator'], ['Front desk', 'front-desk'], ['Hair stylist', 'hair-stylist'], ['Ironing', 'laundry-ironing'], ['Loader', 'loader'], ['Machine work', 'machine-operator'], ['Mason', 'mason'], ['Nursing help', 'nursing-assistant'], ['Packing', 'packing-staff'], ['Site helper', 'site-helper'], ['Spa', 'spa-therapist'], ['Telecaller', 'telecaller'], ['Ward helper', 'ward-attendant'], ['Watchman', 'watchman']];
// Kind of work of each job that is open today
const OPEN = [['Delivery', 'Delivery'],['Delivery', 'Delivery'],['Delivery', 'Delivery'],['Delivery', 'Courier'],['Driver', 'Driver'],['Driver', 'Driver'],['Helper', 'Stock helper'],['Helper', 'Kitchen helper'],['Helper', 'Ward helper'],['Cook', 'Cook'],['Cook', 'Cook'],['Housekeeping', 'Housekeeping'],['Housekeeping', 'Housekeeping'],['Housekeeping', 'Room cleaning'],['Housekeeping', 'Laundry'],['Security', 'Guard'],['Security', 'Guard'],['Security', 'Watchman'],['Security', 'Supervisor'],['Sales', 'Sales'],['Sales', 'Sales'],['Sales', 'Sales'],['Billing', 'Billing'],['Waiter', 'Waiter'],['Waiter', 'Waiter'],['Machine work', 'Machine work'],['Packing', 'Packing'],['Packing', 'Packing'],['Electrician', 'Electrician'],['Front desk', 'Front desk'],['Data entry', 'Data entry'],['Telecaller', 'Telecaller'],['Beautician', 'Beautician'],['Beautician', 'Beautician'],['Spa', 'Spa']];
const ALSO = { Ironing: 'Laundry' };
const fits = (o, n) => o.includes(ALSO[n] || n);
const SHAPE = { Delivery: 'scooter', Driver: 'car', Cook: 'hat', Housekeeping: 'broom', Security: 'guard', Sales: 'sale', Helper: 'box', Waiter: 'tray', Electrician: 'bolt', Beautician: 'scissors', Billing: 'laptop', Cleaner: 'broom', 'Data entry': 'laptop', 'Forklift driver': 'box', 'Front desk': 'call', 'Hair stylist': 'scissors', Ironing: 'shirt', Loader: 'box', 'Machine work': 'gear', 'Nursing help': 'heart', Packing: 'box', Spa: 'heart', Telecaller: 'call', 'Ward helper': 'heart', Watchman: 'guard' };
const jobs = (n) => n + (n === 1 ? ' job' : ' jobs');
const ALL = MAIN.concat(REST);
const LANGS = ['Kannada', 'Hindi', 'English', 'Telugu', 'Tamil', 'Malayalam'];
const yrs = (n) => n === 0 ? 'New' : n === 1 ? '1 year' : n === 10 ? '10+ years' : n + ' years';
class Component extends DCLogic {
constructor(p) {
super(p);
this.state = { on: p.start || { Delivery: 1 }, own: p.own || [], langs: p.langs || ['Kannada', 'Hindi', 'English'], last: Object.keys(p.start || { Delivery: 1 })[0] || '', all: false, q: '', sheet: !!p.sheet, text: p.text || '', y: 1 };
}
renderVals() {
const s = this.state, set = (o) => this.setState(o), fn = !!this.props.onDone;
const toggle = (n) => { const on = Object.assign({}, s.on); if (n in on) delete on[n]; else on[n] = 1; set({ on, last: n in on ? n : Object.keys(on).pop() || '' }); };
const years = (n, d) => { const on = Object.assign({}, s.on); on[n] = Math.max(0, Math.min(10, on[n] + d)); set({ on }); };
const q = s.q.trim().toLowerCase(), t = s.text.trim(), low = t.toLowerCase();
const near = low.length > 1 ? ALL.filter((w) => { const n = w[0].toLowerCase(); return n.startsWith(low.slice(0, 3)) || n.includes(low) || low.includes(n); }).slice(0, 3) : [];
const nice = t ? t[0].toUpperCase() + t.slice(1) : '';
const put = (n, mine) => { const on = Object.assign({}, s.on); on[n] = s.y; set({ on, last: n, own: mine && !s.own.includes(n) ? s.own.concat(n) : s.own, sheet: false, all: false, text: '', y: 1, q: '' }); };
const mineNow = OPEN.filter((o) => Object.keys(s.on).some((n) => fits(o, n))).length, some = Object.keys(s.on).length > 0;
const extra = Object.keys(s.on).filter((n) => !MAIN.slice(0, 8).some((w) => w[0] === n)), picks = Object.keys(s.on), lead = s.last in s.on ? s.last : picks[0], tiles = {}; MAIN.slice(0, 8).forEach((w, i) => { const on = w[0] in s.on; tiles['m' + i] = { on, cls: on ? 'tile8 on' : 'tile8', tap: () => toggle(w[0]) }; });
return Object.assign(tiles, {
shape: SHAPE[s.last in s.on ? s.last : ''] || 'tools',
picked: picks.map((n) => ({ name: n, years: yrs(s.on[n]) })), plenty: some && mineNow > 0, plentyText: jobs(mineNow) + ' open near you today', later: some && !mineNow,
fn, link: !fn, onBack: this.props.onBack, save: () => fn && this.props.onDone({ on: s.on, own: s.own, langs: s.langs }),
q: s.q, onQ: (e) => set({ q: e.target.value }),
rest: REST.concat([MAIN[8]]).concat(s.own.map((n) => [n])).filter((w) => !q || w[0].toLowerCase().includes(q)).map((w) => ({ name: w[0], on: w[0] in s.on, cls: w[0] in s.on ? 'chip on' : 'chip', tap: () => toggle(w[0]) })),
all: s.all, openAll: () => set({ all: true, q: '' }), closeAll: () => set({ all: false, q: '' }),
moreText: extra.length ? extra[extra.length - 1] + (extra.length > 1 ? ' +' + (extra.length - 1) : '') : 'More work', moreCls: extra.length ? 'tile8 on' : 'tile8',
now: { on: s.last in s.on, name: s.last, years: s.last in s.on ? yrs(s.on[s.last]) : '', less: () => years(s.last, -1), more: () => years(s.last, 1) },
cardWork: picks.length ? lead + ', ' + yrs(s.on[lead]) + (picks.length > 1 ? ' +' + (picks.length - 1) : '') : 'Your work',
nonePicked: !Object.keys(s.on).length,
langs: LANGS.map((l) => { const on = s.langs.includes(l); return { name: l, on, cls: on ? 'chip on' : 'chip', tap: () => set({ langs: on ? s.langs.filter((x) => x !== l) : s.langs.concat(l) }) }; }),
sheet: s.sheet, openOwn: () => set({ sheet: true, all: false, text: s.q, y: 1 }), closeOwn: () => set({ sheet: false }),
text: s.text, onText: (e) => set({ text: e.target.value }), hasClose: near.length > 0, close: near.map((w) => ({ name: w[0], tap: () => put(w[0], false) })),
yText: yrs(s.y), yLess: () => set({ y: Math.max(0, s.y - 1) }), yMore: () => set({ y: Math.min(10, s.y + 1) }),
addCls: low.length > 1 ? 'btn' : 'btn off', addText: low.length > 1 ? 'Add ' + nice : 'Add', add: () => { if (low.length < 2) return; const same = ALL.find((w) => w[0].toLowerCase() === low); put(same ? same[0] : nice, !same); }
});
}
}
