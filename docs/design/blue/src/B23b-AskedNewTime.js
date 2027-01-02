const FREE = [['Monday, 4 Jan', 'Morning', ['9:00 AM', '10:00 AM', '11:00 AM']], ['Tuesday, 5 Jan', 'Afternoon', ['1:00 PM', '2:00 PM', '3:00 PM']]];
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { at: 0, h: 1 }; }
  renderVals() {
    const s = this.state, set = (o) => () => this.setState(o);
    return { times: FREE.map((t, i) => ({ day: t[0], part: t[1], on: i === s.at, cls: 'time23' + (i === s.at ? ' on' : ''), dot: 'radio' + (i === s.at ? ' on' : ''), tap: set({ at: i, h: 1 }) })), hours: FREE[s.at][2].map((t, i) => ({ t, on: i === s.h, cls: i === s.h ? 'chip on' : 'chip', tap: set({ h: i }) })) };
  }
}
