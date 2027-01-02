class Component extends DCLogic {
  renderVals() { const fn = !!this.props.onBack; return { fn, link: !fn, onBack: this.props.onBack }; }
}
