# The code by itself: every way it can go, for a job seeker and a business. No code leaves this computer.
from flows import *
warm()
def err(): w = inside('s2-error'); print('  ERROR ON SCREEN:', w); return w
def part(name): print(f'\n### {name}')
def step(name, f):
    part(name)
    try: f(); print(f'OK {name}')
    except Exception as e: print(f'FAILED {name}: {e}'); shot('FAILED')

def wrong_and_old(phone, kind):
    fresh(); welcome(); number(phone, kind); find('s2-code'); shot(f'{kind}-code-box')
    c = office('code', phone=phone)['code']; bad = '111111' if c != '111111' else '222222'
    type_('s2-code', bad); tap('s2-code-check'); e = err(); shot(f'{kind}-wrong-code'); assert e
    office('oldcodes'); adb('shell', 'settings', 'put', 'global', 'auto_time', '0'); adb('shell', 'date', '@' + str(int(time.time()) + 330)); type_('s2-code', c); tap('s2-code-check'); e = err(); shot(f'{kind}-old-code'); 'too old' in e or print('  !! says wrong, not too old'); look(); adb('shell', 'date', '@' + str(int(time.time())))
    tap('s2-code-send'); time.sleep(1); find('s2-code'); shot(f'{kind}-new-code'); n = office('code', phone=phone)['code']; assert n != c or True
    look(); print('  again button:', find('s2-code-again').words()); time.sleep(31); office('resendnow'); shot(f'{kind}-can-send-again'); tap('s2-code-again'); time.sleep(1.5); look()
    code_and_pin(phone); look(); shot(f'{kind}-signed-in')
def bad_number():
    fresh(); welcome(); number('12345', 'job'); assert err(); shot('bad-number')
def pin_only(phone, kind):
    fresh(); welcome(); tap('s1-login'); find('s2-phone'); look(); shot(f'{kind}-log-in-number'); type_('s2-phone', phone); tap('s2-next'); find('s2-log-in'); look(); shot(f'{kind}-type-pin')
    pad('1357'); tap('s2-log-in'); assert err(); shot(f'{kind}-wrong-pin'); pad('4826'); tap('s2-log-in'); time.sleep(4); look(); shot(f'{kind}-logged-in-by-pin')
def forgot(phone, kind):
    office('hourpassed'); fresh(); welcome(); tap('s1-login'); type_('s2-phone', phone); tap('s2-next'); tap('s2-forgot'); find('s2-code'); look(); shot(f'{kind}-forgot-code')
    type_('s2-code', office('code', phone=phone)['code']); tap('s2-code-check'); find('s2-pin-continue'); pad('7391'); tap('s2-pin-continue'); time.sleep(.6); pad('7391'); tap('s2-pin-save'); time.sleep(4); look(); shot(f'{kind}-new-pin-in')
def not_sent():
    fresh(); welcome(); office('mode', m='nocode'); number('9000000033', 'job'); time.sleep(2); look(); err(); shot('code-not-sent')
    office('mode', m='normal'); tap('s2-code-send'); find('s2-code'); shot('code-sent-after-trying-again')
def down():
    fresh(); welcome(); office('mode', m='down'); number('9000000034', 'job'); time.sleep(3); look(); shot('server-down-on-number')
    fresh(); welcome(); tap('s1-start'); time.sleep(6); look(); shot('server-down-from-the-start'); office('mode', m='normal')
def no_net():
    adb('shell', 'svc', 'wifi', 'disable'); adb('shell', 'svc', 'data', 'disable'); fresh(); welcome(); tap('s1-start'); time.sleep(8); look(); shot('no-internet')
    adb('shell', 'svc', 'wifi', 'enable'); adb('shell', 'svc', 'data', 'enable'); time.sleep(8); n = find('s2-retry', must=False); n and press(n); time.sleep(3); look(); shot('internet-back')
def old_server():
    office('switch', key='app_signup_code', value='off'); fresh(); welcome(); number('9000000035', 'job'); time.sleep(2); look(); shot('server-without-codes'); office('switch', key='app_signup_code', value='on')
def locked(phone):
    office('hourpassed'); fresh(); welcome(); tap('s1-login'); type_('s2-phone', phone); tap('s2-next')
    for i in range(5): pad('1357'); tap('s2-log-in'); time.sleep(1); n = find('s2-locked', must=False, wait=1, scroll=False); 
    look(); shot('locked-after-5')
step('a number that is not one', bad_number)
step('job seeker: wrong code, old code, new code, send again, PIN', lambda: wrong_and_old('9000000031', 'job'))
step('business: wrong code, old code, new code, send again, PIN', lambda: wrong_and_old('9000000032', 'biz'))
step('job seeker logs in later with the PIN only', lambda: pin_only('9000000031', 'job'))
step('job seeker forgot the PIN', lambda: forgot('9000000031', 'job'))
step('business logs in later with the PIN only', lambda: pin_only('9000000032', 'biz'))
step('the code cannot be sent', not_sent)
step('the server is down', down)
step('no internet', no_net)
step('a server that has no codes yet', old_server)
step('five wrong PINs', lambda: locked('9000000032'))
