class Component extends DCLogic {
  state = { a: true, b: true, c: true, d: false, e: false };
  renderVals() { const o = {}, s = this.state; Object.keys(s).forEach((k) => { o[k] = { on: s[k], cls: s[k] ? 'sw on' : 'sw', tap: () => this.setState({ [k]: !s[k] }) }; }); return Object.assign(o, { stop: !s.a || !s.b }); }
}
