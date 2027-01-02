const KIND = ['int', 'int', 'sent', 'int'], CHIPS = [['All', ''], ['Sent', 'sent'], ['Interview', 'int'], ['Results', 'res', 'No results yet']];
class Component extends DCLogic {
state = { on: 0 };
renderVals() {
const pick = CHIPS[this.state.on], o = { chips: CHIPS.map((c, i) => ({ name: c[0], n: KIND.filter((k) => !c[1] || k === c[1]).length, on: i === this.state.on, cls: i === this.state.on ? 'chip on' : 'chip', tap: () => this.setState({ on: i }) })) };
let n = 0;
KIND.forEach((k, i) => { o['a' + i] = !pick[1] || k === pick[1]; if (o['a' + i]) n++; });
return Object.assign(o, { none: n === 0, many: !pick[1] || pick[1] === 'int', noneText: pick[2] || 'Nothing here yet' });
}
}
