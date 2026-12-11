import sys
sys.path.insert(0,'/tmp/demo/js')
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import engine
SORA800, PLEX500 = engine.SORA800, engine.PLEX500
W,H=1080,1920
NAVY=(8,30,84); BLUE=(0,85,192)
def bg():
    im=Image.new('RGB',(W,H)); d=ImageDraw.Draw(im)
    for y in range(H):
        t=y/H; d.line([(0,y),(W,y)],fill=tuple(int(NAVY[i]*(1-t)+BLUE[i]*t) for i in range(3)))
    return im
def rounded(im,r):
    m=Image.new('L',im.size,0); ImageDraw.Draw(m).rounded_rectangle([0,0,im.size[0]-1,im.size[1]-1],r,fill=255); return m
def shot(src,title,sub,out):
    im=bg(); d=ImageDraw.Draw(im)
    f1=ImageFont.truetype(SORA800,70); f2=ImageFont.truetype(PLEX500,38)
    y=110
    fr=ImageFont.truetype(engine.PLEX700,70)
    for line in title.split('\n'):
        runs=[(ch, fr if ch=='₹' else f1) for ch in line]
        w=sum(d.textlength(c,font=f) for c,f in runs); x0=(W-w)/2
        for c,f in runs:
            d.text((x0,y+72),c,font=f,fill='white',anchor='ls'); x0+=d.textlength(c,font=f)
        y+=86
    y+=8
    w=d.textlength(sub,font=f2); d.text(((W-w)/2,y),sub,font=f2,fill=(252,206,0))
    top=y+80
    ph=Image.open(src).convert('RGB')
    h=H-top-70; w=int(ph.width*h/ph.height)
    ph=ph.resize((w,h),Image.LANCZOS)
    x=(W-w)//2
    sh=Image.new('RGBA',(w+80,h+80),(0,0,0,0)); ImageDraw.Draw(sh).rounded_rectangle([40,50,w+40,h+40],46,fill=(0,0,0,120)); sh=sh.filter(ImageFilter.GaussianBlur(22))
    im.paste(sh,(x-40,top-40),sh)
    frame=Image.new('RGB',(w+24,h+24),(255,255,255)); im.paste(frame,(x-12,top-12),rounded(frame,52))
    im.paste(ph,(x,top),rounded(ph,42))
    im.save(out,quality=92)
shots=[
 ('/tmp/demo/frames/f002.jpg','Jobs and staff,\nchecked and near you','Find a job · Hire staff · Refer and earn'),
 ('/tmp/demo/frames/f018.jpg','A suitable job offer\nin 30 days','Or your ₹499 back'),
 ('/tmp/demo/frames/f022.jpg','Your ID checked\nin seconds','From your Aadhaar QR. We never keep the number'),
 ('/tmp/demo/biz/f021.jpg','Your first hire\nis ₹499','Or 15% with free replacements'),
 ('/tmp/demo/biz/f026.jpg','Checked candidates,\ninterviews booked','Give the result in the app'),
 ('/tmp/demo/ref/f022.jpg','Refer and earn\n₹150','When the person you send joins a job'),
]
for i,(s,t,u) in enumerate(shots,1): shot(s,t,u,f'/tmp/store/phone-{i}.jpg')
# feature graphic 1024x500
fg=Image.new('RGB',(1024,500)); d=ImageDraw.Draw(fg)
for x in range(1024):
    t=x/1024; d.line([(x,0),(x,500)],fill=tuple(int(NAVY[i]*(1-t)+BLUE[i]*t) for i in range(3)))
icon=Image.open('/home/claude/labouraos/customer/assets/icon.png').convert('RGB').resize((300,300),Image.LANCZOS)
fg.paste(icon,(70,100),rounded(icon,66))
wm=Image.open('/home/claude/labouraos/customer/assets/wordmark.png').convert('RGBA')
ww=520; wm=wm.resize((ww,int(wm.height*ww/wm.width)),Image.LANCZOS)
fg.paste(wm,(430,150),wm)
f=ImageFont.truetype(PLEX500,34)
d.text((434,150+wm.height+30),'Verified jobs and staff, now in 8 states across India',font=f,fill='white')
fg.save('/tmp/store/feature-graphic.png')
print('ok', Image.open('/tmp/store/phone-1.jpg').size, wm.size)
