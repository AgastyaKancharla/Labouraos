// What each working screen does when it is tapped.
const LOGIC = {};
class DCLogic {
  constructor(props) { this.props = props || {}; this.state = {}; }
  setState(o) { this.state = Object.assign({}, this.state, typeof o === 'function' ? o(this.state) : o); redraw(); }
}
LOGIC['B01-AboutYou'] = (() => {
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { name: 'Prakash Rao' }; }
  renderVals() { return { name: this.state.name, owner: this.state.name.trim() || 'Your name', onName: (e) => this.setState({ name: e.target.value }) }; }
}
return Component;
})();
LOGIC['B02-YourBusiness'] = (() => {
// The board shows the name while it is typed. Other opens a box to type any kind of business
const KINDS = {'grocery': 'Grocery', 'food': 'Hotel or food', 'office': 'Office or company', 'factory': 'Factory', 'salon': 'Salon or spa', 'other': 'Other'}, SIZES = ['1 to 5', '6 to 10', '11 to 25', '26 +'], MORE = ['Hospital', 'Warehouse', 'School', 'Construction', 'Clothes shop', 'Security agency'];
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { name: 'Fresh Basket Store', kind: this.props.kind || 'grocery', typed: '', size: 0 }; }
  renderVals() {
    const s = this.state, n = s.name, v = {}, isOther = s.kind === 'other';
    Object.keys(KINDS).forEach((k) => { v[k] = { on: s.kind === k, cls: s.kind === k ? 'tile8 on' : 'tile8', tap: () => { this.setState({ kind: k }); if (k === 'other') setTimeout(() => { const i = this.el && this.el.querySelector('#kb'); if (i) i.focus({ preventScroll: true }); }, 60); } }; });
    SIZES.forEach((t, i) => { v['n' + i] = { on: s.size === i, cls: s.size === i ? 'chip on' : 'chip', tap: () => this.setState({ size: i }) }; });
    MORE.forEach((t, i) => { v['m' + i] = { cls: s.typed === t ? 'chip on' : 'chip', tap: () => this.setState({ typed: t }) }; });
    return Object.assign(v, { name: n, board: n.trim() || 'Your business name', onName: (e) => this.setState({ name: e.target.value }), typed: s.typed, onType: (e) => this.setState({ typed: e.target.value }), kindBox: isOther ? 'field small9' : 'field', kindName: isOther ? s.typed.trim() || 'Other' : KINDS[s.kind], sizeName: SIZES[s.size], host: (e) => { if (e) this.el = e; }, fit: { fontSize: Math.min(32, Math.round(520 / Math.max(10, n.length))) + 'px' } });
  }
}
return Component;
})();
LOGIC['B03-Location'] = (() => {
// The pin stays in the middle and the map moves under it. First the phone finds the place, then the owner puts the pin on the door.
const SAY = {
  start: { say: 'Move the map', tip: 'Move the map until the pin is on your door.', next: 'Put the pin on your door first' },
  finding: { say: 'Finding you', tip: 'Hold on, this takes a few seconds.', next: 'Finding you' },
  found: { say: 'Found, within 8 metres', tip: 'Not on your door? Move the map a little.', next: 'Yes, this is my door' },
  weak: { say: 'Weak signal, within 40 metres', tip: 'Move the map until the pin is on your door.', next: 'Put the pin on your door first' },
  moved: { say: 'Pin is on your door', tip: 'Job seekers use this to find you.', next: 'Yes, this is my door' }
};
const FAR = 260, ZOOM = [1, 1.45, 2.1, 3];
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { area: p.at ? '4th Block, Jayanagar 560011' : '4th Block, Jayanagar', at: p.at || 'start', full: !!p.at, z: 1, x: p.at === 'weak' ? 22 : 0, y: p.at === 'weak' ? -14 : 0 }; }
  componentDidMount() {
    const map = this.el && this.el.querySelector('.map15'), w = map && map.querySelector('.world15'); if (!map) return; let from = null, x = 0, y = 0; const two = new Map(); let gap = 0, z0 = 0;
    const k = () => map.getBoundingClientRect().width / map.offsetWidth || 1, hold = (v) => Math.max(-FAR, Math.min(FAR, v)), span = () => { const p = [...two.values()]; return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); };
    map.addEventListener('pointerdown', (e) => { two.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (map.setPointerCapture) map.setPointerCapture(e.pointerId); if (two.size === 2) { from = null; gap = span(); z0 = this.state.z; map.classList.remove('held11'); return; } from = { x: e.clientX, y: e.clientY }; x = this.state.x; y = this.state.y; map.classList.add('held11'); });
    map.addEventListener('pointermove', (e) => { if (two.has(e.pointerId)) two.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (two.size === 2 && gap) { const r = span() / gap, n = Math.max(0, Math.min(3, z0 + (r > 1.35 ? 1 : r < .72 ? -1 : 0))); if (n !== this.state.z) this.setState({ z: n }); return; } if (!from) return; const m = ZOOM[this.state.z] * k(); x = hold(this.state.x + (e.clientX - from.x) / m); y = hold(this.state.y + (e.clientY - from.y) / m); w.style.transition = 'none'; w.style.transform = 'scale(' + ZOOM[this.state.z] + ') translate(' + x + 'px,' + y + 'px)'; });
    const end = (e) => { two.delete(e.pointerId); if (!two.size) gap = 0; if (!from) return; const far = Math.hypot(e.clientX - from.x, e.clientY - from.y); from = null; map.classList.remove('held11'); w.style.transition = ''; if (far > 4) this.setState({ x, y, at: 'moved' }); };
    map.addEventListener('pointerup', end); map.addEventListener('pointercancel', end);
  }
  renderVals() {
    const s = this.state, a = s.area, t = Object.assign({}, SAY[s.at]), to = this.props.after || '', set = s.at === 'found' || s.at === 'moved', done = s.at !== 'start' && s.at !== 'finding';
    if (set && to === 'post') t.next = 'Yes, post my vacancy';
    return Object.assign({ at: s.at, open: set, later: !to, shut: !set, fullCls: s.full ? 'full15 on15' : 'full15', big: () => this.setState({ full: true }), small: () => this.setState({ full: false }), near: () => this.setState({ z: Math.min(3, s.z + 1) }), wide: () => this.setState({ z: Math.max(0, s.z - 1) }),
      signup: !to, after: !!to, top: to === 'post' ? 'Post a vacancy' : 'Your place', ask: to === 'post' ? 'Where will they work?' : 'Where is your business?', why: to === 'post' ? 'Your vacancy goes live after this' : 'Stand at your main door', backTo: to === 'post' ? 'B12-PostJobPay.dc.html' : 'B10-Home.dc.html', nextTo: to === 'post' ? 'B13-JobPosted.dc.html' : to ? 'B10-Home.dc.html' : 'B04-ShopPhoto.dc.html',
      // a weak signal (worse than 30 metres) never goes on by itself: the owner moves the pin or tries again
      nudge: () => { const p = this.el && this.el.querySelector('.pin11'), q = this.el && this.el.querySelector('.tip11'); if (p && p.animate) p.animate([{ translate: '0 0' }, { translate: '0 -12px' }, { translate: '0 0' }, { translate: '0 -6px' }, { translate: '0 0' }], { duration: 620, easing: 'ease-out' }); if (q && q.animate) q.animate([{ color: '#B45309' }, { color: '#B45309', offset: .8 }, {}], { duration: 1600 }); },
      good: s.at === 'found' || s.at === 'moved', weak: s.at === 'weak', area: a, lit: { opacity: s.at === 'found' && !s.x && !s.y ? 1 : 0, transition: 'opacity .3s' }, place: (a.split(',').map((x) => x.trim()).filter((x) => x && !/^(\d{6}|Bengaluru)$/.test(x)).pop() || '').replace(/ \d{6}$/, '') || 'Area', onArea: (e) => this.setState({ area: e.target.value }),
      move: { transform: 'scale(' + ZOOM[s.z] + ') translate(' + s.x + 'px,' + s.y + 'px)' },
      here: () => { this.setState({ at: 'finding', full: true, z: 0, x: 90, y: -60 }); clearTimeout(this.t); this.t = setTimeout(() => { if (this.state.at === 'finding') this.setState({ at: 'found', z: 1, x: 0, y: 0, area: '4th Block, Jayanagar 560011' }); }, 1700); },
      host: (e) => { if (e) this.el = e; } }, t);
  }
}
return Component;
})();
LOGIC['B04-ShopPhoto'] = (() => {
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
return Component;
})();
LOGIC['B06-Ready'] = (() => {
// The owner pulls up the shutter of the shop. The answers are stars, they write the name on the board, and lights take the shape of a team inside.
const STARS = {"store":[329,148,287,118,321,175,264,148,262,211,304,224,295,192,278,210,336,208,293,157,345,204,318,148,309,222,244,145,328,170,259,179,269,193,364,145,285,104,274,167,262,157,288,171,277,103,276,108,283,94,287,148,280,143,290,108,282,196,320,94,258,166,326,124,272,210,301,94,287,157,264,205,248,146,269,108,356,118,335,136,336,183,361,135,258,195,345,223,338,157,318,169,310,196,295,215,247,136,350,177,325,108,327,143,324,157,298,123,309,134,298,113,275,224,335,166,310,185,272,125,272,157,337,191,258,170,260,221,266,102,333,94,346,113,350,145,305,186,323,163,290,221,298,135,292,171,300,131,294,134,293,122,264,177,308,124,360,148,282,101,303,199,341,190,348,157,345,216,283,148,309,203,343,148,245,142,259,121,287,138,309,181,329,102,338,224,340,187,313,106,258,217,292,100,267,199,320,138,262,224,313,172,293,207,331,108,308,214,349,109,331,137,258,206,339,139,304,192,266,184,259,174,327,95,314,176,282,205,272,120,258,184,320,101,338,106,318,158,295,108,360,129,324,177,313,94,310,98,336,213,268,171,342,100,309,106,274,138,342,103,288,223,299,204,257,144,310,148,309,209,304,140,296,224,274,213,360,140,268,224,251,124,343,144,346,108,339,148,297,94,258,210,296,180,274,171,357,141,309,111,319,129,350,211,350,187,269,187,264,132,314,159,339,142,324,140,254,123,316,127,268,180,277,135,308,192,340,129,307,157,344,127,258,189,314,137,325,102,274,148,323,114,310,159,252,119,280,118,338,220,352,124,275,195,266,95,303,106,291,148,304,164,278,159,324,126,257,116,294,219,326,147,288,209,284,116,336,179,330,157,287,122,296,176,286,108,269,148,277,171,291,142,275,127,261,108,345,212,299,148,305,144,339,96,291,165,300,190,356,137,285,220,350,195,331,123,284,123,272,162,320,164,350,160,327,131,256,108,258,161,274,132,289,202,299,161,284,160,347,143,282,168,297,183,345,117,347,207,320,108,253,143,338,120,319,133,344,172,353,113,284,224,332,101,271,95,354,109,282,157,309,168,321,122,352,148,337,116,350,171,342,212,315,99,292,94,263,136,336,197,323,105,338,133,347,200,343,134,256,129,350,205,268,176,265,108,295,116,350,164,266,195,285,129,305,148,348,223,268,138,334,119,296,119,279,95,302,157,251,148,328,177,343,157,317,162,291,213,256,148,292,161,267,134,253,113,263,215,347,130,336,202,298,106,299,208,325,172,328,136,282,113,350,182,276,121,304,209,262,193,358,126,304,131,350,218,281,216,275,220,262,119,273,106,358,134,324,120,257,140,342,122,285,196,341,216,249,128,276,163,299,98,344,167,281,164,279,111,331,144,302,169,258,199,295,196,304,176,302,194,280,223,328,164,338,109,303,119,318,106,288,94,306,200,335,148,299,127,276,142,351,140,300,186,301,174,317,112,296,201,276,114,335,123,306,218,306,94,315,103,263,200,333,162,260,148,312,144,280,219,270,203,346,124,289,197,248,132,300,109,341,168,269,124,282,134,306,102,272,206,310,176,275,95,265,122,263,164,342,202,300,177,286,201,334,158,334,140,268,208,305,135,326,116,344,140,310,141,276,205,346,137,261,142,284,208,295,140,312,131,312,114,320,142,326,98,281,108,263,185,286,216,345,163,286,134,351,120,311,127,353,132,308,115,359,144,279,138,260,112,334,112,296,211,266,118,345,179,306,122,342,176,321,171,287,144,344,186,316,122,341,113,303,110,316,141,312,122,268,130,295,128,333,177,337,173,314,117,264,113,289,115,310,163,278,131,350,114,329,112,280,200,265,167,295,148,332,105,299,143,357,148,253,139,299,170,266,161,349,133,309,144,333,170,329,120,269,164,357,122,342,182,302,100,307,128,299,102,260,115,335,103,327,105,275,99,258,135,297,158,331,131,304,215,342,209,345,190,267,157,270,218,300,181,340,164,333,115,334,129,282,127,342,194,289,101,288,126,261,130,291,130,296,188,268,213,319,115,301,214,274,201,283,98,323,130,287,166,328,127,302,115,263,125,349,136,323,145,305,180],"spot":[343,131,310,227,294,230,269,120,312,113,296,196,315,227,286,178,327,133,330,169,275,142,335,223,340,134,293,123,326,175,291,193,320,168,275,112,337,151,332,226,290,147,287,102,313,230,316,194,281,229,308,115,305,114,271,125,337,147,297,227,288,144,329,148,283,176,278,156,297,99,340,152,305,155,332,110,327,228,291,149,309,120,313,105,302,155,342,148,322,227,302,175,277,129,292,155,333,114,309,164,327,128,276,137,314,113,336,160,268,219,334,155,316,109,328,225,289,227,304,167,312,168,307,160,266,146,285,182,339,142,298,207,266,127,315,123,298,159,283,106,285,160,275,134,265,220,300,121,297,231,320,130,306,210,281,117,271,159,305,212,301,183,304,110,289,127,269,221,314,175,306,190,280,174,334,140,305,106,340,217,284,123,342,128,288,130,291,166,322,139,318,123,328,172,298,178,304,228,340,222,283,226,325,180,316,187,304,180,286,167,310,206,281,152,279,170,328,143,290,101,312,202,313,188,319,189,313,184,282,141,295,122,299,114,307,169,341,139,320,102,295,199,290,230,326,166,341,214,297,153,325,229,275,225,317,192,274,163,278,132,265,131,299,193,320,106,313,153,285,156,310,161,313,116,306,231,285,117,304,98,295,103,325,154,299,111,277,160,296,161,268,134,291,190,287,141,318,174,320,186,281,162,319,126,336,137,301,168,302,206,308,186,295,166,323,126,276,166,271,147,333,163,267,152,302,227,337,225,302,166,268,125,308,98,283,166,295,179,330,131,277,145,296,110,293,106,286,175,341,122,278,139,291,158,306,201,279,136,322,142,336,116,327,157,323,165,268,147,300,204,286,164,297,192,288,122,276,116,308,172,310,154,293,197,341,150,322,148,343,138,266,143,273,160,327,152,289,159,279,118,280,226,274,115,274,119,306,207,317,182,266,215,283,108,289,189,297,165,344,219,265,134,326,147,293,160,307,166,272,226,279,107,293,227,268,131,294,116,318,156,322,118,315,158,288,187,317,226,281,131,309,192,328,106,288,156,279,165,323,157,310,167,321,134,267,123,298,170,336,125,332,124,294,152,306,120,306,112,327,125,287,137,290,114,287,149,310,112,302,108,320,171,312,162,302,195,330,138,286,108,310,98,286,114,277,227,283,180,325,139,297,186,298,167,292,163,316,150,316,125,328,165,343,134,337,127,338,155,301,210,294,100,269,156,300,157,315,107,271,116,270,136,329,122,272,223,323,182,278,126,316,100,301,104,315,169,332,144,329,160,330,134,325,104,295,163,310,110,319,148,294,175,314,199,279,113,276,125,291,188,306,204,324,176,286,227,302,231,325,142,312,122,291,126,297,204,280,122,310,231,319,104,307,228,284,103,297,198,288,111,287,125,338,222,340,126,298,174,288,182,286,229,342,136,328,118,288,171,331,150,306,100,272,155,281,109,289,153,326,159,313,191,273,122,323,129,300,98,330,113,326,115,288,162,273,128,291,173,291,105,294,169,265,140,332,117,296,108,303,120,317,114,294,192,299,184,305,103,305,163,320,120,317,118,302,198,339,130,324,146,285,134,322,103,298,103,339,120,285,148,316,230,313,99,287,184,326,163,292,110,272,135,304,177,343,142,303,201,276,109,316,152,288,118,273,144,331,141,289,108,299,199,270,142,320,230,330,156,332,166,283,163,290,112,283,170,308,105,310,174,334,122,314,120,326,177,325,119,270,150,283,118,328,112,324,116,287,153,309,189,280,143,300,177,300,164,311,115,305,170,321,151,311,198,304,210,267,149,271,140,343,145,303,163,306,158,319,166,272,131,340,146,299,117,338,158,330,228,329,109,310,195,321,146,313,172,331,153,302,191,296,189,313,108,322,160,322,114,293,188,316,166,304,158,282,155,269,224,331,160,324,151,334,132,267,139,321,122,283,112,280,148,299,188,326,111,319,161,314,164,291,180,289,178,307,181,272,152,293,184,284,152,277,152,312,102,312,180,305,173,298,108,264,137,319,181,293,114,289,168,321,178,292,168,336,131,307,109,311,158,334,148,337,135,295,156,287,105,304,184,291,177,321,109,331,128,332,136,302,172],"t1":[282,153,284,185,344,173,330,141,351,189,351,198,319,168,267,165,312,199,312,184,323,164,295,183,319,166,269,143,325,156,289,180,279,166,271,177,263,186,348,172,327,184,322,153,292,178,290,183,332,163,312,176,339,194,296,174,270,198,331,189,336,140,276,156,258,196,272,188,351,177,347,184,258,193,351,186,289,166,258,178,281,158,318,178,330,164,272,179,324,199,269,155,325,197,316,168,271,157,283,171,319,200,279,138,297,193,331,197,337,168,348,188,269,148,271,152,333,140,281,199,348,179,350,175,286,145,314,182,257,186,289,199,270,167,262,184,292,168,297,178,271,141,292,186,325,177,314,190,274,174,323,143,331,138,271,164,338,186,333,138,259,172,286,153,330,159,274,200,328,187,275,176,345,168,285,196,338,154,257,182,335,198,294,172,346,200,340,153,324,181,348,169,288,191,336,190,311,192,343,166,328,199,345,183,315,199,262,169,331,168,274,159,335,188,327,139,290,174,260,199,272,185,319,191,278,174,326,150,322,180,342,172,291,196,269,164,339,198,275,164,260,177,340,172,264,198,275,138,317,187,334,149,351,192,321,199,340,145,335,158,328,173,336,155,321,146,285,165,282,165,336,174,286,170,296,190,312,172,278,200,297,196,341,148,341,165,260,180,336,164,297,186,341,150,333,192,330,179,285,200,262,180,262,190,272,196,282,177,327,170,351,182,336,182,330,183,314,170,270,174,290,188,294,199,322,150,297,199,272,169,331,171,261,175,312,178,258,175,338,174,326,194,334,182,268,173,328,141,324,148,323,155,276,172,311,196,270,192,322,177,351,194,292,188,327,163,343,175,338,141,285,150,277,190,346,186,269,153,266,180,325,141,313,175,273,151,265,166,342,199,337,177,324,152,286,173,332,157,279,163,322,186,318,185,340,168,324,190,257,188,276,167,289,172,281,151,335,180,268,200,314,196,321,193,319,176,276,151,283,157,267,171,295,192,275,197,281,139,275,142,313,178,329,188,289,195,271,200,273,171,268,192,333,178,282,179,338,172,278,193,327,189,344,192,268,144,285,142,338,184,327,158,332,159,283,141,295,180,278,151,270,181,284,146,273,192,286,185,325,165,278,165,315,174,337,199,297,188,264,175,259,187,283,151,324,187,336,150,264,184,277,141,288,188,342,184,277,196,325,168,326,152,343,194,331,154,326,181,332,149,332,195,262,172,340,183,322,169,268,150,287,175,280,192,282,173,259,192,344,189,297,180,326,175,289,170,347,182,336,192,338,164,280,195,338,180,272,182,319,182,264,195,273,154,285,176,285,167,295,186,346,193,312,186,283,195,320,180,329,176,282,182,282,167,330,191,284,168,342,191,330,194,327,168,326,186,336,194,287,149,277,153,342,195,342,176,312,188,281,197,291,172,351,179,284,187,265,172,275,192,265,169,279,159,276,145,318,193,326,147,325,144,292,199,335,186,351,184,257,190,280,181,316,172,334,144,273,181,283,148,278,169,314,187,334,155,280,170,322,188,288,176,348,190,257,198,338,150,349,200,342,169,324,194,338,190,320,196,348,174,330,146,263,182,276,200,288,197,265,187,280,184,273,146,274,149,324,192,317,198,331,193,278,149,329,143,346,176,270,190,318,171,268,179,329,152,316,195,319,187,286,194,267,197,332,166,332,184,275,181,273,140,327,192,319,172,329,181,291,176,263,193,279,188,344,200,337,166,267,189,334,152,275,170,293,182,348,197,332,200,316,190,280,154,333,186,282,193,278,182,268,182,266,184,332,152,334,147,276,178,271,149,316,182,321,173,283,181,282,189,333,176,335,178,284,178,345,196,331,147,277,185,270,171,274,186,291,167,262,177,269,194,279,145,286,179,315,185,279,178,276,187,288,181,334,184,292,194,280,176,282,184,336,144,274,189,311,180,274,183,333,174,291,191,267,168,268,176,344,180,274,179,266,200,341,189,327,177,274,168,280,142,280,149,324,173,323,196,334,171,274,195,333,197,283,144,316,192,287,147,273,143,341,181,322,167,321,184,331,174,315,177,332,181,341,179,314,180,337,146,270,145,329,155,329,172,324,175,266,175]};
const CREW = [13.5,-29.2,-62.2,7.2,16.2,-6.0,11.2,-23.5,43.2,24.2,-42.8,-25.0,63.2,25.5,-6.0,39.8,-12.2,-55.8,-29.2,38.8,-61.5,-27.5,10.0,-21.8,-42.2,44.5,46.8,-21.0,73.2,37.0,-50.2,-43.2,72.5,38.5,37.2,32.2,-31.5,42.8,-20.8,-3.8,-52.8,-41.0,-6.2,35.8,-2.8,-23.0,-13.5,-26.0,-62.8,-12.2,-42.5,-16.8,-16.2,-50.5,62.5,-8.5,-13.5,-37.2,45.0,43.5,-8.0,29.5,8.8,-26.5,-18.8,-45.5,-10.5,-9.0,12.5,-42.0,18.2,-45.2,51.5,-7.2,22.0,42.5,-22.0,-42.2,14.2,-38.2,-14.2,14.0,-61.0,-44.0,41.5,5.5,14.0,-6.5,16.8,-37.2,-62.2,-9.5,58.8,21.2,-49.2,34.0,-61.0,-42.0,33.0,12.2,-52.5,-43.5,-42.5,-7.8,-9.0,-59.0,-44.0,8.8,-56.2,-8.8,40.2,29.5,51.0,-1.0,-4.0,32.5,-73.8,36.2,-38.8,28.2,43.5,7.0,33.0,21.0,48.2,-21.5,-64.2,-29.5,-1.0,-60.5,62.5,44.2,-73.8,31.0,57.2,-13.5,-39.2,-34.8,-62.0,-14.5,50.0,26.5,50.8,5.5,20.5,-37.2,29.0,26.2,-12.2,-41.5,35.5,13.2,5.5,-24.8,15.5,24.8,-67.8,-34.8,-29.5,13.0,23.8,31.2,-21.2,-37.2,43.8,-5.5,74.0,43.5,9.2,19.0,-39.0,-31.2,-3.2,-49.2,34.2,24.8,-46.0,-5.5,-37.8,-40.5,-53.5,30.2,-40.2,-43.0,-17.0,-39.8,24.0,-42.2,57.5,44.2,-14.0,7.2,62.0,-16.8,9.0,-58.0,-20.5,14.2,-66.5,43.8,26.2,3.8,22.2,27.8,19.2,42.0,-7.0,-59.0,1.8,-26.0,-46.2,31.2,-46.8,-14.5,2.8,-17.0,28.0,27.8,2.0,-49.2,29.2,28.8,18.0,-5.5,-46.8,-43.5,55.0,7.8,-39.2,36.2,28.8,19.8,19.8,30.2,23.0,40.2,13.2,-54.2,-19.5,22.8,68.2,9.0,57.8,-20.0,-54.2,-32.8,8.5,-37.0,71.0,44.2,-43.0,-35.2,-3.5,-58.5,35.5,18.0,-36.8,43.8,30.5,30.8,55.5,30.8,60.0,5.8,17.5,17.5,-5.0,-20.2,-47.8,5.0,-24.0,-39.5,10.5,24.0,7.2,43.0,73.5,27.0,55.5,23.0,-45.0,-9.0,1.5,-9.8,-40.8,14.0,4.2,2.2,39.5,16.2,-40.8,33.0,-56.2,5.0,-35.2,28.8,-41.0,-13.2,-18.2,27.2,16.2,-1.5,-52.0,8.8,44.5,29.5,-51.8,44.2,9.5,29.2,31.0,40.0,-44.5,-43.5,-59.5,18.0,-44.2,-19.8,-30.2,32.8,0.5,9.2,1.0,22.8,67.5,26.5,21.2,10.2,-66.5,-41.5,-37.2,-39.0,4.8,-9.0,10.0,42.5,-27.5,39.2,-72.2,25.8,-17.5,-6.2,29.8,34.8,9.2,-49.5,28.8,40.5,-44.2,36.8,57.2,4.8,13.5,-34.8,-40.8,43.8,-14.2,-32.2,49.0,-9.8,-9.0,41.8,-57.5,-38.5,2.0,42.2,-11.5,-21.5,-73.5,33.0,-49.8,-4.5,-35.8,22.0,49.8,-17.5,14.8,42.5,73.8,21.8,27.2,38.5,55.5,-17.2,-7.5,-3.0,-50.5,4.8,-46.0,-22.8,-30.2,31.2,23.2,2.2,-70.2,12.5,-11.2,-57.5,-54.2,24.2,-36.2,8.8,6.5,16.2,63.0,-11.8,-10.0,5.5,-8.5,-7.0,58.2,-4.8,6.2,-54.8,-5.0,-17.2,-65.2,16.5,-13.5,-8.0,-26.5,43.0,-27.8,14.8,-28.8,32.5,-59.2,-20.2,61.0,-13.5,-34.8,44.5,-58.5,-43.2,70.8,14.8,36.0,28.2,-14.8,18.5,-32.2,31.8,37.0,8.0,-36.5,-35.5,-28.8,18.0,-44.0,41.5,54.2,-0.8,-63.8,6.0,-4.2,-60.2,-58.2,44.2,45.2,-3.5,29.0,18.2,48.2,16.5,3.8,-57.2,61.5,35.8,54.2,4.5,-9.0,-53.0,49.2,42.2,15.2,8.2,47.2,-1.0,-62.5,-29.0,-50.2,-32.5,62.0,-7.0,44.5,5.0,60.5,-19.5,-30.5,28.2,-42.5,28.0,62.0,30.8,2.2,-21.2,19.8,-42.2,-13.5,-54.5,-26.8,26.0,-8.5,10.5,-72.8,44.0,-8.2,-9.8,-14.8,-53.0,54.2,-23.2,14.5,-31.8,-14.2,-5.0,22.8,-2.5,-1.0,42.5,44.5,-19.0,-72.2,35.0,23.8,43.0,-42.2,-14.0,70.0,11.5,42.2,44.0,-34.0,11.2,0.5,-4.2,2.0,14.2,41.8,-13.8,-45.2,-41.2,-11.5,-23.0,-12.5,-31.8,-24.0,32.2,-59.8,-31.5,16.8,33.0,-24.8,8.0,-29.0,11.0,13.8,-8.5,18.2,-48.0,63.2,6.2,-46.2,13.8,47.5,7.0,-48.2,-1.0,-8.2,-38.2,-3.5,-5.2,-22.8,41.5,0.5,-59.8,-28.0,7.0,27.8,42.5,-33.2,15.2,7.5,-5.5,-42.0,6.0,-12.2,40.5,-6.5,19.5,-0.8,-16.2,-65.2,-30.8,-72.2,15.8,6.2,-58.8,-41.0,-41.8,5.0,26.5,46.2,-4.5,36.0,9.2,-32.8,12.8,-62.8,-8.2,-63.8,-35.8,-5.5,-59.2,-28.8,42.8,-15.5,-37.8,67.5,44.0,52.0,15.0,-6.5,15.5,31.0,17.0,73.8,31.5,2.5,-60.0,56.5,14.0,-61.2,-25.8,70.5,42.0,-56.0,-43.0,-69.8,28.8,11.8,15.2,-73.5,19.2,6.2,-9.5,15.2,-37.2,45.2,-9.8,58.2,-9.2,42.5,12.5,-59.8,42.5,-59.8,-10.5,7.8,-19.8,-10.2,17.2,-18.8,30.8,-63.0,32.5,16.8,11.8,-2.0,-9.2,-74.0,40.5,-24.5,43.0,52.2,21.8,-57.0,-20.0,6.5,-33.5,4.0,42.8,38.2,36.2,28.8,16.8,-19.0,-42.2,30.2,42.8,-54.2,40.8,28.0,12.5,11.2,-9.2,-51.5,0.0,-64.5,38.5,72.2,14.2,-67.8,19.8,12.0,37.0,65.5,44.0,-38.5,-41.8,21.5,-43.0,16.2,37.5,-46.2,-24.5,-3.8,43.0,-16.5,-2.0,19.5,3.5,53.5,-13.2,-5.5,42.8,43.8,-3.8,9.5,-9.0,1.2,-41.0,-29.0,15.8,-36.0,-34.2,-44.0,-18.0,-36.2,-37.8,-63.8,-42.8,18.5,7.0,-57.8,13.0,-40.2,7.2,46.8,25.2,56.5,-22.5,30.2,20.5,27.5,4.5,-19.8,-5.2,14.2,2.8,43.8,15.8,-20.5,34.2,-49.2,5.5,-67.8,36.2,5.5,41.0,66.2,18.2,-53.8,36.0,-54.5,16.0,64.8,7.5,13.0,12.0,49.5,44.0,-56.5,-24.5,8.2,36.5,-13.0,42.2,32.5,43.2,-24.0,-0.8,-49.2,-12.0,12.2,-3.2,-1.2,-30.2,65.8,11.2,-66.8,30.8,-59.5,29.5,66.0,38.5,5.5,-17.2,70.5,23.8,-7.0,-34.5,24.0,-0.5,3.2,-9.0,29.5,14.8,73.5,41.8,9.8,-0.2,-24.8,0.8,-42.2,-11.8,-17.0,38.2,-60.8,-4.5,-73.8,22.2,34.8,36.2,18.0,-41.2,-22.8,-2.5,13.8,-50.8,-59.5,-3.8,13.8,40.8,-20.8,38.0,-44.8,-32.0,-60.2,-14.0,42.5,39.2,28.5,33.5,-58.8,-27.2,28.8,11.2,-9.2,0.0,53.0,34.0,-73.5,29.5,-2.0,2.5,-43.0,-44.2,59.5,-4.0,11.2,-56.0,2.8,32.0,4.5,-29.0,-29.2,35.2,-70.8,42.0,-55.2,-1.0,73.2,29.0,7.8,-30.2,-16.2,34.5,43.2,-15.0,72.2,33.0,-5.5,7.5,-29.0,40.5,-43.0,-28.8,-15.5,-43.5,-17.8,-38.0,-23.0,25.2,50.5,31.5,-54.0,-18.0,-63.8,43.0,45.5,10.5,-21.8,18.0,-11.8,-8.5,-49.5,44.0,-37.8,8.5,-71.2,14.8,-18.2,-48.8,-38.8,6.8,-8.2,-22.0,-25.5,36.2,59.5,43.0,65.5,32.8,16.2,-51.2,2.0,37.5,52.0,44.0,-61.8,-16.0,-71.0,44.0,37.8,40.0,-56.2,8.8,50.0,-14.0,-66.5,-40.0,54.8,27.2,-0.5,-54.0,-3.5,-17.2,-9.5,-45.2,-8.0,25.8,25.2,0.5,-15.2,3.5,69.0,35.0,59.8,-5.5,10.2,-57.2,-8.2,-49.2,55.0,43.8,-36.2,33.5,-11.0,42.5,-1.5,35.5,-52.8,4.8,13.0,-25.0,-47.0,-21.8,-73.8,43.0,-68.8,44.0,-49.8,-36.0,-52.2,-24.8,72.5,44.5,11.8,32.2,15.0,-53.0,-53.5,43.8,39.2,19.8,27.5,31.5,-53.0,-37.2,-66.2,7.8,-54.8,-13.5,-56.8,-2.0,48.5,20.0,2.0,-32.0,37.2,23.0,17.0,-46.5,-48.5,-39.8,-74.2,44.5,-59.0,33.2,-46.0,-2.5,-16.5,10.8,-63.0,10.8,46.8,44.2,-1.8,-44.5,50.0,-23.5,-42.5,-27.0,-41.5,-15.5,-48.0,9.5,53.5,-21.2,-59.0,5.8,-70.5,22.5,-8.5,-18.5,-26.2,4.5,-21.2,8.2,-11.0,-27.5,42.0,-11.0,-30.8,44.2,6.2,33.5,44.2,20.2,39.0,43.8,62.5,-14.8,-47.8,40.8,19.8,21.0,5.0,-51.2,-56.2,44.2,-14.2,-47.0,65.2,22.2,-45.5,5.2,59.0,-19.2,-9.8,-19.8,-31.8,14.8,-55.2,-4.2,16.0,29.0,-65.8,24.8,45.0,-20.5,-33.0,38.0,69.5,19.5,-61.2,44.5,12.8,-27.8,6.8,8.2,73.8,33.0,22.8,16.0,-2.2,18.0,60.2,-18.0,45.8,-2.2,-14.2,23.2,-44.8,-4.2,34.8,44.0,-59.8,-23.2,-30.2,37.5,-9.5,-21.2,-30.5,41.5,-45.5,23.5,34.2,11.0,41.5,-15.2,1.0,-16.5,69.0,44.0,42.0,-9.0,-28.0,9.5,4.2,-39.2,11.0,-32.2,50.5,10.0,30.0,24.5,-73.0,17.0,30.5,19.0,8.0,-59.0,47.5,35.8,73.0,20.5,11.2,8.0,-48.5,-43.0,-48.0,28.0,12.0,-8.0,29.8,44.2,-37.8,12.0,-67.5,-38.8,73.8,34.8,-67.0,-32.8,-15.0,29.5,20.8,-39.0,2.8,-44.8,-2.8,-1.5,-3.0,-39.2,4.8,22.8,2.0,5.8,40.5,6.8,13.5,-45.8,72.2,16.2,27.8,7.0,-54.0,12.0,-30.8,36.0,42.8,-17.5,73.5,40.0,-49.8,-18.8,27.8,23.8,3.8,10.5,72.8,18.0,-53.5,-1.0,29.0,36.2,-18.2,18.5,20.8,-1.2,-4.8,23.2,-11.8,-36.5,-5.5,-28.8,-61.8,-23.5,8.0,-46.2,-12.2,26.2,-2.5,-60.0,-36.5,16.5,-30.5,21.0,-53.5,19.5,31.5,34.2,19.0,25.2,-54.5,-43.5,23.5,23.0,42.0,35.2,58.8,27.2,-61.8,-6.0,-41.8,-10.0,31.5,29.8,-38.2,44.2,-10.8,32.5,-30.8,39.0,-49.2,16.5,47.5,-22.8,-63.8,-32.2,-32.2,26.0,-16.5,42.2,-73.8,38.2,24.2,36.8,-68.0,-36.8,29.8,38.2,54.0,37.8,40.8,-12.2,-6.0,-9.0,8.8,4.0,38.5,11.0,-46.2,-18.0,-3.2,28.2,59.0,4.8,-41.0,18.0,-30.0,29.5,-50.2,20.8,-19.0,43.0,-46.8,19.5,-47.5,-29.2,58.5,33.0,57.5,38.5,-30.0,19.2,-4.2,-32.2,-50.2,-1.0,22.0,-37.5,13.0,-36.8,-65.2,-42.5,-67.5,9.0,-27.5,29.5,-12.2,-24.8,-25.2,2.5,-60.8,-18.2,-2.0,-17.5,63.0,-10.2,-6.2,-18.2,-22.8,3.8,-10.8,36.2,1.8,27.8,52.0,-23.8,55.0,19.0,24.0,-38.8,-43.5,5.0,-57.8,-16.5,-26.2,21.8,58.8,16.8,-67.0,41.5,-30.8,34.2,54.8,-2.5,-29.0,8.5,-19.2,-38.0,-5.2,-44.0,21.2,-3.5,-41.0,-28.5,-74.0,24.8,47.8,4.8,32.8,14.5,-58.0,21.5,49.5,5.0,-2.2,40.0,-45.2,-21.0,9.5,40.8,70.8,29.0,25.2,8.0,-68.8,10.8,43.0,-6.8,56.5,-2.2,-15.2,-6.8,73.5,23.2,-0.2,-35.5,-1.8,-26.5,-47.8,44.2,-26.8,3.2,-54.8,-29.2,-67.0,11.8,1.5,-8.0,-7.0,-56.0,62.0,39.5,31.2,15.2];
const EACH = 1400, NAME = 6000, TEAM = CREW.length / 2, N = NAME + TEAM, W = 390, Q = 1.5;
const mix = (a, b, k) => a + (b - a) * k, soft = (v) => { v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); };
// Points along the letters of the name, in any script
function letters(name, font) {
  const c = document.createElement('canvas'); c.width = 720; c.height = 130; const q = c.getContext('2d', { willReadFrequently: true });
  let size = 92; q.font = '800 ' + size + 'px ' + font; size = Math.min(size, size * 660 / q.measureText(name).width); q.font = '800 ' + size + 'px ' + font; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText(name, 360, 68);
  const d = q.getImageData(0, 0, 720, 130).data, all = []; let area = 0; for (let k = 3; k < d.length; k += 4) if (d[k] > 130) area++;
  const step = Math.max(1.35, Math.sqrt(area / (NAME * .97) / .866));
  for (let y = step / 2, row = 0; y < 130; y += step * .866, row++) for (let x = step / (row % 2 ? 1 : 2); x < 720; x += step) if (d[(Math.floor(y) * 720 + Math.floor(x)) * 4 + 3] > 130) all.push([x / 2 + 15, (y - 65) / 2]);
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  return all.slice(0, NAME);
}
function even(all, n) {
  for (let gap = 12; ; gap *= .94) {
    const out = [];
    for (const p of all) { if (out.every((q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 >= gap * gap)) out.push(p); if (out.length === n) return out; }
    if (gap < .5) return all;
  }
}
function shutter(box, page, still) {
  const $ = (s) => box.querySelector(s), cv = $('.stars8'), shop = $('.shop8'), g = cv.getContext('2d'), root = box.closest('.app') || box.parentNode;
  const img = new ImageData(cv.width, cv.height), D = img.data, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const shapes = typeof DOTS !== 'undefined' ? DOTS.shapes : null, me = typeof mine !== 'undefined' && mine.biz || {};
  const at = [[66, 219], [195, 219], [324, 219]];
  const X = new Float32Array(N), Y = new Float32Array(N), A = new Float32Array(N), hx = new Float32Array(N), hy = new Float32Array(N), k = new Float32Array(N), r = new Float32Array(N), w = new Float32Array(N);
  const last = typeof Dots !== 'undefined' && Dots.now ? Dots.now() : null;
  for (let i = 0; i < N; i++) {
    r[i] = Math.random(); w[i] = Math.random() * 6.283; k[i] = 3 + Math.random() * 4; X[i] = last ? last.x[i] : Math.random() * W; Y[i] = last ? last.y[i] : Math.random() * 320;
    const s = Math.floor(i / EACH) % 3; hx[i] = at[s][0] + (Math.random() - .5) * 54; hy[i] = at[s][1] + (Math.random() - .5) * 54;
  }
  const sky = Array.from({ length: 90 }, () => [Math.random() * W, Math.random() * 320, .5 + Math.random() * .9, Math.random() * 6.3]);
  let s = 0, want = 0, on = '', since = performance.now(), before = since, pulled = false, y0 = 0, s0 = 0, moved = 0, pts = [], waited = since, slide = 0, goal = 0;
  const set = (v) => {
    on = page.on = v; since = performance.now(); root.querySelectorAll('[data-on]').forEach((e) => { e.dataset.on = v; }); if (typeof topBar === 'function') topBar();
    if (v === 'end') { const a = $('.after8'); goal = Math.max(0, a.offsetTop + a.offsetHeight + 10 - shop.offsetTop); }
  };
  const place = () => box.style.setProperty('--s', s.toFixed(4));
  const write = () => { const p = $('.id8 .who9 b'); pts = letters(p.textContent.trim(), getComputedStyle(p).fontFamily); };
  function dot(px, py, rad, cr, cg, cb, al) {
    px *= Q; py *= Q; const R = rad * Q / 2 + .5, a = Math.max(0, Math.ceil(px - R)), b = Math.min(cv.width - 1, Math.floor(px + R)), c = Math.max(0, Math.ceil(py - R)), d = Math.min(cv.height - 1, Math.floor(py + R)); al *= 255;
    for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) { const m = R - Math.sqrt((x - px) * (x - px) + (y - py) * (y - py)); if (m <= 0) continue; const v = m >= 1 ? al : al * m, q = (y * cv.width + x) * 4; if (v > D[q + 3]) { D[q] = cr; D[q + 1] = cg; D[q + 2] = cb; D[q + 3] = v; } }
  }
  function paint(now, dt, jump) {
    const t = now / 1000; D.fill(0); slide += (goal - slide) * (jump ? 1 : Math.min(1, dt * 5)); shop.style.transform = 'translateY(' + slide.toFixed(1) + 'px)';
    const top = shop.offsetTop + slide, night = Math.max(0, 1 - s * 1.7), gather = soft((s - .16) / .62), inside = soft((s - .5) / .4);
    if (night > .01) for (const p of sky) dot(p[0], p[1], p[2] * 1.5, 190, 214, 255, night * (.35 + .5 * (1 + Math.sin(t * 1.4 + p[3])) / 2));
    for (let i = 0; i < N; i++) {
      let x, y, al = 1, cr = 255, cg = 255, cb = 255, big = 2.1, sway = Math.sin(t * .8 + Math.floor(i / EACH) * 2) * 2;
      if (i < NAME) { const p = pts[i]; if (p) { x = mix(hx[i], p[0], gather); y = mix(hy[i] + sway, top + 42 + p[1], gather); } else { x = hx[i]; y = hy[i] + sway; al = 1 - gather; } cg = mix(255, 240, gather); cb = mix(255, 205, gather); big = mix(1.2, 1.35, gather); al *= (.84 + .16 * Math.sin(t * 2.2 + w[i])) * Math.min(1, s / .12); }
      else { const j = i - NAME, px = 195 + CREW[j * 2] * 1.5, py = top + 286 + CREW[j * 2 + 1] * 1.5; x = mix(hx[i], px, inside); y = mix(hy[i] + sway, py + Math.sin(t * 1.4 + px / 40) * 1.2, inside); cr = mix(255, 10, inside); cg = mix(255, 58, inside); cb = mix(255, 176, inside); big = mix(2.1, 3.3, inside); al = 0; }
      const f = jump ? 1 : 1 - Math.exp(-dt * k[i]), dx = x - X[i], dy = y - Y[i], bend = jump ? 0 : Math.min(22, Math.hypot(dx, dy) * .2) * (r[i] - .5) * 2, len = Math.hypot(dx, dy) || 1;
      X[i] += (dx - dy / len * bend) * f; Y[i] += (dy + dx / len * bend) * f; A[i] += (al - A[i]) * (jump ? 1 : Math.min(1, dt * 7));
      if (A[i] > .02) dot(X[i], Y[i], r[i] > .94 ? big + .7 : big, cr, cg, cb, A[i]);
    }
    g.putImageData(img, 0, 0);
  }
  function arrive() { if (on !== 'night') return; s = want = 1; place(); set('name'); if (navigator.vibrate) try { navigator.vibrate(35); } catch (e) { /* not on this phone */ } }
  function frame(now) {
    if (!box.isConnected) return;
    const dt = Math.min(.05, (now - before) / 1000);
    if (on === 'night') {
      if (!pulled && want >= 1) s = Math.min(1, s + dt * .6); else s += (want - s) * Math.min(1, dt * (pulled ? 14 : 5));
      place(); if (s > .985) arrive();
      if (!pulled && want === 0 && typeof DOTS !== 'undefined' && now - waited > 9000) want = 1; // nobody pulled it: it opens by itself
    } else if (on === 'name' && now - since > 2600) set('end');
    if (on !== 'end' || now - since < 2500 || now - before > 40) { paint(now, dt); before = now; }
    requestAnimationFrame(frame);
  }
  const down = (e) => { if (on !== 'night') return; pulled = true; moved = 0; y0 = e.clientY; s0 = s; want = s; box.classList.add('held8'); };
  const move = (e) => { if (!pulled) return; const z = box.getBoundingClientRect().width / W || 1, d = (y0 - e.clientY) / z; moved = Math.max(moved, Math.abs(d)); want = Math.max(0, Math.min(1, s0 + d / 260)); };
  const up = () => { if (!pulled) return; pulled = false; waited = performance.now(); box.classList.remove('held8'); want = moved < 8 || want > .22 ? 1 : 0; };
  box.addEventListener('pointerdown', down); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up); box.addEventListener('dragstart', (e) => e.preventDefault());
  $('.pull8').addEventListener('click', () => { if (on === 'night') want = 1; });
  set('night'); place(); write(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(write);
  if (still || calm) { s = want = 1; place(); set('end'); const go = () => { write(); slide = goal; paint(performance.now(), 0, true); }; go(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(go); if (calm) return; }
  requestAnimationFrame(frame);
}
class Component extends DCLogic {
  componentDidMount() { if (this.el) shutter(this.el, this, this.props.still); }
  renderVals() { return { turn: () => this.el && this.el.querySelector('.id8').classList.toggle('turn8'), on: this.on || this.props.still || 'night', host: (e) => { if (e) this.el = e; } }; }
}
return Component;
})();
LOGIC['B10-Home'] = (() => {
// Business Home holds it all: the card, the next interview, the numbers, the people, the 60 days and the jobs. It changes with the step the shop is on
const NONE = { title: 'No interview yet', sub: 'It shows here when someone says yes.', none: true };
const NOW = {
new: Object.assign({ fresh: true }, NONE),
live: Object.assign({ n: [1, 0, 0] }, NONE),
busy: { n: [2, 8, 4], mon: 'Jan', date: '2', week: 'Sat', title: 'Sanketh said yes', sub: 'Tomorrow, 11:00 AM', button: 'See the interview', to: 'B25-Interview.dc.html' },
result: { n: [2, 8, 4], mon: 'Jan', date: '2', week: 'Sat', title: 'How did it go with Sanketh?', sub: 'The interview is over. Tell us the result.', button: 'Tell us', to: 'B26-Result.dc.html' },
hired: { n: [2, 8, 4], mon: 'Jan', date: '4', week: 'Mon', meetTag: 'New staff', title: 'Sanketh is joining!', sub: 'First day is Monday, 4 January.', button: 'See my staff', to: 'B30-MyStaff.dc.html', hired: true }
};
const P = (name, age, work, years, km, pay, langs, job, invite) => ({ name, age, work, years, km, pay, langs, job, invite });
const APPLIED = [P('Ramesh', 24, 'Delivery', 2, 3, '₹16,000', ['Kannada', 'Telugu'], 'Delivery Boy'), P('Imran', 28, 'Delivery', 3, 4, '₹17,000', ['Hindi', 'Kannada'], 'Delivery Boy'), P('Naveen', 27, 'Store work', 2, 3, '₹14,000', ['Kannada', 'English'], 'Stock Helper')];
const NEAR = [P('Kiran', 26, 'Delivery', 2, 2, '₹15,000', ['Kannada', 'English'], 'Delivery Boy', true), P('Meena', 29, 'Delivery', 1, 3, '₹15,000', ['Kannada', 'Tamil'], 'Delivery Boy', true), P('Faisal', 23, 'Courier', 2, 4, '₹16,000', ['Hindi', 'Kannada'], 'Delivery Boy', true)];
const JOBS = [['Delivery Boy', '₹15,000 – ₹20,000', '5 applied, 1 of 3 filled', 'delivery-rider'], ['Stock Helper', '₹13,000 – ₹15,000', '3 applied, 0 of 1 filled', 'stock-helper']];
const keep = (name, left, sub) => ({ name, left: left + ' days left', sub, bar: { width: Math.round(left / 60 * 100) + '%' } });
const PHOTO = ['Sanketh', 'Ramesh', 'Imran', 'Lakshmi', 'Kiran', 'Meena', 'Arjun', 'Naveen', 'Asha', 'Deepa', 'Ravi']; // added a photo. Before payment the app gets only the blurred copy
const hidden = (n) => 'assets/face/' + n.toLowerCase() + '-hidden.webp';
class Component extends DCLogic {
constructor(p) { super(p); this.state = { id: !!p.id, person: null }; }
renderVals() {
const k = NOW[this.props.stage] ? this.props.stage : 'busy', n = NOW[k], s = this.state, todo = this.props.todo || '', pinNo = /pin/.test(todo), photoNo = /photo/.test(todo), fresh = !!n.fresh, near = fresh || k === 'live';
const kept = fresh || k === 'live' ? [] : (n.hired ? [keep('Sanketh Prasad', 60, 'Starts on Monday, 4 January')] : []).concat([keep('Anitha R', 48, 'Counter Billing, until 17 Feb 2027'), keep('Joseph D', 39, 'Stock Helper, until 8 Feb 2027')]).slice(0, 2);
return Object.assign({ mon: '', date: '–', week: '', meetTag: 'Next interview', button: '', to: '', meetCls: n.button ? 'hot10' : '', leafCls: n.none ? 'none10' : '', meetTo: n.to || 'B24-Interviews.dc.html' }, n, {
own: !photoNo && this.props.shot !== 'none', none: photoNo || this.props.shot === 'none', checked: !todo, notYet: !!todo, vCls: todo ? '' : 'yes10',
pinNo, pinOk: !pinNo, photoNo, photoOk: !photoNo, t1: pinNo ? 'tile' : 'tile good', t2: photoNo ? 'tile' : 'tile good',
todo: !!todo, doPin: pinNo, doPhoto: !pinNo && photoNo, todoTo: pinNo ? 'B03d-SetPinLater.dc.html' : 'B04-ShopPhoto.dc.html', todoTitle: pinNo ? 'Put your business on the map' : 'Add a photo of your place', todoSub: pinNo ? 'Your vacancy goes live only after this.' : 'People trust a place they can see.', todoBtn: pinNo ? 'Set my place now' : 'Add photo',
first: fresh, firstCls: todo ? '' : 'hot10', firstBtn: todo ? 'soft13' : '', some: !fresh, n1: (n.n || [])[0], n2: String((n.n || [0, 0])[1]), n3: String((n.n || [0, 0, 0])[2]),
manTitle: fresh ? 'People near your business' : k === 'live' ? 'People who suit your vacancy' : 'People who applied', manAll: !fresh, manTo: k === 'live' ? 'B17b-PeopleWhoSuit.dc.html' : 'B17-Applicants.dc.html',
men: (near ? NEAR : APPLIED).map((p) => ({ ini: p.name[0], pic: PHOTO.includes(p.name), nopic: !PHOTO.includes(p.name), face: hidden(p.name), head: p.name + ', ' + p.age, line: (p.work.endsWith('work') ? p.work : p.work + ' work') + ', ' + p.years + (p.years === 1 ? ' year' : ' years'), far: p.km + ' km away', label: 'See ' + p.name, open: () => this.setState({ person: p }) })),
look: fresh, ready: !fresh, person: s.person, close: () => this.setState({ person: null }), kept, noKept: !kept.length, keepTo: kept.length ? 'B30-MyStaff.dc.html' : 'B38-Agreement.dc.html', staff: kept.length ? '3' : '',
jobs: (k === 'live' ? [['Delivery Boy', '₹15,000 – ₹20,000', 'No one applied yet', 'delivery-rider']] : JOBS).map((j) => ({ t: j[0], pay: j[1], who: j[2], img: 'assets/work/' + j[3] + '.jpg', alt: j[0] + ' at work', label: 'Open ' + j[0] })) });
}
}
return Component;
})();
LOGIC['B11-PostJob'] = (() => {
// Other work: a box to type any work, in place of the pictures
class Component extends DCLogic {
  swap(on) { const q = (s) => this.el && this.el.querySelector(s); if (!this.el) return; q('.work9').hidden = !on; q('.pics9').hidden = on; if (on) q('#ow').focus({ preventScroll: true }); }
  renderVals() {
    return { host: (e) => { if (e) this.el = e; }, other: () => this.swap(true), back: () => this.swap(false),
      pick: (e) => { const b = e.target.closest('button'); this.el.querySelector('#ow').value = b.dataset.w; this.el.querySelectorAll('.pick9 .chip').forEach((c) => c.classList.toggle('on', c === b)); } };
  }
}
return Component;
})();
LOGIC['B14-Jobs'] = (() => {
// Each vacancy tells its whole story on one card: the pay, the hours, how many applied, met and joined, and the next thing to do
const V = (o) => Object.assign({ open: 'B15-OneJob.dc.html', label: 'Open ' + o.name, alt: o.name + ' at work', live: true, nextCls: 'next17', needCls: '', pos: {} }, o);
const BOY = { name: 'Delivery Boy', img: 'assets/work/delivery-rider.jpg', pay: '₹15,000 – ₹20,000', time: '9 AM – 7 PM', days: '6 days a week', give: 'Food, petrol', start: 'Starts 4 Jan', pos: { objectPosition: '50% 37%' } };
const OPEN = [
V(Object.assign({}, BOY, { posted: 'Posted 28 Dec', need: '2 more needed', applied: '5', meets: '1', hired: '1 of 3', next: 'Sanketh, tomorrow 11:00 AM', nextSub: 'Interview is fixed', nextTo: 'B25-Interview.dc.html', btn: 'See 5 people, 2 new', to: 'B17-Applicants.dc.html' })),
V({ name: 'Stock Helper', img: 'assets/work/stock-helper.jpg', pay: '₹13,000 – ₹15,000', time: '8 AM – 6 PM', days: '6 days a week', give: 'Lunch', start: 'Starts now', posted: 'Posted 27 Dec', need: '1 needed', applied: '3', meets: '0', hired: '0 of 1', next: 'No interview fixed yet', nextSub: 'Pick someone and call them', nextTo: 'B17-Applicants.dc.html', nextCls: 'next17 wait17', btn: 'See 3 people', to: 'B17-Applicants.dc.html' })];
const CLOSED = [V({ name: 'Billing Staff', img: 'assets/work/counter-billing.jpg', pay: '₹15,000 – ₹17,000', time: '10 AM – 8 PM', days: '6 days a week', give: 'Lunch', start: 'Started 19 Dec', posted: 'Closed 18 Dec', need: 'Filled', needCls: 'full17', applied: '6', meets: '2', hired: '1 of 1', next: 'Anitha R is working', nextSub: '48 days left to replace', nextTo: 'B31-Worker.dc.html', btn: 'Post again', to: 'B11-PostJob.dc.html', live: false })];
const FIRST = [V(Object.assign({}, BOY, { posted: 'Posted today', need: '3 needed', applied: '0', meets: '0', hired: '0 of 3', next: 'No one applied yet', nextSub: '7 people near you suit this', nextTo: 'B17b-PeopleWhoSuit.dc.html', nextCls: 'next17 wait17', btn: 'See 7 people', to: 'B17b-PeopleWhoSuit.dc.html' }))];
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { on: p.show === 'closed' ? 1 : 0 }; }
  renderVals() {
    const k = this.props.stage || '', none = k === 'new', lists = k === 'live' ? [FIRST, []] : none ? [[], []] : [OPEN, CLOSED], on = this.state.on;
    return { total: none ? 'Nothing posted yet' : k === 'live' ? '1 open, no one applied yet' : '2 open, 8 people applied', some: k !== 'live' && !none, empty: none, postCls: none ? 'btn' : 'btn ghost', cards: lists[on],
      chips: ['Open ' + lists[0].length, 'Closed ' + lists[1].length].map((name, i) => ({ name, on: i === on, cls: i === on ? 'chip on' : 'chip', tap: () => this.setState({ on: i }) })) };
  }
}
return Component;
})();
LOGIC['B17-Applicants'] = (() => {
// What fits is worth 20 each: work, distance, pay, shift and the first day
const NEED = { 'Delivery Boy': { lo: 15, hi: 20, works: ['Delivery', 'Courier', 'Driver'], km: 5, from: 4, want: 'Delivery', img: 'assets/work/delivery-rider.jpg', need: '2 needed' }, 'Stock Helper': { lo: 13, hi: 15, works: ['Store work', 'Packing', 'Loader'], km: 5, from: 4, want: 'Store work', img: 'assets/work/stock-helper.jpg', need: '1 needed' } };
const ART = { Delivery: 'assets/dots/scooter.webp', Courier: 'assets/dots/scooter.webp', Driver: 'assets/dots/car.webp', 'Store work': 'assets/dots/box.webp', Packing: 'assets/dots/box.webp', Loader: 'assets/dots/box.webp' };
const fits = (p, j) => [j.works.includes(p.work), p.km <= j.km, Number(p.pay.replace(/[^0-9]/g, '')) / 1000 <= j.hi, (p.shift || 'Day') !== 'Night', (p.start || 4) <= j.from];
const P = (name, age, work, years, km, tag, pay, langs, start, shift) => ({ name, age, work, years, km, tag, pay, langs, start: start || 4, shift: shift || 'Day' });
const APPLIED = {
'Delivery Boy': [P('Sanketh', 23, 'Delivery', 1, 2, '', '₹15,000', ['Kannada', 'Hindi', 'English']), P('Ramesh', 24, 'Delivery', 2, 3, 'New', '₹16,000', ['Kannada', 'Telugu']), P('Imran', 28, 'Delivery', 3, 4, 'New', '₹17,000', ['Hindi', 'Kannada']), P('Lakshmi', 31, 'Delivery', 2, 5, '', '₹15,000', ['Kannada', 'Tamil'], 11), P('Suresh', 22, 'Delivery', 0, 6, '', '₹15,000', ['Kannada'])],
'Stock Helper': [P('Naveen', 27, 'Store work', 2, 3, '', '₹14,000', ['Kannada', 'English']), P('Asha', 25, 'Packing', 1, 4, 'New', '₹13,500', ['Kannada', 'Hindi'], 8), P('Farid', 33, 'Loader', 5, 5, '', '₹15,000', ['Hindi', 'Urdu'], 4, 'Any')] };
const SUIT = {
'Delivery Boy': [P('Kiran', 26, 'Delivery', 2, 2, 'Invited', '₹15,000', ['Kannada', 'English']), P('Meena', 29, 'Delivery', 1, 3, '', '₹15,000', ['Kannada', 'Tamil']), P('Faisal', 23, 'Courier', 2, 4, '', '₹16,000', ['Hindi', 'Kannada'], 4, 'Any'), P('Arjun', 30, 'Delivery', 4, 5, '', '₹18,000', ['Kannada', 'Telugu']), P('Deepa', 27, 'Delivery', 1, 5, '', '₹15,000', ['Kannada'], 11), P('Mahesh', 35, 'Driver', 6, 6, '', '₹18,000', ['Kannada', 'Hindi']), P('Vinod', 21, 'Delivery', 0, 7, '', '₹15,000', ['Tamil', 'English'])],
'Stock Helper': [P('Ravi', 24, 'Store work', 1, 2, '', '₹13,000', ['Kannada']), P('Shanti', 32, 'Packing', 3, 4, '', '₹14,000', ['Kannada', 'Tamil'], 9), P('Babu', 29, 'Loader', 4, 6, '', '₹15,000', ['Kannada', 'Telugu'])] };
const SORT = [['Best match', (a, b) => b.n - a.n || a.km - b.km], ['Nearest', (a, b) => a.km - b.km], ['Most experience', (a, b) => b.years - a.years]];
const PHOTO = ['Sanketh', 'Ramesh', 'Imran', 'Lakshmi', 'Kiran', 'Meena', 'Arjun', 'Naveen', 'Asha', 'Deepa', 'Ravi']; // added a photo. Before payment the app gets only the blurred copy
const hidden = (n) => 'assets/face/' + n.toLowerCase() + '-hidden.webp';
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { suit: !!p.suit, job: 'Delivery Boy', sort: 0, no: [], all: false, person: null }; }
  renderVals() {
    const s = this.state, set = (o) => this.setState(o), src = s.suit ? SUIT : APPLIED, need = NEED[s.job];
    const all = src[s.job].map((p) => { const ok = fits(p, need); return Object.assign({ ok, n: ok.filter(Boolean).length }, p); }).sort(SORT[s.sort][1]), shown = s.suit && !s.all ? all.slice(0, 4) : all;
    const refuse = (n) => set({ no: s.no.concat(n), person: null }), pick = (p) => set({ person: Object.assign({ invite: s.suit, job: s.job, waiting: p.tag === 'Invited' }, p) });
    const at = s.person ? shown.findIndex((p) => p.name === s.person.name) : -1, free = (p) => !s.no.includes(p.name) && p.tag !== 'Invited', first = s.sort === 0 ? shown.find(free) : null;
    return {
      title: s.suit ? 'People for you' : 'People who applied', sub: s.suit ? 'Invite someone who did not apply' : 'Tap a person to know more',
      applied: !s.suit, suit: s.suit, c1: s.suit ? '' : 'on', c2: s.suit ? 'on' : '', showApplied: () => set({ suit: false, all: false }), showSuit: () => set({ suit: true, all: false }),
      jobs: Object.keys(src).map((j) => ({ name: j, img: NEED[j].img, sub: src[j].length + ' people', on: j === s.job, cls: j === s.job ? 'on' : '', tap: () => set({ job: j, all: false }) })),
      sorts: SORT.map((x, i) => ({ t: x[0], on: i === s.sort, cls: i === s.sort ? 'on' : '', tap: () => set({ sort: i }) })),
      people: shown.map((p) => { const said = s.no.includes(p.name), waiting = p.tag === 'Invited', best = p === first && p.n === 5, c = (i) => p.ok[i] ? '' : 'off40'; return Object.assign({}, p, {
        cls: 'man40' + (best ? ' best40' : '') + (said ? ' gone40' : ''), best, bestWhy: 'Everything fits', pic: PHOTO.includes(p.name), nopic: !PHOTO.includes(p.name), face: hidden(p.name), art: ART[p.work], ini: p.name[0], fit: p.n * 20 + '% match', fitCls: p.n === 5 ? '' : 'part40', head: p.name + ', ' + p.age, yearsText: p.years ? p.years + (p.years === 1 ? ' year' : ' years') : 'No experience',
        far: p.km + ' km, ' + p.km * 5 + ' min', wants: 'Wants ' + p.pay, shiftText: p.shift === 'Any' ? 'Any shift' : p.shift + ' shift', startText: p.start <= 4 ? 'Can start 4 Jan' : 'From ' + p.start + ' Jan', c1: c(1), c2: c(2), c3: c(3), c4: c(4),
        tagCls: p.tag === 'New' ? 'tag good' : '', tag: p.tag === 'New' ? 'New' : '', said, waiting: waiting && !said, ask: !said && !waiting, yes: s.suit ? 'Invite for interview' : 'Call for interview', seeLabel: 'See ' + p.name, noLabel: 'No to ' + p.name, yesLabel: (s.suit ? 'Invite ' : 'Call ') + p.name + ' for interview', no: () => refuse(p.name), undo: () => set({ no: s.no.filter((x) => x !== p.name) }), open: () => pick(p) }); }),
      hasMore: shown.length < all.length, moreText: 'Show ' + (all.length - shown.length) + ' more people', more: () => set({ all: true }),
      person: s.person, place: at + 1 + ' of ' + shown.length, close: () => set({ person: null }), noPerson: () => refuse(s.person.name), nextPerson: () => pick(shown[(at + 1) % shown.length])
    };
  }
}
return Component;
})();
LOGIC['B19-Person'] = (() => {
// What fits is worth 20 each: work, distance, pay, shift and the first day
const NEED = { 'Delivery Boy': { lo: 15, hi: 20, works: ['Delivery', 'Courier', 'Driver'], km: 5, from: 4, want: 'Delivery', img: 'assets/work/delivery-rider.jpg', need: '2 needed' }, 'Stock Helper': { lo: 13, hi: 15, works: ['Store work', 'Packing', 'Loader'], km: 5, from: 4, want: 'Store work', img: 'assets/work/stock-helper.jpg', need: '1 needed' } };
const ART = { Delivery: 'assets/dots/scooter.webp', Courier: 'assets/dots/scooter.webp', Driver: 'assets/dots/car.webp', 'Store work': 'assets/dots/box.webp', Packing: 'assets/dots/box.webp', Loader: 'assets/dots/box.webp' };
const fits = (p, j) => [j.works.includes(p.work), p.km <= j.km, Number(p.pay.replace(/[^0-9]/g, '')) / 1000 <= j.hi, (p.shift || 'Day') !== 'Night', (p.start || 4) <= j.from];
const FIRST = { name: 'Sanketh', age: 23, work: 'Delivery', years: 1, km: 2, pay: '₹15,000', langs: ['Kannada', 'Hindi', 'English'], job: 'Delivery Boy' };
const LETTER = { Kannada: 'ಕ', Hindi: 'अ', English: 'A', Telugu: 'అ', Tamil: 'அ', Malayalam: 'അ', Urdu: 'ا' };
const rs = (n) => '₹' + n + ',000';
const PHOTO = ['Sanketh', 'Ramesh', 'Imran', 'Lakshmi', 'Kiran', 'Meena', 'Arjun', 'Naveen', 'Asha', 'Deepa', 'Ravi']; // added a photo. Before payment the app gets only the blurred copy
const hidden = (n) => 'assets/face/' + n.toLowerCase() + '-hidden.webp';
class Component extends DCLogic {
  renderVals() {
    const q = this.props, p = q.person || FIRST, self = !!q.self, fn = !!q.onBack, j = NEED[p.job] || NEED['Delivery Boy'], ok = self ? [true, true, true, true, true] : fits(p, j), n = ok.filter(Boolean).length;
    const years = p.years ? p.years + (p.years === 1 ? ' year' : ' years')  : 'No experience', start = p.start || 4, shift = p.shift || 'Day', went = p.years ? p.years + 1 : 0;
    const pic = !self && PHOTO.includes(p.name);
    const r = (i, need, has) => ({ need, has, ok: ok[i], bad: !ok[i], cls: 'row41' + (ok[i] ? '' : ' no41') + (self ? ' self41' : '') });
    const o = {
      fn, link: !fn, self, forBiz: !self, onBack: q.onBack, onNo: q.onNo, onNext: q.onNext, hasNext: !!q.onNext, noNext: !q.onNext, topline: self ? 'As a business sees you' : 'For ' + (p.job || 'Delivery Boy') + (q.onNext && q.place ? ', ' + q.place : ''),
      pic, nopic: !pic, face: hidden(p.name), heroCls: 'blue hero41' + (pic ? ' pic46' : ''), lockCls: pic ? '' : 'two46', name: p.name, head: p.name + ', ' + p.age, art: ART[p.work] || ART.Delivery, workText: p.work + (p.work.endsWith('work') ? '' : ' work'), yearsText: years, fit: n * 20 + '% match', matchText: self ? 'when the job fits you' : n === 5 ? 'Everything fits' : n + ' of 5 things fit',
      chkTitle: self ? 'Laboura checks these' : 'Laboura checked ' + p.name,
      cmpTitle: self ? 'What they see first' : 'You need, and what ' + p.name + ' has',
      r0: r(0, self ? p.work : j.want, p.work + ', ' + years.toLowerCase()), r1: r(1, 'Within ' + j.km + ' km', p.km + ' km, ' + p.km * 5 + ' min'), r2: r(2, rs(j.lo) + ' – ' + rs(j.hi), 'Wants ' + p.pay), r3: r(3, 'Day shift', shift === 'Any' ? 'Any shift' : shift + ' shift'), r4: r(4, '4 Jan', start <= 4 ? 'Can start 4 Jan' : 'From ' + start + ' Jan'),
      came: went ? went + ' of ' + went : 'First', cameText: went ? 'interviews, came to all' : 'interview with Laboura', reply: '1 hour', hits: '0',
      langs: p.langs.map((x) => ({ n: x, a: LETTER[x] || x[0] })),
      waiting: !!p.waiting && !self, ask: !p.waiting && !self, linkNo: !fn, fnNo: fn && !self, yes: p.invite ? 'Invite for interview' : 'Call for interview'
    };
    ok.forEach((x, i) => { o['s' + i] = x ? 'on' : ''; });
    return o;
  }
}
return Component;
})();
LOGIC['B20b-BeforeYouPay'] = (() => {
class Component extends DCLogic {
  state = { a: false, b: false, miss: false, law: false };
  renderVals() { const s = this.state, k = (n) => ({ on: s[n], cls: 'tick' + (s[n] ? ' on' : s.miss ? ' miss31' : ''), tap: () => this.setState({ [n]: !s[n] }) }); return { t1: k('a'), t2: k('b'), law: s.law, read: () => this.setState({ law: true }), shut: () => this.setState({ law: false }), both: s.a && s.b, notBoth: !(s.a && s.b), nudge: () => this.setState({ miss: true }) }; }
}
return Component;
})();
LOGIC['B23b-AskedNewTime'] = (() => {
const FREE = [['Monday, 4 Jan', 'Morning', ['9:00 AM', '10:00 AM', '11:00 AM']], ['Tuesday, 5 Jan', 'Afternoon', ['1:00 PM', '2:00 PM', '3:00 PM']]];
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { at: 0, h: 1 }; }
  renderVals() {
    const s = this.state, set = (o) => () => this.setState(o);
    return { times: FREE.map((t, i) => ({ day: t[0], part: t[1], on: i === s.at, cls: 'time23' + (i === s.at ? ' on' : ''), dot: 'radio' + (i === s.at ? ' on' : ''), tap: set({ at: i, h: 1 }) })), hours: FREE[s.at][2].map((t, i) => ({ t, on: i === s.h, cls: i === s.h ? 'chip on' : 'chip', tap: set({ h: i }) })) };
  }
}
return Component;
})();
LOGIC['B24-Interviews'] = (() => {
const KIND = ['f', 'w', 'd', 'd'], CHIPS = [['All 4', ''], ['Waiting', 'w'], ['Fixed', 'f'], ['Done', 'd']];
class Component extends DCLogic {
state = { on: 0 };
renderVals() {
const pick = CHIPS[this.state.on], o = { chips: CHIPS.map((c, i) => ({ name: c[0], on: i === this.state.on, cls: i === this.state.on ? 'chip on' : 'chip', tap: () => this.setState({ on: i }) })) };
let n = 0;
KIND.forEach((k, i) => { o['a' + i] = !pick[1] || k === pick[1]; if (o['a' + i]) n++; });
return Object.assign(o, { none: n === 0, noneText: pick[2] || 'Nothing here yet' });
}
}
return Component;
})();
LOGIC['B34-Profile'] = (() => {
class Component extends DCLogic {
state = { on: false };
renderVals() {
return { on: this.state.on, see: () => this.setState({ on: true }), close: () => this.setState({ on: false }) };
}
}
return Component;
})();
LOGIC['B40-Notifications'] = (() => {
class Component extends DCLogic {
state = { fresh: true };
renderVals() {
return { fresh: this.state.fresh, dNew: 'nd', dOld: '', read: () => this.setState({ fresh: false }), readText: this.state.fresh ? 'Mark all read' : 'All read' };
}
}
return Component;
})();
LOGIC['B41-MyPermissions'] = (() => {
class Component extends DCLogic {
  state = { a: true, b: true, c: true, d: false, e: false };
  renderVals() { const o = {}, s = this.state; Object.keys(s).forEach((k) => { o[k] = { on: s[k], cls: s[k] ? 'sw on' : 'sw', tap: () => this.setState({ [k]: !s[k] }) }; }); return Object.assign(o, { stop: !s.a || !s.b }); }
}
return Component;
})();
LOGIC['H08-Privacy'] = (() => {
class Component extends DCLogic {
  state = { law: false };
  renderVals() { return { law: this.state.law, read: () => this.setState({ law: true }), shut: () => this.setState({ law: false }) }; }
}
return Component;
})();
LOGIC['H13-AlertSettings'] = (() => {
class Component extends DCLogic {
state = { jobs: true, offers: false };
renderVals() {
const o = {};
Object.keys(this.state).forEach((k) => { const on = this.state[k]; o[k] = { on, cls: on ? 'sw on' : 'sw', tap: () => this.setState({ [k]: !on }) }; });
return o;
}
}
return Component;
})();
LOGIC['H15-MyPermissions'] = (() => {
class Component extends DCLogic {
  state = { a: true, b: true, c: true, d: false, e: false };
  renderVals() { const o = {}, s = this.state; Object.keys(s).forEach((k) => { o[k] = { on: s[k], cls: s[k] ? 'sw on' : 'sw', tap: () => this.setState({ [k]: !s[k] }) }; }); return Object.assign(o, { stop: !s.a || !s.b }); }
}
return Component;
})();
LOGIC['J01-AboutYou'] = (() => {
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
return Component;
})();
LOGIC['J03-Work'] = (() => {
const MAIN = [['Delivery', 'delivery-rider'], ['Driver', 'driver'], ['Cook', 'cook'], ['Housekeeping', 'housekeeping-staff'], ['Security', 'security-guard'], ['Sales', 'sales-staff'], ['Helper', 'kitchen-helper'], ['Waiter', 'waiter'], ['Electrician', 'electrician']];
const REST = [['Beautician', 'beautician'], ['Billing', 'counter-billing'], ['Carpenter', 'carpenter'], ['Cleaner', 'cleaner'], ['Data entry', 'data-entry'], ['Forklift driver', 'forklift-operator'], ['Front desk', 'front-desk'], ['Hair stylist', 'hair-stylist'], ['Ironing', 'laundry-ironing'], ['Loader', 'loader'], ['Machine work', 'machine-operator'], ['Mason', 'mason'], ['Nursing help', 'nursing-assistant'], ['Packing', 'packing-staff'], ['Site helper', 'site-helper'], ['Spa', 'spa-therapist'], ['Telecaller', 'telecaller'], ['Ward helper', 'ward-attendant'], ['Watchman', 'watchman']];
// Kind of work of each job that is open today
const OPEN = [['Delivery', 'Delivery'],['Delivery', 'Delivery'],['Delivery', 'Delivery'],['Delivery', 'Courier'],['Driver', 'Driver'],['Driver', 'Driver'],['Helper', 'Stock helper'],['Helper', 'Kitchen helper'],['Helper', 'Ward helper'],['Cook', 'Cook'],['Cook', 'Cook'],['Housekeeping', 'Housekeeping'],['Housekeeping', 'Housekeeping'],['Housekeeping', 'Room cleaning'],['Housekeeping', 'Laundry'],['Security', 'Guard'],['Security', 'Guard'],['Security', 'Watchman'],['Security', 'Supervisor'],['Sales', 'Sales'],['Sales', 'Sales'],['Sales', 'Sales'],['Billing', 'Billing'],['Waiter', 'Waiter'],['Waiter', 'Waiter'],['Machine work', 'Machine work'],['Packing', 'Packing'],['Packing', 'Packing'],['Electrician', 'Electrician'],['Front desk', 'Front desk'],['Data entry', 'Data entry'],['Telecaller', 'Telecaller'],['Beautician', 'Beautician'],['Beautician', 'Beautician'],['Spa', 'Spa']];
const ALSO = { Ironing: 'Laundry' };
const fits = (o, n) => o.includes(ALSO[n] || n);
const SHAPE = { Delivery: 'scooter', Driver: 'car', Cook: 'hat', Housekeeping: 'broom', Security: 'guard', Sales: 'sale', Helper: 'box', Waiter: 'tray', Electrician: 'bolt', Beautician: 'scissors', Billing: 'laptop', Cleaner: 'broom', 'Data entry': 'laptop', 'Forklift driver': 'box', 'Front desk': 'call', 'Hair stylist': 'scissors', Ironing: 'shirt', Loader: 'box', 'Machine work': 'gear', 'Nursing help': 'heart', Packing: 'box', Spa: 'heart', Telecaller: 'call', 'Ward helper': 'heart', Watchman: 'guard' };
const jobs = (n) => n + (n === 1 ? ' job' : ' jobs');
const ALL = MAIN.concat(REST);
const LANGS = ['Kannada', 'Hindi', 'English', 'Telugu', 'Tamil', 'Malayalam'];
const yrs = (n) => n === 0 ? 'New' : n === 1 ? '1 year' : n === 10 ? '10+ years' : n + ' years';
class Component extends DCLogic {
constructor(p) {
super(p);
this.state = { on: p.start || { Delivery: 1 }, own: p.own || [], langs: p.langs || ['Kannada', 'Hindi', 'English'], last: Object.keys(p.start || { Delivery: 1 })[0] || '', all: false, q: '', sheet: !!p.sheet, text: p.text || '', y: 1 };
}
renderVals() {
const s = this.state, set = (o) => this.setState(o), fn = !!this.props.onDone;
const toggle = (n) => { const on = Object.assign({}, s.on); if (n in on) delete on[n]; else on[n] = 1; set({ on, last: n in on ? n : Object.keys(on).pop() || '' }); };
const years = (n, d) => { const on = Object.assign({}, s.on); on[n] = Math.max(0, Math.min(10, on[n] + d)); set({ on }); };
const q = s.q.trim().toLowerCase(), t = s.text.trim(), low = t.toLowerCase();
const near = low.length > 1 ? ALL.filter((w) => { const n = w[0].toLowerCase(); return n.startsWith(low.slice(0, 3)) || n.includes(low) || low.includes(n); }).slice(0, 3) : [];
const nice = t ? t[0].toUpperCase() + t.slice(1) : '';
const put = (n, mine) => { const on = Object.assign({}, s.on); on[n] = s.y; set({ on, last: n, own: mine && !s.own.includes(n) ? s.own.concat(n) : s.own, sheet: false, all: false, text: '', y: 1, q: '' }); };
const mineNow = OPEN.filter((o) => Object.keys(s.on).some((n) => fits(o, n))).length, some = Object.keys(s.on).length > 0;
const extra = Object.keys(s.on).filter((n) => !MAIN.slice(0, 8).some((w) => w[0] === n)), picks = Object.keys(s.on), lead = s.last in s.on ? s.last : picks[0], tiles = {}; MAIN.slice(0, 8).forEach((w, i) => { const on = w[0] in s.on; tiles['m' + i] = { on, cls: on ? 'tile8 on' : 'tile8', tap: () => toggle(w[0]) }; });
return Object.assign(tiles, {
shape: SHAPE[s.last in s.on ? s.last : ''] || 'tools',
picked: picks.map((n) => ({ name: n, years: yrs(s.on[n]) })), plenty: some && mineNow > 0, plentyText: jobs(mineNow) + ' open near you today', later: some && !mineNow,
fn, link: !fn, onBack: this.props.onBack, save: () => fn && this.props.onDone({ on: s.on, own: s.own, langs: s.langs }),
q: s.q, onQ: (e) => set({ q: e.target.value }),
rest: REST.concat([MAIN[8]]).concat(s.own.map((n) => [n])).filter((w) => !q || w[0].toLowerCase().includes(q)).map((w) => ({ name: w[0], on: w[0] in s.on, cls: w[0] in s.on ? 'chip on' : 'chip', tap: () => toggle(w[0]) })),
all: s.all, openAll: () => set({ all: true, q: '' }), closeAll: () => set({ all: false, q: '' }),
moreText: extra.length ? extra[extra.length - 1] + (extra.length > 1 ? ' +' + (extra.length - 1) : '') : 'More work', moreCls: extra.length ? 'tile8 on' : 'tile8',
now: { on: s.last in s.on, name: s.last, years: s.last in s.on ? yrs(s.on[s.last]) : '', less: () => years(s.last, -1), more: () => years(s.last, 1) },
cardWork: picks.length ? lead + ', ' + yrs(s.on[lead]) + (picks.length > 1 ? ' +' + (picks.length - 1) : '') : 'Your work',
nonePicked: !Object.keys(s.on).length,
langs: LANGS.map((l) => { const on = s.langs.includes(l); return { name: l, on, cls: on ? 'chip on' : 'chip', tap: () => set({ langs: on ? s.langs.filter((x) => x !== l) : s.langs.concat(l) }) }; }),
sheet: s.sheet, openOwn: () => set({ sheet: true, all: false, text: s.q, y: 1 }), closeOwn: () => set({ sheet: false }),
text: s.text, onText: (e) => set({ text: e.target.value }), hasClose: near.length > 0, close: near.map((w) => ({ name: w[0], tap: () => put(w[0], false) })),
yText: yrs(s.y), yLess: () => set({ y: Math.max(0, s.y - 1) }), yMore: () => set({ y: Math.min(10, s.y + 1) }),
addCls: low.length > 1 ? 'btn' : 'btn off', addText: low.length > 1 ? 'Add ' + nice : 'Add', add: () => { if (low.length < 2) return; const same = ALL.find((w) => w[0].toLowerCase() === low); put(same ? same[0] : nice, !same); }
});
}
}
return Component;
})();
LOGIC['J04-Area'] = (() => {
// The areas the job seeker can reach. In the app these come from the map service; here they are the main areas of Bengaluru
const AREAS = [['Jayanagar', 12.925, 77.5938, 2], ['Tilak Nagar', 12.9245, 77.5995, 0], ['Byrasandra', 12.9335, 77.5925, 0], ['JP Nagar', 12.9077, 77.5851, 5], ['BTM Layout', 12.9166, 77.6101, 6], ['Madiwala', 12.9226, 77.6174, 1], ['Adugodi', 12.944, 77.608, 1], ['Basavanagudi', 12.9421, 77.5754, 2], ['Banashankari', 12.9255, 77.56, 2], ['Koramangala', 12.9352, 77.6245, 6], ['Padmanabhanagar', 12.918, 77.556, 0], ['Kumaraswamy Layout', 12.906, 77.559, 0], ['HSR Layout', 12.9116, 77.6389, 4], ['Bommanahalli', 12.903, 77.6242, 0], ['Arekere', 12.885, 77.596, 0], ['Shanthi Nagar', 12.957, 77.599, 0], ['MG Road', 12.9757, 77.6068, 1], ['Majestic', 12.9767, 77.5713, 0], ['Domlur', 12.9609, 77.6387, 0], ['Indiranagar', 12.9784, 77.6408, 3], ['Vijayanagar', 12.9756, 77.5354, 0], ['Bellandur', 12.9304, 77.6784, 2], ['Malleshwaram', 13.0031, 77.5643, 0], ['Rajajinagar', 12.9982, 77.553, 0], ['Electronic City', 12.8452, 77.6602, 0], ['Marathahalli', 12.9591, 77.6974, 0], ['Hebbal', 13.0354, 77.5988, 0], ['Kengeri', 12.9177, 77.4838, 0], ['Yeshwanthpur', 13.028, 77.5409, 0], ['Peenya', 13.0329, 77.5273, 0], ['KR Puram', 13.017, 77.7044, 0], ['Whitefield', 12.9698, 77.75, 0], ['Yelahanka', 13.1007, 77.5963, 0]];
const RING = 78; // the circle keeps its size, the map zooms
const away = (a, b) => Math.hypot((a[1] - b[1]) * 110.6, (a[2] - b[2]) * 108.4);
class Component extends DCLogic {
constructor(p) { super(p); this.state = { km: p.km || 10, area: p.area || 'Jayanagar, Bengaluru', ask: false, list: !!p.list }; }
renderVals() {
const s = this.state, fn = !!this.props.onDone, km = Number(s.km), typed = s.area.split(',')[0].trim();
const hit = AREAS.find((a) => a[0].toLowerCase() === typed.toLowerCase()), me = hit || AREAS[0], px = RING / km;
const all = AREAS.map((a) => ({ a, d: away(a, me) })), within = hit ? all.filter((o) => o.d <= km).sort((p, q) => p.d - q.d) : [];
// names are written only where there is room, the other areas are points
const taken = [[-42, -40, 84, 64], [-30, 54, 60, 28]], free = (r) => taken.every((t) => r[0] + r[2] <= t[0] || t[0] + t[2] <= r[0] || r[1] + r[3] <= t[1] || t[1] + t[3] <= r[1]);
const spot = all.map((o) => [(o.a[2] - me[2]) * 108.4 * px, -(o.a[1] - me[1]) * 110.6 * px]), side = {};
const onDot = (r, me) => spot.some((c, j) => j !== me && all[j].d <= km && c[0] > r[0] - 5 && c[0] < r[0] + r[2] + 5 && c[1] > r[1] - 4 && c[1] < r[1] + r[3] + 4);
const order = all.map((o, i) => i).sort((p, q) => (all[q].d <= km) - (all[p].d <= km) || AREAS[q][3] - AREAS[p][3] || all[p].d - all[q].d);
const clear = (r) => [[r[0], r[1]], [r[0] + r[2], r[1]], [r[0], r[1] + r[3]], [r[0] + r[2], r[1] + r[3]], [r[0], r[1] + r[3] / 2], [r[0] + r[2], r[1] + r[3] / 2], [r[0] + r[2] / 2, r[1]], [r[0] + r[2] / 2, r[1] + r[3]]].every((c) => Math.hypot(c[0], c[1]) > RING + 5);
if (hit) order.forEach((i) => { const o = all[i], x = spot[i][0], y = spot[i][1], w = o.a[0].length * 6.5 + 13; if (o.a === me) return;
[['lo12', [x - w / 2, y + 5, w, 18]], ['rt12', [x + 6, y - 9, w, 18]], ['lf12', [x - w - 6, y - 9, w, 18]], ['up12', [x - w / 2, y - 23, w, 18]]].some((s) => { const r = s[1]; if (r[0] < -160 || r[0] + w > 160 || r[1] < -88 || r[1] > 70 || !free(r) || onDot(r, i) || (o.d > km && !clear(r))) return false; side[i] = s[0]; taken.push(r); return true; }); });
const jobs = within.reduce((n, o) => n + o.a[3], 0);
return { cardArea: typed || 'Area', ask: s.ask, askNow: () => this.setState({ ask: true }), no: () => this.setState({ ask: false }), yes: () => this.setState({ ask: false, area: 'Jayanagar, Bengaluru' }),
found: !!hit, lost: !hit, coverText: within.length === 1 ? '1 area in ' + km + ' km' : within.length + ' areas in ' + km + ' km', jobsText: jobs + (jobs === 1 ? ' job' : ' jobs'), names: within.slice(0, 9).map((o) => ({ name: o.a[0] })), rows: within.map((o) => ({ name: o.a[0], far: o.d < .5 ? 'Your area' : Math.max(1, Math.round(o.d)) + ' km' })),
spots: all.map((o, i) => ({ name: o.a[0], cls: 'spot12' + (!hit || o.a === me ? ' off12' : o.d <= km ? ' in12' : '') + (side[i] ? ' say12 ' + side[i] : ''), at: { transform: 'translate(' + ((o.a[2] - me[2]) * 108.4 * px).toFixed(1) + 'px,' + (-(o.a[1] - me[1]) * 110.6 * px).toFixed(1) + 'px)' } })),
zoom: { transform: 'scale(' + Math.min(2.6, 10 / km).toFixed(2) + ')' }, kmText: km + ' km', list: s.list, openList: () => this.setState({ list: true }), closeList: () => this.setState({ list: false }),
fn, link: !fn, onBack: this.props.onBack, save: () => fn && this.props.onDone({ km: s.km, area: s.area }), area: s.area, onArea: (e) => this.setState({ area: e.target.value }), far: [2, 5, 10, 20].map((k) => ({ name: k + ' km', on: km === k, cls: km === k ? 'chip on' : 'chip', tap: () => this.setState({ km: k }) })) };
}
}
return Component;
})();
LOGIC['J05-PayTime'] = (() => {
const TOPS = [15, 15, 15, 15, 16, 16, 16, 16, 17, 17, 17, 17, 17, 17, 17, 17, 18, 18, 18, 18, 19, 19, 20, 20, 20, 20, 21, 22, 22, 22, 24, 24, 24, 25, 25];
const money = (k) => '₹' + Math.round(k * 1000).toLocaleString('en-IN');
class Component extends DCLogic {
constructor(p) { super(p); this.state = { v: p.pay || 15, shift: p.shift || 'Day', time: p.time || 'Full time', start: 'This week' }; }
renderVals() {
const s = this.state, set = (o) => this.setState(o), fn = !!this.props.onDone, v = s.v;
const n = TOPS.filter((h) => h >= v).length, big = 9;
const bars = [];
for (let k = 13; k <= 26; k++) { const c = TOPS.filter((h) => h === k).length; bars.push({ style: { flex: 1, height: 6 + c * 68 / big, borderRadius: '5px 5px 0 0', background: k >= v ? '#0B4FD8' : '#C9D9F5', transition: 'background .2s' } }); }
const sh = s.shift, seg = (x) => sh === x ? 'on' : '';
const pick = (key, list) => list.map((o) => Object.assign({}, o, { on: s[key] === o.name, cls: s[key] === o.name ? 'pick on' : 'pick', tap: () => set({ [key]: o.name }) }));
return {
fn, link: !fn, onBack: this.props.onBack, save: () => fn && this.props.onDone({ pay: v, shift: sh, time: s.time }),
v, cardPay: money(v), cardShift: sh === 'Any' ? 'Any shift' : sh, pay: money(v), day: '₹' + Math.round(v * 1000 / 26), less: () => set({ v: Math.max(12, v - 0.5) }), more: () => set({ v: Math.min(26, v + 0.5) }), slide: (e) => set({ v: Number(e.target.value) }), bars,
jobsLine: n === 0 ? 'No job today pays this much' : n === 35 ? 'All 35 jobs pay this' : n + (n === 1 ? ' of 35 jobs pays this' : ' of 35 jobs pay this'),
isDay: sh === 'Day', isNight: sh === 'Night', isAny: sh === 'Any', dayCls: seg('Day'), nightCls: seg('Night'), anyCls: seg('Any'), setDay: () => set({ shift: 'Day' }), setNight: () => set({ shift: 'Night' }), setAny: () => set({ shift: 'Any' }),
nightStyle: { opacity: sh === 'Day' ? 0 : 1, transform: 'translateX(' + (sh === 'Any' ? 175 : 0) + 'px)' }, starStyle: { opacity: sh === 'Day' ? 0 : 0.9 }, starLeft: { opacity: sh === 'Night' ? 0.9 : 0 },
sunStyle: { transform: sh === 'Night' ? 'translate(300px,150px)' : sh === 'Any' ? 'translate(144px,54px)' : 'translate(286px,46px)', opacity: sh === 'Night' ? 0 : 1 }, moonStyle: { transform: sh === 'Day' ? 'translate(300px,150px)' : 'translate(296px,44px)', opacity: sh === 'Day' ? 0 : 1 }, cloudStyle: { opacity: sh === 'Day' ? 0.95 : 0, transform: 'translate(70px,-8px)' },
win: sh === 'Day' ? '#5E8FE8' : '#FFD166', capStyle: { fontSize: 17, fontWeight: 800, color: sh === 'Night' ? '#fff' : '#071B4D' }, shiftHours: sh === 'Day' ? 'Morning to evening' : sh === 'Night' ? 'Evening to morning' : 'Day or night',
times: pick('time', [{ name: 'Full time', sub: '8 to 10 hours', arc: '80 107' }, { name: 'Part time', sub: '4 to 5 hours', arc: '40 107' }]),
starts: pick('start', [{ name: 'Today', sub: 'Thu, 31 Dec' }, { name: 'This week', sub: 'By 4 Jan' }, { name: 'Later', sub: 'After 4 Jan' }]),
sum: (sh === 'Any' ? 'Any shift' : sh + ' shift') + ', ' + s.time.toLowerCase() + ', ' + money(v) + ' or more'
};
}
}
return Component;
})();
LOGIC['J07-ProfileReady'] = (() => {
// The person pulls up their own sun. Their answers are stars in the night sky, the sun gathers them, and they write the name of the person.
const STARS = {"scooter":[277,207,282,166,356,205,260,206,277,139,256,137,278,166,273,184,277,161,253,156,269,213,299,170,266,212,300,166,260,144,358,189,336,178,254,150,258,161,332,150,282,200,277,168,334,164,348,189,335,207,266,192,334,158,319,191,273,178,287,139,267,178,275,144,329,122,345,178,260,130,295,185,342,184,300,196,263,188,287,202,281,129,287,178,267,161,293,137,272,152,288,128,336,189,337,180,272,160,281,202,273,168,284,182,280,148,296,166,310,194,354,186,307,186,283,144,257,143,262,150,259,135,268,184,278,174,271,190,285,207,325,126,348,208,349,185,254,129,262,209,260,190,297,196,332,137,350,213,314,186,276,136,314,168,356,203,270,178,335,131,297,168,269,208,343,208,271,174,348,213,301,193,293,150,330,142,331,146,338,200,304,176,328,196,330,137,341,158,361,202,307,166,325,122,260,139,310,188,289,161,336,135,303,167,302,196,354,212,337,209,305,193,338,145,313,190,293,144,287,147,316,175,338,161,356,208,276,150,265,137,338,169,258,199,292,167,264,194,286,151,280,205,288,186,258,202,271,128,275,153,260,128,270,155,291,194,277,191,337,127,333,142,299,191,356,196,300,188,311,169,335,122,287,133,316,178,342,179,288,166,352,186,287,199,341,126,279,138,333,132,281,162,280,151,292,182,282,139,339,194,292,157,284,158,273,172,338,190,287,172,340,210,264,161,271,139,292,146,349,210,336,197,258,149,354,192,310,174,267,157,314,182,335,175,306,188,316,199,274,214,259,157,352,207,320,199,276,188,323,123,284,166,318,196,312,199,282,154,257,151,334,155,264,153,264,130,314,171,334,145,267,151,344,172,307,182,336,203,299,181,303,171,339,152,356,191,272,208,263,201,278,144,331,124,360,192,304,186,253,133,290,139,291,159,268,144,318,172,269,149,265,146,285,150,332,194,361,204,257,128,306,177,340,156,281,212,286,144,254,144,288,176,290,130,304,199,297,186,282,188,308,192,294,180,295,188,284,134,284,172,293,176,362,198,268,139,340,173,337,138,333,184,323,190,309,171,274,158,261,160,274,134,280,194,275,129,264,204,342,162,302,188,310,178,310,198,338,122,265,155,284,161,344,213,290,191,328,131,279,178,268,190,292,172,343,168,270,160,257,131,333,205,303,179,356,199,266,186,327,128,253,146,276,131,291,187,265,207,276,213,308,189,332,202,297,174,285,139,255,146,341,212,328,199,282,195,282,134,338,187,263,127,278,170,338,165,284,147,303,191,283,208,361,194,285,193,311,171,283,205,333,199,285,203,346,184,290,155,295,178,285,196,301,172,310,166,297,176,335,152,314,194,269,146,277,129,305,170,267,131,334,148,329,124,341,122,353,189,303,174,337,158,313,179,278,146,284,127,336,143,279,127,282,150,345,190,256,154,359,199,305,184,254,139,329,191,267,127,332,122,358,194,272,144,281,180,289,135,330,140,260,152,334,192,279,154,276,185,326,191,281,191,333,126,263,144,360,206,337,150,342,165,278,159,310,185,284,198,284,190,274,211,296,190,267,154,335,181,263,139,341,206,342,190,279,186,346,210,274,162,336,172,310,192,259,193,274,138,358,202,290,144,328,134,345,175,301,169,255,160,296,194,274,174,264,211,263,199,293,134,340,176,286,129,270,136,291,152,286,159,267,206,307,172,276,178,335,140,334,161,268,188,265,132,269,157,351,190,301,177,276,208,308,199,284,177,258,139,277,158,299,178,284,131,275,171,276,155,334,137,288,168,316,190,289,137,308,180,292,197,258,133,274,156,286,184,280,131,282,157,338,142,294,194,322,197,266,144,264,149,301,181,283,193,264,158,323,195,260,198,330,127,311,182,320,195,304,181,278,212,254,153,316,169,286,176,265,180,285,137,299,194,291,179,257,196,339,204,278,148,282,172,293,132,334,128,287,156,293,154,290,177,308,196,290,174,344,170,274,188,257,156,270,134,278,134,313,196,325,198,302,184,340,160,271,147,331,130,338,177,290,148,294,198,273,131,328,193,354,206,312,176,299,174,338,198,334,135,270,152,253,136,343,188,335,200,339,148,299,185],"india":[267,115,283,177,277,97,277,145,287,132,305,158,345,215,270,225,332,147,281,228,270,120,290,126,291,154,253,161,256,186,330,146,262,88,266,154,242,162,274,192,274,134,272,206,280,151,288,205,348,161,299,139,302,140,313,172,283,205,294,154,340,157,288,134,287,178,288,198,330,143,269,92,290,175,266,110,341,161,329,167,313,143,288,188,273,223,304,145,241,157,264,95,343,151,281,117,340,150,321,152,259,109,325,148,295,194,247,172,259,98,280,166,253,165,341,138,284,212,325,140,235,158,348,135,291,136,347,154,258,106,262,174,309,140,363,135,284,112,284,223,327,157,238,162,338,143,269,127,241,140,273,218,284,174,268,206,271,115,286,138,302,175,239,165,265,212,277,140,346,137,258,126,283,194,270,210,274,102,287,214,243,145,362,140,243,169,259,100,282,188,287,211,246,144,261,202,256,130,318,145,287,159,295,158,237,156,360,142,292,142,275,202,270,164,281,130,316,159,312,158,271,228,283,109,279,178,327,151,313,162,273,166,275,105,294,139,347,165,282,219,282,95,349,138,251,168,310,180,254,94,276,189,345,162,259,198,248,159,300,162,272,189,271,111,283,145,344,145,278,199,266,118,365,140,356,131,320,169,244,137,351,136,280,115,246,149,343,142,288,201,287,186,297,162,288,195,334,151,269,221,354,153,365,138,274,96,286,121,256,91,355,137,260,167,281,215,259,91,274,178,325,168,327,142,274,159,284,100,277,107,250,138,301,178,271,193,290,179,315,168,245,156,312,165,283,186,287,100,270,184,359,130,278,110,281,100,268,158,268,100,275,126,324,156,286,127,351,237,346,211,265,165,292,160,353,131,272,151,287,219,247,140,246,154,272,142,272,147,307,149,306,155,349,157,317,176,341,143,354,149,273,209,297,153,265,195,255,180,300,151,249,171,298,192,280,127,258,151,260,181,285,208,350,150,276,162,308,183,294,146,322,145,240,142,274,121,265,168,291,197,256,138,322,149,358,137,310,177,255,175,259,144,309,164,309,154,286,149,266,88,280,140,284,94,267,94,254,171,275,109,299,144,268,106,255,162,282,105,270,138,268,217,288,129,277,231,254,168,271,204,262,161,267,171,270,172,344,154,285,103,288,182,318,172,288,123,342,147,250,162,299,170,264,159,309,172,295,186,269,146,328,138,263,205,284,189,258,194,265,98,281,183,351,142,352,157,264,198,304,186,325,164,290,165,347,207,301,169,287,172,257,189,305,165,265,125,270,175,269,131,282,142,277,192,324,153,277,186,362,130,276,118,314,154,326,145,328,164,258,158,269,215,357,140,303,156,281,203,263,111,278,183,284,183,244,142,306,140,279,120,260,135,270,196,292,180,262,156,264,209,276,205,317,164,261,140,354,145,252,135,304,178,268,186,339,147,271,160,281,212,280,155,259,186,274,231,265,189,288,97,265,144,277,196,270,123,244,165,269,97,263,170,278,213,268,193,267,142,281,224,288,142,282,168,279,229,268,203,246,151,261,188,269,168,280,146,302,181,259,162,257,95,304,150,245,172,310,142,292,157,335,143,344,221,295,151,267,162,267,208,348,142,270,157,288,208,254,132,266,151,304,142,344,159,266,174,321,157,356,144,270,154,327,160,245,160,287,223,269,190,352,147,254,152,279,190,272,94,284,135,278,104,268,90,285,217,284,120,275,216,260,124,255,147,249,150,290,162,348,232,301,165,307,174,299,180,281,124,263,129,265,113,324,160,260,176,263,193,278,133,315,150,332,143,260,131,274,145,307,178,265,206,313,178,292,190,257,192,287,95,293,164,310,162,271,200,282,192,263,121,350,153,265,186,236,161,300,189,275,224,284,228,263,105,264,116,283,148,276,210,295,170,320,160,285,202,284,180,256,142,268,136,284,164,264,139,282,173,292,172,267,132,290,184,282,197,337,151,323,166,290,157,273,174,273,131,279,219,278,100,242,160,354,134,263,180,240,168,359,134,258,171,303,167,300,186,238,159,336,146,273,196,279,162,279,137,254,177,281,112,285,154,249,154,253,145,295,177,274,137,255,183,306,168,303,153,293,184,313,147],"rupee":[318,105,275,106,321,148,298,183,315,138,297,227,288,165,318,220,289,175,300,156,332,131,342,210,287,182,256,121,294,177,268,214,334,106,291,102,274,214,362,157,310,152,313,145,347,120,341,216,317,204,245,152,289,155,293,222,299,178,292,128,304,155,351,126,289,137,309,160,328,109,332,150,301,99,253,192,325,218,272,108,291,185,258,118,368,162,354,122,278,174,314,99,291,165,255,196,242,152,332,105,352,199,257,128,245,172,299,224,301,222,280,171,254,194,269,217,364,138,302,128,324,151,309,147,362,191,363,169,239,164,251,196,354,131,295,151,298,166,248,131,305,225,245,159,322,107,344,116,293,136,288,220,286,131,359,196,344,119,298,147,317,135,289,127,318,100,357,127,265,118,331,155,263,213,364,180,349,124,331,218,300,175,279,168,240,166,259,209,292,180,350,118,318,141,314,208,298,154,281,218,356,192,282,176,314,227,338,217,242,143,305,191,306,104,246,178,248,143,280,147,253,133,306,154,324,136,325,108,320,202,303,138,326,224,307,198,346,208,285,153,284,170,312,156,358,140,325,129,314,162,337,212,285,179,263,206,288,152,361,182,302,153,362,172,359,186,251,189,305,199,314,165,314,223,296,133,260,205,288,102,335,216,332,147,283,147,269,116,296,136,362,134,281,223,279,149,334,220,309,188,244,186,282,128,311,190,260,122,304,133,285,175,366,156,273,113,367,148,294,155,283,106,257,204,357,200,245,161,304,99,304,197,340,210,284,224,294,103,275,111,321,151,288,223,301,104,367,151,253,202,287,171,310,99,282,102,364,188,298,186,307,168,341,111,354,125,337,113,367,178,312,154,274,219,298,128,281,156,298,149,303,135,301,192,346,212,365,185,290,106,318,162,310,194,329,147,360,143,339,116,363,150,314,132,250,134,307,100,309,155,323,156,295,100,291,148,278,216,243,172,366,143,307,129,304,175,304,147,242,181,281,132,247,147,359,135,320,136,280,127,307,139,298,189,369,166,313,197,361,147,301,150,240,170,246,175,304,184,319,145,366,182,328,151,312,142,306,162,318,158,249,186,348,115,297,104,313,192,267,210,251,200,280,165,322,223,290,222,344,206,278,154,306,171,353,195,307,142,295,189,286,149,314,199,364,175,328,133,252,124,326,103,295,175,358,130,314,128,286,106,240,175,245,190,304,164,301,133,267,110,299,171,351,202,306,151,368,172,263,121,364,153,310,140,241,162,300,137,361,194,353,204,243,141,330,130,323,102,280,137,302,181,244,168,346,113,318,226,248,195,322,129,247,180,256,206,310,104,329,104,330,222,309,226,244,147,368,168,284,102,307,227,364,166,333,214,325,153,318,129,247,135,336,107,270,212,347,203,318,132,309,172,347,123,282,152,284,150,309,134,241,154,295,147,308,223,328,128,291,226,311,160,354,202,270,110,356,136,254,123,332,108,298,222,310,203,278,133,261,115,314,105,279,103,240,157,306,188,315,152,310,197,245,164,291,134,320,156,283,134,299,152,298,131,362,175,320,199,245,155,351,207,294,227,335,112,368,175,320,102,321,105,330,136,326,133,254,131,322,132,311,167,312,169,361,178,318,149,297,192,363,145,328,218,354,128,302,187,310,169,302,146,241,149,301,227,321,225,302,196,311,222,317,201,324,147,314,202,294,165,286,167,295,185,327,156,250,140,364,141,360,188,349,210,276,218,287,226,263,209,241,178,321,127,245,137,316,143,311,128,315,221,317,196,361,140,312,200,314,158,248,192,316,146,291,168,250,137,343,112,322,219,297,99,364,159,258,123,288,105,249,184,259,201,310,137,363,162,284,129,284,156,338,109,328,136,256,202,285,136,278,222,282,221,366,159,254,128,333,134,295,128,314,205,290,131,302,168,286,128,288,147,250,128,284,167,292,174,304,222,304,228,292,153,312,103,288,178,294,172,366,146,287,134,265,215,280,109,283,218,278,130,294,182,308,196,294,131,298,175,314,135,331,127,351,121,257,199,277,108,264,114,302,225,309,102,318,152,242,157,368,154,293,168,304,171,282,168,306,127,244,178,312,149,290,171,342,116,343,213]};
const N = 9000, EACH = 1500, W = 390, H = 580, Q = 1.5;
const mix = (a, b, k) => a + (b - a) * k, soft = (v) => { v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); };
// Points along the letters of a name, in any script
function letters(name, font, cy) {
  const c = document.createElement('canvas'); c.width = 780; c.height = 300; const q = c.getContext('2d', { willReadFrequently: true });
  let size = 200; q.font = '800 ' + size + 'px ' + font; size = Math.min(size, size * 690 / q.measureText(name).width); q.font = '800 ' + size + 'px ' + font;
  q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText(name, 390, 155);
  const d = q.getImageData(0, 0, 780, 300).data, all = [];
  // the space between the dots is chosen so that every name uses all of them, evenly
  let area = 0; for (let k = 3; k < d.length; k += 4) if (d[k] > 140) area++;
  const step = Math.max(1.5, Math.sqrt(area / (N * .97) / .866));
  for (let y = step / 2, row = 0; y < 300; y += step * .866, row++) for (let x = step / (row % 2 ? 1 : 2); x < 780; x += step) if (d[(Math.floor(y) * 780 + Math.floor(x)) * 4 + 3] > 140) all.push([x / 2, cy + (y - 150) / 2]);
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  return all.slice(0, N);
}
// Fewer points of a shape, still evenly spread
function even(all, n) {
  for (let gap = 12; ; gap *= .94) {
    const out = [];
    for (const p of all) { if (out.every((q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 >= gap * gap)) out.push(p); if (out.length === n) return out; }
    if (gap < .5) return all;
  }
}
function sunrise(box, page, still) {
  const $ = (s) => box.querySelector(s), ball = $('.ball8'), cv = $('.stars8'), land = $('.land8'), card = $('.card8'), g = cv.getContext('2d'), root = box.closest('.app') || box.parentNode;
  const img = new ImageData(cv.width, cv.height), D = img.data, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const shapes = typeof DOTS !== 'undefined' ? DOTS.shapes : null, me = typeof mine !== 'undefined' && mine.me || {};
  const at = [[66, 219], [195, 219], [324, 219]];
  const X = new Float32Array(N), Y = new Float32Array(N), A = new Float32Array(N), hx = new Float32Array(N), hy = new Float32Array(N), tx = new Float32Array(N), ty = new Float32Array(N), k = new Float32Array(N), r = new Float32Array(N), w = new Float32Array(N), C = new Float32Array(N * 3);
  const last = typeof Dots !== 'undefined' && Dots.now ? Dots.now() : null;
  for (let i = 0; i < N; i++) {
    r[i] = Math.random(); w[i] = Math.random() * 6.283; k[i] = 2.6 + Math.random() * 4;
    X[i] = last ? last.x[i] : Math.random() * W; Y[i] = last ? last.y[i] : Math.random() * H;
    const s = Math.floor(i / EACH);
    if (s < 3) { hx[i] = at[s][0] + (Math.random() - .5) * 54; hy[i] = at[s][1] + (Math.random() - .5) * 54; }
    const gold = s > 2; C[i * 3] = 255; C[i * 3 + 1] = gold ? 214 : 255; C[i * 3 + 2] = gold ? 140 : 255;
  }
  const sky = Array.from({ length: 110 }, () => [Math.random() * W, Math.random() * 420, .5 + Math.random() * .9, Math.random() * 6.3]);
  const low = () => land.offsetTop + 62, high = 92;
  let s = 0, want = 0, on = '', since = performance.now(), before = since, sy = low(), pulled = false, y0 = 0, s0 = 0, moved = 0, pts = [], waited = since;
  const set = (v) => { on = page.on = v; since = performance.now(); root.querySelectorAll('[data-on]').forEach((e) => { e.dataset.on = v; }); if (typeof topBar === 'function') topBar(); if (v === 'end') { const a = $('.after8'); land.style.transform = 'translateY(' + Math.max(0, a.offsetTop + a.offsetHeight + 4 - land.offsetTop) + 'px)'; } };
  function place() { sy = mix(low(), high, soft(s) * .6 + s * .4); box.style.setProperty('--s', s.toFixed(4)); ball.style.transform = 'translate(-50%,-50%) translateY(' + sy.toFixed(1) + 'px)'; }
  function write() { const p = $('.before8 p'); pts = letters((p.dataset.name || p.textContent).trim(), getComputedStyle(p).fontFamily, 236); }
  function dot(px, py, rad, cr, cg, cb, al) {
    px *= Q; py *= Q; const R = rad * Q / 2 + .5, a = Math.max(0, Math.ceil(px - R)), b = Math.min(cv.width - 1, Math.floor(px + R)), c = Math.max(0, Math.ceil(py - R)), d = Math.min(cv.height - 1, Math.floor(py + R)); al *= 255;
    for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) { const m = R - Math.sqrt((x - px) * (x - px) + (y - py) * (y - py)); if (m <= 0) continue; const v = m >= 1 ? al : al * m, q = (y * cv.width + x) * 4; if (v > D[q + 3]) { D[q] = cr; D[q + 1] = cg; D[q + 2] = cb; D[q + 3] = v; } }
  }
  function paint(now, dt) {
    const t = now / 1000, T = now - since; D.fill(0);
    const night = Math.max(0, 1 - s * 1.7); if (night > .01) for (const p of sky) dot(p[0], p[1], p[2] * 1.5, 190, 214, 255, night * (.35 + .5 * (1 + Math.sin(t * 1.4 + p[3])) / 2));
    const gather = soft((s - .42) / .5), day = soft((s - .5) / .4), cx = 195, top = card.offsetTop + $('.after8').offsetTop, ch = card.offsetHeight;
    for (let i = 0; i < N; i++) {
      const star = i < EACH * 3, spin = w[i] + t * (.35 + r[i] * .8), far = 46 + r[i] * 62, ox = cx + Math.cos(spin) * far * 1.25, oy = sy + Math.sin(spin) * far * .62;
      let al = 1, q = k[i], cr = 255, cg = 255, cb = 255;
      if (on === 'night') {
        if (star) { const sway = Math.sin(t * .8 + Math.floor(i / EACH) * 2) * 2.2; tx[i] = mix(hx[i], ox, gather); ty[i] = mix(hy[i] + sway, oy, gather); al = (.72 + .28 * Math.sin(t * 2 + w[i])) * soft(s / .14); }
        else { tx[i] = ox; ty[i] = oy; al = .35 + .5 * Math.abs(Math.sin(t + w[i])); cg = 214; cb = 140; q = 6; }
        if (day > 0) { cr = mix(cr, 235, day); cg = mix(cg, 160, day); cb = mix(cb, 40, day); }
      } else if (on === 'name') {
        const p = pts[i]; if (p) { tx[i] = p[0]; ty[i] = p[1] + Math.sin(t * 1.5 + p[0] / 60) * 1.4; const v = p[0] / W; cr = mix(7, 40, v); cg = mix(27, 118, v); cb = mix(110, 245, v); } else { tx[i] = ox; ty[i] = oy; al = 0; }
      } else {
        const e = r[i] * (350 * 2 + ch * 2); tx[i] = e < 350 ? 20 + e : e < 350 + ch ? 370 : e < 700 + ch ? 370 - (e - 350 - ch) : 20; ty[i] = top + (e < 350 ? 0 : e < 350 + ch ? e - 350 : e < 700 + ch ? ch : e - 700 - ch); al = Math.max(0, 1 - T / 900); cr = 11; cg = 79; cb = 216; q = k[i] + 2;
      }
      const f = 1 - Math.exp(-dt * q), dx = tx[i] - X[i], dy = ty[i] - Y[i], bend = Math.min(26, Math.hypot(dx, dy) * .22) * (r[i] - .5) * 2, len = Math.hypot(dx, dy) || 1;
      X[i] += (dx - dy / len * bend) * f; Y[i] += (dy + dx / len * bend) * f; A[i] += (al - A[i]) * Math.min(1, dt * 6);
      const j = i * 3, h = Math.min(1, dt * 5); C[j] += (cr - C[j]) * h; C[j + 1] += (cg - C[j + 1]) * h; C[j + 2] += (cb - C[j + 2]) * h;
      if (A[i] > .02) dot(X[i], Y[i], r[i] > .985 ? 1.9 : on === 'name' ? 1.5 : 1.1, C[j], C[j + 1], C[j + 2], A[i]);
    }
    g.putImageData(img, 0, 0);
  }
  function arrive() { if (on !== 'night') return; s = want = 1; place(); write(); set('name'); if (navigator.vibrate) try { navigator.vibrate(35); } catch (e) { /* not on this phone */ } }
  function frame(now) {
    if (!box.isConnected) return;
    const dt = Math.min(.05, (now - before) / 1000); before = now;
    if (on === 'night') {
      if (!pulled && want >= 1) s = Math.min(1, s + dt * .55); else s += (want - s) * Math.min(1, dt * (pulled ? 14 : 5));
      place(); if (s > .985) arrive();
      // nobody pulled it: the sun rises by itself, so that no person is stuck here
      if (!pulled && want === 0 && typeof DOTS !== 'undefined' && now - waited > 9000) want = 1;
    } else if (on === 'name' && still !== 'name' && now - since > 3300) set('end');
    if (on !== 'end' || now - since < 1500) { paint(now, dt); requestAnimationFrame(frame); } else g.clearRect(0, 0, cv.width, cv.height);
  }
  const down = (e) => { if (on !== 'night') return; pulled = true; moved = 0; y0 = e.clientY; s0 = s; want = s; box.classList.add('held8'); };
  const move = (e) => { if (!pulled) return; const z = box.getBoundingClientRect().width / W || 1, d = (y0 - e.clientY) / z; moved = Math.max(moved, Math.abs(d)); want = Math.max(0, Math.min(1, s0 + d / 300)); };
  const up = () => { if (!pulled) return; pulled = false; waited = performance.now(); box.classList.remove('held8'); want = moved < 8 || want > .22 ? 1 : 0; };
  box.addEventListener('pointerdown', down); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  $('.pull8').addEventListener('click', () => { if (on === 'night') want = 1; });
  box.addEventListener('dragstart', (e) => e.preventDefault());
  set('night'); place();
  if (still || calm) {
    s = want = 1; place(); set(still === 'name' ? 'name' : 'end'); if (still !== 'name' && document.fonts && document.fonts.ready) document.fonts.ready.then(() => set('end'));
    if (still === 'name') { const go = () => { write(); for (let i = 0; i < N; i++) if (pts[i]) { X[i] = pts[i][0]; Y[i] = pts[i][1]; A[i] = 1; } requestAnimationFrame(frame); }; document.fonts && document.fonts.ready ? document.fonts.ready.then(go) : go(); }
    return;
  }
  requestAnimationFrame(frame);
}
class Component extends DCLogic {
  componentDidMount() { if (this.el) sunrise(this.el, this, this.props.still); }
  renderVals() { return { turn: () => this.el && this.el.querySelector('.id8').classList.toggle('turn8'), on: this.on || (this.props.still || 'night'), host: (e) => { if (e) this.el = e; } }; }
}
return Component;
})();
LOGIC['J10-Home'] = (() => {
// Home holds it all: the card, the interview, the 30 days and the jobs. It changes with the step the person is on
// left: days left of the 30. They start when the payment and the ID are both checked
const NONE = { title: 'No interview yet', sub: 'It shows here when they say yes.' };
const NOW = {
new: Object.assign({ sent: 0, left: 30 }, NONE),
checking: { sent: 0, left: 30, title: 'We are checking your payment', sub: 'We tell you here and on WhatsApp.', button: 'See my payment', to: 'J22b-PaySlow.dc.html', meetTo: 'J22b-PaySlow.dc.html', nowCls: 'hot10', icon: 'rupee' },
paid: { sent: 0, left: 30, title: 'Payment received', sub: 'One step left: selfie and ID. Then your application goes to the business.', button: 'Check my ID', to: 'J25-Selfie.dc.html', meetTo: 'J25-Selfie.dc.html', nowCls: 'hot10', icon: 'id' },
applied: { sent: 1, left: 30, title: 'Waiting for the business to accept', sub: 'We tell you here when they answer.', meetTo: 'J33b-Waiting.dc.html' },
picked: { sent: 1, left: 29, title: 'A business wants you', sub: '24 hours to answer.', button: 'Answer now', to: 'J44-BusinessWantsYou.dc.html', meetTo: 'J44-BusinessWantsYou.dc.html', nowCls: 'hot10' },
interview: { sent: 1, left: 29, mon: 'Jan', date: '2', week: 'Sat', title: 'Interview tomorrow', sub: '11:00 AM, Fresh Basket Store', button: 'See the way', to: 'J35-Interview.dc.html', meetTo: 'J35-Interview.dc.html', nowCls: 'hot10' },
got: { sent: 1, left: 29, mon: 'Jan', date: '4', week: 'Mon', title: 'You got the job!', sub: 'Your first day is Monday, 4 January.', button: 'See my job', to: 'J39-Selected.dc.html', meetTo: 'J39-Selected.dc.html', nowCls: 'hot10', alone: true },
back: Object.assign({ sent: 3, left: 0, over: true }, NONE)
};
// fit: work, distance, pay and shift are 25 each
const MINE = [['Delivery Boy', '₹15,000 – ₹20,000', 'Jayanagar', 2, 100, 'delivery-rider', 'No experience needed', '9 AM – 7 PM', 'Full time', 'Food given'], ['Delivery Rider', '₹16,000 – ₹19,000', 'JP Nagar', 4, 100, 'picker-packer', '1 year or more', '9 AM – 7 PM', 'Full time', 'Petrol given'], ['Courier Boy', '₹15,000 – ₹17,000', 'BTM Layout', 5, 100, 'courier', 'No experience needed', '9 AM – 7 PM', 'Full time', 'Weekly day off'], ['Store Delivery', '₹14,000 – ₹17,000', 'JP Nagar', 4, 75, 'stock-helper', 'No experience needed', '9 AM – 2 PM', 'Part time', 'Petrol given']];
class Component extends DCLogic {
constructor(p) { super(p); this.state = { job: '', step: 'job' }; }
renderVals() {
const k = NOW[this.props.stage] ? this.props.stage : 'new', w = this.props.when, n = k === 'interview' && w ? Object.assign({}, NOW[k], w) : NOW[k], s = this.state, paid = !/^(new|checking|paid)$/.test(k), got = k === 'got';
const go = (job, step) => () => this.setState({ job, step });
return Object.assign({ meetTo: 'J31-Applications.dc.html', nowCls: '', button: '', to: '', over: false, mon: '', date: '–', week: '' }, n, {
own: this.props.shot === 'own', none: this.props.shot !== 'own', leafCls: n.date ? '' : 'none10', leaf: !n.icon, isPay: n.icon === 'rupee', isId: n.icon === 'id', smallTag: n.icon ? 'My money' : 'My interview', checked: paid, notYet: !paid, vCls: paid ? 'yes10' : '',
left: got ? '₹0' : String(n.left), leftText: got ? 'Nothing more to pay.' : n.over ? 'days left' : paid ? 'days left' : 'days money back', till: paid && !got ? '30 Jan 2027' : '', leftTo: n.over ? 'J40-MoneyBack.dc.html' : paid ? 'J31-Applications.dc.html' : 'H07-Terms.dc.html', leftCls: got ? 'done10' : n.over ? 'over10' : paid ? '' : 'wait10',
leftSub: got ? 'Your salary is all yours.' : n.over ? 'You can take ₹499 back or keep looking.' : paid ? 'No suitable offer? ₹499 comes back.' : 'Starts after you pay ₹499 and your ID is checked. No suitable offer? ₹499 comes back.',
ticks: got ? [] : Array.from({ length: 30 }, (_, i) => ({ cls: !paid ? '' : i < 30 - n.left ? 'gone10' : 'on' })),
showJobs: !n.alone,
jobs: MINE.map((j) => ({ t: j[0], pay: j[1], where: j[2] + ', ' + j[3] + ' km away', img: 'assets/work/' + j[5] + '.jpg', alt: j[0] + ' at work', fit: j[4] + '% match', exp: j[6], hours: j[7], timeText: j[8], gives: j[9], open: go(j[0], 'job'), apply: go(j[0], 'pay') })),
inside: !!s.job, job: s.job, step: s.step, close: () => this.setState({ job: '' }) });
}
}
return Component;
})();
LOGIC['J10z-HomeBefore'] = (() => {
class Component extends DCLogic {
state = { cook: false, step: 'job' };
renderVals() {
return { cook: this.state.cook, step: this.state.step, openCook: () => this.setState({ cook: true, step: 'job' }), applyCook: () => this.setState({ cook: true, step: 'pay' }), close: () => this.setState({ cook: false }) };
}
}
return Component;
})();
LOGIC['J12-AllWork'] = (() => {
const WORK = ["Delivery", "Courier", "Driver", "Stock helper", "Kitchen helper", "Ward helper", "Cook", "Housekeeping", "Room cleaning", "Laundry", "Guard", "Watchman", "Supervisor", "Sales", "Billing", "Waiter", "Machine work", "Packing", "Electrician", "Front desk", "Data entry", "Telecaller", "Beautician", "Spa"];
class Component extends DCLogic {
state = { work: '' };
renderVals() {
const go = {};
WORK.forEach((w) => { go[w.replace(/\W/g, '')] = () => this.setState({ work: w }); });
return { go, work: this.state.work, close: () => this.setState({ work: '' }) };
}
}
return Component;
})();
LOGIC['J13-Search'] = (() => {
const AREAS = ['Jayanagar', 'JP Nagar', 'BTM Layout', 'Koramangala', 'Indiranagar', 'Banashankari'];
const WORKS = ['Beautician', 'Billing', 'Cook', 'Courier', 'Data entry', 'Delivery', 'Driver', 'Electrician', 'Front desk', 'Guard', 'Helper', 'Housekeeping', 'Kitchen helper', 'Laundry', 'Machine work', 'Packing', 'Room cleaning', 'Sales', 'Security', 'Spa', 'Stock helper', 'Supervisor', 'Telecaller', 'Waiter', 'Ward helper', 'Watchman'];
class Component extends DCLogic {
state = { q: '', recent: true, open: false, work: '', area: '' };
renderVals() {
const s = this.state, go = (work, area) => () => this.setState({ open: true, work, area }), q = s.q.trim().toLowerCase();
const found = q ? WORKS.filter((w) => w.toLowerCase().includes(q)).map((w) => ({ name: w, kind: 'Work', go: go(w, '') })).concat(AREAS.filter((a) => a.toLowerCase().includes(q)).map((a) => ({ name: a, kind: 'Area', go: go('', a) }))) : [];
return { q: s.q, onQ: (e) => this.setState({ q: e.target.value }), typing: !!q, idle: !q, found, nothing: !!q && !found.length, hasRecent: s.recent, clear: () => this.setState({ recent: false }), r1: go('Delivery', 'Jayanagar'), r2: go('', 'JP Nagar'),
areas: AREAS.map((a) => ({ name: a, go: go('', a) })), works: [['Delivery', 'delivery-rider'], ['Driver', 'driver'], ['Security', 'security-guard'], ['Cook', 'cook']].map((w) => ({ name: w[0], img: 'assets/work/' + w[1] + '.jpg', go: go(w[0], '') })),
open: s.open, work: s.work, area: s.area, close: () => this.setState({ open: false }) };
}
}
return Component;
})();
LOGIC['J14-Jobs'] = (() => {
const ROWS = [["Delivery Boy", "Delivery", "Delivery", "Jayanagar", 2, 15, 20, "New today", "delivery-rider", "D", "F", "food", 3], ["Delivery Rider", "Delivery", "Delivery", "JP Nagar", 4, 16, 19, "Day shift", "picker-packer", "D", "F", "", 2], ["Store Delivery", "Delivery", "Delivery", "JP Nagar", 4, 14, 17, "Part time", "stock-helper", "D", "P", "", 1], ["Courier Boy", "Delivery", "Courier", "BTM Layout", 5, 15, 17, "Day shift", "courier", "D", "F", "", 2], ["Car Driver", "Driver", "Driver", "Jayanagar", 3, 18, 22, "New today", "driver", "D", "F", "", 1], ["Van Driver", "Driver", "Driver", "Banashankari", 6, 17, 20, "Food given", "driver", "D", "F", "food", 2], ["Stock Helper", "Helper", "Stock helper", "Jayanagar", 2, 13, 15, "New today", "stock-helper", "D", "F", "", 1], ["Kitchen Helper", "Helper", "Kitchen helper", "BTM Layout", 5, 13, 15, "Food given", "kitchen-helper", "D", "F", "food", 2], ["Ward Helper", "Helper", "Ward helper", "Banashankari", 6, 14, 17, "Night shift", "ward-attendant", "N", "F", "", 2], ["Hotel Cook", "Cook", "Cook", "JP Nagar", 4, 16, 18, "Food given", "hotel-cook", "D", "F", "food", 1], ["South Indian Cook", "Cook", "Cook", "Banashankari", 6, 18, 22, "Stay given", "cook", "D", "F", "food stay", 1], ["Office Cleaner", "Housekeeping", "Housekeeping", "Jayanagar", 3, 13, 15, "Part time", "cleaner", "D", "P", "", 2], ["Housekeeping Staff", "Housekeeping", "Housekeeping", "Koramangala", 5, 14, 18, "Stay given", "housekeeping-staff", "D", "F", "stay", 4], ["Room Cleaner", "Housekeeping", "Room cleaning", "Indiranagar", 8, 14, 16, "Day shift", "room-attendant", "D", "F", "", 2], ["Laundry and Ironing", "Housekeeping", "Laundry", "JP Nagar", 4, 13, 15, "Day shift", "laundry-ironing", "D", "F", "", 1], ["Security Guard", "Security", "Guard", "BTM Layout", 5, 17, 19, "Night shift", "security-guard", "N", "F", "", 2], ["Apartment Guard", "Security", "Guard", "Jayanagar", 3, 15, 17, "Day shift", "security-guard", "D", "F", "", 1], ["Watchman", "Security", "Watchman", "Banashankari", 6, 14, 16, "Stay given", "watchman", "N", "F", "stay", 1], ["Security Supervisor", "Security", "Supervisor", "Koramangala", 5, 20, 24, "Day shift", "security-supervisor", "D", "F", "", 1], ["Shop Sales Staff", "Sales", "Sales", "Jayanagar", 3, 14, 17, "Day shift", "sales-staff", "D", "F", "", 2], ["Showroom Sales", "Sales", "Sales", "Koramangala", 5, 16, 20, "Day shift", "sales-staff", "D", "F", "", 1], ["Sales Executive", "Sales", "Sales", "Indiranagar", 8, 18, 25, "Day shift", "sales-staff", "D", "F", "", 2], ["Billing Staff", "Billing", "Billing", "BTM Layout", 5, 14, 17, "Day shift", "counter-billing", "D", "F", "", 1], ["Waiter", "Waiter", "Waiter", "Koramangala", 5, 13, 16, "Food given", "waiter", "D", "F", "food", 3], ["Restaurant Waiter", "Waiter", "Waiter", "Indiranagar", 8, 14, 17, "Stay given", "waiter", "N", "F", "food stay", 2], ["Machine Operator", "Machine work", "Machine work", "Banashankari", 6, 17, 21, "Day shift", "machine-operator", "D", "F", "", 2], ["Packing Staff", "Packing", "Packing", "BTM Layout", 5, 13, 16, "Day shift", "packing-staff", "D", "F", "", 4], ["Warehouse Packer", "Packing", "Packing", "JP Nagar", 4, 14, 17, "Night shift", "picker-packer", "N", "F", "", 3], ["Electrician", "Electrician", "Electrician", "Koramangala", 5, 18, 24, "Day shift", "electrician", "D", "F", "", 1], ["Front Desk Staff", "Front desk", "Front desk", "Indiranagar", 8, 16, 20, "Day shift", "front-desk", "D", "F", "", 1], ["Data Entry Staff", "Data entry", "Data entry", "Koramangala", 5, 15, 18, "Part time", "data-entry", "D", "P", "", 1], ["Telecaller", "Telecaller", "Telecaller", "BTM Layout", 5, 14, 18, "Day shift", "telecaller", "D", "F", "", 3], ["Beautician", "Beautician", "Beautician", "JP Nagar", 4, 16, 22, "Day shift", "beautician", "D", "F", "", 1], ["Salon Beautician", "Beautician", "Beautician", "Indiranagar", 8, 18, 25, "Day shift", "beautician", "D", "F", "", 1], ["Spa Therapist", "Spa", "Spa", "Koramangala", 5, 18, 24, "Stay given", "spa-therapist", "D", "F", "stay", 1]];
const ABOUT = {"Delivery": "Deliver orders nearby on the shop's scooter. You need a two-wheeler licence and a smartphone.", "Courier": "Take parcels to homes and offices. You need a two-wheeler licence and a smartphone.", "Driver": "Drive safely and keep the vehicle clean. You need a car licence.", "Stock helper": "Fill the shelves, carry stock and keep the store tidy.", "Kitchen helper": "Cut vegetables, wash vessels and help the cook.", "Ward helper": "Help patients move, and keep the ward clean and ready.", "Cook": "Cook daily meals, and keep the kitchen clean and safe.", "Housekeeping": "Clean rooms, floors and common areas every day.", "Room cleaning": "Clean guest rooms, change sheets and refill supplies.", "Laundry": "Wash, iron and fold clothes and sheets.", "Guard": "Watch the gate, note visitors and go on rounds.", "Watchman": "Watch the building at night and open the gate.", "Supervisor": "Lead a small team of guards and check their rounds.", "Sales": "Help customers, show products and keep the counter neat.", "Billing": "Make bills, take payments and close the counter.", "Waiter": "Take orders, serve food and keep the tables clean.", "Machine work": "Run a machine and check each finished piece.", "Packing": "Pack, label and count boxes for dispatch.", "Electrician": "Fix wiring, switches and lights at different sites.", "Front desk": "Greet visitors, answer calls and note messages.", "Data entry": "Type records on a computer and check them.", "Telecaller": "Call customers and note what they say.", "Beautician": "Do facials, threading and waxing for clients.", "Spa": "Give massages and keep the rooms ready."};
const HOME = ['Driver','Housekeeping','Security','Cook','Helper','Delivery','Sales'];
const EXP = { Driver: 1, Cook: 1, Electrician: 1, Beautician: 1, Spa: 1, 'Machine work': 1, Supervisor: 1, 'Data entry': 1, Billing: 1 };
const expText = (t, w) => t === 'Delivery Rider' || EXP[w] ? '1 year or more' : 'No experience needed';
const rs = (n) => '₹' + n + ',000';
const JOBS = ROWS.map((r) => ({ t: r[0], g: r[1], w: r[2], area: r[3], km: r[4], lo: r[5], hi: r[6], tag: r[7], img: 'assets/work/' + r[8] + '.jpg', shift: r[9], ft: r[10], shiftText: r[9] === 'N' ? 'Night shift' : 'Day shift', timeText: r[10] === 'P' ? 'Part time' : 'Full time', hours: r[9] === 'N' ? '8 PM – 6 AM' : r[10] === 'P' ? '9 AM – 2 PM' : '9 AM – 7 PM', exp: expText(r[0], r[2]), gives: r[11].includes('food') && r[11].includes('stay') ? 'Food and stay' : r[11].includes('food') ? 'Food given' : r[11].includes('stay') ? 'Stay given' : r[2] === 'Delivery' ? 'Petrol given' : 'Weekly day off', extra: r[11], need: r[12], about: ABOUT[r[2]], pay: rs(r[5]) + ' – ' + rs(r[6]), alt: r[0] + ' at work', where: r[3] + ', ' + r[4] + ' km away' }));
const PIC = { All: 'M4 4h6.500v6.500H4zM13.500 4H20v6.500h-6.500zM4 13.500h6.500V20H4zM13.500 13.500H20V20h-6.500z', Driver: 'M4 16v-3.500l2-5.500h12l2 5.500V16zM4 12.500h16M6 16v2.500M18 16v2.500M7.500 14.300v.1M16.500 14.300v.1', Helper: 'M4 9l8-4.500L20 9v8l-8 4.500L4 17zM4 9l8 4.500L20 9M12 13.500v8', Security: 'M12 3l7.500 3v5.500c0 4.500-3 8-7.500 9.500-4.500-1.500-7.500-5-7.500-9.500V6zM8.500 12l2.500 2.500 4.500-5', Cook: 'M7 13v7h10v-7M7 13a3.800 3.800 0 1 1 1.200-7.300 4 4 0 0 1 7.600 0A3.800 3.800 0 1 1 17 13zM7 17h10', Housekeeping: 'M14 3.500l-3 8M7 11.500h8l1.500 9h-11zM9 16v4.500M12.500 16v4.500', Delivery: 'M6 18.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 18.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 16.500h8c0-4 -1-7-2.500-9H16M3.500 7.500h6v5h-6zM3.500 14c1-1.500 5-2 7-1.500', Sales: 'M5 9l1.500-5h11L19 9M5 9v11.500h14V9M5 9a2.300 2.300 0 0 0 4.700 0 2.300 2.300 0 0 0 4.600 0A2.300 2.300 0 0 0 19 9M10 20.500v-6h4v6' };
const FREE = { pay: 0, far: 0, shift: 'Any', time: 'Any', get: '', sort: 'Nearest' };
class Component extends DCLogic {
constructor(p) {
super(p);
const j = p.job ? JOBS.find((x) => x.t === p.job) : null;
this.state = { work: p.work || '', exact: !!p.exact, area: p.area || '', all: false, alert: false, sheet: !!p.sheet, f: Object.assign({}, FREE, p.sheet ? { pay: 15, far: 5, shift: 'Day', time: 'Full time' } : {}), job: j, view: j ? (p.step || 'job') : 'list', from: j ? (p.step || 'job') : 'list' };
}
list(f) {
const s = this.state;
return JOBS.filter((j) => (!s.work || (s.exact ? j.w === s.work : j.g === s.work || j.w === s.work)) && (!s.area || j.area === s.area) && (!f.pay || j.hi >= f.pay) && (!f.far || j.km <= f.far) && (f.shift === 'Any' || j.shift === f.shift[0]) && (f.time === 'Any' || j.ft === f.time[0]) && (!f.get || j.extra.includes(f.get)))
.sort((a, b) => f.sort === 'Highest pay' ? b.hi - a.hi : f.sort === 'Newest' ? (b.tag === 'New today') - (a.tag === 'New today') || a.km - b.km : a.km - b.km);
}
renderVals() {
const s = this.state, f = s.f, set = (o) => this.setState(o), setF = (o) => this.setState({ f: Object.assign({}, f, o), all: false });
const found = this.list(f), n = found.length, shown = s.all ? found : found.slice(0, 4);
const name = s.work || '';
const names = (name && !HOME.includes(name)) ? ['All', name].concat(HOME) : name ? ['All', name].concat(HOME.filter((x) => x !== name)) : ['All', 'Driver', 'Helper', 'Security', 'Cook', 'Housekeeping', 'Delivery', 'Sales'];
const word = (k) => k + (k === 1 ? ' job' : ' jobs');
const opt = (key, items) => items.map(([label, v]) => ({ name: label, on: f[key] === v, cls: f[key] === v ? 'chip on' : 'chip', pick: () => setF({ [key]: key === 'get' && f[key] === v ? '' : v }) }));
const filtered = !!(f.pay || f.far || f.get) || f.shift !== 'Any' || f.time !== 'Any';
const leave = (v) => { if (s.from === v && this.props.onExit) this.props.onExit(); else set({ view: v === 'pay' && s.from !== 'pay' && s.viaJob ? 'job' : 'list' }); };
const inside = !!this.props.onExit;
return {
back: inside || !!this.props.work, backLink: !inside && !!this.props.work, backFn: inside, exit: () => inside && this.props.onExit(),
title: name ? name + ' jobs' : s.area ? 'Jobs in ' + s.area : 'Jobs',
sub: name && s.area ? word(n) + ' in ' + s.area : name || s.area ? word(n) + ' open near you today' : '3 new jobs near you today',
countText: word(n) + (f.sort === 'Nearest' ? ', nearest first' : f.sort === 'Highest pay' ? ', highest pay first' : ', newest first'),
sortText: filtered ? 'Filter is on' : 'Sort', filtered,
chips: names.map((x) => { const on = x === 'All' ? !name : x === name; return { name: x, on, d: PIC[x] || 'M14.500 9.500l-9 9 -1.500-1.500 9-9M13 8a4 4 0 0 1 5-4l-2 2 .5 1.500 1.500.5 2-2a4 4 0 0 1-5 5', cls: on ? 'chip on' : 'chip', pick: () => set({ work: x === 'All' ? '' : x, area: x === 'All' ? '' : s.area, exact: false, all: false, alert: false }) }; }),
jobs: shown.map((j) => Object.assign({}, j, { tagCls: j.tag === 'New today' ? 'tag good' : 'tag', applyLabel: 'Apply for ' + j.t, open: () => set({ job: j, view: 'job', viaJob: true }), apply: () => set({ job: j, view: 'pay', viaJob: false }) })),
hasMore: n > shown.length, moreText: 'Show ' + (n - shown.length) + ' more jobs', more: () => set({ all: true }),
none: n === 0, noneText: 'No ' + (name ? name.toLowerCase() + ' ' : '') + 'job like this today', clear: () => set({ f: Object.assign({}, FREE), work: '', area: '' }),
picked: !!name, alertOn: s.alert, alertTap: () => set({ alert: !s.alert }), alertSw: s.alert ? 'sw on' : 'sw', alertTitle: 'Tell me about new ' + name.toLowerCase() + ' jobs', alertSub: s.alert ? 'Alert is on' : 'We send an alert when one comes',
sheet: s.sheet, openSheet: () => set({ sheet: true }), closeSheet: () => set({ sheet: false }), clearFilter: () => setF(FREE),
payText: f.pay ? rs(f.pay) : 'Any pay', payLess: () => setF({ pay: f.pay <= 13 ? 0 : f.pay - 1 }), payMore: () => setF({ pay: f.pay ? Math.min(25, f.pay + 1) : 13 }),
groups: [{ name: 'How far', items: opt('far', [['Any', 0], ['3 km', 3], ['5 km', 5], ['10 km', 10]]) }, { name: 'Shift', items: opt('shift', [['Any', 'Any'], ['Day', 'Day'], ['Night', 'Night']]) }, { name: 'Time', items: opt('time', [['Any', 'Any'], ['Full time', 'Full time'], ['Part time', 'Part time']]) }, { name: 'You also get', items: opt('get', [['Food given', 'food'], ['Stay given', 'stay']]) }, { name: 'Sort by', items: opt('sort', [['Nearest', 'Nearest'], ['Highest pay', 'Highest pay'], ['Newest', 'Newest']]) }],
showText: n ? 'Show ' + word(n) : 'No jobs, change something',
job: s.job, showJob: s.view === 'job', showPay: s.view === 'pay', closeJob: () => leave('job'), applyJob: () => set({ view: 'pay', viaJob: true }),
closePay: () => leave('pay')
};
}
}
return Component;
})();
LOGIC['J17-JobDetails'] = (() => {
const FIRST = { t: 'Delivery Boy', w: 'Delivery', area: 'Jayanagar', km: 2, pay: '₹15,000 – ₹20,000', tag: 'New today', img: 'assets/work/delivery-rider.jpg', alt: 'Delivery rider on a scooter', shift: 'D', ft: 'F', extra: 'food', need: 3, exp: "No experience needed", about: "Deliver orders nearby on the shop's scooter. You need a two-wheeler licence and a smartphone." };
class Component extends DCLogic {
renderVals() {
const j = this.props.job || FIRST, fn = !!this.props.onBack;
const get = [j.extra.includes('food') ? 'Food' : '', j.extra.includes('stay') ? 'Stay' : '', j.w === 'Delivery' ? 'Petrol' : ''].filter(Boolean).join(', ') || 'Weekly day off';
return { exp: j.exp || FIRST.exp, shop: j.t === 'Delivery Boy' || j.t === 'Stock Helper', j, fn, link: !fn, onBack: this.props.onBack, onApply: this.props.onApply, tagCls: j.tag === 'New today' ? 'tag good' : 'tag', where: j.area + ', Bengaluru. ' + j.km + ' km from you', time: j.ft === 'P' ? 'Part Time' : 'Full Time', shift: j.shift === 'N' ? '8 PM – 6 AM' : j.ft === 'P' ? '9 AM – 2 PM' : '9 AM – 7 PM', get };
}
}
return Component;
})();
LOGIC['J18-Business'] = (() => {
class Component extends DCLogic {
renderVals() {
const open = !!this.props.open, fn = !!this.props.onBack, self = !!this.props.self;
return { open, hidden: !open, fn, link: !fn, self, onBack: this.props.onBack, backTo: open ? 'J35-Interview.dc.html' : 'J17-JobDetails.dc.html', sign: open ? 'Fresh Basket Store' : 'Name opens later', signSize: open ? '25px' : '20px', signLabel: open ? 'Drawing of a shop with the name Fresh Basket Store' : 'Drawing of a shop. The name is hidden for now', title: open ? 'Fresh Basket Store' : 'A grocery shop', place: open ? '4th Block, Jayanagar, Bengaluru 560011' : 'Jayanagar, Bengaluru', ownerIni: open ? 'PR' : 'P', owner: open ? 'Prakash Rao, owner' : 'Prakash, owner', canApply: !open, met: open && !self };
}
}
return Component;
})();
LOGIC['J20-Pay499'] = (() => {
// First the job, then one button. The terms, the price and the payment open in a pop-up
const FIRST = { t: 'Delivery Boy', w: 'Delivery', area: 'Jayanagar', km: 2, pay: '₹15,000 – ₹20,000', img: 'assets/work/delivery-rider.jpg', alt: 'Delivery rider on a scooter', shift: 'D', ft: 'F', extra: 'food' };
let AGREED = false; // the terms come one time only
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { view: p.view || '', a: false, b: false, miss: false, law: '' }; }
  renderVals() {
    const j = this.props.job || FIRST, fn = !!this.props.onBack, v = this.state.view, x = j.extra || '', s = this.state;
    const k = (n) => ({ on: s[n], cls: 'tick' + (s[n] ? ' on' : s.miss ? ' miss31' : ''), tap: () => this.setState({ [n]: !s[n] }) });
    return { fn, link: !fn, onBack: this.props.onBack, img: j.img, alt: j.alt || '', name: j.t, pay: j.pay, where: j.area + ', ' + j.km + ' km away', shift: j.shift === 'N' ? '8 PM – 6 AM' : j.ft === 'P' ? '9 AM – 2 PM' : '9 AM – 7 PM',
      get: [x.includes('food') ? 'Food' : '', x.includes('stay') ? 'Stay' : '', j.w === 'Delivery' ? 'Petrol' : ''].filter(Boolean).join(', ') || 'Weekly day off',
      isT: s.law === 'T', isD: s.law === 'D', lawT: () => this.setState({ law: 'T' }), lawD: () => this.setState({ law: 'D' }), lawX: () => this.setState({ law: '' }), sheet: !!v, plan: v === 'plan', more: v === 'rules', agree: v === 'agree', form: v === 'form', read: () => this.setState({ view: 'form' }), both: s.a && s.b, notBoth: !(s.a && s.b), t1: k('a'), t2: k('b'), nudge: () => this.setState({ miss: true }), open: () => this.setState({ view: AGREED ? 'plan' : 'agree' }), toPay: () => { AGREED = true; this.setState({ view: 'plan' }); }, rules: () => this.setState({ view: 'rules' }), shut: () => this.setState({ view: '' }) };
  }
}
return Component;
})();
LOGIC['J22-PayChecking'] = (() => {
// The payment company tells Laboura by itself when the money is in. Most of the time this page shows for a few seconds only
class Component extends DCLogic {
  renderVals() { const slow = !!this.props.slow; return { slow, line: slow ? 'Your bank is taking a little longer. You can close the app.' : 'This takes a few seconds.' }; }
}
return Component;
})();
LOGIC['J31-Applications'] = (() => {
const KIND = ['int', 'int', 'sent', 'int'], CHIPS = [['All', ''], ['Sent', 'sent'], ['Interview', 'int'], ['Results', 'res', 'No results yet']];
class Component extends DCLogic {
state = { on: 0 };
renderVals() {
const pick = CHIPS[this.state.on], o = { chips: CHIPS.map((c, i) => ({ name: c[0], n: KIND.filter((k) => !c[1] || k === c[1]).length, on: i === this.state.on, cls: i === this.state.on ? 'chip on' : 'chip', tap: () => this.setState({ on: i }) })) };
let n = 0;
KIND.forEach((k, i) => { o['a' + i] = !pick[1] || k === pick[1]; if (o['a' + i]) n++; });
return Object.assign(o, { none: n === 0, many: !pick[1] || pick[1] === 'int', noneText: pick[2] || 'Nothing here yet' });
}
}
return Component;
})();
LOGIC['J33-ApplicationStatus'] = (() => {
// Like tracking an order: applied, accepted, interview booked, result
class Component extends DCLogic {
  renderVals() { const s = this.props.stage || 'yes'; return { sent: s === 'sent', yes: s === 'yes', booked: s === 'booked', canStop: s !== 'booked' }; }
}
return Component;
})();
LOGIC['J34-PickTime'] = (() => {
// The business gives up to 3 times. A time when the person already has an interview cannot be picked
const TIMES = [['Saturday, 2 Jan', '11:00 AM'], ['Monday, 4 Jan', '4:00 PM', 'You have another interview then'], ['Tuesday, 5 Jan', '10:00 AM']];
const WHY = ['I found better pay', 'It is too far', 'I applied by mistake', 'Something else'];
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { at: 0, why: 0, sheet: p.view === 'no' }; }
  renderVals() {
    const s = this.state, set = (o) => () => this.setState(o);
    return { times: TIMES.map((t, i) => ({ day: t[0], time: t[1], why: t[2] || '', on: i === s.at, cls: 'time23' + (i === s.at ? ' on' : '') + (t[2] ? ' off' : ''), dot: 'radio' + (i === s.at ? ' on' : ''), tap: t[2] ? () => {} : set({ at: i }) })),
      whys: WHY.map((t, i) => ({ t, on: i === s.why, dot: 'radio' + (i === s.why ? ' on' : ''), tap: set({ why: i }) })), sheet: s.sheet, no: set({ sheet: true }), shut: set({ sheet: false }) };
  }
}
return Component;
})();
LOGIC['J34b-MyFreeTime'] = (() => {
const DAYS = ['Mon, 4 Jan', 'Tue, 5 Jan', 'Wed, 6 Jan', 'Thu, 7 Jan'];
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { on: { '0a': 1, '1b': 1 } }; }
  renderVals() {
    const on = this.state.on, tap = (k) => () => this.setState({ on: Object.assign({}, on, { [k]: on[k] ? 0 : 1 }) });
    return { days: DAYS.map((day, i) => { const o = { day }; for (const c of 'abc') { o[c] = on[i + c] ? 'on' : ''; o[c + 'o'] = !!on[i + c]; o[c + 't'] = tap(i + c); } return o; }) };
  }
}
return Component;
})();
LOGIC['J35b-Call'] = (() => {
// Both phones ring from a Laboura number. Nobody sees the other number
let ASKED = false; // about recording, one time only
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { on: ASKED || p.view === 'on' }; }
  renderVals() { const biz = this.props.side === 'biz'; return { ask: !this.state.on, on: this.state.on, go: () => { ASKED = true; this.setState({ on: true }); }, biz, js: !biz, ini: biz ? 'SP' : 'PR', name: biz ? 'Sanketh Prasad' : 'Prakash Rao', sub: biz ? 'Delivery Boy' : 'Fresh Basket Store' }; }
}
return Component;
})();
LOGIC['J45-Profile'] = (() => {
class Component extends DCLogic {
state = { on: false };
renderVals() {
return { on: this.state.on, see: () => this.setState({ on: true }), close: () => this.setState({ on: false }) };
}
}
return Component;
})();
LOGIC['J46-EditProfile'] = (() => {
const yrs = (n) => n === 0 ? 'new' : n === 1 ? '1 year' : n === 10 ? '10+ years' : n + ' years';
class Component extends DCLogic {
state = { page: '', on: { Delivery: 1 }, own: [], langs: ['Kannada', 'Hindi', 'English'], km: 10, area: 'Jayanagar, Bengaluru', v: 15, sh: 'Day', time: 'Full time', saved: '' };
renderVals() {
const s = this.state, open = (page) => () => this.setState({ page, saved: '' }), done = (o, saved) => this.setState(Object.assign({}, o, { page: '', saved }));
return {
work: Object.keys(s.on).map((k) => k + ', ' + yrs(s.on[k])).join('. ') || 'Add your work', area: s.area.split(',')[0] + ', up to ' + s.km + ' km', pay: '₹' + Math.round(s.v * 1000).toLocaleString('en-IN') + ' a month', shift: (s.sh === 'Any' ? 'Any shift' : s.sh + ' shift') + ', ' + s.time.toLowerCase(), langs: s.langs.join(', ') || 'Add languages',
goWork: open('work'), goArea: open('area'), goPay: open('pay'), back: () => this.setState({ page: '' }), saved: s.saved,
pWork: s.page === 'work', pArea: s.page === 'area', pPay: s.page === 'pay', on: s.on, own: s.own, langList: s.langs, km: s.km, place: s.area, v: s.v, sh: s.sh, time: s.time,
doneWork: (r) => done(r, 'Work and languages saved'), doneArea: (r) => done(r, 'Area saved'), donePay: (r) => done({ v: r.pay, sh: r.shift, time: r.time }, 'Pay and shift saved')
};
}
}
return Component;
})();
LOGIC['J48-Notifications'] = (() => {
class Component extends DCLogic {
state = { fresh: true };
renderVals() {
return { fresh: this.state.fresh, dNew: 'nd', dOld: '', read: () => this.setState({ fresh: false }), readText: this.state.fresh ? 'Mark all read' : 'All read' };
}
}
return Component;
})();
LOGIC['J49-Settings'] = (() => {
class Component extends DCLogic {
state = { finger: true };
renderVals() {
const o = {};
Object.keys(this.state).forEach((k) => { const on = this.state[k]; o[k] = { on, cls: on ? 'sw on' : 'sw', tap: () => this.setState({ [k]: !on }) }; });
return o;
}
}
return Component;
})();
LOGIC['J52-MoneyBackAccount'] = (() => {
class Component extends DCLogic {
state = { upi: true, id: '', name: 'Sanketh Prasad' };
renderVals() {
const s = this.state;
return { upi: s.upi, bank: !s.upi, upiCls: s.upi ? 'on' : '', bankCls: s.upi ? '' : 'on', setUpi: () => this.setState({ upi: true }), setBank: () => this.setState({ upi: false }), id: s.id, onId: (e) => this.setState({ id: e.target.value }), name: s.name, onName: (e) => this.setState({ name: e.target.value }), kind: s.upi ? 'UPI ID' : 'Bank account', big: s.upi ? s.id || 'yourname@bank' : 'Your bank account' };
}
}
return Component;
})();
LOGIC['L01-DataNotice'] = (() => {
class Component extends DCLogic {
  renderVals() { const fn = !!this.props.onBack; return { fn, link: !fn, onBack: this.props.onBack }; }
}
return Component;
})();
LOGIC['L02-JobTerms'] = (() => {
class Component extends DCLogic {
  renderVals() { const fn = !!this.props.onBack; return { fn, link: !fn, onBack: this.props.onBack }; }
}
return Component;
})();
LOGIC['L03-BusinessAgreement'] = (() => {
class Component extends DCLogic {
  renderVals() { const fn = !!this.props.onBack; return { fn, link: !fn, onBack: this.props.onBack }; }
}
return Component;
})();
LOGIC['R18-Notifications'] = (() => {
class Component extends DCLogic {
state = { fresh: true };
renderVals() {
return { fresh: this.state.fresh, dNew: 'nd', dOld: '', read: () => this.setState({ fresh: false }), readText: this.state.fresh ? 'Mark all read' : 'All read' };
}
}
return Component;
})();
LOGIC['S04b-YourData'] = (() => {
class Component extends DCLogic {
  state = { biz: false, law: false };
  renderVals() { const b = this.state.biz; return { law: this.state.law, read: () => this.setState({ law: true }), shut: () => this.setState({ law: false }), me: !b, biz: b, c1: b ? '' : 'on', c2: b ? 'on' : '', seeMe: () => this.setState({ biz: false }), seeBiz: () => this.setState({ biz: true }) }; }
}
return Component;
})();
LOGIC['S07-WelcomeBack'] = (() => {
// The code was right and the number is already with us, from a call or a visit. Nothing is asked twice
class Component extends DCLogic {
  constructor(p) { super(p); this.state = { ask: !!p.ask }; }
  renderVals() { const staff = this.props.kind === 'staff'; return { staff, job: !staff, ask: this.state.ask, notMe: () => this.setState({ ask: true }), no: () => this.setState({ ask: false }) }; }
}
return Component;
})();
LOGIC['S08-WhoAreYou'] = (() => {
// A wallet with three empty Laboura cards. Tap one and it comes up. Continue, or pull the card out, and sign-up starts.
const GO = { job: 'J01-AboutYou.dc.html', staff: 'B01-AboutYou.dc.html', refer: 'R01-HowYouEarn.dc.html' };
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
return Component;
})();
