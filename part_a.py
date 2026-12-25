import os, subprocess
from flows import *
print(subprocess.run("grep -m1 'model name' /proc/cpuinfo; emulator -version | head -1; emulator -help-gpu | head -40", shell=True, capture_output=True).stdout.decode())
def revive_with(g):
    os.environ['GPU'] = g; print('#### drawing:', g); print(subprocess.run(['bash', f'{ROOT}/steps/phone.sh'], capture_output=True, timeout=500).stdout.decode()[-600:])
for g in ('guest', 'swiftshader', 'off'):
    try:
        revive_with(g); t = time.time(); ok = 0
        import drive; drive.revive.__globals__['U2'] = None
        for i in range(4): fresh(); tap('s1-lang-English', wait=60); tap('s1-continue'); tap('s1-start'); find('s2-role-job'); tap('s2-role-job'); find('s2-phone'); ok += 1
        print('GOOD', g, ok, round(time.time() - t)); 
    except Exception as e: print('BAD', g, e)
