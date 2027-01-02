exec(open('/home/claude/laboura/itest.py').read().split('T={')[0])
S=[('J05-PayTime',['button:has-text("Night")','[aria-label="More pay"]','[aria-label="More pay"]','[aria-label="More pay"]','[aria-label="More pay"]','[aria-label="More pay"]','[aria-label="More pay"]','button:has-text("Part time")']),('J05-PayTime',['button:has-text("Any")']),('J03-Work',['text=Add my own work','FILL#own=paint','.sheet .btn']),('J13-Search',['text=Delivery in Jayanagar']),('J45-Profile',['text=How a business sees me']),('B17-Applicants',['text=Stock Helper 3','text=Asha, 25']),('J12-AllWork',['button:has-text("Waiter")']),('J10-Home',['text=Hotel Cook','text=Apply Now'])]
from PIL import Image
with sync_playwright() as p:
    b=p.chromium.launch(); g=b.new_page(viewport={'width':390,'height':1300}); g.route('**/*',serve); ims=[]
    for k,(n,st) in enumerate(S):
        g.goto(f'http://p.local/{n}.dc.html'); g.wait_for_selector('.app'); g.wait_for_timeout(500)
        for sel in st:
            if sel.startswith('FILL'): a,v=sel[4:].split('=',1); g.locator(a).first.fill(v)
            else: g.locator(sel).first.click()
            g.wait_for_timeout(200)
        g.wait_for_timeout(2300); g.locator('.app').first.screenshot(path=f'/tmp/s{k}.png'); ims.append(Image.open(f'/tmp/s{k}.png').convert('RGB'))
    W=Image.new('RGB',(4*400,2*1360),'#8794AE')
    for k,i in enumerate(ims): W.paste(i,((k%4)*400,(k//4)*1360))
    W.save('/tmp/snap.png')
