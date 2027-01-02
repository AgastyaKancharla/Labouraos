const TOPS = [15, 15, 15, 15, 16, 16, 16, 16, 17, 17, 17, 17, 17, 17, 17, 17, 18, 18, 18, 18, 19, 19, 20, 20, 20, 20, 21, 22, 22, 22, 24, 24, 24, 25, 25];
const money = (k) => '₹' + Math.round(k * 1000).toLocaleString('en-IN');
class Component extends DCLogic {
constructor(p) { super(p); this.state = { v: p.pay || 15, shift: p.shift || 'Day', time: p.time || 'Full time', start: 'This week' }; }
renderVals() {
const s = this.state, set = (o) => this.setState(o), fn = !!this.props.onDone, v = s.v;
const n = TOPS.filter((h) => h >= v).length, big = 9;
const bars = [];
for (let k = 13; k <= 26; k++) { const c = TOPS.filter((h) => h === k).length; bars.push({ style: { flex: 1, height: 6 + c * 68 / big, borderRadius: '5px 5px 0 0', background: k >= v ? '#0B4FD8' : '#C9D9F5', transition: 'background .2s' } }); }
const sh = s.shift, seg = (x) => sh === x ? 'on' : '';
const pick = (key, list) => list.map((o) => Object.assign({}, o, { on: s[key] === o.name, cls: s[key] === o.name ? 'pick on' : 'pick', tap: () => set({ [key]: o.name }) }));
return {
fn, link: !fn, onBack: this.props.onBack, save: () => fn && this.props.onDone({ pay: v, shift: sh, time: s.time }),
v, cardPay: money(v), cardShift: sh === 'Any' ? 'Any shift' : sh, pay: money(v), day: '₹' + Math.round(v * 1000 / 26), less: () => set({ v: Math.max(12, v - 0.5) }), more: () => set({ v: Math.min(26, v + 0.5) }), slide: (e) => set({ v: Number(e.target.value) }), bars,
jobsLine: n === 0 ? 'No job today pays this much' : n === 35 ? 'All 35 jobs pay this' : n + (n === 1 ? ' of 35 jobs pays this' : ' of 35 jobs pay this'),
isDay: sh === 'Day', isNight: sh === 'Night', isAny: sh === 'Any', dayCls: seg('Day'), nightCls: seg('Night'), anyCls: seg('Any'), setDay: () => set({ shift: 'Day' }), setNight: () => set({ shift: 'Night' }), setAny: () => set({ shift: 'Any' }),
nightStyle: { opacity: sh === 'Day' ? 0 : 1, transform: 'translateX(' + (sh === 'Any' ? 175 : 0) + 'px)' }, starStyle: { opacity: sh === 'Day' ? 0 : 0.9 }, starLeft: { opacity: sh === 'Night' ? 0.9 : 0 },
sunStyle: { transform: sh === 'Night' ? 'translate(300px,150px)' : sh === 'Any' ? 'translate(144px,54px)' : 'translate(286px,46px)', opacity: sh === 'Night' ? 0 : 1 }, moonStyle: { transform: sh === 'Day' ? 'translate(300px,150px)' : 'translate(296px,44px)', opacity: sh === 'Day' ? 0 : 1 }, cloudStyle: { opacity: sh === 'Day' ? 0.95 : 0, transform: 'translate(70px,-8px)' },
win: sh === 'Day' ? '#5E8FE8' : '#FFD166', capStyle: { fontSize: 17, fontWeight: 800, color: sh === 'Night' ? '#fff' : '#071B4D' }, shiftHours: sh === 'Day' ? 'Morning to evening' : sh === 'Night' ? 'Evening to morning' : 'Day or night',
times: pick('time', [{ name: 'Full time', sub: '8 to 10 hours', arc: '80 107' }, { name: 'Part time', sub: '4 to 5 hours', arc: '40 107' }]),
starts: pick('start', [{ name: 'Today', sub: 'Thu, 31 Dec' }, { name: 'This week', sub: 'By 4 Jan' }, { name: 'Later', sub: 'After 4 Jan' }]),
sum: (sh === 'Any' ? 'Any shift' : sh + ' shift') + ', ' + s.time.toLowerCase() + ', ' + money(v) + ' or more'
};
}
}
