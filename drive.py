"""Presses, types and looks at the virtual phone, and keeps a list of every button seen and pressed."""
import json, os, re, subprocess, time, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
OUT = os.environ['OUT']; ROOT = os.environ['ROOT']; PKG = 'com.laboura.app'
BOOK = f'{ROOT}/buttons.json'
book = json.load(open(BOOK)) if os.path.exists(BOOK) else {}
shots = 0

def alive():
    try: return subprocess.run(['adb', 'shell', 'echo', 'ok'], capture_output=True, timeout=15).stdout.strip() == b'ok'
    except subprocess.TimeoutExpired: return False

def revive():
    global U2
    print('  !! the phone does not answer'); subprocess.run(['adb', 'reconnect', 'offline'], capture_output=True); time.sleep(8)
    if not alive(): print(subprocess.run(['bash', f'{ROOT}/steps/phone.sh'], capture_output=True, timeout=400).stdout.decode())
    try: import uiautomator2; U2 = uiautomator2.connect(); U2.dump_hierarchy()
    except Exception as e: U2 = None; print('  slow reading:', str(e)[:100])

def adb(*a, raw=False, t=60):
    try: r = subprocess.run(['adb', *a], capture_output=True, timeout=t)
    except subprocess.TimeoutExpired: r = None
    if r is None or b'offline' in r.stderr or b'no devices' in r.stderr or b'not found' in r.stderr and b'device' in r.stderr:
        revive(); r = subprocess.run(['adb', *a], capture_output=True, timeout=t)
    return r.stdout if raw else r.stdout.decode('utf8', 'replace')

def office(act, **q):
    url = f'http://localhost:4000/{act}?' + urllib.parse.urlencode(q)
    try: body = urllib.request.urlopen(url, timeout=60).read()
    except urllib.error.HTTPError as e: body = e.read()
    out = json.loads(body); print(f'  office {act} {q} -> {str(out)[:300]}'); return out

LANG = os.environ.get('SPEAK', 'en')  # en, hi, kn: the words on the screen are read back into English, so the same steps work in every language
_words, _alts, _slots, _back, NOT_TRANSLATED = {}, {}, [], {}, set()
if LANG != 'en':
    c = {'hi': 1, 'kn': 2}[LANG]
    for l in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'words.json'))):
        if not l[c]: continue
        t = re.sub(r'</?b>', '', l[c]); e = re.sub(r'</?b>', '', l[0])
        if '{' not in t: _words.setdefault(t, e); _alts.setdefault(t, set()).add(e)
        else:
            parts = re.split(r'\{(\w+)\}', t); rx, names = '', []
            for i, x in enumerate(parts):
                if i % 2: names.append(x); rx += '(.+?)'
                else: rx += re.escape(x)
            if len(re.sub(r'\W', '', ''.join(parts[0::2]))) > 1: _slots.append((re.compile('^' + rx + '$', re.S), names, e))
    _slots.sort(key=lambda x: -len(x[0].pattern))
def english(t, deep=0):
    if LANG == 'en' or not t or deep > 3: return t
    if t in _back: return _back[t]
    r = _words.get(t)
    if r is None:
        for sep in (' · ', '. ', ': ', ', '):
            if sep in t and deep < 3:
                bits = [english(x, deep + 1) for x in t.split(sep)]
                if all(re.search(r'[\u0900-\u0cff]', x) is None for x in bits): r = sep.join(bits); break
    if r is None and re.match(r'^\S+ \d{1,2} \S+', t):  # a day: "सोम 28 दिसंबर"
        bits = [_words.get(x, x) for x in re.split(r'( |, )', t)]
        if not re.search(r'[\u0900-\u0cff]', ''.join(bits)): r = ''.join(bits)
    if r is None and re.search(r'[\u0900-\u0cff]', t):
        for rx, names, e in _slots:
            m = rx.match(t)
            if m:
                r = e
                for n, v in zip(names, m.groups()): r = r.replace('{' + n + '}', english(v, deep + 1))
                break
    if r is None: r = t
    if deep == 0: _back[t] = r
    return r
FINE = re.compile(r'^(Laboura|WhatsApp|English|Hindi|Kannada|Google Maps|PIN|ID|UPI|UTR|GST|QR|OK|[A-Z]{2}-\d+)$')
def check_words(ns):
    """In Hindi and Kannada: a sentence of the app still in English is written down once."""
    if LANG == 'en': return
    for n in ns:
        t = getattr(n, 'raw', '')
        if n.pkg != PKG or not t or t in NOT_TRANSLATED or n.cls.endswith('EditText') or FINE.match(t): continue
        if not re.search(r'[\u0900-\u0cff]', t) and re.search(r'[A-Za-z]{3}', re.sub(r'Laboura|WhatsApp|Google|AM|PM', '', t)): NOT_TRANSLATED.add(t); print(f'  ?? ENGLISH ON THE SCREEN [{n.id}] "{t[:140]}"')

class N:
    def __init__(s, e, parent):
        a = e.attrib; s.id = a.get('resource-id', '').split('/')[-1]; s.text = a.get('text', ''); s.desc = a.get('content-desc', ''); s.raw = s.text or s.desc
        if a.get('package') == PKG: s.text, s.desc = english(s.text), english(s.desc)
        s.click = a.get('clickable') == 'true'; s.on = a.get('enabled') == 'true'; s.cls = a.get('class', ''); s.pkg = a.get('package', ''); s.scroll = a.get('scrollable') == 'true'
        s.checked = a.get('checked') == 'true'; s.sel = a.get('selected') == 'true'; s.focused = a.get('focused') == 'true'
        s.box = [int(x) for x in re.findall(r'-?\d+', a.get('bounds', '[0,0][0,0]'))]; s.parent = parent; s.kids = []
    @property
    def mid(s): return (s.box[0] + s.box[2]) // 2, (s.box[1] + s.box[3]) // 2
    @property
    def h(s): return s.box[3] - s.box[1]
    def words(s): return ' '.join(x for x in [s.text or s.desc] + [k.words() for k in s.kids] if x).strip()
    def name(s): return s.id or s.desc or s.words()[:50] or '?'

try:
    import uiautomator2; U2 = uiautomator2.connect(); U2.dump_hierarchy()
except Exception as e: U2 = None; print('  slow reading of the screen:', str(e)[:200])
LAST = []

def dump(tries=6):
    global LAST
    for i in range(tries):
        try: x = U2.dump_hierarchy() if U2 else adb('exec-out', 'uiautomator', 'dump', '/dev/tty')
        except Exception as e:
            x = str(e)
            if not alive(): revive(); raise RuntimeError('the phone had to start again')
        m = re.search(r'<hierarchy.*</hierarchy>', x, re.S)
        if m:
            nodes = []
            def walk(e, p):
                n = N(e, p) if e.tag == 'node' else None
                if n:
                    nodes.append(n)
                    if p: p.kids.append(n)
                for c in e: walk(c, n or p)
            walk(ET.fromstring(m.group(0)), None); LAST = nodes; return nodes
        time.sleep(1)
    raise RuntimeError('the phone does not show its screen: ' + x[:200])

def screen(ns=None):
    """The name of the open screen: the last testID of a whole page."""
    ns = ns or dump(); best = None
    for n in ns:
        if n.id and n.pkg == PKG and re.match(r'^[a-z]+\d*[a-z]?-?[a-z0-9-]*$', n.id) and n.box[2] - n.box[0] > W * .55 and n.h > H * .4 and n.id not in ('v2-top', 'content', 'action_bar_root'): best = n.id
    return best or (ns[0].pkg if ns else '?')

def note(ns):
    sc = screen(ns)
    for n in ns:
        if n.click and n.pkg == PKG: book.setdefault(sc, {}).setdefault(n.name(), {'words': n.words()[:80], 'pressed': 0})
    return sc

def save(): json.dump(book, open(BOOK, 'w'), indent=1, ensure_ascii=False)

def shot(name):
    global shots
    shots += 1; p = f'{OUT}/{shots:03d}-{os.environ.get("PART", "")}{name}.png'
    open(p, 'wb').write(adb('exec-out', 'screencap', '-p', raw=True))
    subprocess.run(['python3', '-c', f"from PIL import Image; im=Image.open('{p}').convert('RGB'); im.thumbnail((540,1200)); im.save('{p[:-4]}.jpg', quality=70)"], capture_output=True)
    if os.path.exists(p[:-4] + '.jpg'): os.remove(p)

def match(n, q):
    if LANG != 'en' and n.raw in _alts and any(q.search(a) if isinstance(q, re.Pattern) else q == a for a in _alts[n.raw]): return True
    if isinstance(q, re.Pattern): return bool(q.search(n.id) or q.search(n.text) or q.search(n.desc))
    return q in (n.id, n.text, n.desc)

def best(hit, q):
    # A box that holds the same words as a button is not the button.
    return sorted(hit, key=lambda n: n.id != q and n.cls.endswith('EditText'))

def size(): return [int(x) for x in re.findall(r'(\d+)x(\d+)', adb('shell', 'wm', 'size'))[-1]]
W, H = size()
# A real on-screen keyboard, as on a person's phone (until 26 Dec the test phones hid it).
adb('shell', 'settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1'); adb('shell', 'settings', 'put', 'secure', 'stylus_handwriting_enabled', '0')

def swipe(up=True, part=None):
    part = part or (.45 if H > 1500 else .3)  # never further than what shows between the top and the foot, or a button can be passed unseen
    a, b = int(H * .72), int(H * (.72 - part)); a, b = (a, b) if up else (int(H * .38), int(H * min(.38 + part, .8)))  # on a small phone the blue top reaches a third of the way down
    adb('shell', 'input', 'swipe', str(W // 2), str(a), str(W // 2), str(b), '350'); time.sleep(.5)

def seen(n): return n.h > 4 and n.box[1] < H - 60 and n.box[3] > 90

def find(q, scroll=True, wait=8, must=True):
    end = time.time() + wait
    while True:
        ns = dump(); note(ns); hit = best([n for n in ns if match(n, q) and seen(n)], q)
        if hit:
            n = hit[0]
            if scroll and n.box[3] > H * .95 and n.box[3] - n.box[1] < 70 and n.click:  # only its upper edge shows: bring it up as a person would
                swipe(True, .2); m = best([k for k in dump() if match(k, q) and seen(k)], q); n = m[0] if m else n
            return n
        if time.time() > end: break
        time.sleep(.4)
    if scroll:
        for up in (True, False):
            last = None
            for _ in range(14):
                swipe(up); ns = dump(); note(ns); hit = best([n for n in ns if match(n, q) and seen(n)], q)
                if hit:
                    n = hit[0]
                    if n.box[3] > H * .86 and up: swipe(True, .2); m = best([k for k in dump() if match(k, q) and seen(k)], q); n = m[0] if m else n
                    return n
                sig = [(k.id, k.text, k.box) for k in ns]
                if sig == last: break
                last = sig
    if must: shot('NOT-FOUND'); look(); raise RuntimeError(f'not on the screen: {q!r}, screen {screen()}')
    return None

def press(n):
    p = n
    while p and not p.click: p = p.parent
    if p:
        sc = screen(LAST); book.setdefault(sc, {}).setdefault(p.name(), {'words': p.words()[:80], 'pressed': 0})['pressed'] += 1; save()
    adb('shell', 'input', 'tap', *map(str, n.mid)); time.sleep(.7)

def tap(q, **k): n = find(q, **k); print(f'  tap {q if isinstance(q, str) else q.pattern} "{n.words()[:50]}"'); press(n); return n

def hide_keyboard():
    for key in ('111', '4'):
        if 'mInputShown=true' not in adb('shell', 'dumpsys', 'input_method'): return
        adb('shell', 'input', 'keyevent', key); time.sleep(.6)

KEYS = set()
def under_keyboard(q):
    """A real keyboard is open: the box being typed in must stay in sight above it."""
    m = re.search(r'type=ime[^\n]*?frame=\[(\d+),(\d+)\]\[(\d+),(\d+)\][^\n]*visible=true', adb('shell', 'dumpsys', 'window') or '')
    if not m: return
    top = int(m[2]); k = [n for n in dump() if match(n, q) and n.cls.endswith('EditText')]
    name = q if isinstance(q, str) else re.sub('[^a-z-]', '', q.pattern)[:30]
    if name not in KEYS: KEYS.add(name); shot('kb-' + re.sub('[^a-zA-Z0-9]+', '-', name)); print(f'  keyboard top {top}, box {name} at {k[0].box if k else "?"}')
    if not k or k[0].box[3] > top or not seen(k[0]): print(f'  !! HIDDEN BY THE KEYBOARD: {name}')

def type_(q, text, **k):
    n = find(q, **k); adb('shell', 'input', 'tap', *map(str, n.mid)); time.sleep(.5)
    adb('shell', 'input', 'text', text.replace(' ', '%s').replace("'", "\\'").replace('&', '\\&')); time.sleep(.4)
    under_keyboard(q)
    hide_keyboard()
    print(f'  type {q} "{text}"')
    if isinstance(q, str):
        m = [k for k in dump() if k.id == q]
        if m and '•' not in m[0].text and m[0].text.strip() != text.strip(): shot('TYPED-WRONG'); print(f'  !! TYPED WRONG: the box {q} holds "{m[0].text}"')

def look(ns=None):
    ns = ns or dump(); check_words(ns); print(f'  -- {screen(ns)}')
    for n in ns:
        if n.pkg != PKG and not n.click: continue
        w = n.text or n.desc
        if w or (n.id and n.click) or n.cls.endswith('EditText'): print(f"     {'[' if n.click else ' '}{n.id}|{w[:110]}{'' if n.on else ' (off)'}")
    note(ns); save()

def back(): adb('shell', 'input', 'keyevent', '4'); time.sleep(.7)
def fresh(lang=None): adb('shell', 'pm', 'clear', PKG); start()
def start():
    for i in range(6):
        adb('shell', 'monkey', '-p', PKG, '-c', 'android.intent.category.LAUNCHER', '1'); time.sleep(4)
        if any(n.pkg == PKG for n in dump()): return
        time.sleep(5)
def gone(text, wait=15):
    end = time.time() + wait
    while time.time() < end:
        if not [n for n in dump() if match(n, text)]: return True
        time.sleep(.5)
    return False
