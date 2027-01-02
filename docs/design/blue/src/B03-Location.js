// The pin stays in the middle and the map moves under it. First the phone finds the place, then the owner puts the pin on the door.
const SAY = {
  start: { say: 'Move the map', tip: 'Move the map until the pin is on your door.', next: 'Put the pin on your door first' },
  finding: { say: 'Finding you', tip: 'Hold on, this takes a few seconds.', next: 'Finding you' },
  found: { say: 'Found, within 8 metres', tip: 'Not on your door? Move the map a little.', next: 'Yes, this is my door' },
  weak: { say: 'Weak signal, within 40 metres', tip: 'Move the map until the pin is on your door.', next: 'Put the pin on your door first' },
  moved: { say: 'Pin is on your door', tip: 'Job seekers use this to find you.', next: 'Yes, this is my door' }
};
const FAR = 260, ZOOM = [1, 1.45, 2.1, 3];
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { area: p.at ? '4th Block, Jayanagar 560011' : '4th Block, Jayanagar', at: p.at || 'start', full: !!p.at, z: 1, x: p.at === 'weak' ? 22 : 0, y: p.at === 'weak' ? -14 : 0 }; }
  componentDidMount() {
    const map = this.el && this.el.querySelector('.map15'), w = map && map.querySelector('.world15'); if (!map) return; let from = null, x = 0, y = 0; const two = new Map(); let gap = 0, z0 = 0;
    const k = () => map.getBoundingClientRect().width / map.offsetWidth || 1, hold = (v) => Math.max(-FAR, Math.min(FAR, v)), span = () => { const p = [...two.values()]; return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); };
    map.addEventListener('pointerdown', (e) => { two.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (map.setPointerCapture) map.setPointerCapture(e.pointerId); if (two.size === 2) { from = null; gap = span(); z0 = this.state.z; map.classList.remove('held11'); return; } from = { x: e.clientX, y: e.clientY }; x = this.state.x; y = this.state.y; map.classList.add('held11'); });
    map.addEventListener('pointermove', (e) => { if (two.has(e.pointerId)) two.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (two.size === 2 && gap) { const r = span() / gap, n = Math.max(0, Math.min(3, z0 + (r > 1.35 ? 1 : r < .72 ? -1 : 0))); if (n !== this.state.z) this.setState({ z: n }); return; } if (!from) return; const m = ZOOM[this.state.z] * k(); x = hold(this.state.x + (e.clientX - from.x) / m); y = hold(this.state.y + (e.clientY - from.y) / m); w.style.transition = 'none'; w.style.transform = 'scale(' + ZOOM[this.state.z] + ') translate(' + x + 'px,' + y + 'px)'; });
    const end = (e) => { two.delete(e.pointerId); if (!two.size) gap = 0; if (!from) return; const far = Math.hypot(e.clientX - from.x, e.clientY - from.y); from = null; map.classList.remove('held11'); w.style.transition = ''; if (far > 4) this.setState({ x, y, at: 'moved' }); };
    map.addEventListener('pointerup', end); map.addEventListener('pointercancel', end);
  }
  renderVals() {
    const s = this.state, a = s.area, t = Object.assign({}, SAY[s.at]), to = this.props.after || '', set = s.at === 'found' || s.at === 'moved', done = s.at !== 'start' && s.at !== 'finding';
    if (set && to === 'post') t.next = 'Yes, post my vacancy';
    return Object.assign({ at: s.at, open: set, later: !to, shut: !set, fullCls: s.full ? 'full15 on15' : 'full15', big: () => this.setState({ full: true }), small: () => this.setState({ full: false }), near: () => this.setState({ z: Math.min(3, s.z + 1) }), wide: () => this.setState({ z: Math.max(0, s.z - 1) }),
      signup: !to, after: !!to, top: to === 'post' ? 'Post a vacancy' : 'Your place', ask: to === 'post' ? 'Where will they work?' : 'Where is your business?', why: to === 'post' ? 'Your vacancy goes live after this' : 'Stand at your main door', backTo: to === 'post' ? '[[to:B12-PostJobPay]]' : '[[to:B10-Home]]', nextTo: to === 'post' ? '[[to:B13-JobPosted]]' : to ? '[[to:B10-Home]]' : '[[to:B04-ShopPhoto]]',
      // a weak signal (worse than 30 metres) never goes on by itself: the owner moves the pin or tries again
      nudge: () => { const p = this.el && this.el.querySelector('.pin11'), q = this.el && this.el.querySelector('.tip11'); if (p && p.animate) p.animate([{ translate: '0 0' }, { translate: '0 -12px' }, { translate: '0 0' }, { translate: '0 -6px' }, { translate: '0 0' }], { duration: 620, easing: 'ease-out' }); if (q && q.animate) q.animate([{ color: '#B45309' }, { color: '#B45309', offset: .8 }, {}], { duration: 1600 }); },
      good: s.at === 'found' || s.at === 'moved', weak: s.at === 'weak', area: a, lit: { opacity: s.at === 'found' && !s.x && !s.y ? 1 : 0, transition: 'opacity .3s' }, place: (a.split(',').map((x) => x.trim()).filter((x) => x && !/^(\d{6}|Bengaluru)$/.test(x)).pop() || '').replace(/ \d{6}$/, '') || 'Area', onArea: (e) => this.setState({ area: e.target.value }),
      move: { transform: 'scale(' + ZOOM[s.z] + ') translate(' + s.x + 'px,' + s.y + 'px)' },
      here: () => { this.setState({ at: 'finding', full: true, z: 0, x: 90, y: -60 }); clearTimeout(this.t); this.t = setTimeout(() => { if (this.state.at === 'finding') this.setState({ at: 'found', z: 1, x: 0, y: 0, area: '4th Block, Jayanagar 560011' }); }, 1700); },
      host: (e) => { if (e) this.el = e; } }, t);
  }
}
