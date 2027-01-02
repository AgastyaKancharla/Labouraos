const KIND = ['f', 'w', 'd', 'd'], CHIPS = [['All 4', ''], ['Waiting', 'w'], ['Fixed', 'f'], ['Done', 'd']];
class Component extends DCLogic {
state = { on: 0 };
renderVals() {
const pick = CHIPS[this.state.on], o = { chips: CHIPS.map((c, i) => ({ name: c[0], on: i === this.state.on, cls: i === this.state.on ? 'chip on' : 'chip', tap: () => this.setState({ on: i }) })) };
let n = 0;
KIND.forEach((k, i) => { o['a' + i] = !pick[1] || k === pick[1]; if (o['a' + i]) n++; });
return Object.assign(o, { none: n === 0, noneText: pick[2] || 'Nothing here yet' });
}
}
