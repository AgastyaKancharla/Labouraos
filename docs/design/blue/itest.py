import os
from playwright.sync_api import sync_playwright
R='/home/claude/laboura/'; RT=open('/opt/frame-emulator/run/type-7v23mpof/artifact-type/dc-runtime.js').read()
def serve(rt):
    u=rt.request.url.split('?')[0]
    if u.endswith('/support.js'): return rt.fulfill(body=RT,content_type='text/javascript')
    if u.startswith('http://p.local/'):
        f=R+'project/'+u[15:]; return rt.fulfill(path=f) if os.path.exists(f) else rt.fulfill(status=404,body='')
    return rt.abort()
T={
'J10-Home':[('.job10 button','JP Nagar'),('text=Apply Now','You are applying for'),('.host .host [aria-label=Back]','Jobs for you')],
'J10z-HomeBefore':[('text=Hotel Cook','Hotel Cook'),('text=Apply Now','You are applying for'),('[aria-label=Back]','Apply Now'),('.host .host [aria-label=Back]','Nearby Jobs')],
'J14-Jobs':[('button.chip:has-text("Helper")','3 jobs, nearest'),('text=Kitchen Helper','Cut vegetables'),('.host [aria-label=Back]','Helper jobs'),('button.chip:has-text("All")','35 jobs'),('text=Show 31 more jobs','Restaurant Waiter'),('text=Sort','Filter and sort'),('button.chip:has-text("Night")','Show 5 jobs'),('text=Show 5 jobs','5 jobs, nearest'),('text=Filter is on','Clear all'),('text=Stay given >> nth=-1','Show'),('text=/^Show \\d+ job/','Filter is on')],
'J12-AllWork':[('button:has-text("Kitchen helper")','1 job open'),('[aria-label=Back] >> nth=-1','35 jobs open')],
'J13-Search':[('button.chip:has-text("Koramangala")','Jobs in Koramangala'),('.host [aria-label=Back]','Popular areas'),('FILL#q=wait','Waiter'),('button.li:has-text("Waiter")','2 jobs open')],
'J03-Work':[('.nine9 button >> nth=8','Beautician'),('FILL.sheet .search input=mason','Mason'),('.sheet .photo9','Type it the way'),('FILL#own=painter','Add Painter'),('.sheet .btn','Painter'),('button:has-text("Driver") >> nth=0','Driver')],
'J05-PayTime':[('[aria-label="More pay"]','₹15,500'),('button:has-text("Night")','Night'),('button:has-text("Any")','Any'),('button:has-text("Part time")','Part time')],
'J46-EditProfile':[('[aria-label="Change least pay"]','What job suits'),('.host [aria-label="More pay"]','₹15,500'),('.host .foot .btn','₹15,500 a month'),('[aria-label="Change area"]','How far'),('.host .chip:has-text("5 km")','5 km'),('.host .foot .btn','up to 5 km'),('[aria-label="Change work"]','What work do you do'),('.host button:has-text("Cook")','Cook'),('.host .foot .btn','Cook, 1 year')],
'B17-Applicants':[('text=Imran, 28','First day'),('text=No, not this one','You said no'),('text=Undo','Imran'),('text=Suits the job','Invite'),('text=Meena, 29','Invite for interview'),('[aria-label=Back]','People for you'),('text=Kiran, 26','waiting for an answer')],
'J45-Profile':[('text=How a business sees me','As a business sees you'),('text=Back to my profile','Refer a friend')],
'B34-Profile':[('text=How a job seeker sees us','checked this business'),('text=Back to my business','My staff')],
'J31-Applications':[('button.chip:has-text("Results")','No results yet'),('button.chip:has-text("Sent")','Courier Boy')],
'B24-Interviews':[('button.chip:has-text("Waiting")','Ramesh K')],'B14-Jobs':[('button.chip:has-text("Closed")','Billing Staff')],
'J48-Notifications':[('text=Mark all read','All read')],'J49-Settings':[('[aria-label="Fingerprint lock"]','Settings')],
'J52-MoneyBackAccount':[('button:has-text("Bank account")','IFSC')],
}
bad=0
with sync_playwright() as p:
    b=p.chromium.launch(); g=b.new_page(viewport={'width':390,'height':1300}); g.route('**/*',serve); g.on('pageerror',lambda e:print('JSERR',e)); g.on('console',lambda m:m.type in('error','warning') and 'ERR_FAILED' not in m.text and '404' not in m.text and print('CON',m.text[:160]))
    for n,st in T.items():
        g.goto(f'http://p.local/{n}.dc.html'); g.wait_for_selector('.app'); g.wait_for_timeout(500)
        for sel,want in st:
            try:
                if sel.startswith('FILL'): a,v=sel[4:].split('=',1); g.locator(a).first.fill(v,timeout=3000)
                else:
                    l=g.locator(sel); (l.last if 'aria-label=Back' in sel or sel.startswith('text=') and l.count()>1 and 'host' in g.inner_html('body')[:0] else l.first).click(timeout=3000)
                g.wait_for_timeout(350); ok=want in g.inner_text('body')
            except Exception as e: ok=False; print('   ',str(e)[:150])
            if not ok: bad+=1; print('FAIL',n,sel,'->',want)
        g.screenshot(path=R+f'shots/_i-{n}.png')
print('fails',bad)
