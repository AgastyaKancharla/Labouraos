class Component extends DCLogic {
state = { fresh: true };
renderVals() {
return { fresh: this.state.fresh, dNew: 'nd', dOld: '', read: () => this.setState({ fresh: false }), readText: this.state.fresh ? 'Mark all read' : 'All read' };
}
}
