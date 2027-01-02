class Component extends DCLogic {
state = { cook: false, step: 'job' };
renderVals() {
return { cook: this.state.cook, step: this.state.step, openCook: () => this.setState({ cook: true, step: 'job' }), applyCook: () => this.setState({ cook: true, step: 'pay' }), close: () => this.setState({ cook: false }) };
}
}
