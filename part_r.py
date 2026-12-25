# Run two again on the final version: the partner and deleting, then the 15% plan and the ₹499 plan with things going wrong, then the code step.
import subprocess, sys, os
for p in ('u', 'g', 'f', 'd', 'c'):
    print(f'\n######## part {p}', flush=True); subprocess.run([sys.executable, '-u', f'steps/part_{p}.py'], env=os.environ)
