from ptest import *
def run(g,start,steps):
    g.goto('about:blank'); g.goto('http://p.local/#'+start); g.wait_for_timeout(400)
    for sel,want in steps:
        try:
            if sel=='BACK': g.go_back()
            elif sel.startswith('FILL'): a,v=sel[4:].split('=',1); g.locator('#stage '+a).first.fill(v,timeout=2000)
            else:
                l=g.locator(sel) if sel.startswith('#') else g.locator('#stage').locator(sel); (l.last if g.locator('#stage .host').count() and not sel.startswith('#') else l.first).click(timeout=2500)
            g.wait_for_timeout(330); ok=want in g.inner_text('body') 
        except Exception as e: ok=False; print('  ',str(e)[:140])
        if not ok: print('FAIL',start,sel,'->',want,'| on',g.evaluate('here')); return False
    print('ok',start,g.evaluate('here')); return True
J=[('S02-Language',[('a:has-text("Continue")','Welcome to Laboura'),('.ask44 label','Use my details'),('text=Send code','Type the code'),('.foot .btn','What do you want to do'),('.pocket9 a','Tell us about you'),('.foot .btn','What work do you do'),('.nine9 button >> nth=8','Beautician'),('.sheet .photo9','Type it the way'),('FILL#own=painter','Add Painter'),('.sheet .btn','Painter'),('.foot .btn','Where do you live'),('text=Use my location','Only while the app is open'),('.sheet .btn','24 areas in 10 km'),('button:has-text("5 km")','15 areas in 5 km'),('.foot .btn','What job suits you'),('button:has-text("Night")','Night'),('.foot .btn','Your new day is ready'),('.pull8','You are in'),('.foot .btn','Jobs for you'),('.works8 a:has-text("Cook")','Cook jobs'),('button:has-text("South Indian Cook")','Cook daily meals'),('text=Apply Now','South Indian Cook, Banashankari'),('.foot .btn','Pay one time'),('.sheet a.btn','Checking your payment'),('text=See the confirmed page','Payment received'),('.foot .btn','Take a selfie'),('.foot .btn','Check your ID'),('.foot .btn','Your ID is checked'),('.foot .btn','South Indian Cook, Banashankari'),('text=See more jobs','Allow alerts'),('BACK','South Indian Cook, Banashankari'),('text=My Applications','South Indian Cook'),('.chip:has-text("Interview")','Store Delivery'),('.chip:has-text("All")','South Indian Cook'),('text=Pick a time','wants to meet you'),('button:has-text("4:00 PM")','4:00 PM'),('.foot .btn','Ask for'),('text=See the business','Fresh Basket Store'),('BACK','Ask for'),('text=Interview is over','How did it go'),('text=Selected','You got the job')]),
('B10-Home',[('.tabs a:has-text("People")','Imran, 28'),('text=Suits the job','Meena, 29'),('text=Meena, 29','Invite for interview'),('text=Invite for interview','How you want to pay'),('button:has-text("₹499")','Continue with ₹499'),('.foot .btn','Tick both'),('.tks44 button >> nth=0','Tick both'),('.tks44 button >> nth=1','Go to payment'),('.foot .btn','No replacement'),('a.btn','Checking your payment'),('text=See the confirmed page','Meena'),('.foot .btn','Send to Meena'),('.foot .btn','Interviews'),('article a','She will ask'),('text=Interview is over','with Meena'),('text=Selected','Confirm first day'),('.foot .btn','Meena is joining!')]),
('B17-Applicants',[('a[aria-label="Call Ramesh for interview"]','How you want to pay'),('.foot .btn','Tick both'),('.tks44 button >> nth=0','Tick both'),('.tks44 button >> nth=1','Go to payment'),('.foot .btn','Pay one time'),('a.btn','Checking your payment'),('text=See the confirmed page','Ramesh'),('.foot .btn','Send to Ramesh'),('.foot .btn','Interviews'),('article a','lives 3 km away'),('text=Interview is over','with Ramesh'),('text=Selected','Confirm first day'),('.foot .btn','Ramesh is joining')]),
('J51-Receipt',[('text=Download PDF','This works in the real app')]),('B11-PostJob',[('.chip:has-text("Night")','Night'),('.count button >> nth=1','4')])]
with sync_playwright() as p:
    b=p.chromium.launch()
    g=page(b,360,640,2,True)
    for s,st in J: run(g,s,st)
    g.goto('about:blank'); g.goto('http://p.local/#J10-Home'); g.add_style_tag(content=ff); g.wait_for_timeout(500); g.screenshot(path='/tmp/m1.png'); g.locator('#pill').click(); g.wait_for_timeout(300); g.fill('#find','pay'); g.wait_for_timeout(200); g.screenshot(path='/tmp/m2.png'); g.locator('#all button:visible').first.click(); g.wait_for_timeout(400); print(g.evaluate('here'))
    g.evaluate("location.hash='B28-Hired'"); g.wait_for_timeout(1500); g.screenshot(path='/tmp/m3.png')
    d=page(b,1280,760); d.goto('http://p.local/#J18-Business'); d.add_style_tag(content=ff); d.wait_for_timeout(1200); d.screenshot(path='/tmp/d1.png')
    t=page(b,768,1024); t.goto('http://p.local/'); t.add_style_tag(content=ff); t.wait_for_timeout(5000); print('auto',t.evaluate('here'))
im=[Image.open(f'/tmp/m{i}.png').convert('RGB').resize((360,640)) for i in(1,2,3)]+[Image.open('/tmp/d1.png').convert('RGB').resize((1078,640))]
S=Image.new('RGB',(2180,640)); x=0
for i in im: S.paste(i,(x,0)); x+=i.width+8
S.save('/tmp/m.png')
