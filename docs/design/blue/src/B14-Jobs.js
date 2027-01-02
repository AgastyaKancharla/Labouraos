// Each vacancy tells its whole story on one card: the pay, the hours, how many applied, met and joined, and the next thing to do
const V = (o) => Object.assign({ open: '[[to:B15-OneJob]]', label: 'Open ' + o.name, alt: o.name + ' at work', live: true, nextCls: 'next17', needCls: '', pos: {} }, o);
const BOY = { name: 'Delivery Boy', img: 'assets/work/delivery-rider.jpg', pay: '₹15,000 – ₹20,000', time: '9 AM – 7 PM', days: '6 days a week', give: 'Food, petrol', start: 'Starts 4 Jan', pos: { objectPosition: '50% 37%' } };
const OPEN = [
V(Object.assign({}, BOY, { posted: 'Posted 28 Dec', need: '2 more needed', applied: '5', meets: '1', hired: '1 of 3', next: 'Sanketh, tomorrow 11:00 AM', nextSub: 'Interview is fixed', nextTo: '[[to:B25-Interview]]', btn: 'See 5 people, 2 new', to: '[[to:B17-Applicants]]' })),
V({ name: 'Stock Helper', img: 'assets/work/stock-helper.jpg', pay: '₹13,000 – ₹15,000', time: '8 AM – 6 PM', days: '6 days a week', give: 'Lunch', start: 'Starts now', posted: 'Posted 27 Dec', need: '1 needed', applied: '3', meets: '0', hired: '0 of 1', next: 'No interview fixed yet', nextSub: 'Pick someone and call them', nextTo: '[[to:B17-Applicants]]', nextCls: 'next17 wait17', btn: 'See 3 people', to: '[[to:B17-Applicants]]' })];
const CLOSED = [V({ name: 'Billing Staff', img: 'assets/work/counter-billing.jpg', pay: '₹15,000 – ₹17,000', time: '10 AM – 8 PM', days: '6 days a week', give: 'Lunch', start: 'Started 19 Dec', posted: 'Closed 18 Dec', need: 'Filled', needCls: 'full17', applied: '6', meets: '2', hired: '1 of 1', next: 'Anitha R is working', nextSub: '48 days left to replace', nextTo: '[[to:B31-Worker]]', btn: 'Post again', to: '[[to:B11-PostJob]]', live: false })];
const FIRST = [V(Object.assign({}, BOY, { posted: 'Posted today', need: '3 needed', applied: '0', meets: '0', hired: '0 of 3', next: 'No one applied yet', nextSub: '7 people near you suit this', nextTo: '[[to:B17b-PeopleWhoSuit]]', nextCls: 'next17 wait17', btn: 'See 7 people', to: '[[to:B17b-PeopleWhoSuit]]' }))];
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { on: p.show === 'closed' ? 1 : 0 }; }
  renderVals() {
    const k = this.props.stage || '', none = k === 'new', lists = k === 'live' ? [FIRST, []] : none ? [[], []] : [OPEN, CLOSED], on = this.state.on;
    return { total: none ? 'Nothing posted yet' : k === 'live' ? '1 open, no one applied yet' : '2 open, 8 people applied', some: k !== 'live' && !none, empty: none, postCls: none ? 'btn' : 'btn ghost', cards: lists[on],
      chips: ['Open ' + lists[0].length, 'Closed ' + lists[1].length].map((name, i) => ({ name, on: i === on, cls: i === on ? 'chip on' : 'chip', tap: () => this.setState({ on: i }) })) };
  }
}
