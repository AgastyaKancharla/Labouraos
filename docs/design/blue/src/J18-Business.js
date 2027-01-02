class Component extends DCLogic {
renderVals() {
const open = !!this.props.open, fn = !!this.props.onBack, self = !!this.props.self;
return { open, hidden: !open, fn, link: !fn, self, onBack: this.props.onBack, backTo: open ? '[[to:J35-Interview]]' : '[[to:J17-JobDetails]]', sign: open ? 'Fresh Basket Store' : 'Name opens later', signSize: open ? '25px' : '20px', signLabel: open ? 'Drawing of a shop with the name Fresh Basket Store' : 'Drawing of a shop. The name is hidden for now', title: open ? 'Fresh Basket Store' : 'A grocery shop', place: open ? '4th Block, Jayanagar, Bengaluru 560011' : 'Jayanagar, Bengaluru', ownerIni: open ? 'PR' : 'P', owner: open ? 'Prakash Rao, owner' : 'Prakash, owner', canApply: !open, met: open && !self };
}
}
