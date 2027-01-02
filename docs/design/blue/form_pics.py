"""Pictures of the fine light forms for the design file"""
import sys; sys.path.insert(0,'/home/claude/laboura')
from ptest import *
import base64,io
N='logo lock open me her boss t1 t2 t3 t4 scooter tools car hat broom guard sale box tray bolt scissors laptop call gear heart shirt factory spot rupee sun moon both shield store cam paper'.split()
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-gl=swiftshader','--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']); g=b.new_page(); g.route('**/*',serve); g.goto('http://p.local/_b.html')
    for f in('forms','light'): g.add_script_tag(url=f'http://p.local/{f}.js')
    g.evaluate("()=>{document.body.innerHTML='<div style=\"position:relative;width:236px;height:236px\"><canvas style=\"position:absolute;inset:0;width:236px;height:236px\"></canvas><i class=\"spot9\" style=\"position:absolute;left:18px;top:18px;width:200px;height:200px\"></i></div>'}")
    for n in N:
        d=g.evaluate("async n=>{ if(n==='logo'){try{Dots.form(n)}catch(e){};await new Promise(r=>setTimeout(r,700))} const c=document.querySelector('canvas'); Dots.still(n,c,3); return c.toDataURL('image/png') }",n)
        im=Image.open(io.BytesIO(base64.b64decode(d.split(',')[1]))).convert('RGBA').resize((420,420),Image.LANCZOS); im.save(f'/home/claude/laboura/project/assets/dots/{n}.webp',quality=82); print(n,end=' ')
