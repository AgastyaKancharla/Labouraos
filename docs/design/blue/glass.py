"""Glass-style icons: a solid blue shape behind a frosted one. No characters."""
import os
R='/home/claude/laboura/project/assets/glass/'; os.makedirs(R,exist_ok=True)
def rr(x,y,w,h,r): return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}"/>'
def icon(name,back,front,detail,white=False):
    a,b=('#FFFFFF','#BFD9FF') if white else ('#5AA2FF','#0B4FD8')
    fa,fb=('#FFFFFF','#CFE2FF') if white else ('#DCEAFF','#8FBAFF')
    o1,o2=(.42,.16) if white else (.92,.62)
    open(R+name+'.svg','w').write(f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient><linearGradient id="f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{fa}" stop-opacity="{o1}"/><stop offset="1" stop-color="{fb}" stop-opacity="{o2}"/></linearGradient><linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity=".25"/></linearGradient><filter id="h" x="-40%" y="-40%" width="180%" height="190%"><feDropShadow dx="0" dy="6" stdDeviation="5" flood-color="#0A2A7A" flood-opacity=".22"/></filter><filter id="u" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="4.500"/></filter><clipPath id="c">{front}</clipPath></defs>
<g fill="url(#b)">{back}</g><g filter="url(#h)"><g fill="#fff" fill-opacity=".02">{front}</g></g><g clip-path="url(#c)"><g fill="url(#b)" filter="url(#u)">{back}</g><g fill="url(#f)">{front}</g></g><g fill="none" stroke="url(#s)" stroke-width="1.600">{front}</g>{detail}</svg>''')
W='#fff'; B='#0B4FD8'
ln=lambda d,c,w=4: f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>'
for wh,suf in ((False,''),(True,'-w')):
    d=B if not wh else '#fff'
    icon('bag'+suf,'<path d="M34 34V24a10 10 0 0 1 10-10h8a10 10 0 0 1 10 10v10h-8V25a3 3 0 0 0-3-3h-6a3 3 0 0 0-3 3v9Z"/>'+rr(42,26,42,40,12),rr(12,32,66,48,14),ln('M17 53Q45 64 73 53',d,3.5)+rr(39,51,12,12,4).replace('/>',f' fill="{d}"/>'),wh)
    icon('shop'+suf,'<path d="M24 14H72a6 6 0 0 1 6 4L88 46H8L18 18a6 6 0 0 1 6-4Z"/>','<path d="M16 34H80V72a10 10 0 0 1-10 10H26a10 10 0 0 1-10-10Z"/>',rr(50,54,18,28,5).replace('/>',f' fill="{d}"/>')+rr(27,54,14,14,4).replace('/>',f' fill="{d}"/>'),wh)
    icon('people'+suf,'<circle cx="60" cy="28" r="14"/><path d="M38 74C38 46 84 46 84 74a6 6 0 0 1-6 6H44a6 6 0 0 1-6-6Z"/>','<circle cx="34" cy="38" r="14"/><path d="M10 80C10 52 58 52 58 80a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6Z"/>',ln('M34 66V78M28 72H40',d,4),wh)
icon('me-w','<circle cx="48" cy="29" r="19"/>','<path d="M14 80C14 46 82 46 82 80a7 7 0 0 1-7 7H21a7 7 0 0 1-7-7Z"/>','',True)
icon('doc',rr(34,10,46,60,12),rr(14,22,50,64,13),ln('M26 44l5 5 9-10',B)+ln('M26 66H50',B)+ln('M46 45H52',B))
icon('cal',rr(30,12,54,54,14),rr(12,26,60,58,14),ln('M28 20V32M56 20V32',B,5)+ln('M15 46H69',B,3.5)+ln('M30 64l8 8 15-16',B,4.5))
icon('wallet',rr(28,12,54,40,10),rr(10,28,70,54,15),rr(56,46,28,18,9).replace('/>',f' fill="{B}"/>')+'<circle cx="66" cy="55" r="3.500" fill="#fff"/>'+ln('M22 42H40',B,3.5))
icon('me','<circle cx="54" cy="30" r="20"/>','<path d="M12 78C12 46 76 46 76 78a8 8 0 0 1-8 8H20a8 8 0 0 1-8-8Z"/>',ln('M34 70l7 7 14-15',B,4.5))
icon('chat','<path d="M44 12H76a12 12 0 0 1 12 12V44a12 12 0 0 1-12 12H44a12 12 0 0 1-12-12V24A12 12 0 0 1 44 12Z"/>','<path d="M22 32H60a12 12 0 0 1 12 12V62a12 12 0 0 1-12 12H40L24 86V74H22A12 12 0 0 1 10 62V44A12 12 0 0 1 22 32Z"/>',''.join(f'<circle cx="{x}" cy="53" r="3.800" fill="{B}"/>' for x in (28,41,54)))
