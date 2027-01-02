// The transformer: when something is tapped, the page folds into it and the next page unfolds out of it.
const Morph = (() => {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const spring = 'cubic-bezier(.16,1.06,.3,1)', pullIn = 'cubic-bezier(.6,0,.85,.35)';
  let tap = null, stop = null, weak = 0; // weak: how often this phone was too slow for all the plates
  function measure(time) { let n = 0; const t0 = performance.now(); (function f() { n++; const t = performance.now() - t0; if (t < time) requestAnimationFrame(f); else if (t / n > 45) weak++; })(); }
  const local = (r) => { const s = stage.getBoundingClientRect(), k = s.width / 390 || 1; return { x: (r.left - s.left) / k, y: (r.top - s.top) / k, w: r.width / k, h: r.height / k }; };
  addEventListener('pointerdown', (e) => {
    const el = e.target.closest && e.target.closest('#stage a, #stage button, #stage label'); if (!el) return;
    tap = { el, r: local(el.getBoundingClientRect()), t: performance.now() };
  }, true);

  // The pieces of a page that can move one by one: cards, fields, tiles, buttons
  const BOX = '.panel, .body, .foot, .grid2, .grid3, .grid4, .wrapfit, .app';
  function pieces(page, keepTop, keepTabs) {
    const out = [], tall = stage.clientHeight || 844;
    const walk = (box, deep) => {
      for (const c of box.children) {
        if (out.length > 22) return;
        const st = getComputedStyle(c); if (st.display === 'none' || st.visibility === 'hidden' || c.matches('.morn, svg.land, .scrim')) continue;
        const r = local(c.getBoundingClientRect()); if (r.h < 2 || r.w < 2 || r.y > tall || r.y + r.h < 0) continue;
        if (keepTop && c.matches('.wiz8') || keepTabs && c.matches('.tabs')) continue;
        const inside = tap && c.contains(tap.el) && c !== tap.el;
        if (deep < 5 && (c.matches(BOX) || inside || (r.h > 330 && c.children.length > 2 && !c.matches('.deep8, .sky8')))) walk(c, deep + 1);
        else out.push({ el: c, r });
      }
    };
    const app = page.querySelector('.app'); if (app) walk(app, 0);
    return out;
  }
  // Steel-blue plates that turn over and lock together into a white card
  function plates(layer, to, from, time, wait, folding) {
    const cols = weak > 1 ? 2 : 3, rows = Math.max(1, Math.min(weak > 1 ? 2 : 6, Math.round(to.h / 105))), w = to.w / cols, h = to.h / rows, R = '26px', all = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const p = document.createElement('i'), cx = to.x + (x + .5) * w, cy = to.y + (y + .5) * h, dx = from.x + from.w / 2 - cx, dy = from.y + from.h / 2 - cy, far = Math.hypot(dx, dy);
      p.style.cssText = `left:${to.x + x * w - .4}px;top:${to.y + y * h - .4}px;width:${w + .8}px;height:${h + .8}px;border-radius:${!x && !y ? R : 0} ${x === cols - 1 && !y ? R : 0} ${x === cols - 1 && y === rows - 1 ? R : 0} ${!x && y === rows - 1 ? R : 0}`;
      const turn = (x + y) % 2 ? 'rotateX(' + (dy > 0 ? 165 : -165) + 'deg)' : 'rotateY(' + (x < 1 ? -165 : 165) + 'deg)';
      const small = { transform: `perspective(800px) translate3d(${dx}px,${dy}px,0) ${turn} scale(.16)`, backgroundColor: '#0B4FD8', opacity: 0 }, mid = { transform: `perspective(800px) translate3d(${dx * .34}px,${dy * .34}px,60px) ${turn.replace(/165/, '70')} scale(.82)`, backgroundColor: '#3F7BF0', opacity: 1, offset: .5 }, flat = { transform: 'perspective(800px) translate3d(0,0,0) rotateX(0deg) scale(1)', backgroundColor: '#fff', opacity: 1 };
      layer.appendChild(p);
      all.push(p.animate(folding ? [flat, mid, small] : [small, mid, flat], { duration: time, delay: wait + Math.min(150, far * .28) * (folding ? .5 : 1), easing: folding ? 'ease-in' : spring, fill: 'both' }));
    }
    return all;
  }
  // Lights that jump from the tapped thing to the shape on top. They are blue on white and white on blue
  function sparks(layer, from, to, edge, n, time) {
    const c = document.createElement('canvas'), H = Math.round(stage.clientHeight || 844); c.width = 390; c.height = H; layer.appendChild(c); const g = c.getContext('2d'), t0 = performance.now();
    const all = Array.from({ length: n }, () => ({ x: from.x + Math.random() * from.w, y: from.y + Math.random() * from.h, a: to.x + (Math.random() - .5) * 90, b: to.y + (Math.random() - .5) * 90, w: Math.random() * .35, s: (Math.random() - .5) * 170, r: .45 + Math.random() * .75 }));
    (function step(now) {
      if (!c.isConnected) return; const T = (now - t0) / time; g.clearRect(0, 0, 390, H);
      for (const p of all) { const u = Math.max(0, Math.min(1, (T - p.w) / .65)); if (u <= 0 || u >= 1) continue; const e = u * u * (3 - 2 * u), y = p.y + (p.b - p.y) * e; g.globalAlpha = Math.sin(Math.PI * u) ** .5; g.fillStyle = y < edge ? '#fff' : '#0B4FD8'; g.beginPath(); g.arc(p.x + (p.a - p.x) * e + Math.sin(Math.PI * u) * p.s, y, p.r, 0, 6.3); g.fill(); }
      if (T < 1.05) requestAnimationFrame(step); else c.remove();
    })(t0);
  }
  const layerOn = () => { const l = document.createElement('div'); l.className = 'plates8'; l.setAttribute('aria-hidden', 'true'); stage.appendChild(l); return l; };

  // Called with the old page and the new page. Says if it will do the change
  function run(old, now, flows) {
    if (stop) stop();
    const me = tap; tap = null;
    if (!me || !old || calm.matches || performance.now() - me.t > (old.querySelector('.wal8') ? 60000 : 1200) || !old.contains(me.el) || typeof old.animate !== 'function') return false;
    tap = me; const signup = flows || now.querySelector('.panel, .sky8'), halves = old.querySelector('.wal8'), OUT = halves ? 470 : signup ? 330 : 190, IN = signup ? 620 : 340, from = me.r, cx = from.x + from.w / 2, cy = from.y + from.h / 2;
    const bar = !!(old.querySelector('.tabs') && now.querySelector('.tabs')), out = pieces(old, flows, bar), panelOld = [...old.querySelectorAll('.panel')].pop(), a = panelOld && local(panelOld.getBoundingClientRect());
    old.classList.add('gone8'); if (flows) old.classList.add('top8'); if (bar) old.classList.add('bar8'); now.classList.add('come8');
    const foot = now.querySelector('.foot'), end = foot ? local(foot.getBoundingClientRect()).y + 26 : 9999;
    const panel = [...now.querySelectorAll('.panel')].pop(), b = panel && local(panel.getBoundingClientRect()), fresh = pieces(now, flows || !!halves, bar), layer = layerOn(), air = layerOn(), kept = [], LOCK = OUT + IN * .74;
    tap = null;
    const at = (r) => `translate3d(${cx - r.x - r.w / 2}px,${cy - r.y - r.h / 2}px,0)`;
    const whole = (r) => r.w > 380 && r.h > 560, disc = (r, size) => `circle(${size}px at ${cx - r.x}px ${cy - r.y}px)`;
    // the choose page: the picked card flies out of the wallet, turns over and becomes the lights of the next page
    if (halves) {
      const head = now.querySelector('.wiz8, .deep8'), H = stage.clientHeight || 844, e = head ? local(head.getBoundingClientRect()) : { y: 0, h: 0 }, hb = e.y + e.h, live = now.querySelector('.live9'), T = live && local(live.getBoundingClientRect()), s9 = now.querySelector('.spot9'), sr = s9 && local(s9.getBoundingClientRect()), mid = sr ? { x: sr.x + sr.w / 2, y: sr.y + sr.h / 2 } : { x: 195, y: 150 }, veil = document.createElement('div'); veil.className = 'veil9'; layer.appendChild(veil);
      veil.animate([{ clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1 }, { clipPath: `inset(0px 0px ${H - hb}px 0px round 0px 0px 34px 34px)`, opacity: 1, offset: .75 }, { clipPath: `inset(0px 0px ${H - hb}px 0px round 0px 0px 34px 34px)`, opacity: 0 }], { duration: OUT + 130, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'both' });
      const sel = { job: '.c1', staff: '.c2', refer: '.c3' }[halves.dataset.sel];
      halves.querySelectorAll('.cd9').forEach((c, i) => {
        const r = local(c.getBoundingClientRect()), now1 = getComputedStyle(c).transform, base = now1 === 'none' ? '' : now1 + ' ';
        // it moves up and is the card of the next page
        if (c.matches(sel) && T) c.animate([{ transform: 'translate3d(0,0,0) ' + base, clipPath: 'inset(0 0 0 0 round 26px)', zIndex: 9, opacity: 1 }, { transform: 'translate3d(0,-26px,0) scale(1.03) ' + base, clipPath: 'inset(0 0 0 0 round 26px)', offset: .3, opacity: 1, easing: 'cubic-bezier(.5,0,.2,1)' }, { transform: `translate3d(0,${T.y - r.y}px,0)`, clipPath: `inset(0 0 ${Math.max(0, r.h - T.h)}px 0 round 24px)`, offset: .86, opacity: 1, zIndex: 9 }, { transform: `translate3d(0,${T.y - r.y}px,0)`, clipPath: `inset(0 0 ${Math.max(0, r.h - T.h)}px 0 round 24px)`, opacity: 0, zIndex: 9 }], { duration: OUT + 190, fill: 'both' });
        else if (c.matches(sel)) c.animate([{ transform: 'translate3d(0,0,0) ' + base, zIndex: 9 }, { transform: 'translate3d(0,-70px,0) scale(1.03) ' + base, offset: .3, opacity: 1, easing: 'cubic-bezier(.5,0,.3,1)' }, { transform: `translate3d(${mid.x - r.x - r.w / 2}px,${mid.y - r.y - r.h / 2}px,0) perspective(900px) rotateY(540deg) scale(.16) ` + base, opacity: 0 }], { duration: OUT + 180, fill: 'both' });
        else c.animate([{ transform: 'translate3d(0,0,0) ' + base }, { transform: 'translate3d(0,420px,0) ' + base }], { duration: OUT - 60, delay: i * 30, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'both' });
      });
      const t9 = halves.querySelector('.top9'); if (t9) t9.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-26px)' }], { duration: 190, fill: 'both' });
      halves.querySelector('.pocket9').animate([{ transform: 'none' }, { transform: 'translateY(320px)' }], { duration: OUT - 20, delay: 40, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'both' });
    }
    // the old page folds into the tapped thing
    (halves ? [] : out).forEach((p, i) => {
      if (p.el === me.el) return;
      if (whole(p.r)) { p.el.animate([{ clipPath: disc(p.r, 950) }, { clipPath: disc(p.r, 0) }], { duration: OUT + 130, easing: 'ease-in', fill: 'both' }); return; }
      const far = Math.hypot(cx - p.r.x - p.r.w / 2, cy - p.r.y - p.r.h / 2), turn = i % 2 ? 'rotateX(' + (p.r.y > cy ? 100 : -100) + 'deg)' : 'rotateY(' + (i % 4 ? 100 : -100) + 'deg)';
      p.el.animate([{ transform: 'perspective(800px) translate3d(0,0,0)', opacity: 1 }, { opacity: 1, offset: .6 }, { transform: `perspective(800px) ${at(p.r)} ${turn} scale(.12)`, opacity: 0 }], { duration: OUT, delay: Math.min(70, far * .12), easing: pullIn, fill: 'both' });
    });
    if (a && signup) { const h = Math.min(a.h, (stage.clientHeight || 844) - a.y); plates(layer, { x: a.x, y: a.y, w: a.w, h }, from, OUT + 40, 0, true); }
    // the tapped thing takes them in, glows and lets go
    if (!halves) me.el.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.94)', opacity: 1, offset: .35 }, { transform: 'scale(1.05)', opacity: 1, filter: 'brightness(1.25)', offset: .75 }, { transform: 'scale(.98)', opacity: 0 }], { duration: OUT + 190, easing: 'ease-out', fill: 'both' });
    // the new page unfolds out of it
    if (b && signup ) plates(layer, { x: b.x, y: b.y, w: b.w, h: Math.max(120, Math.min(b.h, (stage.clientHeight || 844) - b.y + 30, end - b.y)) }, from, IN, OUT - 60, false);
    fresh.forEach((p, i) => {
      if (whole(p.r)) { p.el.animate([{ clipPath: disc(p.r, 0) }, { clipPath: disc(p.r, 950) }], { duration: IN + 240, delay: OUT - 150, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'both' }); return; }
      const same = Math.abs(p.r.x - from.x) < 8 && Math.abs(p.r.y - from.y) < 14 && Math.abs(p.r.w - from.w) < 12;
      if (same) { p.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: OUT + 30, fill: 'both' }); return; }
      const onPanel = panel && panel.contains(p.el), turn = i % 2 ? 'rotateX(-88deg)' : 'rotateY(' + (i % 4 ? 88 : -88) + 'deg)';
      p.el.animate(onPanel ? [{ transform: 'perspective(800px) translate3d(0,16px,0) rotateX(-82deg)', opacity: 0 }, { opacity: 1, offset: .4 }, { transform: 'perspective(800px) translate3d(0,0,0) rotateX(0deg)', opacity: 1 }] : [{ transform: `perspective(800px) ${at(p.r)} ${turn} scale(.14)`, opacity: 0 }, { opacity: 1, offset: .3 }, { transform: 'perspective(800px) translate3d(0,0,0) rotateX(0deg) scale(1)', opacity: 1 }], { duration: onPanel ? 340 : IN, delay: (onPanel && signup ? LOCK : OUT - 40) + Math.min(9, i) * 24, easing: spring, fill: 'both' });
    });
    const head = now.querySelector('.wiz8'), s9 = now.querySelector('.spot9'), sr = s9 && local(s9.getBoundingClientRect()), mid = sr && { x: sr.x + sr.w / 2, y: sr.y + sr.h / 2 };
    if (head && mid) { const e = local(head.getBoundingClientRect()); sparks(air, from, mid, e.y + e.h - 20, weak > 1 ? 50 : 190, OUT + IN + 60); kept.push(setTimeout(() => Dots.kick(.7), OUT + IN * .75)); }
    measure(OUT + IN);
    const mine = stop = () => {
      if (stop !== mine) return; stop = null; kept.forEach(clearTimeout); old.remove(); layer.remove(); air.remove(); now.classList.remove('come8', 'lock8');
      now.getAnimations({ subtree: true }).forEach((x) => { if (!(x instanceof CSSAnimation) && !(x instanceof CSSTransition)) x.cancel(); });
    };
    // the plates are locked: the real card takes their place
    kept.push(setTimeout(() => { now.classList.add('lock8'); layer.classList.add('done8'); }, LOCK + 30), setTimeout(() => old.remove(), halves ? 660 : OUT + 200), setTimeout(mine, OUT + IN + 480));
    return true;
  }

  // A page that opens over this one (a job, a person) grows out of the tapped card
  let hosts = 0;
  function over() {
    const all = scr.querySelectorAll('.host'), n = all.length, me = tap; if (n > hosts && me && !calm.matches && performance.now() - me.t < 1200) {
      const h = all[n - 1], H = stage.clientHeight || 844, f = me.el.closest('article, .card') || me.el, r = f.isConnected ? local(f.getBoundingClientRect()) : me.r, i = (v) => Math.max(0, v);
      h.style.animation = 'none';
      h.animate([{ clipPath: `inset(${i(r.y)}px ${i(390 - r.x - r.w)}px ${i(H - r.y - r.h)}px ${i(r.x)}px round 26px)`, transform: 'perspective(900px) rotateX(-14deg) scale(.96)', opacity: .4 }, { opacity: 1, offset: .3 }, { clipPath: 'inset(0px 0px 0px 0px round 0px)', transform: 'perspective(900px) rotateX(0deg) scale(1)', opacity: 1 }], { duration: 420, easing: spring });
    }
    hosts = n;
  }

  // Every tap and every letter sends lights to the top, and the shape answers
  function react(el, much) {
    if (calm.matches || !scr) return; const head = scr.querySelector('.wiz8'), mid = Dots.where(); if (!head || !mid || !head.isConnected) return;
    const e = local(head.getBoundingClientRect()); if (e.y + e.h < 120) return;
    const r = local(el.getBoundingClientRect()), l = layerOn(); sparks(l, r, mid, e.y + e.h - 20, much, 620); setTimeout(() => l.remove(), 720); setTimeout(() => Dots.kick(much > 20 ? .8 : .4), 380);
  }
  stage.addEventListener('click', (e) => {
    const el = e.target.closest('a, button, label'); if (!el || el.closest('.sky8')) return;
    const lit = el.dataset.lit, was = here; if (el.localName !== 'a') { const r = el; setTimeout(() => { if (here === was && scr.contains(r)) react(r, 70); }, 0); }
    if (lit && el.localName !== 'a') Dots.lit(lit);
  }, true);
  stage.addEventListener('input', (e) => {
    if (!e.target.closest('.wiz8 ~ *')) return; react(e.target, 26);
    const otp = e.target.closest('.otp'); if (otp) Dots.lit([...otp.querySelectorAll('input')].every((x) => x.value) ? 'open' : 'lock');
  });

  return { run, over };
})();
