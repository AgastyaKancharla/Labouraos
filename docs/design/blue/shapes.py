"""Turns simple drawings into points of light: src/dots.json. Coordinates are in the 390 wide top of a page."""
import json,re,random,math
from PIL import Image,ImageDraw,ImageFont,ImageFilter
import numpy as np
random.seed(7); K=4
def canvas(w=200,h=200): i=Image.new('L',(w*K,h*K),0); return i,ImageDraw.Draw(i)
def s(*a): return [v*K for v in a]
def points(img,n,edge=.55):
    """n points: most on the outline, the rest inside, spread evenly"""
    a=np.array(img)>128; e=a&~(np.array(img.filter(ImageFilter.MinFilter(9)))>128); out=[]
    for mask,k in ((e,int(n*edge)),(a&~e,n-int(n*edge))):
        ys,xs=np.where(mask)
        if not len(xs): continue
        cand=[(xs[i]/K,ys[i]/K) for i in np.random.RandomState(3).choice(len(xs),min(len(xs),k*14),replace=False)]
        # best spread: keep a point only if it is far enough from the kept ones
        r=math.sqrt(mask.sum()/K/K/max(1,k))*.86; kept=[]; g={}
        while len(kept)<k and r>.2:
            kept=[]; g={}
            for x,y in cand:
                c=(int(x/r),int(y/r))
                if any(math.hypot(x-p,y-q)<r for dx in(-1,0,1) for dy in(-1,0,1) for p,q in g.get((c[0]+dx,c[1]+dy),())): continue
                g.setdefault(c,[]).append((x,y)); kept.append((x,y))
                if len(kept)>=k: break
            r*=.93
        out+=kept
    return out
def put(pts,cx,cy,h,src=200,col=0): z=h/src; return [[round(cx+(x-src/2)*z,1),round(cy+(y-src/2)*z,1),col] for x,y in pts]
def person(d,x,y,z,hat=''):
    d.ellipse(s(x-15*z,y-48*z,x+15*z,y-16*z),fill=255); d.rounded_rectangle(s(x-30*z,y-10*z,x+30*z,y+44*z),radius=24*z*K,fill=255); d.rectangle(s(x-30*z,y+18*z,x+30*z,y+44*z),fill=255)
    if hat=='chef': d.rectangle(s(x-13*z,y-60*z,x+13*z,y-46*z),fill=255); [d.ellipse(s(x+q*z-11*z,y-76*z,x+q*z+11*z,y-54*z),fill=255) for q in(-11,0,11)]
    if hat=='helm': d.pieslice(s(x-20*z,y-62*z,x+20*z,y-22*z),180,360,fill=255); d.rounded_rectangle(s(x-25*z,y-44*z,x+25*z,y-38*z),radius=2*K,fill=255)
def shop(d,x,y,z):
    d.polygon(s(x-34*z,y-40*z,x+34*z,y-40*z,x+42*z,y-12*z,x-42*z,y-12*z),fill=255); d.rectangle(s(x-32*z,y-6*z,x+32*z,y+40*z),fill=255); d.rectangle(s(x+4*z,y+8*z,x+22*z,y+40*z),fill=0); d.rectangle(s(x-24*z,y+4*z,x-6*z,y+20*z),fill=0)
def bag(d,x,y,z):
    d.rounded_rectangle(s(x-18*z,y-44*z,x+18*z,y-10*z),radius=9*z*K,fill=255); d.rounded_rectangle(s(x-10*z,y-36*z,x+10*z,y-14*z),radius=5*z*K,fill=0); d.rounded_rectangle(s(x-42*z,y-24*z,x+42*z,y+38*z),radius=12*z*K,fill=255); d.rectangle(s(x-42*z,y+2*z,x+42*z,y+6*z),fill=0); d.rounded_rectangle(s(x-7*z,y-3*z,x+7*z,y+12*z),radius=3*z*K,fill=255)
S={}
# welcome, first: people on the left, shops on the right
i,d=canvas(390,200); person(d,34,122,.74,'chef'); person(d,86,110,.98,'helm'); person(d,138,122,.74); shop(d,250,126,.66); shop(d,306,106,.98); shop(d,360,126,.62)
S['sides']=[[round(x,1),round(y+62,1),0 if x<195 else 1] for x,y in points(i,1900,.6)]
# welcome, then: the logo in its own colours, dark parts lifted so that they glow on the night blue
e=Image.open('/home/claude/proto/site/img/emblem.png').convert('RGBA').resize((256*4,243*4),Image.LANCZOS); al=np.array(e)[...,3]
qq=e.convert('RGB').quantize(26,method=Image.MEDIANCUT,dither=0); pal=np.array(qq.getpalette()[:78]).reshape(-1,3); qa=np.array(qq)
def lift(c):
    r,g,b=[int(v) for v in c]; l=.3*r+.59*g+.11*b
    if l<70: f=l/70; return (int(26+30*f),int(74+50*f),int(170+60*f))
    m=max(r,g,b); f=min(1.18,255/m); return tuple(int(min(255,v*f)) for v in (r,g,b))
PAL=[(255,255,255),(214,230,255),(255,154,61)]; idx={}; S['logo']=[]; st=2.92; z=206/243; row=0; y=st/2
while y<243:
    x=st/2+(st/2 if row%2 else 0)
    while x<256:
        X,Y=int(x*4),int(y*4)
        if al[Y,X]>150:
            c=lift(pal[qa[Y,X]]); c=tuple(v//12*12 for v in c)
            if c not in idx: idx[c]=len(PAL); PAL.append(c)
            S['logo'].append([round(195+(x-128)*z,1),round(152+(y-121)*z,1),idx[c]])
        x+=st
    y+=st*.866; row+=1
random.shuffle(S['logo'])
# type the code: a lock
i,d=canvas(); d.arc(s(62,18,138,110),180,360,fill=255,width=17*K); d.rectangle(s(62,62,79,98),fill=255); d.rectangle(s(121,62,138,98),fill=255); d.rounded_rectangle(s(40,90,160,182),radius=20*K,fill=255); d.ellipse(s(88,114,112,138),fill=0); d.polygon(s(94,130,106,130,110,160,90,160),fill=0)
S['lock']=put(points(i,1080),195,148,128)
# what do you want to do: a worker with a bag, a shop with its team, two friends and a coin
def wide(fn,n=1500):
    i,d=canvas(390,200); fn(i,d); return [[round(x,1),round(y+36,1),0] for x,y in points(i,n,.62)]
def halo(d,x,y,z): d.ellipse(s(x-19*z,y-52*z,x+19*z,y-12*z),fill=0); d.rounded_rectangle(s(x-34*z,y-14*z,x+34*z,y+60*z),radius=27*z*K,fill=0)
def job(i,d):
    person(d,170,118,1.42,'helm'); d.rounded_rectangle(s(196,92,292,176),radius=16*K,fill=0); bag(d,244,142,.96)
def staff(i,d):
    shop(d,195,92,1.5)
    for x,h in((112,'chef'),(278,'helm')): halo(d,x,130,.98); person(d,x,130,.92,h)
def refer(i,d):
    person(d,112,122,1.18); person(d,278,122,1.18); d.ellipse(s(157,34,233,110),fill=255); d.ellipse(s(164,41,226,103),fill=0)
    L=lambda x0,y0,x1,y1:d.rounded_rectangle(s(x0,y0,x1,y1),radius=1*K,fill=255)
    L(180,54,210,59.5); L(180,64,210,69.5); d.arc(s(177,54,203,80),-90,90,fill=255,width=int(5.5*K)); L(180,75,192,80); d.line(s(184,78,203,95),fill=255,width=int(6*K))
S['job']=wide(job); S['staff']=wide(staff); S['refer']=wide(refer)
CX,CY=304,163
i,d=canvas(); person(d,100,112,1.5); S['me']=put(points(i,1080),CX,CY,140)
# tools: a hammer and a spanner, crossed
def tool(kind):
    t,q=canvas()
    if kind=='h': q.rounded_rectangle(s(91,60,109,190),radius=8*K,fill=255); q.rounded_rectangle(s(58,26,142,62),radius=8*K,fill=255); q.polygon(s(142,28,170,44,142,60),fill=255)
    else: q.rounded_rectangle(s(90,60,110,176),radius=6*K,fill=255); q.ellipse(s(68,10,132,74),fill=255); q.polygon(s(86,0,114,0,112,42,88,42),fill=0); q.ellipse(s(80,156,120,196),fill=255); q.ellipse(s(92,168,108,184),fill=0)
    return t
h=tool('h').rotate(-42,resample=Image.BICUBIC); w=tool('w').rotate(42,resample=Image.BICUBIC); gap=w.filter(ImageFilter.MaxFilter(25)); hh=np.array(h); hh[np.array(gap)>128]=0; S['tools']=put(points(Image.fromarray(np.maximum(hh,np.array(w))),1100),CX,CY,136)
# India, with a light on Bengaluru
raw=re.search(r'"p":\[([^\]]*)\]',open('/home/claude/proto/site/js/indiamap.js').read())[1].split(','); P=[(float(raw[q]),float(raw[q+1])) for q in range(0,len(raw)-2,3)]
xs,ys=[p[0] for p in P],[p[1] for p in P]; H=max(ys)-min(ys); st=.00717; z=150/H; near=set((round(x/st),round(y/st)) for x,y in P)
edge=[p for p in P if sum((round(p[0]/st)+dx,round(p[1]/st)+dy) in near for dx,dy in((1,0),(-1,0),(0,1),(0,-1)))<4]; inside=[p for p in P if p not in set(edge)]
random.shuffle(edge); random.shuffle(inside); mx,my=(max(xs)+min(xs))/2,(max(ys)+min(ys))/2
conv=lambda p,c: [round(CX-4+(p[0]-mx)*z,1),round(CY-(p[1]-my)*z,1),c]
S['india']=[conv(p,0) for p in edge[:640]]+[conv(p,1) for p in inside[:640]]
lon,lat=77.59,12.97; # the map runs from 68.1 to 97.4 east and 6.7 to 37.1 north
bx=min(xs)+(lon-68.1)/(97.4-68.1)*(max(xs)-min(xs)); by=min(ys)+(lat-(8.0 if min(ys)>-.5 else 6.7))/(37.1-8.0)*(max(ys)-min(ys)); S['pin']=conv((bx,by),2)
# pay: the rupee in a ring
i,d=canvas(); d.ellipse(s(6,6,194,194),fill=255); d.ellipse(s(15,15,185,185),fill=0); L=lambda x0,y0,x1,y1:d.rounded_rectangle(s(x0,y0,x1,y1),radius=3*K,fill=255)
L(62,48,142,62); L(62,76,142,90); d.arc(s(56,48,124,118),-90,90,fill=255,width=15*K); d.rectangle(s(62,103,92,118),fill=255); d.line(s(72,112,120,160),fill=255,width=17*K); S['rupee']=put(points(i,1150,.6),CX,CY,138)
# permission: a shield with a tick
i,d=canvas(); sh=[(100,8),(176,36),(176,96),(166,134),(140,166),(100,192),(60,166),(34,134),(24,96),(24,36)]; d.polygon(s(*[v for p in sh for v in p]),fill=255); d.line(s(62,102,90,130,140,74),fill=0,width=17*K,joint='curve'); S['shield']=put(points(i,1150,.5),CX,CY,140)
# the work a person taps
def ring(d,x,y,r,w): d.ellipse(s(x-r,y-r,x+r,y+r),fill=255); d.ellipse(s(x-r+w,y-r+w,x+r-w,y+r-w),fill=0)
def line(d,p,w,f=255): d.line(s(*p),fill=f,width=int(w*K),joint='curve'); [d.ellipse(s(p[i]-w/2,p[i+1]-w/2,p[i]+w/2,p[i+1]+w/2),fill=f) for i in range(0,len(p),2)]
rr=lambda d,x0,y0,x1,y1,r,f=255: d.rounded_rectangle(s(x0,y0,x1,y1),radius=r*K,fill=f)
W={}
def work(n):
    def g(fn): i,d=canvas(); j=fn(i,d); W[n]=put(points(j or i,1100),CX,CY,138); return fn
    return g
@work('scooter')
def _(i,d):
    line(d,(132,44,150,44),9); line(d,(138,46,158,140),12); d.polygon(s(150,92,166,140,140,140),fill=255); rr(d,52,104,120,126,11); d.polygon(s(44,122,116,122,112,150,38,150),fill=255); line(d,(100,146,152,146),13); rr(d,26,48,84,98,8); d.rectangle(s(26,66,84,71),fill=0)
    for x in(54,162): d.ellipse(s(x-27,123,x+27,177),fill=0); ring(d,x,152,22,9)
@work('car')
def _(i,d):
    d.polygon(s(52,42,148,42,170,96,30,96),fill=255); d.polygon(s(62,54,138,54,152,90,48,90),fill=0); rr(d,20,92,180,150,16); rr(d,30,140,60,172,7); rr(d,140,140,170,172,7); [d.ellipse(s(x-11,106,x+11,128),fill=0) for x in(48,152)]; rr(d,76,112,124,128,5,0)
@work('hat')
def _(i,d):
    [d.ellipse(s(x-r,y-r,x+r,y+r),fill=255) for x,y,r in((58,74,36),(142,74,36),(100,56,40))]; d.polygon(s(52,90,148,90,144,146,56,146),fill=255); d.rectangle(s(50,132,150,138),fill=0); rr(d,54,138,146,172,6); [line(d,(x,100,x,122),5,0) for x in(80,100,120)]
@work('broom')
def _(i,d):
    line(d,(142,20,104,92),11); d.polygon(s(84,84,126,106,114,122,72,100),fill=255); d.polygon(s(70,106,114,128,98,184,22,146),fill=255); [line(d,p,4,0) for p in((82,120,56,158),(96,128,78,170))]
    rr(d,132,126,180,178,7); d.arc(s(134,100,178,150),180,360,fill=255,width=6*K); d.rectangle(s(132,138,180,143),fill=0)
@work('guard')
def _(i,d):
    d.polygon(s(16,72,60,40,100,30,140,40,184,72,160,104,40,104),fill=255); rr(d,40,110,160,132,4); d.pieslice(s(34,96,166,176),14,166,fill=255); d.pieslice(s(30,72,170,138),0,180,fill=0); rr(d,40,108,160,131,4); d.polygon(s(100,50,118,57,117,74,100,88,83,74,82,57),fill=0)
@work('sale')
def _(i,d):
    d.arc(s(68,18,132,96),180,360,fill=255,width=10*K); d.polygon(s(40,60,160,60,172,180,28,180),fill=255); [d.ellipse(s(x-7,74,x+7,88),fill=0) for x in(73,127)]; d.arc(s(66,84,134,146),20,160,fill=0,width=9*K)
@work('box')
def _(i,d):
    d.polygon(s(100,18,176,56,176,140,100,184,24,140,24,56),fill=255); line(d,(26,58,100,96,174,58),6,0); line(d,(100,96,100,182),6,0); line(d,(62,38,138,77,138,104),6,0)
@work('tray')
def _(i,d):
    d.ellipse(s(89,28,111,50),fill=255); d.pieslice(s(28,48,172,204),180,360,fill=255); d.arc(s(48,68,152,190),195,262,fill=0,width=7*K); rr(d,14,134,186,150,8); d.rectangle(s(20,126,180,132),fill=0)
@work('bolt')
def _(i,d): d.polygon(s(116,8,40,112,92,112,78,192,162,80,108,80),fill=255)
@work('scissors')
def _(i,d):
    line(d,(74,132,146,20),13); line(d,(126,132,54,20),13); ring(d,62,154,27,10); ring(d,138,154,27,10); d.ellipse(s(94,88,106,100),fill=0)
@work('laptop')
def _(i,d): rr(d,36,42,164,136,10); rr(d,47,53,153,125,4,0); [line(d,p,7) for p in((62,74,118,74),(62,92,138,92),(62,110,100,110))]; d.polygon(s(28,142,172,142,190,164,10,164),fill=255)
@work('call')
def _(i,d):
    d.arc(s(34,26,166,166),180,360,fill=255,width=13*K); rr(d,24,92,58,146,13); rr(d,142,92,176,146,13); d.arc(s(70,96,166,178),20,95,fill=255,width=8*K); rr(d,92,166,126,184,9)
@work('heart')
def _(i,d):
    d.ellipse(s(18,34,106,122),fill=255); d.ellipse(s(94,34,182,122),fill=255); d.polygon(s(27,104,173,104,100,184),fill=255); line(d,(38,98,74,98,88,72,108,124,120,98,162,98),7,0)
@work('gear')
def _(i,d):
    for a in range(8): q=a*math.pi/4; x,y=math.cos(q),math.sin(q); d.polygon(s(100+x*60-y*20,100+y*60+x*20,100+x*88-y*13,100+y*88+x*13,100+x*88+y*13,100+y*88-x*13,100+x*60+y*20,100+y*60-x*20),fill=255)
    d.ellipse(s(34,34,166,166),fill=255); d.ellipse(s(72,72,128,128),fill=0)
@work('shirt')
def _(i,d): d.polygon(s(66,26,134,26,186,62,164,100,146,88,146,178,54,178,54,88,36,100,14,62),fill=255); d.pieslice(s(76,2,124,50),0,180,fill=0); line(d,(100,62,100,176),4,0)
def place(n):
    def g(fn): i,d=canvas(); fn(i,d); W[n]=put(points(i,1080),CX,CY,142); return fn
    return g
@place('her')
def _(i,d):
    d.ellipse(s(84,8,116,38),fill=255); d.ellipse(s(66,24,134,98),fill=255); d.rounded_rectangle(s(66,58,134,112),radius=16*K,fill=255); d.ellipse(s(79,40,121,92),fill=0); d.ellipse(s(83,44,117,88),fill=255); d.rounded_rectangle(s(52,104,148,190),radius=34*K,fill=0); d.rounded_rectangle(s(56,108,144,186),radius=32*K,fill=255); d.rectangle(s(56,150,144,186),fill=255); d.polygon(s(86,106,114,106,100,130),fill=0)
@place('sun')
def _(i,d):
    d.ellipse(s(58,58,142,142),fill=255)
    for a in range(12): q=a*math.pi/6; x,y=math.cos(q),math.sin(q); line(d,(100+x*58,100+y*58,100+x*(84 if a%2 else 92),100+y*(84 if a%2 else 92)),9)
@place('moon')
def _(i,d):
    d.ellipse(s(26,26,170,170),fill=255); d.ellipse(s(70,6,196,132),fill=0)
    for x,y,r in((140,60,9),(164,96,6),(116,34,5)): d.polygon(s(x,y-r*1.7,x+r*.5,y-r*.5,x+r*1.7,y,x+r*.5,y+r*.5,x,y+r*1.7,x-r*.5,y+r*.5,x-r*1.7,y,x-r*.5,y-r*.5),fill=255)
@place('both')
def _(i,d):
    d.ellipse(s(26,60,98,132),fill=255)
    for a in range(12): q=a*math.pi/6; x,y=math.cos(q),math.sin(q); line(d,(62+x*46,96+y*46,62+x*60,96+y*60),7)
    d.ellipse(s(104,70,196,162),fill=0); d.ellipse(s(108,74,192,158),fill=255); d.ellipse(s(134,60,208,134),fill=0)
@place('spot')
def _(i,d):
    d.ellipse(s(44,8,156,120),fill=255); d.polygon(s(50,86,150,86,100,176),fill=255); d.ellipse(s(76,40,124,88),fill=0); d.ellipse(s(56,170,144,194),fill=0); d.arc(s(44,160,156,196),-20,200,fill=255,width=6*K)
i,d=canvas(); d.arc(s(62,4,138,96),180,360,fill=255,width=17*K); d.rectangle(s(62,48,79,98),fill=255); d.rectangle(s(121,48,138,68),fill=255); d.rounded_rectangle(s(40,90,160,182),radius=20*K,fill=255); d.line(s(76,136,94,154,126,118),fill=0,width=12*K,joint='curve'); W['open']=put(points(i,1080),195,148,128)
@place('boss')
def _(i,d):
    person(d,100,112,1.5); d.polygon(s(88,98,112,98,106,112,118,150,100,166,82,150,94,112),fill=0); d.polygon(s(93,102,107,102,103,113,112,148,100,158,88,148,97,113),fill=255)
@place('store')
def _(i,d): shop(d,100,104,2.05); d.rounded_rectangle(s(46,2,154,20),radius=5*K,fill=255)
@place('cam')
def _(i,d):
    d.polygon(s(70,34,130,34,144,58,56,58),fill=255); d.rounded_rectangle(s(14,54,186,166),radius=20*K,fill=255); d.ellipse(s(62,70,138,146),fill=0); d.ellipse(s(70,78,130,138),fill=255); d.ellipse(s(84,92,116,124),fill=0); d.ellipse(s(152,68,168,84),fill=0)
@place('factory')
def _(i,d):
    d.polygon(s(16,180,16,92,70,60,70,92,124,60,124,92,150,92,154,24,176,24,184,180),fill=255); [d.rectangle(s(x,118,x+22,142),fill=0) for x in(34,74,114)]
@place('paper')
def _(i,d):
    d.rounded_rectangle(s(36,10,150,190),radius=12*K,fill=255); [d.rounded_rectangle(s(54,y,132 if y<90 else 104,y+8),radius=4*K,fill=0) for y in(36,60,84)]; d.line(s(56,140,72,156,104,120),fill=0,width=10*K,joint='curve')
    d.polygon(s(168,64,188,78,138,160,116,170,118,146),fill=0); d.polygon(s(168,72,182,82,136,155,121,163,122,146),fill=255)
def crowd(n,P):
    i,d=canvas(); 
    for x,y,z in P: d.ellipse(s(x-19*z,y-52*z,x+19*z,y-12*z),fill=0); d.rounded_rectangle(s(x-34*z,y-14*z,x+34*z,y+52*z),radius=27*z*K,fill=0); person(d,x,y,z)
    W[n]=put(points(i,1100),CX,CY,142)
crowd('t1',[(62,110,.95),(138,110,.95)]); crowd('t2',[(52,84,.7),(148,84,.7),(100,72,.7),(74,138,.9),(130,138,.9)])
crowd('t3',[(x,58,.55) for x in(30,76,124,170)]+[(x,104,.66) for x in(48,100,152)]+[(x,154,.8) for x in(70,130)]); crowd('t4',[(x,38,.42) for x in(22,62,100,138,178)]+[(x,76,.5) for x in(38,80,122,164)]+[(x,118,.58) for x in(24,76,126,176)]+[(x,164,.7) for x in(48,102,156)])
S.update(W)
# the line is white and the inside light blue, so that each shape has a body
for k in S:
    if k in ('logo','sides','india','pin'): continue
    n=len(S[k]); e=.6 if k in('rupee',) else .55
    if k in('shield',): e=.5
    m=int(n*e); [p.__setitem__(2,0 if j<m else 1) for j,p in enumerate(S[k])]; random.shuffle(S[k])
for k in('sides','india'): random.shuffle(S[k])
json.dump({'colours':['#%02x%02x%02x'%c for c in PAL],'shapes':S},open('/home/claude/laboura/src/dots.json','w'),separators=(',',':'))
print({k:len(v) for k,v in S.items()},len(PAL))

pin=S.pop('pin'); open('/home/claude/laboura/proto/dots-data.js','w').write('// Points of light for the sign-up pages. Made by shapes.py\nconst DOTS = '+json.dumps({'colours':['#%02x%02x%02x'%c for c in PAL],'pin':pin,'shapes':S},separators=(',',':'))+';\n')
