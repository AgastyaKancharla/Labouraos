// A wallet with three empty Laboura cards. Tap one and it comes up. Continue, or pull the card out, and sign-up starts.
const GO = { job: '[[to:J01-AboutYou]]', staff: '[[to:B01-AboutYou]]', refer: '[[to:R01-HowYouEarn]]' };
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { sel: 'job' }; }
  componentDidMount() {
    const box = this.el; if (!box) return; let c = null, y0 = 0, up = 0;
    const size = () => box.getBoundingClientRect().width / 390 || 1;
    box.addEventListener('pointerdown', (e) => { c = e.target.closest('.cd9'); y0 = e.clientY; up = 0; if (c) c.style.transition = 'none'; });
    addEventListener('pointermove', (e) => { if (!c) return; up = Math.max(-16, Math.min(150, (y0 - e.clientY) / size())); c.style.setProperty('--pull', (-up).toFixed(1) + 'px'); c.style.setProperty('--tilt', Math.max(0, up * .09).toFixed(2) + 'deg'); });
    const end = () => {
      if (!c) return; const card = c, out = up > 70; c = null; card.style.transition = '';
      if (out) { this.setState({ sel: card.dataset.k }); setTimeout(() => { const a = box.querySelector('.white9'); if (a) a.click(); }, 60); } else { card.style.setProperty('--pull', '0px'); card.style.setProperty('--tilt', '0deg'); }
    };
    addEventListener('pointerup', end); addEventListener('pointercancel', end);
  }
  renderVals() {
    const s = this.state.sel, pick = (k) => () => { if (this.state.sel !== k) this.setState({ sel: k }); };
    return { sel: s, a: s === 'job', b: s === 'staff', c: s === 'refer', job: pick('job'), staff: pick('staff'), refer: pick('refer'), to: GO[s], host: (e) => { if (e) this.el = e; } };
  }
}
