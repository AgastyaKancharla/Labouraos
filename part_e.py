# The shop check: too far, the place refused by the phone, the same shop twice, not on Google Maps, and one that passes. Then a business deletes its account.
from flows import *
RX = re.compile
def wait_sent():
    for _ in range(15):
        time.sleep(2)
        if not any('Saving the photo' in n.words() or 'Checking' in n.words() for n in dump()): return
def shop(name, near=True, deny=False, n=1):
    adb('emu', 'geo', 'fix', '77.5838', '12.9308')
    if find('shop-place', must=False, wait=2, scroll=False): tap('shop-place')
    type_('shop-search', name); time.sleep(2.5); page(f'shop-{name}'); tap(RX('^' + name)); page('shop-picked')
    n = find('shop-photo-allow', must=False, wait=3)
    if n: press(n); allow()
    if deny: adb('shell', 'pm', 'revoke', 'com.laboura.app', 'android.permission.ACCESS_FINE_LOCATION'); adb('shell', 'pm', 'revoke', 'com.laboura.app', 'android.permission.ACCESS_COARSE_LOCATION'); start(); return
    find('shop-photo-take', wait=20); time.sleep(3); shot('shop-camera'); tap('shop-photo-take'); time.sleep(3)
    n = find('shop-photo-use', must=False, wait=5); n and press(n); allow(); wait_sent(); page('shop-answer')
    print('  THE APP SAYS:', inside('shop-why') or inside('shop-done') or inside('shop-call') or inside('shop-problem'))
def signs_up(phone, name):
    def f(): fresh(); welcome(); number(phone, 'biz'); code_and_pin(phone); biz_register(shop=name)
    return f
def to_shop(phone): login(phone, 'b2-home'); tap(RX('^Set up and vacancies')); tap('b8-shop'); page('shop-page')
A, B, C = '9000000051', '9000000052', '9000000053'
def refuse():
    # The person says no to the place: Android asks, "Don't allow".
    to_shop(A); type_('shop-search', 'Green'); time.sleep(2.5); tap(RX('^Green Leaf')); page('place-before')
    n = find('shop-photo-allow', must=False, wait=3); n and press(n)
    for _ in range(3):
        n = find(RX(r"^(While using the app|Don.t allow)$"), must=False, wait=3, scroll=False)
        if not n: break
        # yes to the camera, no to the place
        cam = any('pictures' in k.text for k in dump()); shot('android-asks'); tap(RX('^While using the app') if cam else RX('^Don.t allow'), scroll=False)
    if find('shop-photo-take', must=False, wait=10): time.sleep(3); tap('shop-photo-take'); time.sleep(3); n = find('shop-photo-use', must=False, wait=5); n and press(n)
    for _ in range(2):
        n = find(RX(r"^Don.t allow$"), must=False, wait=4, scroll=False)
        if n: shot('android-asks-place'); press(n)
    wait_sent(); page('place-refused')
def far(): to_shop(A); shop('Far Away Stores')
def passes(): to_shop(A); shop('Green Leaf Cafe'); login(A, 'b2-home')
def twice(): to_shop(B); shop('Green Leaf Cafe')
def no_place(): to_shop(C); tap('shop-no-place'); page('shop-call')
if __name__ == '__main__':
    warm()
    if stage('first business signs up', signs_up(A, 'Green Leaf Cafe')):
        for n, f in (('the phone does not give the place', refuse), ('a shop too far away', far), ('the shop passes', passes)): stage(n, f, tries=2)
    if stage('second business signs up', signs_up(B, 'Green Leaf Two')):
        for n, f in (('the same shop a second time', twice),): stage(n, f, tries=2)
    if stage('third business signs up', signs_up(C, 'A home')): stage('not on Google Maps', no_place, tries=2)
    from part_d import delete, take_back
    stage('a business deletes its account', lambda: delete(B, 'b2-home', RX('^Delete my account'), 'Account'), tries=2)
    stage('and takes it back', lambda: take_back(B, 'b2-home', RX('^Delete my account'), 'Account'), tries=2)
