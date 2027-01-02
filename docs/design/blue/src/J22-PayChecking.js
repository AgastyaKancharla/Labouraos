// The payment company tells Laboura by itself when the money is in. Most of the time this page shows for a few seconds only
class Component extends DCLogic {
  renderVals() { const slow = !!this.props.slow; return { slow, line: slow ? 'Your bank is taking a little longer. You can close the app.' : 'This takes a few seconds.' }; }
}
