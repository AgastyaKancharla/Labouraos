from drive import *

def welcome(lang={'en': 'English', 'hi': 'Hindi', 'kn': 'Kannada'}[LANG]):
    find('s1-body', wait=30); shot('language'); tap(f's1-lang-{lang}'); tap('s1-continue'); time.sleep(1); look(); shot('welcome')

def warm():
    # The virtual phone's drawing can stop it the first time it opens a page: open the first pages once before anything counts.
    for i in range(4):
        try: fresh(); tap('s1-lang-English', wait=40); tap('s1-continue'); tap('s1-start'); find('s2-role-job'); tap('s2-role-job'); find('s2-phone'); print('WARM'); return
        except Exception as e: print('  warm-up:', e)

def pad(pin):
    for d in pin: press(find(f's2-key-{d}', scroll=False))

def number(phone, kind):
    tap('s1-start'); find('s2-role-job'); shot('what-are-you-looking-for'); tap(f's2-role-{kind}')
    find('s2-phone'); look(); shot('number'); type_('s2-phone', phone); shot('number-typed'); tap('s2-next')

def code_and_pin(phone, pin='4826'):
    find('s2-code'); look(); shot('code-box'); c = office('code', phone=phone)['code']
    type_('s2-code', c); shot('code-typed'); tap('s2-code-check'); find('s2-pin-continue'); look(); shot('make-pin')
    pad(pin); tap('s2-pin-continue'); time.sleep(.6); pad(pin); look(); shot('pin-again')
    tap(re.compile('may call or WhatsApp me')); tap('s2-pin-save'); time.sleep(3)

def js_register(name='Ravi Kumar', trade='Cook', area='Jayanagar', years=3, pay=(14000, 17000)):
    find('j1-dob-day', wait=20); look(); shot('j1-age'); type_('j1-dob-day', '12'); tap(re.compile('^Month: ')); time.sleep(.5); look(); tap('March'); type_('j1-dob-year', '1996'); shot('j1-age-filled'); tap('j1-next')
    find('j1-work-search'); shot('j1-work'); type_('j1-work-search', trade); look(); tap(trade); shot('j1-work-picked'); tap('j1-next')
    n = find(re.compile('^More years as')); [press(n) for _ in range(years)]; shot('j1-years'); tap('j1-next')
    find('j1-area-search'); look(); type_('j1-area-search', area); look(); tap(area); shot('j1-area'); tap('j1-next')
    find(re.compile('^How far from home')); shot('j1-travel'); tap(re.compile(r'^10 km')); tap('j1-next')
    find('Lowest salary, per month', must=False) or find(re.compile('^How do you want to be paid')); look(); shot('j1-pay'); boxes = [n for n in dump() if n.cls.endswith('EditText')]
    fill(boxes[0], str(pay[0])); fill([n for n in dump() if n.cls.endswith('EditText')][1], str(pay[1])); shot('j1-pay-filled'); tap('j1-next')
    find(re.compile('^When can you work')); shot('j1-when'); tap('Day'); look(); tap(re.compile('^(Now|Today|This week|At once)')); tap('Full time'); shot('j1-when-filled'); tap('j1-next')
    find('j1-name'); shot('j1-you'); type_('j1-name', name); tap('Male'); shot('j1-you-filled'); tap('j1-next')
    find('Kannada'); shot('j1-languages'); tap('Kannada'); tap('Hindi'); shot('j1-languages-picked'); tap('j1-next')
    find(re.compile('^Your permission')); look(); shot('j1-permission'); ticks(); shot('j1-ticked'); tap('j1-next')
    find('j1-home', wait=20); look(); shot('j1-in'); tap('j1-home'); find('j2-home', wait=15); time.sleep(2); look(); shot('j2-home')

def fill(n, text):
    adb('shell', 'input', 'tap', *map(str, n.mid)); time.sleep(.5); adb('shell', 'input', 'text', text.replace(' ', '%s')); time.sleep(.4)
    if 'mInputShown=true' in adb('shell', 'dumpsys', 'input_method'): adb('shell', 'input', 'keyevent', '111'); time.sleep(.4)

def ticks():
    # Every box that asks for a yes, one after the other, scrolling down as a person would.
    done = set()
    for _ in range(14):
        for n in dump():
            w = n.words()
            if n.pkg == PKG and n.click and len(w) > 40 and w not in done and seen(n) and n.mid[1] < H * .84 and not n.cls.endswith(('ScrollView', 'EditText')) and 'Promotions' not in w and 'privacy notice' not in w: press(n); done.add(w); print('  ticked', w[:70])
        swipe(True)
    return done

def login(phone, home, pin='4826'):
    """An old number: the number, then the PIN."""
    fresh(); welcome(); tap('s1-login'); find('s2-phone'); type_('s2-phone', phone); tap('s2-next'); find('s2-key-1', scroll=False); shot('pin'); pad(pin); tap('s2-log-in', scroll=False); find(home, wait=20); time.sleep(2); look(); shot('home')

def stage(name, f, back_in=None, tries=3):
    """One part of a journey. When the virtual phone itself stops, start again from where the server knows the person."""
    for i in range(tries):
        try:
            print(f'\n### {name}' + (f' (again {i})' if i else ''))
            if i and back_in: back_in()
            f(); print(f'OK {name}'); return True
        except Exception as e:
            print(f'FAILED {name}: {e}')
            if 'phone had to start again' not in str(e) and 'TimeoutExpired' not in repr(e): 
                try: shot('FAILED'); look()
                except Exception: pass
                return False
    return False

SKIP = re.compile(r'log ?out|sign out|delete|^s1-|^s2-|change number|x3-', re.I)
def crawl(home, limit=260, skip=SKIP):
    """Presses every button it can reach from here, once, and says what each one did. A button that changes nothing is written down."""
    start(); done = 0; stuck = 0
    sig = lambda ns: [(n.id, n.text, n.desc, n.sel, n.checked, n.on, n.box[1] // 8) for n in ns]
    def fresh_buttons():
        for _ in range(7):
            ns = dump(); sc = note(ns)
            plain = sum(1 for k, v in book.get(sc, {}).items() if v.get('pressed') and v.get('did') == 'changed the page')
            for n in ns:
                if not n.id and plain > 30: continue  # one of a long list of choices (areas, kinds of work): thirty are enough
                if n.click and n.on and n.pkg == PKG and seen(n) and not n.cls.endswith(('EditText', 'ScrollView')) and not skip.search(n.name()) and not skip.search(n.words()) and n.name() not in ('Back',) and not book.get(sc, {}).get(n.name(), {}).get('pressed'): return n, sc, sig(ns)
            before = sig(ns); swipe(True)
            if sig(dump()) == before: return None, sc, before
        return None, screen(), None
    while done < limit:
        n, sc, before = fresh_buttons()
        if not n:
            if sc == home or stuck > 6: break
            back(); stuck += 1
            if not any(k.pkg == PKG for k in dump()): start()
            continue
        stuck = 0; name, w = n.name(), n.words()[:60]; press(n); time.sleep(1); ns = dump(); now = screen(ns); done += 1
        out = next((k.pkg for k in ns if k.pkg != PKG and 'systemui' not in k.pkg and 'inputmethod' not in k.pkg), None) if not any(k.pkg == PKG for k in ns) else None
        res = f'opened {out}' if out else f'went to {now}' if now != sc else 'changed the page' if sig(ns) != before else 'NOTHING CHANGED'
        book[sc][name]['did'] = res; save(); print(f'  * {sc} / {name} "{w}": {res}')
        if out or now != sc: shot(f'{sc}-{re.sub("[^a-zA-Z0-9]+", "-", name)[:30]}')
        if out: 
            for _ in range(3):
                back()
                if any(k.pkg == PKG for k in dump()): break
            else: start()
    left = [(sc, k) for sc, m in book.items() for k, v in m.items() if not v.get('pressed')]
    print(f'  pressed {done}; seen and not pressed: {len(left)}'); [print('    -', *x) for x in left[:80]]

def biz_register(name='Meena Rao', shop='Green Leaf Cafe', kind='Restaurant', trade='Cook', pay=('15000', '18000')):
    find('b1-name', wait=20); look(); shot('b1-you'); tap('b1-next'); shot('b1-you-missing'); type_('b1-name', name); tap('Owner'); shot('b1-you-filled'); tap('b1-next')
    find('b1-biz-name'); shot('b1-shop'); type_('b1-biz-name', shop); type_('b1-kind-search', kind); tap(kind); tap('1-5 people'); shot('b1-shop-kind'); tap('b1-next')
    find('b1-street'); look(); shot('b1-where'); type_('b1-area-search', 'Jayanagar'); look(); shot('b1-area-open'); tap(re.compile('^Jayanagar')); time.sleep(.6); type_('b1-street', '12 Test Street'); look(); shot('b1-area'); tap('b1-next'); time.sleep(1); look(); shot('b1-staff')
    type_('b1-trade-search', trade); tap(trade); time.sleep(.5); look(); shot('b1-staff-picked')
    type_('b1-staff-min-0', pay[0]); type_('b1-staff-max-0', pay[1]); tap('Any shift'); tap('Now'); tap('1 year'); look(); shot('b1-staff-filled'); tap('b1-next'); time.sleep(1); look(); shot('b1-last')
    boxes = [n for n in dump() if n.click and n.pkg == PKG and n.cls.endswith(('ViewGroup', 'View', 'CheckBox', 'Button')) and len(n.words()) > 40]
    print('  boxes to tick:', [n.words()[:60] for n in boxes]); [press(n) for n in boxes[:3]]; shot('b1-ticked'); tap('b1-send'); find('b1-home', wait=20); look(); shot('b1-in'); tap('b1-home'); time.sleep(3); look(); shot('b2-home')

def inside(q):
    n = find(q, must=False, wait=6, scroll=False)
    if not n: return ''
    return ' '.join(dict.fromkeys(k.text or k.desc for k in LASTNODES() if (k.text or k.desc) and k.box[1] >= n.box[1] - 2 and k.box[3] <= n.box[3] + 2))
def LASTNODES():
    import drive; return drive.LAST
def try_(name, f):
    print(f'\n### {name}')
    try: f(); print(f'OK {name}'); return True
    except Exception as e: print(f'FAILED {name}: {e}'); shot('FAILED'); return False

def pin_box(box, pin='4826'):
    type_(box, pin)
def allow():
    # Android's own question about the camera or the place.
    for _ in range(3):
        n = find(re.compile(r'^(While using the app|Allow|ALLOW|Only this time)$'), must=False, wait=3, scroll=False)
        if not n or n.pkg == PKG: return
        shot('android-asks'); press(n)
def photo(cam):
    """The live camera: allow, take, look, use."""
    n = find(f'{cam}-allow', must=False, wait=4)
    if n: press(n); allow()
    find(f'{cam}-take', wait=20); time.sleep(3); shot(f'{cam}'); tap(f'{cam}-take'); find(f'{cam}-use', wait=20); shot(f'{cam}-preview'); tap(f'{cam}-use'); time.sleep(3)
def page(name): time.sleep(1.5); look(); shot(name)
def goto(tab): tap(tab, scroll=False); time.sleep(2)
def stand_at(lng='77.5838', lat='12.9308'):
    """The phone is standing somewhere: its satellites answer again and again, as on a real phone."""
    import threading
    def keep():
        while True: adb('emu', 'geo', 'fix', lng, lat); time.sleep(3)
    threading.Thread(target=keep, daemon=True).start()
stand_at()
