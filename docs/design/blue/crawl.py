from ptest import *
shots=[]
with sync_playwright() as p:
    b=p.chromium.launch(); g=page(b,390,760); g.goto('http://p.local/#J01-AboutYou'); g.add_style_tag(content=ff); g.wait_for_timeout(500)
    L=g.evaluate("LIST.flatMap(s=>s[1].map(x=>x[0]))")
    for n in L:
        g.evaluate("n=>{location.hash=n}",n); g.wait_for_timeout(60)
        g.evaluate("document.getAnimations().forEach(a=>{try{a.finish()}catch(e){}})")
        r=g.evaluate('''()=>{const s=document.querySelector('.scr'),o=[];const V=innerHeight;
if(s.scrollWidth>s.clientWidth+1)o.push('sideways '+s.scrollWidth);
const f=[...document.querySelectorAll('.foot,.tabs')].pop();if(f){const r=f.getBoundingClientRect();if(!f.classList.contains('flow')&&Math.abs(r.bottom-V)>1&&getComputedStyle(f).position==='sticky')o.push('bottom at '+Math.round(r.bottom));if(r.height>200)o.push('tall foot '+Math.round(r.height))}
if(/\\{\\{|undefined|NaN|\\[object/.test(s.innerHTML))o.push('raw value');
s.querySelectorAll('img').forEach(i=>{if(i.complete&&!i.naturalWidth)o.push('img '+i.src)});
return [here,o,s.scrollHeight]}''')
        if r[0]!=n or r[1]: print(n,r)
        g.screenshot(path=f'/tmp/p_{n}.png'); shots.append(n)
    b.close()
for k in range(0,len(shots),28):
    part=shots[k:k+28]; S=Image.new('RGB',(7*232,4*462),'#8794AE'); d=ImageDraw.Draw(S)
    for i,n in enumerate(part):
        im=Image.open(f'/tmp/p_{n}.png').convert('RGB').resize((226,440)); x,y=(i%7)*232,(i//7)*462; S.paste(im,(x,y+18)); d.text((x+3,y+3),n,fill='white')
    S.save(f'/tmp/ps{k//28}.png')
