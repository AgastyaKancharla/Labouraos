import json,os,subprocess,tempfile,sys
from playwright.sync_api import sync_playwright
C='/usr/local/bin/frame-emulator';S='/opt/frame-emulator/sets/e680ed188347994fc41545d5f87ad33fbd9243aba9ba6e121c35bcaafe162d48/'
os.environ.setdefault("NO_PROXY","127.0.0.1,localhost")
p=subprocess.Popen([C,'serve','/opt/frame-emulator/run/type-7v23mpof','--shell-dir',S+'shell','--runtime-dir',S+'runtime','--contract','0.2.47','--caps-from-meta','--project','/home/claude/laboura/project'],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
try:
    r=json.loads(p.stdout.readline())
    with sync_playwright() as pw:
        b=pw.chromium.connect_over_cdp(r['cdp']); g=b.contexts[0].new_page(); g.set_viewport_size({'width':430,'height':1200}); g.goto(r['shellUrl']); g.wait_for_timeout(9000)
        A=[f for f in g.frames if '/_f/' in f.url][0]; D=[f for f in g.frames if f.url.startswith('about:srcdoc')][0]
        D.evaluate("()=>{window.__l=[];for(const t of['pointerdown','mousedown','pointerup','mouseup','click'])for(const c of[true,false])window.addEventListener(t,e=>window.__l.push(t+(c?' cap ':' bub ')+e.target.tagName+'.'+e.target.className+' prev='+e.defaultPrevented),c)}")
        l=D.locator('.app .foot .btn').first; bx=l.bounding_box(); x,y=bx['x']+bx['width']/2,bx['y']+bx['height']/2
        g.mouse.move(x,y); g.wait_for_timeout(600)
        print('hover', A.evaluate("([x,y])=>{const e=document.elementFromPoint(x,y);const r=e.getBoundingClientRect();return e.tagName+'.'+String(e.className).slice(0,80)+[r.x,r.y,r.width,r.height].map(Math.round)}",[x,y-48]))
        g.mouse.down(); g.wait_for_timeout(60); g.mouse.up(); g.wait_for_timeout(1500)
        try: print(D.evaluate("()=>window.__l"))
        except Exception as e: print('frame moved on',str(e)[:80])
        g.wait_for_timeout(5000)
        for f in g.frames:
            try:
                if f.locator('.app').count(): print(f.locator('.app').first.inner_text()[:50].replace('\n','|'), f.evaluate("()=>location.hash+' '+document.title"))
            except Exception as e: print(str(e)[:60])
        g.screenshot(path='/home/claude/laboura/shots/_p.png')
finally: p.terminate()
