class Component extends DCLogic {
state = { on: false };
renderVals() {
return { on: this.state.on, see: () => this.setState({ on: true }), close: () => this.setState({ on: false }) };
}
}
