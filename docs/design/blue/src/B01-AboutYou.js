class Component extends DCLogic {
  constructor(p) { super(p); this.state = { name: 'Prakash Rao' }; }
  renderVals() { return { name: this.state.name, owner: this.state.name.trim() || 'Your name', onName: (e) => this.setState({ name: e.target.value }) }; }
}
