from ptest import *
import sys
langs=sys.argv[1:] or ['kn','hi','te','ta','ml']
with sync_playwright() as p:
    b=p.chromium.launch()
    for lg in langs:
        g=page(b,390,760); g.goto('http://p.local/#J01-AboutYou'); g.add_style_tag(content=ff); g.wait_for_timeout(400); g.evaluate("l=>useLanguage(l)",lg)
        L=g.evaluate("LIST.flatMap(s=>s[1].map(x=>x[0])).filter(f=>DONE.includes(f==='Main'?'Main':f.split('-')[0]))"); out=[]; k=[]
        for n in L:
            g.evaluate("n=>{location.hash=n}",n); g.wait_for_timeout(70); g.evaluate("document.getAnimations().forEach(a=>{try{a.finish()}catch(e){}})")
            r=g.evaluate('''()=>{const o=[];const s=document.querySelector('.scr');if(s.scrollWidth>s.clientWidth+1)o.push('SIDE '+s.scrollWidth);
stage.querySelectorAll('.app *').forEach(e=>{if(!e.childNodes.length||e.closest('svg')||e.closest('[aria-hidden]'))return;const has=[...e.childNodes].some(c=>c.nodeType===3&&c.data.trim());if(!has)return;const r=document.createRange();r.selectNodeContents(e);const t=r.getBoundingClientRect();let q=e;while(q&&q!==stage&&!/BUTTON|A|ARTICLE/.test(q.nodeName)&&!/card|btn|chip|tag|note|banner|seg/.test(q.className||''))q=q.parentNode;if(!q||q===stage)q=e.parentNode;const b=q.getBoundingClientRect();if(q.closest('.scrollx'))return;if(t.right>391||t.right>b.right+3||t.left<b.left-3||t.bottom>b.bottom+4||t.top<b.top-4)o.push(e.textContent.trim().slice(0,40)+' ['+[t.left-b.left,t.top-b.top,t.right-b.right,t.bottom-b.bottom].map(Math.round)+']')});return o}''')
            if r: out.append((n,r))
            g.screenshot(path=f'/tmp/l_{lg}_{n}.png'); k.append(n)
        m=g.evaluate("[...missed]"); print('==',lg,len(k),'missed',len(m)); print('\n'.join(m) if lg==langs[0] else m[:3]); 
        for n,r in out: print('  ',n,r[:5])
        for z in range(0,len(k),21):
            part=k[z:z+21]; S=Image.new('RGB',(7*232,3*462),'#8794AE'); d=ImageDraw.Draw(S)
            for i,n in enumerate(part):
                im=Image.open(f'/tmp/l_{lg}_{n}.png').convert('RGB').resize((226,440)); x,y=(i%7)*232,(i//7)*462; S.paste(im,(x,y+18)); d.text((x+3,y+3),n,fill='white')
            S.save(f'/tmp/ls_{lg}_{z//21}.png')
        g.close()
