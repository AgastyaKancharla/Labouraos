// The card on top shows the name while it is typed, and the photo once it is picked
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { name: 'Sanketh Prasad', photo: '' }; }
  async pick(f) {
    if (!f) return;
    try { const i = await createImageBitmap(f), n = Math.min(i.width, i.height), c = document.createElement('canvas'); c.width = c.height = 560; c.getContext('2d').drawImage(i, (i.width - n) / 2, (i.height - n) / 3, n, n, 0, 0, 560, 560); this.setState({ photo: c.toDataURL('image/jpeg', .85) }); } catch (e) { /* not a picture */ }
  }
  renderVals() {
    const s = this.state, n = s.name.trim();
    return { name: s.name, shown: n || 'Your name', onName: (e) => this.setState({ name: e.target.value }), onPhoto: (e) => this.pick(e.target.files && e.target.files[0]), photo: s.photo, noPhoto: !s.photo, photoText: s.photo ? 'Change photo' : 'Add a photo',
      face: s.photo ? { background: 'url(' + s.photo + ') center/cover' } : {} };
  }
}
