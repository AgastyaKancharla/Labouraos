// One photo of the place. It becomes the picture on the business card
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { photo: '' }; }
  async pick(f) {
    if (!f) return;
    try { const i = await createImageBitmap(f), k = Math.min(1, 1100 / Math.max(i.width, i.height)), c = document.createElement('canvas'); c.width = Math.round(i.width * k); c.height = Math.round(i.height * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); this.setState({ photo: c.toDataURL('image/jpeg', .84) }); } catch (e) { /* not a picture */ }
  }
  renderVals() {
    const p = this.state.photo;
    return { photo: p, empty: !p, done: !!p, take: p ? 'Take again' : 'Take photo', view: p ? { background: 'url(' + p + ') center/cover' } : {}, onPhoto: (e) => this.pick(e.target.files && e.target.files[0]) };
  }
}
