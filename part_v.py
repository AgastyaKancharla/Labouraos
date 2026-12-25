import subprocess
for c in (['wm', 'size', '720x1280'], ['wm', 'density', '320']): subprocess.run(['adb', 'shell', *c])
from journey import *
biz(); goto('Hiring')
def pos(): 
    ns = [n for n in dump() if n.pkg == PKG and n.click and 230 < n.box[1] < 920]; return [(n.words()[:18], n.box[1]) for n in ns][:6]
for t in range(3):
    print('ROUND', t); tap(RX('^match-.*-selected$')); type_(RX(r'^match-.*-salary$'), '16000'); tap(RX(r'^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d')); print('after the day', pos())
    for i in range(7):
        swipe(True); print(' swipe', i, round(time.time() % 1000, 1), pos())
    shot(f'end-{t}'); n = find(RX('^match-.*-send$'), must=False, scroll=False, wait=1); print('  SEND', n and (n.words(), n.box))
    for i in range(7): swipe(False)
    print(' top', pos())
