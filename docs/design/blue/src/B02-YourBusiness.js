// The board shows the name while it is typed. Other opens a box to type any kind of business
const KINDS = {'grocery': 'Grocery', 'food': 'Hotel or food', 'office': 'Office or company', 'factory': 'Factory', 'salon': 'Salon or spa', 'other': 'Other'}, SIZES = ['1 to 5', '6 to 10', '11 to 25', '26 +'], MORE = ['Hospital', 'Warehouse', 'School', 'Construction', 'Clothes shop', 'Security agency'];
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { name: 'Fresh Basket Store', kind: this.props.kind || 'grocery', typed: '', size: 0 }; }
  renderVals() {
    const s = this.state, n = s.name, v = {}, isOther = s.kind === 'other';
    Object.keys(KINDS).forEach((k) => { v[k] = { on: s.kind === k, cls: s.kind === k ? 'tile8 on' : 'tile8', tap: () => { this.setState({ kind: k }); if (k === 'other') setTimeout(() => { const i = this.el && this.el.querySelector('#kb'); if (i) i.focus({ preventScroll: true }); }, 60); } }; });
    SIZES.forEach((t, i) => { v['n' + i] = { on: s.size === i, cls: s.size === i ? 'chip on' : 'chip', tap: () => this.setState({ size: i }) }; });
    MORE.forEach((t, i) => { v['m' + i] = { cls: s.typed === t ? 'chip on' : 'chip', tap: () => this.setState({ typed: t }) }; });
    return Object.assign(v, { name: n, board: n.trim() || 'Your business name', onName: (e) => this.setState({ name: e.target.value }), typed: s.typed, onType: (e) => this.setState({ typed: e.target.value }), kindBox: isOther ? 'field small9' : 'field', kindName: isOther ? s.typed.trim() || 'Other' : KINDS[s.kind], sizeName: SIZES[s.size], host: (e) => { if (e) this.el = e; }, fit: { fontSize: Math.min(32, Math.round(520 / Math.max(10, n.length))) + 'px' } });
  }
}
