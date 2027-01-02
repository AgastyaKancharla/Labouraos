// The business gives up to 3 times. A time when the person already has an interview cannot be picked
const TIMES = [['Saturday, 2 Jan', '11:00 AM'], ['Monday, 4 Jan', '4:00 PM', 'You have another interview then'], ['Tuesday, 5 Jan', '10:00 AM']];
const WHY = ['I found better pay', 'It is too far', 'I applied by mistake', 'Something else'];
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { at: 0, why: 0, sheet: p.view === 'no' }; }
  renderVals() {
    const s = this.state, set = (o) => () => this.setState(o);
    return { times: TIMES.map((t, i) => ({ day: t[0], time: t[1], why: t[2] || '', on: i === s.at, cls: 'time23' + (i === s.at ? ' on' : '') + (t[2] ? ' off' : ''), dot: 'radio' + (i === s.at ? ' on' : ''), tap: t[2] ? () => {} : set({ at: i }) })),
      whys: WHY.map((t, i) => ({ t, on: i === s.why, dot: 'radio' + (i === s.why ? ' on' : ''), tap: set({ why: i }) })), sheet: s.sheet, no: set({ sheet: true }), shut: set({ sheet: false }) };
  }
}
