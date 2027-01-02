class Component extends DCLogic {
state = { finger: true };
renderVals() {
const o = {};
Object.keys(this.state).forEach((k) => { const on = this.state[k]; o[k] = { on, cls: on ? 'sw on' : 'sw', tap: () => this.setState({ [k]: !on }) }; });
return o;
}
}
