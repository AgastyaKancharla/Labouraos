"""The fine lines, the seal and the photo space of the Laboura card"""
import math,os
O='/home/claude/laboura/project/assets/card/'; os.makedirs(O,exist_ok=True)
def waves(col,o,w=362,h=150,n=28):
    s=''
    for i in range(n):
        ph=i/n*math.pi*2; pts=[]
        for x in range(0,w+7,6):
            u=x/w; env=18+34*math.sin(u*math.pi*1.15+.5)**2; pts.append(f'{x},{h*.56+math.sin(u*6.4+ph*.5)*env*math.cos(ph)+math.sin(u*13+ph)*7:.1f}')
        s+='<polyline points="'+' '.join(pts)+'"/>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" preserveAspectRatio="none"><g fill="none" stroke="{col}" stroke-opacity="{o}" stroke-width=".7">{s}</g></svg>'
def rose(col,o,R=40,n=18,p=11,a=.17):
    s=''
    for i in range(n):
        ph=i/n*math.pi*2/p; pts=[]
        for d in range(0,361,3):
            t=math.radians(d); r=R*(.80+a*math.cos(p*t+ph*p)*math.cos(ph*3)); pts.append(f'{R+r*math.cos(t):.1f},{R+r*math.sin(t):.1f}')
        s+='<polyline points="'+' '.join(pts)+'"/>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {2*R} {2*R}" width="{4*R}" height="{4*R}"><g fill="none" stroke="{col}" stroke-opacity="{o}" stroke-width=".6">{s}</g></svg>'
me='''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 78" width="128" height="156"><defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4C8BF8"/><stop offset="1" stop-color="#0A2C88"/></linearGradient><linearGradient id="s" x1=".1" y1="0" x2=".9" y2="1"><stop offset="0" stop-color="#FFF"/><stop offset="1" stop-color="#A9C6F8"/></linearGradient><radialGradient id="g" cx=".5" cy=".35" r=".6"><stop offset="0" stop-color="#9CC4FF" stop-opacity=".75"/><stop offset="1" stop-color="#9CC4FF" stop-opacity="0"/></radialGradient></defs><rect width="64" height="78" fill="url(#b)"/><rect width="64" height="78" fill="url(#g)"/><path d="M2 84c0-22 9-32 30-32s30 10 30 32z" fill="url(#s)"/><path d="M24.500 43h15v11c0 5-3.300 8.500-7.500 8.500s-7.500-3.500-7.500-8.500z" fill="#8FB2F0"/><ellipse cx="32" cy="31" rx="14" ry="17" fill="url(#s)"/></svg>'''
shop='''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 78" width="128" height="156"><defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4C8BF8"/><stop offset="1" stop-color="#0A2C88"/></linearGradient><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF"/><stop offset="1" stop-color="#B9D1FA"/></linearGradient></defs><rect width="64" height="78" fill="url(#b)"/><rect y="62" width="64" height="16" fill="#061A56"/><rect x="11" y="33" width="42" height="31" fill="url(#s)"/><rect x="16" y="42" width="15" height="13" rx="1.500" fill="#0B4FD8"/><rect x="36" y="42" width="12" height="22" rx="1.500" fill="#0A2C88"/><circle cx="45" cy="54" r="1" fill="#fff"/><rect x="13" y="17" width="38" height="9" rx="2" fill="#061A56"/><path d="M19 21.500h26" stroke="#9CC4FF" stroke-width="2" stroke-linecap="round"/><g><path d="M9 28h9.200v8a4.600 4.600 0 0 1-9.200 0z" fill="#0B4FD8"/><path d="M18.200 28h9.200v8a4.600 4.600 0 0 1-9.200 0z" fill="#fff"/><path d="M27.400 28h9.200v8a4.600 4.600 0 0 1-9.200 0z" fill="#0B4FD8"/><path d="M36.600 28h9.200v8a4.600 4.600 0 0 1-9.200 0z" fill="#fff"/><path d="M45.800 28H55v8a4.600 4.600 0 0 1-9.200 0z" fill="#0B4FD8"/></g></svg>'''
for n,t in dict(waves=waves('#A9CBFF',.3),waves2=waves('#2F6BE0',.26),rose=rose('#DCE8FF',.8),rose2=rose('#1D56CC',.6),me=me,shop=shop).items(): open(O+n+'.svg','w').write(t)
