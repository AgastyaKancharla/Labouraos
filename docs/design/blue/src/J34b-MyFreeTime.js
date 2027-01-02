const DAYS = ['Mon, 4 Jan', 'Tue, 5 Jan', 'Wed, 6 Jan', 'Thu, 7 Jan'];
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { on: { '0a': 1, '1b': 1 } }; }
  renderVals() {
    const on = this.state.on, tap = (k) => () => this.setState({ on: Object.assign({}, on, { [k]: on[k] ? 0 : 1 }) });
    return { days: DAYS.map((day, i) => { const o = { day }; for (const c of 'abc') { o[c] = on[i + c] ? 'on' : ''; o[c + 'o'] = !!on[i + c]; o[c + 't'] = tap(i + c); } return o; }) };
  }
}
