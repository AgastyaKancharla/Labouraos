const WORK = ["Delivery", "Courier", "Driver", "Stock helper", "Kitchen helper", "Ward helper", "Cook", "Housekeeping", "Room cleaning", "Laundry", "Guard", "Watchman", "Supervisor", "Sales", "Billing", "Waiter", "Machine work", "Packing", "Electrician", "Front desk", "Data entry", "Telecaller", "Beautician", "Spa"];
class Component extends DCLogic {
state = { work: '' };
renderVals() {
const go = {};
WORK.forEach((w) => { go[w.replace(/\W/g, '')] = () => this.setState({ work: w }); });
return { go, work: this.state.work, close: () => this.setState({ work: '' }) };
}
}
