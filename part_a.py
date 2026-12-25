import os, subprocess, shutil
from flows import *
def sh(c, t=400): r = subprocess.run(c, shell=True, capture_output=True, timeout=t); return (r.stdout + r.stderr).decode()[-700:]
def attempt(name, g):
    os.environ['GPU'] = g; print('#### ', name, g); print(sh(f'bash {ROOT}/steps/phone.sh', 500))
    ok = 0; t = time.time()
    try:
        import drive; drive.U2 = drive.uiautomator2.connect()
        for i in range(8): fresh(); tap('s1-lang-English', wait=60); tap('s1-continue'); tap('s1-start'); find('s2-role-job'); tap('s2-role-job'); find('s2-phone'); ok += 1
        print('GOOD', name, g, ok, round(time.time() - t)); return True
    except Exception as e: print('BAD', name, g, 'after', ok, str(e)[:150]); return False
for b in ('13701740', '13278158', '12658423', '12414864', '12325540', '12038310', '11237101', '10696886'):
    shutil.rmtree(f'{ROOT}/emu-old', ignore_errors=True)
    out = sh(f'mkdir -p {ROOT}/emu-old && cd {ROOT}/emu-old && curl -sfLo e.zip https://dl.google.com/android/repository/emulator-linux_x64-{b}.zip && unzip -q e.zip && rm e.zip && cat emulator/source.properties | grep Revision')
    print(b, out or 'not there')
    if os.path.exists(f'{ROOT}/emu-old/emulator') and attempt(b, 'swiftshader_indirect'): break
