// Other work: a box to type any work, in place of the pictures
class Component extends DCLogic {
  swap(on) { const q = (s) => this.el && this.el.querySelector(s); if (!this.el) return; q('.work9').hidden = !on; q('.pics9').hidden = on; if (on) q('#ow').focus({ preventScroll: true }); }
  renderVals() {
    return { host: (e) => { if (e) this.el = e; }, other: () => this.swap(true), back: () => this.swap(false),
      pick: (e) => { const b = e.target.closest('button'); this.el.querySelector('#ow').value = b.dataset.w; this.el.querySelectorAll('.pick9 .chip').forEach((c) => c.classList.toggle('on', c === b)); } };
  }
}
