class Component extends DCLogic {
state = { upi: true, id: '', name: 'Sanketh Prasad' };
renderVals() {
const s = this.state;
return { upi: s.upi, bank: !s.upi, upiCls: s.upi ? 'on' : '', bankCls: s.upi ? '' : 'on', setUpi: () => this.setState({ upi: true }), setBank: () => this.setState({ upi: false }), id: s.id, onId: (e) => this.setState({ id: e.target.value }), name: s.name, onName: (e) => this.setState({ name: e.target.value }), kind: s.upi ? 'UPI ID' : 'Bank account', big: s.upi ? s.id || 'yourname@bank' : 'Your bank account' };
}
}
