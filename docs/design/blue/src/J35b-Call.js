// Both phones ring from a Laboura number. Nobody sees the other number
let ASKED = false; // about recording, one time only
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { on: ASKED || p.view === 'on' }; }
  renderVals() { const biz = this.props.side === 'biz'; return { ask: !this.state.on, on: this.state.on, go: () => { ASKED = true; this.setState({ on: true }); }, biz, js: !biz, ini: biz ? 'SP' : 'PR', name: biz ? 'Sanketh Prasad' : 'Prakash Rao', sub: biz ? 'Delivery Boy' : 'Fresh Basket Store' }; }
}
