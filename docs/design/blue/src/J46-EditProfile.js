const yrs = (n) => n === 0 ? 'new' : n === 1 ? '1 year' : n === 10 ? '10+ years' : n + ' years';
class Component extends DCLogic {
state = { page: '', on: { Delivery: 1 }, own: [], langs: ['Kannada', 'Hindi', 'English'], km: 10, area: 'Jayanagar, Bengaluru', v: 15, sh: 'Day', time: 'Full time', saved: '' };
renderVals() {
const s = this.state, open = (page) => () => this.setState({ page, saved: '' }), done = (o, saved) => this.setState(Object.assign({}, o, { page: '', saved }));
return {
work: Object.keys(s.on).map((k) => k + ', ' + yrs(s.on[k])).join('. ') || 'Add your work', area: s.area.split(',')[0] + ', up to ' + s.km + ' km', pay: '₹' + Math.round(s.v * 1000).toLocaleString('en-IN') + ' a month', shift: (s.sh === 'Any' ? 'Any shift' : s.sh + ' shift') + ', ' + s.time.toLowerCase(), langs: s.langs.join(', ') || 'Add languages',
goWork: open('work'), goArea: open('area'), goPay: open('pay'), back: () => this.setState({ page: '' }), saved: s.saved,
pWork: s.page === 'work', pArea: s.page === 'area', pPay: s.page === 'pay', on: s.on, own: s.own, langList: s.langs, km: s.km, place: s.area, v: s.v, sh: s.sh, time: s.time,
doneWork: (r) => done(r, 'Work and languages saved'), doneArea: (r) => done(r, 'Area saved'), donePay: (r) => done({ v: r.pay, sh: r.shift, time: r.time }, 'Pay and shift saved')
};
}
}
