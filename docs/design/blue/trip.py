"""The trip from South to North: one long picture with a famous place every 390 px, the little auto, and a drawing for each work."""
import os,re
from row import *   # landmarks in day colours (d, DAY) and bust()
X=300; Y=136; N=8
def day(s):
    for a,b in DAY: s=s.replace(a,b)
    return s
kerala=lambda: f'<g transform="translate(-58 0) scale(.95)">{palm(0,92,14,1)}</g><g transform="translate(56 0) scale(.8)">{palm(0,84,-12,1)}</g><ellipse cx="0" cy="4" rx="84" ry="9" fill="#8DB8F5"/><g transform="translate(0 -4) scale(1.12)">{boat()}</g>'
PL=[(kerala,1),(madurai,.66),(tirumala,.98),(soudha,.8),(charminar,.86),(gateway,1.04),(indiagate,1.0),(taj,.7)]
W=390*N
def hill(y,a,per,c,o=1): # a line of soft hills that repeats, so the picture can slide
    p=f'M0 {Y+40}V{y}'; x=0
    while x<W: p+=f'q{per/4} {-a} {per/2} 0t{per/2} 0'; x+=per
    return f'<path d="{p}V{Y+40}Z" fill="{c}" opacity="{o}"/>'
tree=lambda x,s,c: f'<g transform="translate({x} {Y}) scale({s})"><rect x="-1.500" y="-12" width="3" height="12" fill="#A58B6B"/><circle cx="0" cy="-19" r="10" fill="{c}"/><circle cx="-6" cy="-14" r="7" fill="{c}"/><circle cx="6" cy="-14" r="7" fill="{c}"/></g>'
art=hill(Y-26,22,390,'#CFE0FA')+hill(Y-12,14,195,'#BDD4F7')
for k in range(N):
    fn,s=PL[k]; x0=390*k
    art+=f'<g fill="#fff" opacity=".9"><ellipse cx="{x0+206}" cy="{34+k%3*8}" rx="17" ry="6"/><ellipse cx="{x0+218}" cy="{29+k%3*8}" rx="11" ry="7"/></g>'
    if fn is not kerala: art+=tree(x0+196,.8,'#8CC7A6')+tree(x0+213,.6,'#A5D4B9')
    if fn not in (kerala,taj,soudha): art+=tree(x0+376,.75,'#8CC7A6')
    art+=f'<g transform="translate({x0+X} {Y}) scale({s})">{day(fn())}</g>'
art+=f'<rect x="0" y="{Y}" width="{W}" height="44" fill="url(#road)"/>'+''.join(f'<rect x="{x}" y="{Y+4.500}" width="16" height="2" rx="1" fill="#fff"/>' for x in range(8,W,39))
art+=f'<rect x="190" y="{Y+1}" width="212" height="15" rx="7.5" fill="#7FAFF0"/><path d="M206 {Y+8}h22M250 {Y+11}h30M330 {Y+8}h26" stroke="#fff" stroke-width="1.500" opacity=".7" stroke-linecap="round"/>'
extra='<linearGradient id="road" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9DBEEE"/><stop offset=".3" stop-color="#B9D0F5"/><stop offset="1" stop-color="#DCE9FF" stop-opacity="0"/></linearGradient>'
R='/home/claude/laboura/'
AUTO='<svg class="auto8" width="62" height="48" viewBox="0 0 62 48" aria-hidden="true"><path d="M7 38V17C7 9 12 5 20 5H40C46 5 49 9 51 16L55 28C57 30 58 32 58 35V38Z" fill="#0B4FD8"/><path d="M7 17C7 9 12 5 20 5H40C46 5 49 9 51 16Z" fill="#0A2A7A"/><path d="M12 18H28V29H12Z" fill="#DCE9FF"/><path d="M33 18H46L50 29H33Z" fill="#EAF2FF"/><circle cx="40" cy="21.500" r="3.600" fill="#A96B45"/><path d="M34.500 31C34.500 25 45.500 25 45.500 31Z" fill="#fff"/><rect x="7" y="31" width="51" height="3" fill="#fff"/><rect x="55" y="29.500" width="4" height="4" rx="2" fill="#FFE0A3"/><g class="whl"><circle cx="17" cy="40" r="6.500" fill="#1C2B52"/><circle cx="17" cy="40" r="2.600" fill="#C9DBFA"/><path d="M17 35.500V44.500M12.500 40H21.500" stroke="#C9DBFA" stroke-width="1"/></g><g class="whl"><circle cx="49" cy="40" r="6.500" fill="#1C2B52"/><circle cx="49" cy="40" r="2.600" fill="#C9DBFA"/><path d="M49 35.500V44.500M44.500 40H53.500" stroke="#C9DBFA" stroke-width="1"/></g></svg>'
if __name__=='__main__':
    open(R+'project/assets/trip.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} 176"><defs>{extra}</defs>{d}{art}</svg>')
    # one drawing for each work
    os.makedirs(R+'project/assets/draw',exist_ok=True)
    src=open(R+'build.py').read(); ns={}; a=src.index('I={'); z=src.index('\nFILLED'); 
    exec(src[a:z],ns); I=ns['I']
    I.update({'plate':'M4 17h16M6 17a6 6 0 0 1 12 0M12 11V9M9 20h6','bolt':'M13 3L6 13.500h5L10 21l8-11h-5.500z','flower':'M12 14c-5 0-7-3-7-6 3 0 5 1 7 4 2-3 4-4 7-4 0 3-2 6-7 6zM12 14V21M12 4v3','bill':'M6 3.500h12V20.500l-3-2-3 2-3-2-3 2zM9 8h6M9 11.500h6','saw':'M4 14L16 4l4 4L8 18zM8 18l-1.500 2M4 14l-1 3 3 2M12 7.500l4 4','keys':'M3 7h18v10H3zM6 10.500h.1M9.500 10.500h.1M13 10.500h.1M16.500 10.500h.1M7.500 14h9','fork':'M4 17V9h6l3 5v3zM16 5v12h5M7.500 19.500a1.500 1.500 0 1 0 0-.1M13 19.500a1.500 1.500 0 1 0 0-.1','deskbell':'M4 17h16M6 17a6 6 0 0 1 12 0M12 11V8M10 8h4','iron':'M3 17h18c0-5-3-8-8-8H8M3 17l2-4h9','brick':'M4 7h16v10H4zM4 12h16M10 7v5M15 12v5','cross':'M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z','headset':'M5 14v-2a7 7 0 0 1 14 0v2M5 13h3v5H5zM16 13h3v5h-3zM17.500 18c0 2-2 2.500-4 2.500'})
    A=lambda c:f'<path d="M-13 6H13L17 34H-17Z" fill="{c}"/><path d="M-13 6L-16 -1M13 6L16 -1" stroke="{c}" stroke-width="3"/>'
    tie='<path d="M-9 -3L0 5L9 -3" stroke="#fff" stroke-width="3" fill="none"/><path d="M-2.500 5H2.500L4 22L0 26L-4 22Z" fill="#0A2A7A"/>'
    badge='<path d="M10 8h9v7c0 4-3 6-4.500 7C13 21 10 19 10 15Z" fill="#FFE0A3"/>'; vneck='<path d="M-8 -3L0 9L8 -3" fill="none" stroke="#fff" stroke-width="2.500"/>'
    a,b,c=SK; B='#0B4FD8'; L='#6FA0F2'; D='#0A2A7A'
    WK={'delivery-rider':(a,B,'cap','delivery',vneck),'driver':(b,'#E8EFFC','mus','driver',tie),'cook':(a,'#fff','chef','cook',coat),'housekeeping-staff':(b,L,'bun','cleaning',A('#fff')),'security-guard':(a,'#8FB2EC','peak','shield',tie+badge),'sales-staff':(c,'#fff','long','sales',tie),'kitchen-helper':(b,L,'net','helper',A(D)),'waiter':(c,'#fff','short','plate',f'<path d="M-24 2L0 30L24 2V34H-24Z" fill="{D}"/><path d="M-6 1L0 4L6 1V7L0 4L-6 7Z" fill="{B}"/>'),'electrician':(a,B,'helmet','bolt',vest),
     'beautician':(c,'#F4B8C4','long','flower',A('#fff')),'counter-billing':(b,B,'short','bill',tie),'carpenter':(a,L,'pencil','saw',A('#A58B6B')),'cleaner':(a,'#5BB58A','net','cleaning',A('#fff')),'data-entry':(c,L,'glasses','keys',vneck),'forklift-operator':(b,D,'helmet','fork',vest),'front-desk':(c,D,'bun','deskbell',tie),'hair-stylist':(b,'#3A4A72','short','scissors',A('#C9DBFA')),'laundry-ironing':(a,'#E8EFFC','long','iron',A(L)),'loader':(b,B,'cap','helper',vest),'machine-operator':(a,D,'helmet','gear',vneck),'mason':(b,'#E0A24A','helmet','brick',vneck),'nursing-assistant':(c,'#8FD3C4','bun','cross',vneck),'packing-staff':(a,L,'net','helper',vest),'site-helper':(a,'#E8EFFC','helmet','tool',vest),'spa-therapist':(b,'#8FD3C4','bun','flower',A('#fff')),'telecaller':(c,B,'headset','headset',vneck),'ward-attendant':(a,'#8FD3C4','net','cross',vneck),'watchman':(b,'#7D93BE','peak','eye',badge)}
    HAT={'cap':f'<path d="M-16.500 -40C-17 -60 17 -60 16.500 -40Z" fill="{D}"/><path d="M-4 -42.500C8 -45 22 -43 25 -38C15 -40.500 5 -40.500 -4 -39.500Z" fill="{B}"/>',
     'peak':f'<path d="M-19 -50C-14 -60 14 -60 19 -50L16 -41H-16Z" fill="{D}"/><path d="M-16 -42H16C14 -36.500 -14 -36.500 -16 -42Z" fill="#071B4D"/><circle cx="0" cy="-49" r="3.500" fill="#FFE0A3"/>',
     'net':'<path d="M-16.500 -38C-20 -60 20 -60 16.500 -38Q0 -45 -16.500 -38Z" fill="#fff" stroke="#C9DBFA" stroke-width="1.500"/>',
     'mus':'<path d="M-15 -34C-18 -56 -4 -54 2 -54C16 -54 18 -42 15 -34C13 -41 10 -43 0 -43C-8 -43 -13 -41 -15 -34Z" fill="#1E1410"/><path d="M-7 -24Q0 -28 7 -24Q0 -22 -7 -24Z" fill="#1E1410"/>',
     'pencil':'<path d="M-15.500 -33C-19 -56 -4 -55 3 -54C17 -54 18 -42 15.500 -33C13 -40 10 -42 4 -42C-3 -42 -12 -43 -15.500 -33Z" fill="#1E1410"/><path d="M12 -38L25 -43" stroke="#FFC83D" stroke-width="3" stroke-linecap="round"/>',
     'glasses':'<path d="M-10.500 -30a4.500 4.500 0 1 0 9 0a4.500 4.500 0 1 0 -9 0M1.500 -30a4.500 4.500 0 1 0 9 0a4.500 4.500 0 1 0 -9 0M-1.500 -30H1.500" fill="none" stroke="#0A2A7A" stroke-width="1.500"/>',
     'headset':'<path d="M-16 -30C-18 -56 18 -56 16 -30" fill="none" stroke="#0A2A7A" stroke-width="3"/><rect x="-19" y="-35" width="6" height="11" rx="3" fill="#0A2A7A"/><rect x="13" y="-35" width="6" height="11" rx="3" fill="#0A2A7A"/><path d="M-16 -24C-15 -17 -10 -15 -5 -15" fill="none" stroke="#0A2A7A" stroke-width="1.800"/>'}
    BG=('#DCE9FF','#E3EEFF','#D6E5FD')
    for k,(n,(skin,shirt,kind,ic,ex)) in enumerate(WK.items()):
        base={'glasses':'long','headset':'bun'}.get(kind,kind); g=bust(56,88,1.12,skin,shirt,base,'#1E1410',ex)
        if kind in HAT: g=g[:-4]+HAT[kind]+'</g>'
        assert ic in I,ic
        open(R+f'project/assets/draw/{n}.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 100"><rect width="120" height="100" fill="{BG[k%3]}"/><circle cx="70" cy="40" r="44" fill="#F1F6FF"/>{g}<circle cx="97" cy="76" r="16" fill="#fff"/><g transform="translate(86 65) scale(.92)" fill="none" stroke="#0B4FD8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="{I[ic]}"/></g></svg>')
