from drive import *

def welcome(lang='English'):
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

def js_register(name='Ravi Kumar', trade='Cook', area='Jayanagar', years=3):
    find('j1-dob-day', wait=20); look(); shot('j1-age'); type_('j1-dob-day', '12'); tap(re.compile('^Month: ')); time.sleep(.5); look(); tap('March'); type_('j1-dob-year', '1996'); shot('j1-age-filled'); tap('j1-next')
    find('j1-work-search'); shot('j1-work'); type_('j1-work-search', trade); look(); tap(trade); shot('j1-work-picked'); tap('j1-next')
    n = find(re.compile('^More years as')); [press(n) for _ in range(years)]; shot('j1-years'); tap('j1-next')
    find('j1-area-search'); look(); type_('j1-area-search', area); look(); tap(area); shot('j1-area'); tap('j1-next')
    for i in range(4): time.sleep(1); look(); shot(f'j1-next-{i}'); break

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
