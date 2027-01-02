// Like tracking an order: applied, accepted, interview booked, result
class Component extends DCLogic {
  renderVals() { const s = this.props.stage || 'yes'; return { sent: s === 'sent', yes: s === 'yes', booked: s === 'booked', canStop: s !== 'booked' }; }
}
