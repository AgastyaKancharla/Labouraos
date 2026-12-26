# The final version: the whole journey in English on a small phone, then the buttons no journey presses, on a phone of the usual size.
import subprocess, sys, os
for p in ('s', 'u'):
    if p == 'u': [subprocess.run(['adb', 'shell', 'wm', x, 'reset']) for x in ('size', 'density')]
    print(f'\n######## part {p}', flush=True); subprocess.run([sys.executable, '-u', f'steps/part_{p}.py'], env=os.environ)
