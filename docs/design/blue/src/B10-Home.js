// Business Home holds it all: the card, the next interview, the numbers, the people, the 60 days and the jobs. It changes with the step the shop is on
const NONE = { title: 'No interview yet', sub: 'It shows here when someone says yes.', none: true };
const NOW = {
new: Object.assign({ fresh: true }, NONE),
live: Object.assign({ n: [1, 0, 0] }, NONE),
busy: { n: [2, 8, 4], mon: 'Jan', date: '2', week: 'Sat', title: 'Sanketh said yes', sub: 'Tomorrow, 11:00 AM', button: 'See the interview', to: '[[to:B25-Interview]]' },
result: { n: [2, 8, 4], mon: 'Jan', date: '2', week: 'Sat', title: 'How did it go with Sanketh?', sub: 'The interview is over. Tell us the result.', button: 'Tell us', to: '[[to:B26-Result]]' },
hired: { n: [2, 8, 4], mon: 'Jan', date: '4', week: 'Mon', meetTag: 'New staff', title: 'Sanketh is joining!', sub: 'First day is Monday, 4 January.', button: 'See my staff', to: '[[to:B30-MyStaff]]', hired: true }
};
const P = (name, age, work, years, km, pay, langs, job, invite) => ({ name, age, work, years, km, pay, langs, job, invite });
const APPLIED = [P('Ramesh', 24, 'Delivery', 2, 3, '₹16,000', ['Kannada', 'Telugu'], 'Delivery Boy'), P('Imran', 28, 'Delivery', 3, 4, '₹17,000', ['Hindi', 'Kannada'], 'Delivery Boy'), P('Naveen', 27, 'Store work', 2, 3, '₹14,000', ['Kannada', 'English'], 'Stock Helper')];
const NEAR = [P('Kiran', 26, 'Delivery', 2, 2, '₹15,000', ['Kannada', 'English'], 'Delivery Boy', true), P('Meena', 29, 'Delivery', 1, 3, '₹15,000', ['Kannada', 'Tamil'], 'Delivery Boy', true), P('Faisal', 23, 'Courier', 2, 4, '₹16,000', ['Hindi', 'Kannada'], 'Delivery Boy', true)];
const JOBS = [['Delivery Boy', '₹15,000 – ₹20,000', '5 applied, 1 of 3 filled', 'delivery-rider'], ['Stock Helper', '₹13,000 – ₹15,000', '3 applied, 0 of 1 filled', 'stock-helper']];
const keep = (name, left, sub) => ({ name, left: left + ' days left', sub, bar: { width: Math.round(left / 60 * 100) + '%' } });
const PHOTO = ['Sanketh', 'Ramesh', 'Imran', 'Lakshmi', 'Kiran', 'Meena', 'Arjun', 'Naveen', 'Asha', 'Deepa', 'Ravi']; // added a photo. Before payment the app gets only the blurred copy
const hidden = (n) => 'assets/face/' + n.toLowerCase() + '-hidden.webp';
class Component extends DCLogic {
constructor(p) { super(p); this.state = { id: !!p.id, person: null }; }
renderVals() {
const k = NOW[this.props.stage] ? this.props.stage : 'busy', n = NOW[k], s = this.state, todo = this.props.todo || '', pinNo = /pin/.test(todo), photoNo = /photo/.test(todo), fresh = !!n.fresh, near = fresh || k === 'live';
const kept = fresh || k === 'live' ? [] : (n.hired ? [keep('Sanketh Prasad', 60, 'Starts on Monday, 4 January')] : []).concat([keep('Anitha R', 48, 'Counter Billing, until 17 Feb 2027'), keep('Joseph D', 39, 'Stock Helper, until 8 Feb 2027')]).slice(0, 2);
return Object.assign({ mon: '', date: '–', week: '', meetTag: 'Next interview', button: '', to: '', meetCls: n.button ? 'hot10' : '', leafCls: n.none ? 'none10' : '', meetTo: n.to || '[[to:B24-Interviews]]' }, n, {
own: !photoNo && this.props.shot !== 'none', none: photoNo || this.props.shot === 'none', checked: !todo, notYet: !!todo, vCls: todo ? '' : 'yes10',
pinNo, pinOk: !pinNo, photoNo, photoOk: !photoNo, t1: pinNo ? 'tile' : 'tile good', t2: photoNo ? 'tile' : 'tile good',
todo: !!todo, doPin: pinNo, doPhoto: !pinNo && photoNo, todoTo: pinNo ? '[[to:B03d-SetPinLater]]' : '[[to:B04-ShopPhoto]]', todoTitle: pinNo ? 'Put your business on the map' : 'Add a photo of your place', todoSub: pinNo ? 'Your vacancy goes live only after this.' : 'People trust a place they can see.', todoBtn: pinNo ? 'Set my place now' : 'Add photo',
first: fresh, firstCls: todo ? '' : 'hot10', firstBtn: todo ? 'soft13' : '', some: !fresh, n1: (n.n || [])[0], n2: String((n.n || [0, 0])[1]), n3: String((n.n || [0, 0, 0])[2]),
manTitle: fresh ? 'People near your business' : k === 'live' ? 'People who suit your vacancy' : 'People who applied', manAll: !fresh, manTo: k === 'live' ? '[[to:B17b-PeopleWhoSuit]]' : '[[to:B17-Applicants]]',
men: (near ? NEAR : APPLIED).map((p) => ({ ini: p.name[0], pic: PHOTO.includes(p.name), nopic: !PHOTO.includes(p.name), face: hidden(p.name), head: p.name + ', ' + p.age, line: (p.work.endsWith('work') ? p.work : p.work + ' work') + ', ' + p.years + (p.years === 1 ? ' year' : ' years'), far: p.km + ' km away', label: 'See ' + p.name, open: () => this.setState({ person: p }) })),
look: fresh, ready: !fresh, person: s.person, close: () => this.setState({ person: null }), kept, noKept: !kept.length, keepTo: kept.length ? '[[to:B30-MyStaff]]' : '[[to:B38-Agreement]]', staff: kept.length ? '3' : '',
jobs: (k === 'live' ? [['Delivery Boy', '₹15,000 – ₹20,000', 'No one applied yet', 'delivery-rider']] : JOBS).map((j) => ({ t: j[0], pay: j[1], who: j[2], img: 'assets/work/' + j[3] + '.jpg', alt: j[0] + ' at work', label: 'Open ' + j[0] })) });
}
}
