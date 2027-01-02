"""The eight famous places in one small row, at their real size next to each other, and the drawings for 'What do you want to do?'"""
import re
from landmarks import *
DAY=(('#7A4A14','#6D82A8'),('#6B3E0E','#5B73A0'),('#0A3A6E','#3E9C74'),('#062056','#8A6A45'),('#B67F38','#CDA877'),('#9A6424','#BC9767'))
d=defs
for a,b in (('<stop offset="0" stop-color="#C46A12"/><stop offset="1" stop-color="#FFCB5C"/>','<stop offset="0" stop-color="#4E6FA8"/><stop offset="1" stop-color="#8FB0DE"/>'),
 ('<stop offset="0" stop-color="#E2B064"/><stop offset=".5" stop-color="#F6D594"/><stop offset="1" stop-color="#FFEBBE"/>','<stop offset="0" stop-color="#EBCFA0"/><stop offset=".5" stop-color="#F4DDB6"/><stop offset="1" stop-color="#FBEBCF"/>'),
 ('<stop offset="0" stop-color="#CF9242"/><stop offset=".5" stop-color="#EDBE70"/><stop offset="1" stop-color="#FFDD9C"/>','<stop offset="0" stop-color="#E0BC8A"/><stop offset=".5" stop-color="#EFD2A4"/><stop offset="1" stop-color="#F9E4C2"/>'),
 ('<stop offset="0" stop-color="#C9DBFF"/><stop offset=".5" stop-color="#F4F8FF"/><stop offset="1" stop-color="#FFF6E2"/>','<stop offset="0" stop-color="#B9CEF5"/><stop offset=".5" stop-color="#E3ECFF"/><stop offset="1" stop-color="#F4F0E6"/>')):
    assert a in d; d=d.replace(a,b)
d=re.sub(r'<clipPath.*?</clipPath>','',d); d=re.sub(r'<radialGradient.*?</radialGradient>','',d)
# metres: Taj 73, Charminar 56, Madurai tower 52, Vidhana Soudha 46, India Gate 42, Gateway of India 26 (drawn a little larger to stay readable)
P=[(lambda:palm(0,66,10,.8),7,.34),(boat,24,.31),(madurai,61,.262),(soudha,105,.335),(charminar,154,.335),(taj,209,.36),(indiagate,265,.325),(gateway,300,.265),(tirumala,328,.25)]
art=''.join(f'<g transform="translate({x} {62 if fn is boat else 65}) scale({s})">{fn()}</g>' for fn,x,s in P)
for a,b in DAY: art=art.replace(a,b)
open('project/assets/india-row.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 338 66">{d}<ellipse cx="24" cy="66" rx="24" ry="3.500" fill="#8DB8F5"/>{art}</svg>')

SK=('#C98A5E','#A96B45','#E0A87C')
def bust(x,y,s,skin,shirt,kind,hair='#2A1B14',extra=''):
    o=f'<g transform="translate({x} {y}) scale({s})">'
    if kind=='bun': o+=f'<circle cx="0" cy="-57" r="8" fill="{hair}"/>'
    if kind in('bun','long'): o+=f'<path d="M-17 -34C-19 -56 19 -56 17 -34V{"-8" if kind=="long" else "-26"}C12 -2 -12 -2 -17 {"-8" if kind=="long" else "-26"}Z" fill="{hair}"/>'
    o+=f'<path d="M-34 34C-34 4 -20 -4 0 -4S34 4 34 34Z" fill="{shirt}"/>{extra}<path d="M-7 -16H7V-2Q0 6 -7 -2Z" fill="{skin}"/><path d="M-7 -13Q0 -7 7 -13V-9Q0 -3 -7 -9Z" fill="#000" opacity=".12"/>'
    o+=f'<circle cx="-14.500" cy="-31" r="3.500" fill="{skin}"/><circle cx="14.500" cy="-31" r="3.500" fill="{skin}"/><path d="M-14 -36C-14 -52 14 -52 14 -36V-28C14 -16 6 -11 0 -11S-14 -16 -14 -28Z" fill="{skin}"/>'
    o+='<path d="M-8 -34q2.500 -2 5 0M3 -34q2.500 -2 5 0" stroke="#2A1B14" stroke-width="1.500" fill="none" stroke-linecap="round"/><circle cx="-5.500" cy="-29.500" r="1.700" fill="#2A1B14"/><circle cx="5.500" cy="-29.500" r="1.700" fill="#2A1B14"/><path d="M-5.500 -21.500Q0 -16 5.500 -21.500Z" fill="#fff"/><path d="M-5.500 -21.500Q0 -16 5.500 -21.500" stroke="#7A3B22" stroke-width="1.300" fill="none" stroke-linecap="round"/>'
    if kind=='short': o+=f'<path d="M-15.500 -33C-19 -56 -4 -55 3 -54C17 -54 18 -42 15.500 -33C13 -40 10 -42 4 -42C-3 -42 -12 -43 -15.500 -33Z" fill="{hair}"/>'
    if kind in('bun','long'): o+=f'<path d="M-15 -31C-17 -52 0 -52 0 -48C0 -52 17 -52 15 -31C12 -39 6 -42 0 -46C-6 -42 -12 -39 -15 -31Z" fill="{hair}"/>'
    if kind=='chef': o+='<path d="M-14.500 -40V-48C-26 -52 -20 -68 -9 -65C-6 -73 6 -73 9 -65C20 -68 26 -52 14.500 -48V-40Q0 -44 -14.500 -40Z" fill="#fff" stroke="#C9DBFA" stroke-width="1.500"/><path d="M-14 -46Q0 -50 14 -46" stroke="#C9DBFA" stroke-width="1.500" fill="none"/>'
    if kind=='helmet': o+='<path d="M-17 -40C-17 -62 17 -62 17 -40Z" fill="#FFC83D"/><path d="M-3.500 -57H3.500V-40H-3.500Z" fill="#F0AE1C"/><rect x="-21" y="-42" width="42" height="5" rx="2.500" fill="#F0AE1C"/>'
    return o+'</g>'
vest='<path d="M-20 0L-13 34H-26L-31 12ZM20 0L13 34H26L31 12Z" fill="#FF8A3D"/><path d="M-24 14L-28 18L-26 34H-22ZM24 14L28 18L26 34H22Z" fill="#FFE3AE"/>'
coat='<path d="M0 4V34" stroke="#C9DBFA" stroke-width="1.500"/><circle cx="-6" cy="14" r="1.800" fill="#0B4FD8"/><circle cx="6" cy="14" r="1.800" fill="#0B4FD8"/><circle cx="-6" cy="24" r="1.800" fill="#0B4FD8"/><circle cx="6" cy="24" r="1.800" fill="#0B4FD8"/>'
apron='<path d="M-13 6H13L17 34H-17Z" fill="#fff"/><path d="M-13 6L-16 -1M13 6L16 -1" stroke="#fff" stroke-width="3"/>'
W='<svg width="150" height="164" viewBox="0 0 150 164" preserveAspectRatio="xMidYMax slice" aria-hidden="true">'
sky='<rect width="150" height="164" fill="#DCE9FF"/><circle cx="104" cy="50" r="58" fill="#EAF2FF"/>'
job=W+sky+bust(38,128,1.02,SK[1],'#2F6FE8','bun','#1E1410',apron)+bust(114,128,1.02,SK[2],'#1C4FB4','helmet','#1E1410',vest)+bust(76,140,1.2,SK[0],'#fff','chef','#1E1410',coat)+'</svg>'
shop=W+sky+'<rect x="16" y="48" width="118" height="116" fill="#fff"/><rect x="24" y="74" width="60" height="62" rx="4" fill="#BFD6F8"/><path d="M30 136L58 74H70L42 136Z" fill="#fff" opacity=".45"/><rect x="92" y="74" width="34" height="90" rx="3" fill="#8FB2EC"/><circle cx="98" cy="122" r="2.500" fill="#fff"/><rect x="16" y="140" width="72" height="24" fill="#E3EDFF"/><rect x="12" y="24" width="126" height="20" rx="5" fill="#0A2A7A"/><g fill="#fff" opacity=".95"><rect x="40" y="31" width="70" height="6" rx="3"/></g>'
aw=''.join(f'<path d="M{8+k*19.140:.1f} 44h19.140v16a9.570 9.570 0 0 1-19.140 0z" fill="{"#0B4FD8" if k%2==0 else "#fff"}"/>' for k in range(7))
shop+=bust(54,138,1.0,SK[0],'#0B4FD8','short','#1E1410')+'<rect x="16" y="140" width="72" height="24" fill="#CFE0FB"/><rect x="12" y="137" width="80" height="6" rx="2" fill="#0A2A7A"/>'+aw+'<g transform="translate(110 106)"><path d="M-10 -17L0 -26L10 -17" stroke="#0A2A7A" stroke-width="1.800" fill="none"/><rect x="-17" y="-17" width="34" height="34" rx="7" fill="#fff" stroke="#0B4FD8" stroke-width="2"/><circle cx="0" cy="-6" r="5.500" fill="#0B4FD8"/><path d="M-10.500 11C-10.500 0 10.500 0 10.500 11Z" fill="#0B4FD8"/></g></svg>'
ref=W+sky+bust(40,140,1.12,SK[0],'#0B4FD8','short','#1E1410')+bust(110,140,1.12,SK[2],'#6FA0F2','long','#1E1410')+'<path d="M56 18H98A13 13 0 0 1 111 31V43A13 13 0 0 1 98 56H79L68 66V56H56A13 13 0 0 1 43 43V31A13 13 0 0 1 56 18Z" fill="#fff"/><path d="M66 32H88V46H66ZM72 32V28H82V32M66 38.500H88" stroke="#0B4FD8" stroke-width="2.400" fill="none" stroke-linejoin="round"/></svg>'
