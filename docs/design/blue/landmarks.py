"""Draws the opening screen: one famous place for each of the 8 Laboura states. Run: python3 landmarks.py && python3 build.py Main"""
def f(x): return f'{x:.1f}'.rstrip('0').rstrip('.')
def rect(x,y,w,h,c,r=0,o=''): return f'<rect x="{f(x)}" y="{f(y)}" width="{f(w)}" height="{f(h)}" fill="{c}"'+(f' rx="{r}"' if r else '')+f'{o}/>'
def path(d,c,o=''): return f'<path d="{d}" fill="{c}"{o}/>'
def both(fn): return ''.join(fn(s) for s in (-1,1))
def onion(x,y,w,h,c,fin='#FFC857'):
    a=w/2; return path(f'M{f(x-a*.8)} {f(y)}C{f(x-a*1.35)} {f(y-h*.38)} {f(x-a*.75)} {f(y-h*.68)} {f(x-a*.2)} {f(y-h*.86)}Q{f(x)} {f(y-h*.93)} {f(x)} {f(y-h)}Q{f(x)} {f(y-h*.93)} {f(x+a*.2)} {f(y-h*.86)}C{f(x+a*.75)} {f(y-h*.68)} {f(x+a*1.35)} {f(y-h*.38)} {f(x+a*.8)} {f(y)}Z',c)+f'<path d="M{f(x)} {f(y-h+1)}V{f(y-h*1.16)}" stroke="{fin}" stroke-width="{f(max(1,w*.05))}" stroke-linecap="round"/>'
def arch(x,y,w,h,c): # pointed arch opening standing on y
    a=w/2; return path(f'M{f(x-a)} {f(y)}V{f(y-h*.58)}C{f(x-a)} {f(y-h*.82)} {f(x-a*.4)} {f(y-h*.92)} {f(x)} {f(y-h)}C{f(x+a*.4)} {f(y-h*.92)} {f(x+a)} {f(y-h*.82)} {f(x+a)} {f(y-h*.58)}V{f(y)}Z',c)
def rarch(x,y,w,h,c): a=w/2; return path(f'M{f(x-a)} {f(y)}V{f(y-h+a)}A{f(a)} {f(a)} 0 0 1 {f(x+a)} {f(y-h+a)}V{f(y)}Z',c)
GL='url(#lmglow)'
def taj():
    M,S='url(#marble)','#B9CEF5'; o=rect(-104,-9,208,9,S)+rect(-104,-9,208,2.500,'#fff')
    for x,h in ((-93,128),(93,128),(-68,112),(68,112)):
        o+=path(f'M{x-4.200} -9L{x-2.800} {-h}H{x+2.800}L{x+4.200} -9Z',M)
        for k in (.36,.66,1): o+=rect(x-5,-9-(h-9)*k,10,2.600,S,1)
        o+=rect(x-2.500,-h-8,5,8,M)+onion(x,-h-7,8,10,M)
    for s in (-1,1): o+=rect(s*33-9,-88,18,12,M)+arch(s*33,-77,6,9,'#8FB0EC')+onion(s*33,-87,21,22,M)
    o+=path('M-54 -9V-70L-48 -77H48L54 -70V-9Z',M)
    for s in (-1,1):
        for x in (28,43):
            for y in (-12,-43): o+=arch(s*x,y,10,25,'#8FB0EC')+arch(s*x,y,6,17,GL)
    o+=rect(-22,-101,44,24,M)+rect(-24,-103,48,3,S,1)+onion(0,-101,58,66,'url(#marbled)')
    o+=rect(-19,-88,38,79,'#fff')+rect(-19,-88,38,2.500,S)+arch(0,-9,27,68,'#8FB0EC')+arch(0,-9,16,42,GL)
    for s in (-1,1): o+=rect(s*19-1.500,-94,3,85,S)
    return o
def charminar():
    B,D='url(#stone)','#B67F38'; o=''
    for x in (-23,23): o+=rect(x-3,-104,6,40,'#D9A95C')+onion(x,-104,9,11,'#D9A95C')
    o+=rect(-34,-82,68,82,B)+rect(-34,-60,68,2.500,D)+rect(-34,-84,68,3,D)
    for k in range(7): o+=arch(-25.500+k*8.500,-62,5.500,15,'#7A4A14')+arch(-25.500+k*8.500,-62,3,9,GL)
    for k in range(9): o+=rect(-32+k*7.200,-90,4.500,6,B,1)
    o+=arch(0,0,42,55,D)+arch(0,0,36,50,'#6B3E0E')+arch(0,0,30,42,GL)+'<circle cx="0" cy="-55" r="0" fill="#fff"/>'
    for x in (-37,37):
        o+=rect(x-6,-116,12,116,B)+path(f'M{x+1} -116h5V0h-5Z',D,' opacity=".35"')
        for y in (-38,-62,-86,-108): o+=rect(x-8,y,16,3.500,D,1)
        o+=rect(x-4.500,-126,9,11,B)+arch(x,-116,4,8,'#7A4A14')+rect(x-7,-127,14,2.500,D,1)+onion(x,-127,14,17,B)
    return o
def indiagate():
    B,D='url(#stone)','#B67F38'; o=rect(-47,-5,94,5,D)+rect(-43,-88,86,84,B)
    o+=rect(-43,-88,86,3,D)+rect(-48,-93,96,5.500,B,1)+rect(-48,-88.500,96,1.500,D)+rect(-38,-101,76,8,B)+rect(-31,-107,62,6,B)+rect(-31,-102,62,1.200,D)+rect(-38,-94,76,1.200,D)+path('M-13 -107Q0 -101 13 -107L9 -112H-9Z',D)
    o+='<text x="0" y="-80" text-anchor="middle" font-size="7.500" font-weight="800" letter-spacing="2.500" fill="#7A4A14">INDIA</text>'
    o+=rarch(0,-4,44,71,D)+rarch(0,-4,39,68,'#6B3E0E')+rarch(0,-4,31,58,GL)
    for s in (-1,1): o+=rect(s*32.500-6,-50,12,16,D,0,' opacity=".45"')+rarch(s*32.500,-4,9,24,'#7A4A14')+rect(s*32.500-9.500,-58,19,2,D)+f'<circle cx="{s*32.500}" cy="-68" r="4" fill="{D}" opacity=".7"/>'
    return o
def gateway():
    B,D='url(#basalt)','#9A6424'; o=rect(-58,-5,116,5,D)+rect(-54,-56,108,52,B)+rect(-25,-66,50,62,B)
    for x in (-54,-25,25,54):
        h=88 if abs(x)==25 else 74; o+=rect(x-4.500,-h+8,9,h-12,B)+rect(x-6,-h+8,12,2.500,D)+rect(x-6,-56,12,2.500,D)+onion(x,-h+8,10,12,B)
    o+=rect(-54,-57,108,3,D)+rect(-25,-67,50,3,D)
    for k in range(6): o+=rect(-19+k*6.600,-61,4,5,D,1)
    o+=onion(0,-67,22,17,B)
    o+=arch(0,-4,31,48,D)+arch(0,-4,26,44,'#5B3310')+arch(0,-4,20,36,GL)
    for s in (-1,1): o+=arch(s*39.500,-4,17,34,D)+arch(s*39.500,-4,13,30,'#5B3310')+arch(s*39.500,-4,9,23,GL)+rect(s*39.500-8,-50,16,8,D,0,' opacity=".5"')
    return o
def soudha():
    B,D='url(#granite)','#A8875C'; o=rect(-92,-5,184,5,D)
    o+=rect(-88,-36,176,32,B)+rect(-90,-38,180,3,D)+rect(-64,-50,128,14,B)+rect(-66,-52,132,3,D)
    for k in range(20):
        x=-82+k*8.630
        if abs(x)>33: o+=rarch(x,-6,5,12,'#7A4A14')+rarch(x,-6,3,9,GL)+rarch(x,-22,5,11,'#7A4A14')+rarch(x,-22,3,8,GL)
    for k in range(13): 
        x=-56+k*9.330
        if abs(x)>33: o+=rect(x-1.800,-47,3.600,7,GL)
    for s in (-1,1):
        o+=rect(s*81-8,-48,16,12,B)+rect(s*81-9.500,-49,19,2,D)+onion(s*81,-49,17,16,B)+rect(s*56-6,-60,12,9,B)+onion(s*56,-60,13,13,B)
    o+=rect(-36,-62,72,58,B)+rect(-39,-64,78,3.500,D)+rect(-33,-57,66,40,'#7A4A14')+rect(-33,-57,66,40,GL)
    for k in range(7): o+=rect(-34.500+k*11,-57,3.500,41,'#FFF6E4')
    o+=rect(-36,-60,72,4,B)+''.join(rect(-38-k*3,-17+k*3.300,76+k*6,3.400,B if k%2 else '#D9C39C') for k in range(4))
    o+=rect(-19,-74,38,11,B)+rect(-21,-75,42,2,D)
    for k in range(5): o+=rarch(-14+k*7,-64,3.500,8,'#7A4A14')
    o+=path('M-19 -75C-22 -97 -9 -104 0 -106C9 -104 22 -97 19 -75Z',B)+path('M4 -105C12 -101 21 -95 19 -75H9C12 -90 9 -99 4 -105Z',D,' opacity=".35"')+rect(-4,-111,8,6,'#FFC857',1)+rect(-2.500,-117,5,6,'#FFC857',2)
    return o
def gopuram(cols,H,W,T,n,base,door,top):
    o=rect(-W/2-3,-5,W+6,5,'#8A6A3C')+rect(-W/2,-base,W,base-4,'url(#granite)')+rect(-W/2-2,-base-2,W+4,3,'#A8875C')
    for x in (-W*.36,-W*.24,W*.24,W*.36): o+=rect(x-1.500,-base+3,3,base-8,'#A8875C')
    o+=rect(-door/2-2,-base+4,door+4,base-8,'#8A5A22')+rect(-door/2,-base+6,door,base-10,GL)
    th=(H-base)/n
    for k in range(n):
        w=W-2-(W-T)*(k/n)**.88; y=-base-k*th; c=cols[k%len(cols)]
        o+=path(f'M{f(-w/2)} {f(y)}L{f(-w/2+1.500)} {f(y-th+2)}H{f(w/2-1.500)}L{f(w/2)} {f(y)}Z',c[0])+rect(-w/2-1,y-th+1,w+2,2.400,c[1],1)
        m=max(3,int(w/8.500))|1; g=w/m
        for j in range(m):
            x=-w/2+g*(j+.5)
            if j==m//2: o+=rect(x-g*.42,y-th+4,g*.84,th-5,'#5B3310')+rect(x-g*.24,y-th+5.500,g*.48,th-6.500,'#FFD97A')
            else: o+=rarch(x,y-1,g*.62,th-5,c[2+(j%2)])+f'<circle cx="{f(x)}" cy="{f(y-th+5.500)}" r="{f(min(1.500,g*.2))}" fill="#fff" opacity=".85"/>'
    y=-H; a=T/2+1
    o+=path(f'M{f(-a)} {f(y)}C{f(-a-5)} {f(y-8)} {f(-a-1)} {f(y-15)} {f(-a+3)} {f(y-14)}Q0 {f(y-19)} {f(a-3)} {f(y-14)}C{f(a+1)} {f(y-15)} {f(a+5)} {f(y-8)} {f(a)} {f(y)}Z',top)
    for k in range(5): x=-a*.72+k*a*.36; o+=f'<path d="M{f(x)} {f(y-14)}v-9" stroke="#FFC857" stroke-width="1.600" stroke-linecap="round"/><circle cx="{f(x)}" cy="{f(y-17)}" r="1.900" fill="#FFC857"/>'
    return o
def madurai(): return gopuram([('#2F9C95','#FFE09A','#F47A8B','#FFD166'),('#E8646F','#FFE09A','#4FC3B8','#FFF3D6'),('#3F7FD9','#FFE09A','#FFB25B','#FFF3D6'),('#E79A3C','#FFF3D6','#3BA99F','#E8646F')],158,82,36,9,30,17,'#E8646F')
def tirumala():
    o=gopuram([('#FFF8E8','#F2B63A','#E9D3A2','#F5E3BC')],96,66,34,5,24,15,'#F2B63A')
    return o
def palm(x,h,b,s=1): # trunk leans by b
    tx,ty=x+b,-h; o=f'<path d="M{x} 0Q{f(x+b*.2)} {f(-h*.5)} {tx} {ty}" stroke="#062056" stroke-width="{f(4.500*s)}" fill="none" stroke-linecap="round"/>'
    for dx,dy,q in ((-34,8,-22),(-30,-12,-24),(-12,-26,-20),(14,-26,-20),(32,-10,-24),(34,10,-22),(18,22,-6),(-18,22,-6)):
        dx*=s;dy*=s;q*=s; o+=f'<path d="M{tx} {ty}Q{f(tx+dx*.45)} {f(ty+min(dy,0)+q*.55)} {f(tx+dx)} {f(ty+dy)}Q{f(tx+dx*.5)} {f(ty+dy*.3+q*.05)} {tx} {ty}Z" fill="#0A3A6E"/>'
    return o+''.join(f'<circle cx="{f(tx+k*4*s)}" cy="{f(ty+4*s)}" r="{f(2.800*s)}" fill="#C98A2E"/>' for k in (-1,0,1))
def boat():
    o=path('M-60 -7C-44 -2 40 -2 62 -12C58 3 46 9 34 9H-34C-48 9 -56 3 -60 -7Z','#5B3310')+path('M-60 -7C-44 -2 40 -2 62 -12L61 -9C40 1 -44 1 -59 -4Z','#E0A24A')
    o+=rect(-38,-17,70,13,'#8A5A22')+''.join(rect(-34+k*11,-15,7,9,GL,1) for k in range(6))
    o+=path('M-44 -16C-42 -36 -22 -40 -2 -40C18 -40 36 -36 39 -16Z','#D9A95C')+''.join(f'<path d="M{-32+k*11.500} -17C{f(-30+k*10.500)} -30 {f(-24+k*8.500)} -37 {f(-18+k*7)} -39" stroke="#9A6424" stroke-width="1.300" fill="none"/>' for k in range(6))
    o+=path('M-20 -39C-18 -47 12 -47 15 -39Z','#C08A3C')+path('M-46 -14.500H41L40 -18H-45Z','#9A6424')
    return o
def place(fn,x,y,s,d,cls='lm'): return f'<g transform="translate({x} {y}) scale({s})"><g class="{cls}" style="animation-delay:{d}s">{fn()}</g></g>'
G=338  # ground line
front=[(soudha,195,G,.92,.75),(charminar,60,G,.96,.95),(gateway,331,G,.88,.95)]
grad=lambda i,a,b,c: f'<linearGradient id="{i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{a}"/><stop offset=".5" stop-color="{b}"/><stop offset="1" stop-color="{c}"/></linearGradient>'
defs='<defs>'+grad('marble','#C9DBFF','#F4F8FF','#FFF6E2')+'<linearGradient id="marbled" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#DCE8FF"/><stop offset=".4" stop-color="#fff"/><stop offset="1" stop-color="#A9C3F4"/></linearGradient>'+grad('stone','#E2B064','#F6D594','#FFEBBE')+grad('basalt','#CF9242','#EDBE70','#FFDD9C')+grad('granite','#E3D0AC','#F7EBD2','#FFF6E4')+'<linearGradient id="lmglow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C46A12"/><stop offset="1" stop-color="#FFCB5C"/></linearGradient><radialGradient id="lmmoon" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#BBD6FF" stop-opacity=".95"/><stop offset=".45" stop-color="#6EA8FF" stop-opacity=".5"/><stop offset="1" stop-color="#4C93FF" stop-opacity="0"/></radialGradient><linearGradient id="lmsea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1D5FD6"/><stop offset="1" stop-color="#04163F"/></linearGradient><linearGradient id="lmlight" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#FFC857" stop-opacity=".55"/><stop offset="1" stop-color="#FFC857" stop-opacity="0"/></linearGradient><clipPath id="lmland"><rect x="-20" y="-80" width="430" height="'+str(G+80)+'"/></clipPath></defs>'
svg=f'<svg class="land" width="390" height="410" viewBox="0 0 390 410" aria-hidden="true">{defs}<circle cx="195" cy="150" r="215" fill="url(#lmmoon)"/>'
svg+='<g fill="#fff">'+''.join(f'<circle cx="{x}" cy="{y}" r="{r}" opacity="{o}"/>' for x,y,r,o in ((24,20,1.5,.7),(72,52,1.2,.5),(118,14,1.8,.7),(286,24,1.5,.6),(330,58,1.2,.5),(370,16,1.8,.7),(150,44,1,.5),(248,50,1.2,.5)))+'</g>'
svg+=f'<g clip-path="url(#lmland)"><path d="M-10 {G}V228Q24 196 62 214T130 232Q190 214 250 226T318 196Q356 170 400 194V{G}Z" fill="#0A3A9E" opacity=".75"/>'
svg+=place(taj,197,252,1.02,.3)+place(madurai,52,268,.92,.45)+place(tirumala,342,262,1.02,.5)
svg+=f'<path d="M-10 {G}V262Q60 248 130 258T260 256Q330 246 400 262V{G}Z" fill="#0A2F82"/><path d="M-10 262Q60 248 130 258T260 256Q330 246 400 262V300H-10Z" fill="url(#lmlight)" opacity=".5"/>'
svg+='FRONT</g>'
svg+=f'<rect x="-10" y="{G}" width="410" height="80" fill="url(#lmsea)"/><g transform="translate(0 {G*1.34:.1f}) scale(1 -.34)" opacity=".3">REFL</g><rect x="-10" y="{G}" width="410" height="3" fill="#FFC857" opacity=".55"/>'
svg+='<g stroke="#fff" stroke-linecap="round" stroke-width="1.500" opacity=".35">'+''.join(f'<path d="M{x} {y}h{w}"/>' for x,y,w in ((20,356,34),(96,366,22),(300,354,40),(262,372,26),(340,384,30),(30,390,40),(150,398,30)))+'</g>'
svg+=f'<g transform="translate(200 382)"><g class="float">{boat()}</g></g><g transform="translate(2 416)">{palm(0,66,14,.72)}</g><g transform="translate(388 416)">{palm(0,60,-16,.7)}</g>'
svg+='</svg>'
if __name__=='__main__':
    # front row: Charminar, Vidhana Soudha in the middle, India Gate and Gateway
    F=[(indiagate,132,G-2,.8,.75),(soudha,222,G,.0,.75)]
    fr=place(charminar,42,G,.84,.8)+place(indiagate,120,G,.76,.95)+place(gateway,344,G,.73,.9)+place(soudha,229,G,.74,1.1)
    rf=''.join(f'<g transform="translate({x} {G}) scale({s})">{fn()}</g>' for fn,x,s in ((charminar,42,.84),(indiagate,120,.76),(gateway,344,.73),(soudha,229,.74)))
    out=svg.replace('FRONT',fr).replace('REFL',rf)
    # black and blue only: the far row is a soft blue, the near row is almost black, with small lights in the windows
    import re as _r
    def night(t,lo,hi):
        L=lambda h:tuple(int(h[k:k+2],16) for k in (1,3,5))
        def g(m):
            h=m[0]; h='#'+''.join(c*2 for c in h[1:]) if len(h)==4 else h; r,gg,b=L(h); l=min(1,max(0,((.3*r+.59*gg+.11*b)/255-.25)/.72)); a,z=L(lo),L(hi); return '#%02X%02X%02X'%tuple(round(a[k]+(z[k]-a[k])*l) for k in range(3))
        return _r.sub(r'#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b',g,t)
    FAR,NEAR=('#0A318C','#3B78EA'),('#030D2C','#0F3A9C')
    back=place(taj,197,252,1.02,.3)+place(madurai,52,268,.92,.45)+place(tirumala,342,262,1.02,.5); assert back in svg and fr in out
    day=out; dark=out.replace(back,night(back,*FAR)).replace(fr,night(fr,*NEAR)).replace(rf,night(rf,*NEAR))
    for k,c in (('marble',FAR),('marbled',FAR),('stone',NEAR),('basalt',NEAR),('granite',NEAR)):
        m=_r.search(r'<linearGradient id="%s".*?</linearGradient>'%k,dark)[0]; dark=dark.replace(m,night(m,*c))
    dark=dark.replace('<stop offset="0" stop-color="#C46A12"/><stop offset="1" stop-color="#FFCB5C"/>','<stop offset="0" stop-color="#3F7BE8"/><stop offset="1" stop-color="#BBD6FF"/>').replace('fill="#FFC857" opacity=".55"','fill="#6EA8FF" opacity=".6"').replace('stop-color="#FFC857"','stop-color="#4C86F0"').replace('#062056','#020A24').replace('#0A3A6E','#04133F')
    a=dark.index('<g transform="translate(200 382)">'); z=dark.index('</svg>',a); dark=dark[:a]+night(dark[a:z],'#020A24','#1F55C4')+dark[z:]
    out=dark
    open('/home/claude/laboura/src/Main.html','w').write('''<!--{"title":"App opens","h":844}-->
<a href="[[to:S02-Language]]" aria-label="Laboura. Tap to continue" class="first" style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;color:#fff;overflow:hidden">
'''+out+'''
<span style="flex:0 1 92px;min-height:44px"></span>
<img class="a-pop" src="assets/logo.png" alt="Laboura logo: a cook, a builder and a housekeeper above a handshake" style="position:relative;flex:none;width:132px;height:132px;border-radius:31px;box-shadow:0 0 0 1px rgba(255,255,255,.35),0 24px 60px -12px rgba(0,10,50,.8)">
<h1 class="a-up d1" style="position:relative;font-size:46px;letter-spacing:-1.2px;margin-top:16px">Laboura</h1>
<p class="a-up d2" style="position:relative;font-size:19px;line-height:1.4;text-align:center;font-weight:600;width:270px;margin-top:8px;color:#DCE8FF">The right people, right when you need them.</p>
</a>
''')

    # the same places in one soft colour, for the background of other pages
    import re,colorsys
    def tone(svgtext,lo,hi):
        L=lambda h:tuple(int(h[k:k+2],16) for k in (1,3,5))
        def g(m):
            h=m[0]; h='#'+''.join(c*2 for c in h[1:]) if len(h)==4 else h; r,gg,b=L(h); l=min(1,max(0,((.3*r+.59*gg+.11*b)/255-.2)/.75)); a,z=L(lo),L(hi); return '#%02X%02X%02X'%tuple(round(a[k]+(z[k]-a[k])*l) for k in range(3))
        return re.sub(r'#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b',g,svgtext)
    row=[(madurai,52,1),(charminar,152,1),(soudha,290,.95),(taj,476,1),(indiagate,634,1.02),(gateway,752,1),(tirumala,858,1.1),(lambda:palm(0,92,14,1.1),930,1),(lambda:boat(),1000,.9)]
    art=defs+''.join(f'<g transform="translate({x} 178) scale({s})">{fn()}</g>' for fn,x,s in row)
    art=re.sub(r'<clipPath.*?</clipPath>','',art)
    for name,lo,hi in (('india-blue','#0B45BE','#A9CAFF'),('india-day','#A9C6F7','#EAF2FF')):
        open(f'/home/claude/laboura/project/assets/{name}.svg','w').write(tone('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1070 184">'+art+'</svg>',lo,hi))
    # the same view in the morning, for "You are in"
    d=day
    for a,b in (('<stop offset="0" stop-color="#C46A12"/><stop offset="1" stop-color="#FFCB5C"/>','<stop offset="0" stop-color="#4E6FA8"/><stop offset="1" stop-color="#8FB0DE"/>'),
                ('<stop offset="0" stop-color="#1D5FD6"/><stop offset="1" stop-color="#04163F"/>','<stop offset="0" stop-color="#A9CDFB"/><stop offset="1" stop-color="#E4F0FF"/>'),
                ('fill="#0A3A9E" opacity=".75"','fill="#BFD6F8"'),('fill="#0A2F82"','fill="#A5C5F2"'),('url(#lmlight)" opacity=".5"','url(#lmlight)" opacity="0"'),
                ('fill="#FFC857" opacity=".55"','fill="#fff" opacity=".9"'),('#7A4A14','#6D82A8'),('#6B3E0E','#5B73A0'),('#0A3A6E','#3E9C74'),('#062056','#8A6A45'),
                ('<stop offset="0" stop-color="#E2B064"/><stop offset=".5" stop-color="#F6D594"/><stop offset="1" stop-color="#FFEBBE"/>','<stop offset="0" stop-color="#EBCFA0"/><stop offset=".5" stop-color="#F4DDB6"/><stop offset="1" stop-color="#FBEBCF"/>'),
                ('<stop offset="0" stop-color="#CF9242"/><stop offset=".5" stop-color="#EDBE70"/><stop offset="1" stop-color="#FFDD9C"/>','<stop offset="0" stop-color="#E0BC8A"/><stop offset=".5" stop-color="#EFD2A4"/><stop offset="1" stop-color="#F9E4C2"/>'),
                ('#B67F38','#CDA877'),('#9A6424','#BC9767')):
        assert a in d,a; d=d.replace(a,b)
    d=re.sub(r'<circle cx="195" cy="150" r="215"[^>]*/>','<circle class="a-sunrise" cx="286" cy="150" r="33" fill="#FFDF9E"/><circle class="a-sunrise" cx="286" cy="150" r="58" fill="#FFF3D6" opacity=".55"/>',d)
    d=re.sub(r'<g fill="#fff"><circle cx="24".*?</g>','<g fill="none" stroke="#5F86C4" stroke-width="1.800" stroke-linecap="round"><path d="M104 92q5-5 9 0q5-5 9 0M126 76q4-4 7 0q4-4 7 0M92 72q3-3 6 0q3-3 6 0"/></g>',d,flags=re.S)
    d=re.sub(r'\b(lm|marble|stone|basalt|granite)(glow|moon|sea|light|land|d)?(?=["\)])',lambda m:'am'+m[0] if m[0]!='lm' else m[0],d)
    d=d.replace('class="land"','class="land dayland"')
    open('/tmp/old-J07.html','w').write('''<!--{"title":"You are in!"}-->
<div aria-hidden="true" style="position:absolute;inset:0;overflow:hidden;background:linear-gradient(180deg,#DCEBFF 0,#EEF5FF 30%,#FFF9EF 62%,#E4F0FF 88%)">'''+d+'''</div>
<div style="position:relative;flex:1 0 auto;padding:58px 20px 0;display:flex;flex-direction:column;gap:16px">
<div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px"><h1 class="a-up yes" style="font-size:42px;line-height:1.1;letter-spacing:-1.3px;color:var(--navy)">You are in!</h1><p class="a-up" style="font-size:18px;font-weight:600;color:#33456F">Your new start begins today</p></div>
<div class="a-up d1" style="background:#fff;border-radius:26px;box-shadow:0 26px 44px -26px rgba(10,42,122,.55);padding:18px;display:flex;flex-direction:column;gap:14px">
<div class="line" style="gap:14px"><span style="position:relative;flex:none"><span class="av" style="width:60px;height:60px;border-radius:30px;font-size:21px">SP</span><i class="a-pop d3" style="position:absolute;right:-5px;bottom:-3px;width:26px;height:26px;border-radius:13px;background:var(--good);border:2.500px solid #fff;color:#fff;display:flex;align-items:center;justify-content:center">[[i:check:14]]</i></span><div class="grow"><h2 style="font-size:20px">Sanketh Prasad</h2><p class="sub">Delivery work, 1 year</p></div><img src="assets/logo.png" alt="Laboura" style="width:36px;height:36px;border-radius:10px;align-self:flex-start"></div>
<div style="height:1px;background:var(--line)"></div>
<div class="grid2"><div><p class="small">Area</p><h3>Jayanagar</h3></div><div><p class="small">Laboura ID</p><h3>JS-01234</h3></div></div></div>
<div class="way a-up d2"><div><i>1</i><span>Pick a job</span></div><div><i>2</i><span>Meet the business</span></div><div><i>3</i><span>Start work</span></div></div>
<div style="height:270px;flex:none"></div>
</div>
<div class="foot plain over" style="background:linear-gradient(rgba(228,240,255,0),#E4F0FF 22px);padding-top:18px;gap:8px"><a class="btn " href="[[to:J10-Home]]">See jobs</a><p class="center" style="color:#33456F;font-size:14.5px;font-weight:600">It is free to look</p></div>
''')
