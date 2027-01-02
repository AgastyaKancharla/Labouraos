class Component extends DCLogic {
  state = { law: false };
  renderVals() { return { law: this.state.law, read: () => this.setState({ law: true }), shut: () => this.setState({ law: false }) }; }
}
