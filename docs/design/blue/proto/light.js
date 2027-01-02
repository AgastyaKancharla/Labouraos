// Living light: fine points that lie on a real 3D form, so close together that it looks solid. They flow into the next form from page to page.
// A page asks for a form with <canvas class="dots8" data-shape="lock">, and <i class="spot9"> says where it stands.
const Dots = (() => {
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), N = (navigator.hardwareConcurrency || 4) < 6 ? 56000 : 80000, FINE = Math.sqrt(80000 / N), FLY = 1250, still = () => calm.matches || look.freeze;
  let cv = null, gl = null, pr = null, U = {}, bufs = [], raf = 0, over = '', shape = '', began = 0, hit = -9999, power = 0, shake = 0, spin = 0, spot = null, yaw = 0, pull = 0, grab = null, seen = 0, bad = false, before = 0;
  let late = 0, last = 0;
  const flat = () => { bad = true; document.documentElement.classList.add('flat9'); show(); };
  const show = () => { const s = cv && (cv.closest('.lit9') || cv.parentNode).querySelector('.spot9 img'), n = over || cv && cv.dataset.shape; if (s && n) { const u = 'assets/dots/' + n + '.webp'; if (!s.src.endsWith(u)) s.src = u; } };
  const made = {}; let pic = null, stock = null;
  const VS = `attribute vec4 p0,p1,q0,q1,c0,c1;uniform vec2 size,mid;uniform float k0,k1,R,T,yaw,pitch,dpr,beat,time,fly;varying vec3 col;varying float al;
vec3 turn(vec3 p,float a,float b){float c=cos(a),s=sin(a);p=vec3(p.x*c+p.z*s,p.y,-p.x*s+p.z*c);c=cos(b);s=sin(b);return vec3(p.x,p.y*c-p.z*s,p.y*s+p.z*c);}
void main(){float r=p1.w/32000.,r2=fract(r*57.31),r3=fract(r*913.7);
float u=clamp((T-r2*.42)/.58,0.,1.);float e=u*u*(3.-2.*u);e=mix(e,e*e*(3.-2.*e),.5);float air=sin(3.14159*u);
vec3 a=p0.xyz/16000.,b=p1.xyz/16000.;vec3 p=mix(a,b,e);float an=r*6.283+u*2.6;
p+=air*vec3(cos(an)*(.35+r3*.5),sin(an)*(.3+r2*.4)+.12,sin(an*1.3)*.5);
vec3 n=normalize(mix(q0.xyz,q1.xyz,e)+vec3(0.,0.,.001));float ao=mix(q0.w,q1.w,e)/127.;
float loose=step(.9988,r3);p+=n*loose*(.03+.16*fract(r2*7.+time*.06))*(1.-air);
p*=1.+beat*(.05+.16*r2);
vec3 w=turn(p,yaw,pitch),m=turn(n,yaw,pitch);
float per=1./(1.-w.z*.16);vec2 s=mid+w.xy*vec2(1.,-1.)*R*per;
gl_Position=vec4(s/size*2.-1.,-w.z*.3,1.);gl_Position.y*=-1.;
vec3 L=normalize(vec3(-.42+.3*sin(time*.5),.62,1.));float d=max(dot(m,L),0.),k=max(dot(m,vec3(0.,0.,1.)),0.);
vec4 cm=mix(c0,c1,e);vec3 base=cm.rgb/255.;float lit=cm.a/255.;
vec3 shade=base*vec3(.16,.27,.62)+vec3(0.,.015,.06);vec3 c=mix(shade,base*1.05,clamp(d*1.12+.06,0.,1.)*(.42+.58*ao));
float sp=pow(max(dot(reflect(-L,m),vec3(0.,0.,1.)),0.),26.);c+=sp*.5*ao;c+=vec3(.25,.5,1.)*pow(1.-k,3.)*.5*ao;
c=mix(base*1.04,c,lit);c=mix(c,vec3(.72,.86,1.),air*.45);c=mix(c,vec3(.75,.88,1.),loose);
col=c;al=mix(1.,.85,air)*mix(1.,.55,loose);
float back=step(m.z,-.12)*lit*(1.-air)*(1.-loose);if(back>.5){gl_Position=vec4(2.,2.,2.,1.);}
gl_PointSize=dpr*mix(R/78.*2.05*per*mix(k0,k1,e),1.0,max(air*.8,loose*.6));}`;
  const FS = `precision mediump float;varying vec3 col;varying float al;void main(){vec2 d=gl_PointCoord-.5;float q=dot(d,d);if(q>.25)discard;gl_FragColor=vec4(col*al,al);}`;
  function start(c) {
    gl = c.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: !!look.keep }); if (!gl) { flat(); return; }
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o)); return o; };
    pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
    U = {}; ['size', 'mid', 'R', 'T', 'yaw', 'pitch', 'dpr', 'beat', 'time', 'fly', 'k0', 'k1'].forEach((n) => { U[n] = gl.getUniformLocation(pr, n); });
    bufs = ['p0', 'p1', 'q0', 'q1', 'c0', 'c1'].map((n) => { const b = gl.createBuffer(), l = gl.getAttribLocation(pr, n), t = n[0] === 'p' ? gl.SHORT : n[0] === 'q' ? gl.BYTE : gl.UNSIGNED_BYTE; gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, N * (n[0] === 'p' ? 8 : 4), gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, t, false, 0, 0); return b; });
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.clearColor(0, 0, 0, 0);
    if (stock) fill(stock.from, stock.to);
  }
  const fill = (a, b) => [a.P, b.P, a.Q, b.Q, a.C, b.C].forEach((d, i) => { gl.bindBuffer(gl.ARRAY_BUFFER, bufs[i]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d); });
  // Points on the left stay on the left, so the whole crowd moves together
  function sorted(s) {
    const n = N, key = new Float32Array(n), at = new Uint32Array(n); for (let i = 0; i < n; i++) { const g = (i % s.n) * 4; key[i] = s.P[g] + (Math.random() - .5) * 9000; at[i] = i; }
    at.sort((a, b) => key[a] - key[b]); const P = new Int16Array(n * 4), Q = new Int8Array(n * 4), C = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) { const g = (at[i] % s.n) * 4, h = i * 4; for (let k = 0; k < 4; k++) { P[h + k] = s.P[g + k]; Q[h + k] = s.Q[g + k]; C[h + k] = s.C[g + k]; } P[h + 3] = Math.random() * 32000; }
    return { P, Q, C, n, k: s.k };
  }
  const work = {}, NEXT = { logo: ['lock', 'me'], lock: ['me', 'boss'], open: ['me', 'boss'], me: ['scooter', 'her'], her: ['scooter'], boss: ['store', 't1'], store: ['spot'], spot: ['rupee', 'cam'], rupee: ['shield', 'sun', 'moon'], cam: ['paper'], scooter: ['spot', 'tools', 'car', 'hat'] };
  function form(name, ms) {
    if (made[name]) return made[name];
    if (name === 'logo') { if (!pic) { pic = new Image(); pic.src = 'assets/emblem.webp'; } if (!pic.complete || !pic.naturalWidth) return null; return (made.logo = sorted(FORMS.picture(pic, N))); }
    const g = work[name] || (work[name] = FORMS.lay(name, N)), end = performance.now() + (ms || 1e9); let r; do { r = g.next(); } while (!r.done && performance.now() < end);
    if (!r.done) return null; delete work[name]; return (made[name] = sorted(r.value));
  }
  const cloud = () => { const P = new Int16Array(N * 4), Q = new Int8Array(N * 4).fill(60), C = new Uint8Array(N * 4).fill(235); for (let i = 0; i < N; i++) { const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * .85; P[i * 4] = Math.cos(a) * r * 16000; P[i * 4 + 1] = Math.sin(a) * r * 14000; P[i * 4 + 2] = (Math.random() - .5) * 16000; } return { P, Q, C, n: N }; };
  function turn(name, now) { const to = form(name, still() ? 0 : shape ? 12 : 26); if (!to) return false; const from = stock ? stock.to : cloud(); stock = { from, to }; fill(from, to); shape = name; began = still() ? now - 9999 : now; spin = now; return true; }
  function measure() { const s = (cv.closest('.lit9') || cv.parentNode).querySelector('.spot9'), c = cv.getBoundingClientRect(), k = (cv.offsetWidth || 390) / (c.width || 390), r = s.getBoundingClientRect(); spot = { x: (r.left - c.left + r.width / 2) * k, y: (r.top - c.top + r.height / 2) * k, r: r.height * k / 2, w: cv.offsetWidth, h: cv.offsetHeight }; }
  function paint(now) {
    if (!spot) return;
    const dpr = Math.min(3, look.dpr || devicePixelRatio || 1) * (innerWidth / 390 > 1.3 || innerWidth < 340 ? 1 : 1), w = Math.round(spot.w * dpr), h = Math.round(spot.h * dpr); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const T = now - began, t = still() ? 1.2 : now / 1000, K = now - hit, flat = shape === 'logo';
    let a = look.freeze ? (flat ? 0 : look.angle ?? -.42) : calm.matches ? (flat ? 0 : -.4) : Math.sin((now - spin) / 1900 - .8) * (flat ? .3 : .5);
    if (shape === 'rupee' && !still()) { const q = ((now - spin) % 5600) / 1700; if (T > 1700 && q < 1) a += (q < .5 ? 2 * q * q : 1 - 2 * (1 - q) * (1 - q)) * Math.PI * 2; }
    if (!grab) pull *= .94; if (shake > now) a += Math.sin((shake - now) / 30) * .5 * (shake - now) / 800;
    gl.uniform2f(U.size, spot.w, spot.h); gl.uniform2f(U.mid, spot.x, spot.y + (still() ? 0 : Math.sin(t * 1.1) * 2)); gl.uniform1f(U.R, spot.r * .97); gl.uniform1f(U.T, Math.min(1, T / FLY)); gl.uniform1f(U.yaw, a + pull); gl.uniform1f(U.pitch, flat ? 0 : .16); gl.uniform1f(U.dpr, dpr); gl.uniform1f(U.time, t); gl.uniform1f(U.k0, (stock.from.k || 1) * FINE); gl.uniform1f(U.k1, (stock.to.k || 1) * FINE);
    gl.uniform1f(U.beat, still() || K > 900 ? 0 : power * Math.exp(-K / 230) * Math.sin(K / 70)); gl.drawArrays(gl.POINTS, 0, N);
  }
  function frame(now) {
    raf = 0; if (!cv || !cv.isConnected || bad) { if (!bad) cv = null; return; }
    // too slow for this phone: the same forms as still pictures
    if (last && now - last < 900 && !window.keepLight) { if (now - last > 95) { if (++late > 14) { flat(); return; } } else if (late) late -= .5; } last = now;
    if (!gl) start(cv); if (bad) return;
    const want = over || cv.dataset.shape; if (want !== shape && (now - began > 620 || !shape)) turn(want, now);
    if (shape && stock) { if (now - seen > 300) { measure(); seen = now; } const rest = now - began > 2200 && !grab && now - hit > 1000 && shape !== 'rupee'; if (!rest || now - before > 30) { paint(now); before = now; } }
    if (shape && now - began > 1500) { const n = (NEXT[shape] || []).find((q) => !made[q]); if (n) form(n, 5); }
    if (!calm.matches || !shape) raf = requestAnimationFrame(frame);
  }
  addEventListener('pointerdown', (e) => { if (cv && cv.isConnected && e.target.closest && e.target.closest('.wiz8') && !e.target.closest('a,button')) grab = { x: e.clientX, p: pull }; }, { passive: true });
  addEventListener('pointermove', (e) => { if (grab) pull = grab.p + (e.clientX - grab.x) / 70; }, { passive: true });
  ['pointerup', 'pointercancel'].forEach((n) => addEventListener(n, () => { grab = null; }, { passive: true }));
  function look(host) {
    const all = host.querySelectorAll('canvas.dots8'), c = all[all.length - 1] || null;
    if (c && c !== cv) { over = ''; gl = null; seen = 0; if (c.dataset.mood === 'no' && !calm.matches) shake = performance.now() + 1100; }
    cv = c; if (bad) { show(); return; } if (cv && !raf) { before = 0; raf = requestAnimationFrame(frame); }
  }
  look.lit = (n) => { over = n; if (bad) { show(); return; } if (!raf && cv) raf = requestAnimationFrame(frame); };
  look.kick = (p) => { hit = performance.now(); power = p; };
  look.where = () => cv && spot && !bad ? { x: spot.x, y: spot.y } : null;
  look.now = () => null; look.seed = () => {}; look.form = form; look.still = (name, c, dpr) => { look.freeze = true; look.keep = true; look.dpr = dpr; cv = c; gl = null; start(c); turn(name, 99999); measure(); paint(99999); };
  return look;
})();
