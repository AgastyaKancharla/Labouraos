// What fits is worth 20 each: work, distance, pay, shift and the first day
const NEED = { 'Delivery Boy': { lo: 15, hi: 20, works: ['Delivery', 'Courier', 'Driver'], km: 5, from: 4, want: 'Delivery', img: 'assets/work/delivery-rider.jpg', need: '2 needed' }, 'Stock Helper': { lo: 13, hi: 15, works: ['Store work', 'Packing', 'Loader'], km: 5, from: 4, want: 'Store work', img: 'assets/work/stock-helper.jpg', need: '1 needed' } };
const ART = { Delivery: 'assets/dots/scooter.webp', Courier: 'assets/dots/scooter.webp', Driver: 'assets/dots/car.webp', 'Store work': 'assets/dots/box.webp', Packing: 'assets/dots/box.webp', Loader: 'assets/dots/box.webp' };
const fits = (p, j) => [j.works.includes(p.work), p.km <= j.km, Number(p.pay.replace(/[^0-9]/g, '')) / 1000 <= j.hi, (p.shift || 'Day') !== 'Night', (p.start || 4) <= j.from];
const P = (name, age, work, years, km, tag, pay, langs, start, shift) => ({ name, age, work, years, km, tag, pay, langs, start: start || 4, shift: shift || 'Day' });
const APPLIED = {
'Delivery Boy': [P('Sanketh', 23, 'Delivery', 1, 2, '', '₹15,000', ['Kannada', 'Hindi', 'English']), P('Ramesh', 24, 'Delivery', 2, 3, 'New', '₹16,000', ['Kannada', 'Telugu']), P('Imran', 28, 'Delivery', 3, 4, 'New', '₹17,000', ['Hindi', 'Kannada']), P('Lakshmi', 31, 'Delivery', 2, 5, '', '₹15,000', ['Kannada', 'Tamil'], 11), P('Suresh', 22, 'Delivery', 0, 6, '', '₹15,000', ['Kannada'])],
'Stock Helper': [P('Naveen', 27, 'Store work', 2, 3, '', '₹14,000', ['Kannada', 'English']), P('Asha', 25, 'Packing', 1, 4, 'New', '₹13,500', ['Kannada', 'Hindi'], 8), P('Farid', 33, 'Loader', 5, 5, '', '₹15,000', ['Hindi', 'Urdu'], 4, 'Any')] };
const SUIT = {
'Delivery Boy': [P('Kiran', 26, 'Delivery', 2, 2, 'Invited', '₹15,000', ['Kannada', 'English']), P('Meena', 29, 'Delivery', 1, 3, '', '₹15,000', ['Kannada', 'Tamil']), P('Faisal', 23, 'Courier', 2, 4, '', '₹16,000', ['Hindi', 'Kannada'], 4, 'Any'), P('Arjun', 30, 'Delivery', 4, 5, '', '₹18,000', ['Kannada', 'Telugu']), P('Deepa', 27, 'Delivery', 1, 5, '', '₹15,000', ['Kannada'], 11), P('Mahesh', 35, 'Driver', 6, 6, '', '₹18,000', ['Kannada', 'Hindi']), P('Vinod', 21, 'Delivery', 0, 7, '', '₹15,000', ['Tamil', 'English'])],
'Stock Helper': [P('Ravi', 24, 'Store work', 1, 2, '', '₹13,000', ['Kannada']), P('Shanti', 32, 'Packing', 3, 4, '', '₹14,000', ['Kannada', 'Tamil'], 9), P('Babu', 29, 'Loader', 4, 6, '', '₹15,000', ['Kannada', 'Telugu'])] };
const SORT = [['Best match', (a, b) => b.n - a.n || a.km - b.km], ['Nearest', (a, b) => a.km - b.km], ['Most experience', (a, b) => b.years - a.years]];
const PHOTO = ['Sanketh', 'Ramesh', 'Imran', 'Lakshmi', 'Kiran', 'Meena', 'Arjun', 'Naveen', 'Asha', 'Deepa', 'Ravi']; // added a photo. Before payment the app gets only the blurred copy
const hidden = (n) => 'assets/face/' + n.toLowerCase() + '-hidden.webp';
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { suit: !!p.suit, job: 'Delivery Boy', sort: 0, no: [], all: false, person: null }; }
  renderVals() {
    const s = this.state, set = (o) => this.setState(o), src = s.suit ? SUIT : APPLIED, need = NEED[s.job];
    const all = src[s.job].map((p) => { const ok = fits(p, need); return Object.assign({ ok, n: ok.filter(Boolean).length }, p); }).sort(SORT[s.sort][1]), shown = s.suit && !s.all ? all.slice(0, 4) : all;
    const refuse = (n) => set({ no: s.no.concat(n), person: null }), pick = (p) => set({ person: Object.assign({ invite: s.suit, job: s.job, waiting: p.tag === 'Invited' }, p) });
    const at = s.person ? shown.findIndex((p) => p.name === s.person.name) : -1, free = (p) => !s.no.includes(p.name) && p.tag !== 'Invited', first = s.sort === 0 ? shown.find(free) : null;
    return {
      title: s.suit ? 'People for you' : 'People who applied', sub: s.suit ? 'Invite someone who did not apply' : 'Tap a person to know more',
      applied: !s.suit, suit: s.suit, c1: s.suit ? '' : 'on', c2: s.suit ? 'on' : '', showApplied: () => set({ suit: false, all: false }), showSuit: () => set({ suit: true, all: false }),
      jobs: Object.keys(src).map((j) => ({ name: j, img: NEED[j].img, sub: src[j].length + ' people', on: j === s.job, cls: j === s.job ? 'on' : '', tap: () => set({ job: j, all: false }) })),
      sorts: SORT.map((x, i) => ({ t: x[0], on: i === s.sort, cls: i === s.sort ? 'on' : '', tap: () => set({ sort: i }) })),
      people: shown.map((p) => { const said = s.no.includes(p.name), waiting = p.tag === 'Invited', best = p === first && p.n === 5, c = (i) => p.ok[i] ? '' : 'off40'; return Object.assign({}, p, {
        cls: 'man40' + (best ? ' best40' : '') + (said ? ' gone40' : ''), best, bestWhy: 'Everything fits', pic: PHOTO.includes(p.name), nopic: !PHOTO.includes(p.name), face: hidden(p.name), art: ART[p.work], ini: p.name[0], fit: p.n * 20 + '% match', fitCls: p.n === 5 ? '' : 'part40', head: p.name + ', ' + p.age, yearsText: p.years ? p.years + (p.years === 1 ? ' year' : ' years') : 'No experience',
        far: p.km + ' km, ' + p.km * 5 + ' min', wants: 'Wants ' + p.pay, shiftText: p.shift === 'Any' ? 'Any shift' : p.shift + ' shift', startText: p.start <= 4 ? 'Can start 4 Jan' : 'From ' + p.start + ' Jan', c1: c(1), c2: c(2), c3: c(3), c4: c(4),
        tagCls: p.tag === 'New' ? 'tag good' : '', tag: p.tag === 'New' ? 'New' : '', said, waiting: waiting && !said, ask: !said && !waiting, yes: s.suit ? 'Invite for interview' : 'Call for interview', seeLabel: 'See ' + p.name, noLabel: 'No to ' + p.name, yesLabel: (s.suit ? 'Invite ' : 'Call ') + p.name + ' for interview', no: () => refuse(p.name), undo: () => set({ no: s.no.filter((x) => x !== p.name) }), open: () => pick(p) }); }),
      hasMore: shown.length < all.length, moreText: 'Show ' + (all.length - shown.length) + ' more people', more: () => set({ all: true }),
      person: s.person, place: at + 1 + ' of ' + shown.length, close: () => set({ person: null }), noPerson: () => refuse(s.person.name), nextPerson: () => pick(shown[(at + 1) % shown.length])
    };
  }
}
