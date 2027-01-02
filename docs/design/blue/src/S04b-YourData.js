class Component extends DCLogic {
  state = { biz: false, law: false };
  renderVals() { const b = this.state.biz; return { law: this.state.law, read: () => this.setState({ law: true }), shut: () => this.setState({ law: false }), me: !b, biz: b, c1: b ? '' : 'on', c2: b ? 'on' : '', seeMe: () => this.setState({ biz: false }), seeBiz: () => this.setState({ biz: true }) }; }
}
