# Run three: the whole journey from the beginning, on a small phone, language en. Then every button from each home.
import os, subprocess
os.environ['SPEAK'] = 'en'
for c in (['wm', 'size', '720x1280'], ['wm', 'density', '320']): subprocess.run(['adb', 'shell', *c])
from journey import *
run('answers')
for who, home in ((J, 'j2-home'), (B, 'b2-home')):
    if stage(f'log in {home}', lambda: login(who, home)): stage(f'every button from {home}', lambda: crawl(home), lambda: login(who, home))
print('ENGLISH LEFT ON SCREENS:', len(NOT_TRANSLATED)); [print('  ??', t[:160]) for t in sorted(NOT_TRANSLATED)]
from part_e import signs_up, no_place, C
if stage('a home with no Google Maps place signs up', signs_up(C, 'A home')): stage('not on Google Maps', no_place, tries=2)
from part_d import delete, other_phone, take_back, re as _re
if stage('it deletes its account', lambda: delete(C, 'b2-home', _re.compile('^Delete my account'), 'Account'), tries=2): stage('log in on another phone', lambda: other_phone(C), tries=2)
