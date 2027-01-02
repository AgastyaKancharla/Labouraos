// Home holds it all: the card, the interview, the 30 days and the jobs. It changes with the step the person is on
// left: days left of the 30. They start when the payment and the ID are both checked
const NONE = { title: 'No interview yet', sub: 'It shows here when they say yes.' };
const NOW = {
new: Object.assign({ sent: 0, left: 30 }, NONE),
checking: { sent: 0, left: 30, title: 'We are checking your payment', sub: 'We tell you here and on WhatsApp.', button: 'See my payment', to: '[[to:J22b-PaySlow]]', meetTo: '[[to:J22b-PaySlow]]', nowCls: 'hot10', icon: 'rupee' },
paid: { sent: 0, left: 30, title: 'Payment received', sub: 'One step left: selfie and ID. Then your application goes to the business.', button: 'Check my ID', to: '[[to:J25-Selfie]]', meetTo: '[[to:J25-Selfie]]', nowCls: 'hot10', icon: 'id' },
applied: { sent: 1, left: 30, title: 'Waiting for the business to accept', sub: 'We tell you here when they answer.', meetTo: '[[to:J33b-Waiting]]' },
picked: { sent: 1, left: 29, title: 'A business wants you', sub: '24 hours to answer.', button: 'Answer now', to: '[[to:J44-BusinessWantsYou]]', meetTo: '[[to:J44-BusinessWantsYou]]', nowCls: 'hot10' },
interview: { sent: 1, left: 29, mon: 'Jan', date: '2', week: 'Sat', title: 'Interview tomorrow', sub: '11:00 AM, Fresh Basket Store', button: 'See the way', to: '[[to:J35-Interview]]', meetTo: '[[to:J35-Interview]]', nowCls: 'hot10' },
got: { sent: 1, left: 29, mon: 'Jan', date: '4', week: 'Mon', title: 'You got the job!', sub: 'Your first day is Monday, 4 January.', button: 'See my job', to: '[[to:J39-Selected]]', meetTo: '[[to:J39-Selected]]', nowCls: 'hot10', alone: true },
back: Object.assign({ sent: 3, left: 0, over: true }, NONE)
};
// fit: work, distance, pay and shift are 25 each
const MINE = [['Delivery Boy', '₹15,000 – ₹20,000', 'Jayanagar', 2, 100, 'delivery-rider', 'No experience needed', '9 AM – 7 PM', 'Full time', 'Food given'], ['Delivery Rider', '₹16,000 – ₹19,000', 'JP Nagar', 4, 100, 'picker-packer', '1 year or more', '9 AM – 7 PM', 'Full time', 'Petrol given'], ['Courier Boy', '₹15,000 – ₹17,000', 'BTM Layout', 5, 100, 'courier', 'No experience needed', '9 AM – 7 PM', 'Full time', 'Weekly day off'], ['Store Delivery', '₹14,000 – ₹17,000', 'JP Nagar', 4, 75, 'stock-helper', 'No experience needed', '9 AM – 2 PM', 'Part time', 'Petrol given']];
class Component extends DCLogic {
constructor(p) { super(p); this.state = { job: '', step: 'job' }; }
renderVals() {
const k = NOW[this.props.stage] ? this.props.stage : 'new', w = this.props.when, n = k === 'interview' && w ? Object.assign({}, NOW[k], w) : NOW[k], s = this.state, paid = !/^(new|checking|paid)$/.test(k), got = k === 'got';
const go = (job, step) => () => this.setState({ job, step });
return Object.assign({ meetTo: '[[to:J31-Applications]]', nowCls: '', button: '', to: '', over: false, mon: '', date: '–', week: '' }, n, {
own: this.props.shot === 'own', none: this.props.shot !== 'own', leafCls: n.date ? '' : 'none10', leaf: !n.icon, isPay: n.icon === 'rupee', isId: n.icon === 'id', smallTag: n.icon ? 'My money' : 'My interview', checked: paid, notYet: !paid, vCls: paid ? 'yes10' : '',
left: got ? '₹0' : String(n.left), leftText: got ? 'Nothing more to pay.' : n.over ? 'days left' : paid ? 'days left' : 'days money back', till: paid && !got ? '30 Jan 2027' : '', leftTo: n.over ? '[[to:J40-MoneyBack]]' : paid ? '[[to:J31-Applications]]' : '[[to:H07-Terms]]', leftCls: got ? 'done10' : n.over ? 'over10' : paid ? '' : 'wait10',
leftSub: got ? 'Your salary is all yours.' : n.over ? 'You can take ₹499 back or keep looking.' : paid ? 'No suitable offer? ₹499 comes back.' : 'Starts after you pay ₹499 and your ID is checked. No suitable offer? ₹499 comes back.',
ticks: got ? [] : Array.from({ length: 30 }, (_, i) => ({ cls: !paid ? '' : i < 30 - n.left ? 'gone10' : 'on' })),
showJobs: !n.alone,
jobs: MINE.map((j) => ({ t: j[0], pay: j[1], where: j[2] + ', ' + j[3] + ' km away', img: 'assets/work/' + j[5] + '.jpg', alt: j[0] + ' at work', fit: j[4] + '% match', exp: j[6], hours: j[7], timeText: j[8], gives: j[9], open: go(j[0], 'job'), apply: go(j[0], 'pay') })),
inside: !!s.job, job: s.job, step: s.step, close: () => this.setState({ job: '' }) });
}
}
