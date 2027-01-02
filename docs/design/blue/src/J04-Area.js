// The areas the job seeker can reach. In the app these come from the map service; here they are the main areas of Bengaluru
const AREAS = [['Jayanagar', 12.925, 77.5938, 2], ['Tilak Nagar', 12.9245, 77.5995, 0], ['Byrasandra', 12.9335, 77.5925, 0], ['JP Nagar', 12.9077, 77.5851, 5], ['BTM Layout', 12.9166, 77.6101, 6], ['Madiwala', 12.9226, 77.6174, 1], ['Adugodi', 12.944, 77.608, 1], ['Basavanagudi', 12.9421, 77.5754, 2], ['Banashankari', 12.9255, 77.56, 2], ['Koramangala', 12.9352, 77.6245, 6], ['Padmanabhanagar', 12.918, 77.556, 0], ['Kumaraswamy Layout', 12.906, 77.559, 0], ['HSR Layout', 12.9116, 77.6389, 4], ['Bommanahalli', 12.903, 77.6242, 0], ['Arekere', 12.885, 77.596, 0], ['Shanthi Nagar', 12.957, 77.599, 0], ['MG Road', 12.9757, 77.6068, 1], ['Majestic', 12.9767, 77.5713, 0], ['Domlur', 12.9609, 77.6387, 0], ['Indiranagar', 12.9784, 77.6408, 3], ['Vijayanagar', 12.9756, 77.5354, 0], ['Bellandur', 12.9304, 77.6784, 2], ['Malleshwaram', 13.0031, 77.5643, 0], ['Rajajinagar', 12.9982, 77.553, 0], ['Electronic City', 12.8452, 77.6602, 0], ['Marathahalli', 12.9591, 77.6974, 0], ['Hebbal', 13.0354, 77.5988, 0], ['Kengeri', 12.9177, 77.4838, 0], ['Yeshwanthpur', 13.028, 77.5409, 0], ['Peenya', 13.0329, 77.5273, 0], ['KR Puram', 13.017, 77.7044, 0], ['Whitefield', 12.9698, 77.75, 0], ['Yelahanka', 13.1007, 77.5963, 0]];
const RING = 78; // the circle keeps its size, the map zooms
const away = (a, b) => Math.hypot((a[1] - b[1]) * 110.6, (a[2] - b[2]) * 108.4);
class Component extends DCLogic {
constructor(p) { super(p); this.state = { km: p.km || 10, area: p.area || 'Jayanagar, Bengaluru', ask: false, list: !!p.list }; }
renderVals() {
const s = this.state, fn = !!this.props.onDone, km = Number(s.km), typed = s.area.split(',')[0].trim();
const hit = AREAS.find((a) => a[0].toLowerCase() === typed.toLowerCase()), me = hit || AREAS[0], px = RING / km;
const all = AREAS.map((a) => ({ a, d: away(a, me) })), within = hit ? all.filter((o) => o.d <= km).sort((p, q) => p.d - q.d) : [];
// names are written only where there is room, the other areas are points
const taken = [[-42, -40, 84, 64], [-30, 54, 60, 28]], free = (r) => taken.every((t) => r[0] + r[2] <= t[0] || t[0] + t[2] <= r[0] || r[1] + r[3] <= t[1] || t[1] + t[3] <= r[1]);
const spot = all.map((o) => [(o.a[2] - me[2]) * 108.4 * px, -(o.a[1] - me[1]) * 110.6 * px]), side = {};
const onDot = (r, me) => spot.some((c, j) => j !== me && all[j].d <= km && c[0] > r[0] - 5 && c[0] < r[0] + r[2] + 5 && c[1] > r[1] - 4 && c[1] < r[1] + r[3] + 4);
const order = all.map((o, i) => i).sort((p, q) => (all[q].d <= km) - (all[p].d <= km) || AREAS[q][3] - AREAS[p][3] || all[p].d - all[q].d);
const clear = (r) => [[r[0], r[1]], [r[0] + r[2], r[1]], [r[0], r[1] + r[3]], [r[0] + r[2], r[1] + r[3]], [r[0], r[1] + r[3] / 2], [r[0] + r[2], r[1] + r[3] / 2], [r[0] + r[2] / 2, r[1]], [r[0] + r[2] / 2, r[1] + r[3]]].every((c) => Math.hypot(c[0], c[1]) > RING + 5);
if (hit) order.forEach((i) => { const o = all[i], x = spot[i][0], y = spot[i][1], w = o.a[0].length * 6.5 + 13; if (o.a === me) return;
[['lo12', [x - w / 2, y + 5, w, 18]], ['rt12', [x + 6, y - 9, w, 18]], ['lf12', [x - w - 6, y - 9, w, 18]], ['up12', [x - w / 2, y - 23, w, 18]]].some((s) => { const r = s[1]; if (r[0] < -160 || r[0] + w > 160 || r[1] < -88 || r[1] > 70 || !free(r) || onDot(r, i) || (o.d > km && !clear(r))) return false; side[i] = s[0]; taken.push(r); return true; }); });
const jobs = within.reduce((n, o) => n + o.a[3], 0);
return { cardArea: typed || 'Area', ask: s.ask, askNow: () => this.setState({ ask: true }), no: () => this.setState({ ask: false }), yes: () => this.setState({ ask: false, area: 'Jayanagar, Bengaluru' }),
found: !!hit, lost: !hit, coverText: within.length === 1 ? '1 area in ' + km + ' km' : within.length + ' areas in ' + km + ' km', jobsText: jobs + (jobs === 1 ? ' job' : ' jobs'), names: within.slice(0, 9).map((o) => ({ name: o.a[0] })), rows: within.map((o) => ({ name: o.a[0], far: o.d < .5 ? 'Your area' : Math.max(1, Math.round(o.d)) + ' km' })),
spots: all.map((o, i) => ({ name: o.a[0], cls: 'spot12' + (!hit || o.a === me ? ' off12' : o.d <= km ? ' in12' : '') + (side[i] ? ' say12 ' + side[i] : ''), at: { transform: 'translate(' + ((o.a[2] - me[2]) * 108.4 * px).toFixed(1) + 'px,' + (-(o.a[1] - me[1]) * 110.6 * px).toFixed(1) + 'px)' } })),
zoom: { transform: 'scale(' + Math.min(2.6, 10 / km).toFixed(2) + ')' }, kmText: km + ' km', list: s.list, openList: () => this.setState({ list: true }), closeList: () => this.setState({ list: false }),
fn, link: !fn, onBack: this.props.onBack, save: () => fn && this.props.onDone({ km: s.km, area: s.area }), area: s.area, onArea: (e) => this.setState({ area: e.target.value }), far: [2, 5, 10, 20].map((k) => ({ name: k + ' km', on: km === k, cls: km === k ? 'chip on' : 'chip', tap: () => this.setState({ km: k }) })) };
}
}
