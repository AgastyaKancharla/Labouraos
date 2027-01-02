const AREAS = ['Jayanagar', 'JP Nagar', 'BTM Layout', 'Koramangala', 'Indiranagar', 'Banashankari'];
const WORKS = ['Beautician', 'Billing', 'Cook', 'Courier', 'Data entry', 'Delivery', 'Driver', 'Electrician', 'Front desk', 'Guard', 'Helper', 'Housekeeping', 'Kitchen helper', 'Laundry', 'Machine work', 'Packing', 'Room cleaning', 'Sales', 'Security', 'Spa', 'Stock helper', 'Supervisor', 'Telecaller', 'Waiter', 'Ward helper', 'Watchman'];
class Component extends DCLogic {
state = { q: '', recent: true, open: false, work: '', area: '' };
renderVals() {
const s = this.state, go = (work, area) => () => this.setState({ open: true, work, area }), q = s.q.trim().toLowerCase();
const found = q ? WORKS.filter((w) => w.toLowerCase().includes(q)).map((w) => ({ name: w, kind: 'Work', go: go(w, '') })).concat(AREAS.filter((a) => a.toLowerCase().includes(q)).map((a) => ({ name: a, kind: 'Area', go: go('', a) }))) : [];
return { q: s.q, onQ: (e) => this.setState({ q: e.target.value }), typing: !!q, idle: !q, found, nothing: !!q && !found.length, hasRecent: s.recent, clear: () => this.setState({ recent: false }), r1: go('Delivery', 'Jayanagar'), r2: go('', 'JP Nagar'),
areas: AREAS.map((a) => ({ name: a, go: go('', a) })), works: [['Delivery', 'delivery-rider'], ['Driver', 'driver'], ['Security', 'security-guard'], ['Cook', 'cook']].map((w) => ({ name: w[0], img: 'assets/work/' + w[1] + '.jpg', go: go(w[0], '') })),
open: s.open, work: s.work, area: s.area, close: () => this.setState({ open: false }) };
}
}
