# The app on a server where the new parts are switched off, or on the server exactly as it is live today: every page must
# still look like the design, name no fee, and leave nobody without a way forward.
import os
from flows import *
RX = re.compile; J, B = '9000000061', '9000000071'
FEE = re.compile(r'(?i)\bfees?\b|₹ ?499|how to pay|to pay\b|sign-up steps|sign-up is (not )?|team leader|coming soon')
found = []
def clean(where):
    t = ' '.join(n.words() for n in dump() if n.pkg == PKG); bad = FEE.findall(t); found.extend((where, m.group(0), t[max(0, m.start()-60):m.end()+60]) for m in FEE.finditer(t)); print(f'  words on {where}: ' + ('fine' if not bad else f'!! {len(bad)}'))
def whole(name):
    page(name); clean(name)
    for i in range(4):
        a = [(n.id, n.text, n.box) for n in dump()]; swipe(True); time.sleep(.6)
        if [(n.id, n.text, n.box) for n in dump()] == a: break
        shot(f'{name}-{i + 2}'); clean(name)
def pin_only(pin='4826'):
    if find('s2-code', must=False, wait=3, scroll=False): return code_and_pin(J)
    find('s2-pin-continue'); look(); shot('make-pin'); pad(pin); tap('s2-pin-continue'); time.sleep(.6); pad(pin); look(); shot('pin-again'); tap(RX('may call or WhatsApp me')); tap('s2-pin-save'); time.sleep(3)
def seeker(): fresh(); welcome(); number(J, 'job'); pin_only(); js_register()
def biz(): fresh(); welcome(); number(B, 'biz'); pin_only(); biz_register()
def pages(tabs, tag):
    def go():
        for t in tabs: goto(t); whole(f'{tag}-{t.lower()}')
    return go
warm()
if stage('job seeker signs up', seeker):
    stage('job seeker pages', pages(('Home', 'Jobs', 'Interviews', 'Me'), 'js'), lambda: login(J, 'j2-home')); stage('every button, job seeker', lambda: (login(J, 'j2-home'), crawl('j2-home')), lambda: login(J, 'j2-home'))
if stage('business signs up', biz):
    stage('business pages', pages(('Home', 'People', 'Hiring', 'Account'), 'bz'), lambda: login(B, 'b2-home')); stage('every button, business', lambda: (login(B, 'b2-home'), crawl('b2-home')), lambda: login(B, 'b2-home'))
print('FEE WORDS:', len(found)); [print('  ??', *f) for f in dict.fromkeys(found)]
