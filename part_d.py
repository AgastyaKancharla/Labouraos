# The partner, from sign-up to every button; then deleting an account and taking it back, and log out, for each side.
from flows import *
R = '9000000041'
def boxes():
    b = [n for n in dump() if n.click and n.pkg == PKG and len(n.words()) > 40]
    print('  boxes to tick:', [n.words()[:60] for n in b]); return b
def partner():
    fresh(); welcome(); number(R, 'ref'); code_and_pin(R)
    find('r1-cta', wait=20); page('r1-how'); tap('r1-cta'); page('r1-you'); tap('r1-cta'); page('r1-you-missing')
    type_('r1-name', 'Suma Devi'); tap(re.compile('^(Auto|Auto driver)')); page('r1-you-filled'); tap('r1-cta'); page('r1-where')
    n = find(re.compile('^Jayanagar'), must=False, wait=2)
    if n: press(n)
    else: type_('r1-area-search', 'Jayanagar'); tap(re.compile('^Jayanagar'))
    page('r1-area'); tap('r1-cta'); page('r1-last')
    [press(n) for n in boxes()[:3]]; page('r1-ticked'); tap('r1-cta'); find('r1-done-name', wait=20); page('r1-in'); tap('r1-home'); page('r2-home')
def delete(phone, home, row, name):
    login(phone, home); goto(name); page('account'); tap(row); page('x3-first'); tap('x3-continue'); page('x3-pin')
    type_('x3-pin', '1357'); tap('x3-delete'); page('x3-wrong-pin'); type_('x3-pin', '4826'); shot('x3-pin-typed'); tap('x3-delete'); find('x3-close', wait=15); page('x3-asked'); tap('x3-close'); page('x3-out')
def same_phone(phone, home, pin='4826'):
    # The same phone, nothing cleared: only there can an account being deleted be opened again.
    adb('shell', 'am', 'force-stop', PKG); start(); time.sleep(2)
    if find('s1-continue', must=False, wait=3, scroll=False): welcome()
    if find('s1-login', must=False, wait=3): tap('s1-login'); find('s2-phone'); type_('s2-phone', phone); tap('s2-next')
    find('s2-key-1', scroll=False); shot('pin-same-phone'); pad(pin); tap('s2-log-in', scroll=False); find(home, wait=20); time.sleep(2); look()
def other_phone(phone):
    # Another phone: it says how to stop the deletion, with a call to Laboura.
    fresh(); welcome(); tap('s1-login'); find('s2-phone'); type_('s2-phone', phone); tap('s2-next'); find('s2-key-1', scroll=False); pad('4826'); tap('s2-log-in', scroll=False); find('s2-error', wait=10); page('deleting-on-another-phone')
def take_back(phone, home, row, name):
    same_phone(phone, home); page('home-being-deleted'); goto(name); tap(row); page('x3-open'); tap('x3-take-back'); page('x3-kept')
if __name__ == '__main__':
    warm()
    if stage('partner sign-up', partner):
        stage('partner: every button from home', lambda: crawl('r2-home'), lambda: login(R, 'r2-home'))
        stage('partner deletes the account', lambda: delete(R, 'r2-home', re.compile('^Delete my account'), 'Me'))
        stage('partner takes it back', lambda: take_back(R, 'r2-home', re.compile('^Delete my account'), 'Me'))
