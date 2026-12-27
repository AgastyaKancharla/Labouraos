"""The LABOURA lettering (customer/assets/wordmark.png) as a small font: only the letters of the name, big and small alike."""
import cv2,numpy as np,potrace
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
W='/home/claude/pages/customer/assets/wordmark.png'
a=cv2.imread(W,-1)[:,:,3]; H=a.shape[0]
K=4; A=cv2.GaussianBlur(cv2.resize(a,None,fx=K,fy=K,interpolation=cv2.INTER_CUBIC),(0,0),2.2)
def cut(x0,x1): m=np.zeros_like(A); m[:,x0*K:x1*K]=A[:,x0*K:x1*K]; return m
B0=343; A1=131; DX=990-A1
letA=cut(A1,B0-3)
# find the exact shift of the second A by its dot
_,_,s,c=cv2.connectedComponentsWithStats((a>127).astype('uint8')); dots=sorted([c[i][0] for i in range(len(s)) if 1000<s[i][4]<2200]); DX=dots[1]-dots[0]; print('A shift',DX)
shift=np.zeros_like(A); d=int(round(DX*K)); shift[:,d:]=letA[:,:-d]
R=cut(845,1200); R=np.where(cv2.dilate(shift,np.ones((5,5),np.uint8))>90,0,R)
# keep the biggest piece of R
n,l,s2,_=cv2.connectedComponentsWithStats((R>127).astype('uint8')); R=np.where(l==1+np.argmax(s2[1:,4]),R,0).astype('uint8')
parts={'L':(cut(0,130),0),'A':(letA,A1),'B':(cut(B0,497),B0),'O':(cut(497,677),498),'U':(cut(680,840),682),'R':(R,847)}
nextx={'L':A1,'A':B0,'B':498,'O':682,'U':847,'R':A1+DX}
CAP=175; S=640/CAP; BASE=178   # capital height 640 of 1000
def glyph(img,x0):
    pen=TTGlyphPen(None); q=Cu2QuPen(pen,0.6,reverse_direction=False)
    path=potrace.Bitmap(img<=127).trace(turdsize=60,alphamax=0.85,opttolerance=0.4)
    f=lambda p:((p.x/K-x0)*S,(BASE-p.y/K)*S)
    for c in path:
        q.moveTo(f(c.start_point))
        for g in c.segments:
            if g.is_corner: q.lineTo(f(g.c)); q.lineTo(f(g.end_point))
            else: q.curveTo(f(g.c1),f(g.c2),f(g.end_point))
        q.closePath()
    return pen.glyph()
SIDE=26
glyphs={'.notdef':TTGlyphPen(None).glyph()}; adv={'.notdef':(500,0)}
for k,(img,x0) in parts.items(): glyphs[k]=glyph(img,x0); adv[k]=(round((nextx[k]-x0)*S),0)
# the first letter and the last need a little air beside the words around the name
fb=FontBuilder(1000,isTTF=True); fb.setupGlyphOrder(list(glyphs)); cm={}
for k in parts: cm[ord(k)]=k; cm[ord(k.lower())]=k
fb.setupCharacterMap(cm); fb.setupGlyf(glyphs)
g=fb.font['glyf']; fb.setupHorizontalMetrics({k:(w,getattr(g[k],'xMin',0) or 0) for k,(w,_) in adv.items()})
fb.setupHorizontalHeader(ascent=1025,descent=-275); fb.setupNameTable({'familyName':'LabouraName','styleName':'Regular','psName':'LabouraName-Regular','uniqueFontIdentifier':'LabouraName 1','fullName':'LabouraName','version':'Version 1.0'})
fb.setupOS2(sTypoAscender=1025,sTypoDescender=-275,usWinAscent=1120,usWinDescent=275,sCapHeight=640,sxHeight=640); fb.setupPost()
fb.save('/home/claude/pages/customer/assets/fonts/LabouraName.ttf') if __import__('os').makedirs('/home/claude/pages/customer/assets/fonts',exist_ok=True) is None else 0
print(adv)
