# Run three: the whole journey from the beginning, on a small phone, language en. Then every button from each home.
import os, subprocess
os.environ['SPEAK'] = 'en'
for c in (['wm', 'size', '720x1280'], ['wm', 'density', '320']): subprocess.run(['adb', 'shell', *c])
from journey import *
warm(); run()
for who, home in ((J, 'j2-home'), (B, 'b2-home')):
    if stage(f'log in {home}', lambda: login(who, home)): stage(f'every button from {home}', lambda: crawl(home), lambda: login(who, home))
print('ENGLISH LEFT ON SCREENS:', len(NOT_TRANSLATED)); [print('  ??', t[:160]) for t in sorted(NOT_TRANSLATED)]
