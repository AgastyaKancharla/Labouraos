const FIRST = { t: 'Delivery Boy', w: 'Delivery', area: 'Jayanagar', km: 2, pay: '₹15,000 – ₹20,000', tag: 'New today', img: '[[img:delivery-rider]]', alt: 'Delivery rider on a scooter', shift: 'D', ft: 'F', extra: 'food', need: 3, exp: "No experience needed", about: "Deliver orders nearby on the shop's scooter. You need a two-wheeler licence and a smartphone." };
class Component extends DCLogic {
renderVals() {
const j = this.props.job || FIRST, fn = !!this.props.onBack;
const get = [j.extra.includes('food') ? 'Food' : '', j.extra.includes('stay') ? 'Stay' : '', j.w === 'Delivery' ? 'Petrol' : ''].filter(Boolean).join(', ') || 'Weekly day off';
return { exp: j.exp || FIRST.exp, shop: j.t === 'Delivery Boy' || j.t === 'Stock Helper', j, fn, link: !fn, onBack: this.props.onBack, onApply: this.props.onApply, tagCls: j.tag === 'New today' ? 'tag good' : 'tag', where: j.area + ', Bengaluru. ' + j.km + ' km from you', time: j.ft === 'P' ? 'Part Time' : 'Full Time', shift: j.shift === 'N' ? '8 PM – 6 AM' : j.ft === 'P' ? '9 AM – 2 PM' : '9 AM – 7 PM', get };
}
}
