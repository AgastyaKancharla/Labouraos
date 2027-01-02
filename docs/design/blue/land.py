"""The land of the You are in page, by day and by night with lit windows: assets/sky/land-day.webp and land-night.webp"""
import re,io,os
from playwright.sync_api import sync_playwright
from PIL import Image
R='/home/claude/laboura/'; t=open('/home/claude/backup/laboura-1jan-before-sunrise/src/J07-ProfileReady.html').read()
svg=re.search(r'<svg class="land dayland".*?</svg>',t,re.S)[0]
svg=re.sub(r'<circle class="a-sunrise"[^>]*/>','',svg); svg=re.sub(r' style="animation-delay:[^"]*"','',svg)
WARM={'#5B3310':'#FFB95A','#8FB0EC':'#FFD48A','#8A5A22':'#E99A3C','#4E6FA8':'#FFC062','#8FB0DE':'#FFE3A8'}
def night(m):
    c=m[0].upper()
    if c in WARM: return WARM[c]
    h=c[1:] if len(c)==7 else ''.join(q*2 for q in c[1:]); r,g,b=[int(h[i:i+2],16) for i in(0,2,4)]; l=(.3*r+.59*g+.11*b)/255; l=l**1.7
    A,B=(5,13,48),(52,98,205); return '#%02x%02x%02x'%tuple(round(x+(y-x)*l*.74) for x,y in zip(A,B))
nob=re.sub(r'<g fill="none" stroke="#5F86C4".*?</g>','',svg,count=1,flags=re.S); hull=max(re.findall(r'<path d="[^"]*" fill="#5B3310"[^>]*/>',nob),key=lambda p:nob.rfind(p)); nob=nob.replace(hull,hull.replace('#5B3310','#0A1C5A'))
dark=re.sub(r'#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b(?=")',night,nob)
os.makedirs(R+'project/assets/sky',exist_ok=True)
with sync_playwright() as p:
    b=p.chromium.launch(); g=b.new_page(viewport={'width':390,'height':844},device_scale_factor=2)
    for n,s in (('day',svg),('night',dark)):
        g.set_content('<style>*{margin:0}html,body{background:transparent}.land{position:absolute;left:0;bottom:80px;overflow:visible}</style>'+s); g.wait_for_timeout(200)
        Image.open(io.BytesIO(g.screenshot(omit_background=True,clip={'x':0,'y':404,'width':390,'height':380}))).save(R+f'project/assets/sky/land-{n}.webp',quality=86,method=6)
