import json,os,subprocess,tempfile,sys
from playwright.sync_api import sync_playwright
C='/usr/local/bin/frame-emulator';S='/opt/frame-emulator/sets/e680ed188347994fc41545d5f87ad33fbd9243aba9ba6e121c35bcaafe162d48/'
os.environ.setdefault("NO_PROXY","127.0.0.1,localhost")
p=subprocess.Popen([C,'serve','/opt/frame-emulator/run/type-7v23mpof','--shell-dir',S+'shell','--runtime-dir',S+'runtime','--contract','0.2.47','--caps-from-meta','--project','/home/claude/laboura/project'],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
try:
    r=json.loads(p.stdout.readline())
    with sync_playwright() as pw:
        b=pw.chromium.connect_over_cdp(r['cdp']); g=b.contexts[0].new_page(); g.set_viewport_size({'width':430,'height':660}); g.goto(r['shellUrl']); g.wait_for_timeout(9000)
        def st():
            for f in g.frames:
                try:
                    n=f.locator('.app').count()
                    if n: return f,n,[x.inner_text()[:40].replace('\n','|') for x in f.locator('.app').all()][:4],f.locator('.app').first.bounding_box()
                except Exception as e: pass
        f,n,t,bb=st(); print('start',n,t,len(g.frames))
        for i,(sel,w) in enumerate([('a',4000)]+[(x,6000) for x in sys.argv[1:]]):
            f,n,t,bb=st(); l=f.locator('.app '+sel).first; box=l.bounding_box() if l.count() else None
            if not box: print('no',sel); break
            if i%2==0: g.mouse.click(box['x']+box['width']/2,box['y']+min(box['height']/2,300))
            else: l.click()
            g.wait_for_timeout(w); f,n,t,bb=st(); print(sel,box and [int(v) for v in box.values()],'->',n,t)
finally: p.terminate()
