"""The LABOURA lettering of the company as a font. Any text that says Laboura in class lb is drawn with it: assets/fonts/laboura.woff2"""
import re
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
t=open('/home/claude/proto/site/index.html').read(); sym=re.search(r'<symbol id="wm".*?</symbol>',t,re.S)[0]; D=re.findall(r' d="([^"]+)"',sym); circ=re.findall(r'<circle[^>]*>',sym); print(len(D),'paths',circ, 'evenodd' in sym)
CAP=700; k=CAP/141.5; side=18; wide=round(970*k+2*side)   # the letters are 141.5 units high in the drawing
def glyph(draw,w):
    p=T2CharStringPen(w,None); draw(p); return p.getCharString()
def mark(p):
    for d in D: parse_path(d,TransformPen(p,(k,0,0,-k,side,144.5*k)))
letters='LabourABOURl'
names=['.notdef','space']+sorted({f'g{ord(c)}' for c in 'LabouraABOURl'})+['mark']
fb=FontBuilder(1000,isTTF=False); fb.setupGlyphOrder(names); fb.setupCharacterMap({32:'space',160:'space',**{ord(c):f'g{ord(c)}' for c in 'LabouraABOURl'}})
W={n:0 for n in names}; W['mark']=wide; W['space']=250
cs={n:glyph((mark if n=='mark' else lambda p:None),W[n]) for n in names}
fb.setupCFF('Laboura-Name',{'FullName':'Laboura Name'},cs,{}); fb.setupHorizontalMetrics({n:(W[n],0) for n in names}); fb.setupHorizontalHeader(ascent=1038,descent=-222)
fb.setupNameTable({'familyName':'Laboura Name','styleName':'Regular'}); fb.setupOS2(sTypoAscender=1038,sTypoDescender=-222,usWinAscent=1038,usWinDescent=222,sCapHeight=CAP); fb.setupPost()
q=lambda w:' '.join(f'g{ord(c)}' for c in w)
f=''.join(f'feature {x} {{ sub {q("Laboura")} by mark; sub {q("LABOURA")} by mark; }} {x};\n' for x in('ccmp','rlig','liga'))
addOpenTypeFeaturesFromString(fb.font,'languagesystem DFLT dflt;\nlanguagesystem latn dflt;\n'+f)
fb.font.flavor='woff2'; fb.save('/home/claude/laboura/project/assets/fonts/laboura.woff2'); print('width',wide)
