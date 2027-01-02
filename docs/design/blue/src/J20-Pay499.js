// First the job, then one button. The terms, the price and the payment open in a pop-up
const FIRST = { t: 'Delivery Boy', w: 'Delivery', area: 'Jayanagar', km: 2, pay: '₹15,000 – ₹20,000', img: '[[img:delivery-rider]]', alt: 'Delivery rider on a scooter', shift: 'D', ft: 'F', extra: 'food' };
let AGREED = false; // the terms come one time only
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { view: p.view || '', a: false, b: false, miss: false, law: '' }; }
  renderVals() {
    const j = this.props.job || FIRST, fn = !!this.props.onBack, v = this.state.view, x = j.extra || '', s = this.state;
    const k = (n) => ({ on: s[n], cls: 'tick' + (s[n] ? ' on' : s.miss ? ' miss31' : ''), tap: () => this.setState({ [n]: !s[n] }) });
    return { fn, link: !fn, onBack: this.props.onBack, img: j.img, alt: j.alt || '', name: j.t, pay: j.pay, where: j.area + ', ' + j.km + ' km away', shift: j.shift === 'N' ? '8 PM – 6 AM' : j.ft === 'P' ? '9 AM – 2 PM' : '9 AM – 7 PM',
      get: [x.includes('food') ? 'Food' : '', x.includes('stay') ? 'Stay' : '', j.w === 'Delivery' ? 'Petrol' : ''].filter(Boolean).join(', ') || 'Weekly day off',
      isT: s.law === 'T', isD: s.law === 'D', lawT: () => this.setState({ law: 'T' }), lawD: () => this.setState({ law: 'D' }), lawX: () => this.setState({ law: '' }), sheet: !!v, plan: v === 'plan', more: v === 'rules', agree: v === 'agree', form: v === 'form', read: () => this.setState({ view: 'form' }), both: s.a && s.b, notBoth: !(s.a && s.b), t1: k('a'), t2: k('b'), nudge: () => this.setState({ miss: true }), open: () => this.setState({ view: AGREED ? 'plan' : 'agree' }), toPay: () => { AGREED = true; this.setState({ view: 'plan' }); }, rules: () => this.setState({ view: 'rules' }), shut: () => this.setState({ view: '' }) };
  }
}
