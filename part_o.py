# Every choice on every sign-up step, both sides: press each one, see that it answers, then go on with the usual one.
from stories import *
import flows
SKIP2 = re.compile(r'^(Back|j1-help|j1-next|b1-next|j1-locate|b1-locate|b1-send|b1-skip|.*help.*|Read the privacy.*)$')
def choices(step, only=None):
    """Presses every choice on this step once. A choice already picked may change nothing."""
    done = set(); bad = []
    for _ in range(9):
        moved = False
        for n in dump():
            name = n.name()
            if not (n.click and n.on and n.pkg == PKG and seen(n)) or n.cls.endswith(('EditText', 'ScrollView')) or SKIP2.match(name) or (only and not re.search(only, n.words() + ' ' + name)) or name in done or n.mid[1] > H * .84: continue
            if len(done) > 34: break
            before = [(k.id, k.text, k.desc, k.sel, k.checked, k.box) for k in dump()]; was = n.sel or n.checked
            press(n); done.add(name); time.sleep(.3); after = dump()
            same = [(k.id, k.text, k.desc, k.sel, k.checked, k.box) for k in after] == before
            print(f'  * {step} / {name} "{n.words()[:50]}": {"already picked" if same and was else "NOTHING CHANGED" if same else "changed the page"}')
            if same and not was: bad.append(name)
            moved = True; break
        if not moved:
            ns = [(k.id, k.text, k.box) for k in dump()]; swipe(True)
            if [(k.id, k.text, k.box) for k in dump()] == ns: break
    print(f'  {step}: {len(done)} choices, silent: {bad}')
    for _ in range(4): swipe(False)

AT = {'j1-years': r'years as|I am new|year', 'j1-travel': r'\bkm\b', 'j1-when': None, 'j1-you': r'Male|Female|Other', 'j1-languages': None, 'b1-you': r'Owner|Manager|HR|Supervisor',
      'b1-shop': r'Restaurant|Hotel|Dhaba|Bakery|Sweet|shop|Shop|office|Office', 'b1-shop-kind': r'people', 'b1-staff-picked': r'Day|Night|shift|Shift|Now|week|month|year|Fresher|Both|Rotat|Chang|people|Less|More'}
shot0 = flows.shot
def shot1(name, *a, **k):
    r = shot0(name, *a, **k)
    if name in AT: choices(name, AT[name])
    if name == 'b1-shop' and any(n.id == 'b1-kind-change' for n in dump()): tap('b1-kind-change'); time.sleep(.6)
    if name == 'j1-pay': tap('Each day'); time.sleep(.5); shot0('j1-pay-day'); tap('Each month'); time.sleep(.5)
    return r
flows.shot = shot1
warm(); people('9000000082', '9000000092')
stage('every choice of the business sign-up', j.business_signs_up, tries=2)
