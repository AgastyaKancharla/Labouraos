// The code was right and the number is already with us, from a call or a visit. Nothing is asked twice
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { ask: !!p.ask }; }
  renderVals() { const staff = this.props.kind === 'staff'; return { staff, job: !staff, ask: this.state.ask, notMe: () => this.setState({ ask: true }), no: () => this.setState({ ask: false }) }; }
}
