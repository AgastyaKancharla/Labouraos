class Component extends DCLogic {
  state = { a: false, b: false, miss: false, law: false };
  renderVals() { const s = this.state, k = (n) => ({ on: s[n], cls: 'tick' + (s[n] ? ' on' : s.miss ? ' miss31' : ''), tap: () => this.setState({ [n]: !s[n] }) }); return { t1: k('a'), t2: k('b'), law: s.law, read: () => this.setState({ law: true }), shut: () => this.setState({ law: false }), both: s.a && s.b, notBoth: !(s.a && s.b), nudge: () => this.setState({ miss: true }) }; }
}
