#!/usr/bin/env python3
"""build.py [names...]  -> project/*.dc.html ; checks links, icons, pictures. shots: build.py --shots [names...]"""
import re,sys,json,glob,os,html
R='/home/claude/laboura/'
I={ # 24px line icons
'back':'M15 5l-7 7 7 7','chev':'M9 5l7 7-7 7','down':'M5 9l7 7 7-7','up':'M5 15l7-7 7 7','target':'M12 5a7 7 0 1 0 .01 0M12 2v4M12 18v4M2 12h4M18 12h4M12 11a1 1 0 1 0 .01 0','scooter':'M6 17a2.500 2.500 0 1 0 .01 0M18 17a2.500 2.500 0 1 0 .01 0M8.500 19h7l2-9-1.500-5H13M3 9h6v5H3zM9 14c3 0 4 2 4 5','auto':'M4 16v-4l2-6h12l2 6v4zM4 12h16M6 16v3M18 16v3M7.500 14h.01M16.500 14h.01','chef':'M7 14a4 4 0 1 1 1.500-7.700 4 4 0 0 1 7 0A4 4 0 1 1 17 14v6H7zM7 17h10','broom':'M15 3l-4 9M7 12l8 3.500-2 5.500H4c2-2 3-5 3-9zM9 21l1-4','guard':'M4 11c0-4 4-6 8-6s8 2 8 6l-2 2H6zM7 13v2a5 5 0 0 0 10 0v-2M12 7.500v2','pricetag':'M4 4h8l9 9-8 8-9-9zM8.500 8.500h.01','box':'M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9','cloche':'M4 16a8 8 0 0 1 16 0zM2 19h20M12 8V6','zap':'M13 2L5 13h6l-1 9 8-11h-6z','shirt':'M8 4l-5 3 2 4 2-1v10h10V10l2 1 2-4-5-3a4 4 0 0 1-8 0z','close':'M6 6l12 12M18 6L6 18','menu':'M4 7h16M4 12h16M4 17h10','plus':'M12 5v14M5 12h14','minus':'M5 12h14','check':'M5 12.5l4.5 4.5L19 7.500',
'home':'M4 11l8-7 8 7v8a1.500 1.500 0 0 1-1.500 1.500H15v-6H9v6H5.500A1.500 1.500 0 0 1 4 19z','bag':'M4 8h16v11a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 19zM9 8V5.500A1.500 1.500 0 0 1 10.500 4h3A1.500 1.500 0 0 1 15 5.500V8M4 13h16','doc':'M6 3.500h8l4 4v13H6zM14 3.500v4h4M9 12h6M9 16h6','user':'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20.500c.7-4 3.700-6 7.500-6s6.800 2 7.500 6','users':'M9 11.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 20c.5-3.500 3-5.500 6.500-5.500s6 2 6.500 5.500M16 4.800a3.500 3.500 0 0 1 0 6.500M18 14.800c2 .7 3.200 2.500 3.500 5.200',
'bell':'M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 20.500h4','search':'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l4.500 4.500','filter':'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5','pin':'M12 21s7-6 7-11.500a7 7 0 0 0-14 0C5 15 12 21 12 21zM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z','phone':'M6 3.500h3l1.500 4.500-2 1.500c1 2.500 3 4.500 5.500 5.500l1.500-2 4.500 1.500v3c0 1.500-1 2.500-2.500 2.500C10.500 20 4 13.500 3.500 6 3.500 4.500 4.500 3.500 6 3.500z','mail':'M3.500 6h17v12.500h-17zM4 6.500l8 6.500 8-6.500','share':'M17 8a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM6 14.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM17 21a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM8.300 10.800l6.500-4M8.300 13.200l6.500 4',
'clock':'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5.500l3.500 2','cal':'M4 6h16v14H4zM4 10.500h16M8.500 3.500V7M15.500 3.500V7','rupee':'M7 4.500h10M7 9h10M7 4.500h3.500a4.500 4.500 0 0 1 0 9H7l7 7','shield':'M12 3l7.500 3v5.500c0 4.500-3 8-7.500 9.500-4.500-1.500-7.500-5-7.500-9.500V6zM8.500 12l2.500 2.500 4.500-5','lock':'M6 11h12v9.500H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3','camera':'M4 7.500h3.500L9 5h6l1.500 2.500H20V19H4zM12 16.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7z','id':'M3 6h18v12.500H3zM8.500 12.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM5.500 16c.4-1.500 1.500-2 3-2s2.600.5 3 2M14.500 10h4M14.500 14h4','qr':'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.500v2.500H14zM18 18h2v2h-2zM18 14h2M14 20h1',
'chat':'M4 5h16v11.500H11L6.500 20v-3.500H4zM8 9.500h8M8 12.500h5','help':'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.7.3-1 .8-1 1.700M12 16.800v.1','flag':'M6 21V4M6 5h11l-2 4 2 4H6','warn':'M12 4l9 16H3zM12 10v4.500M12 17.200v.1','info':'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.500M12 7.800v.1','gear':'M12 15.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M18.400 5.600l-1.800 1.800M7.400 16.600l-1.800 1.800','logout':'M14 4H5.500v16H14M10 12h10.500M17 8.500l3.500 3.500-3.500 3.500','trash':'M5 7h14M9.500 7V4.500h5V7M7 7l1 13.500h8L17 7M10.500 11v5.500M13.500 11v5.500','edit':'M4.500 19.500l1-4L16 5l3 3L8.500 18.500zM14 7l3 3','download':'M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 20h14','globe':'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c3 3 3.500 6 3.500 9s-.5 6-3.500 9c-3-3-3.500-6-3.500-9S9 6 12 3z','star':'M12 4l2.400 5 5.600.7-4.100 3.800 1.100 5.500-5-2.800-5 2.800 1.100-5.500L4 9.700 9.600 9z','heart':'M12 20S4 15 4 9.500A4 4 0 0 1 12 8a4 4 0 0 1 8 1.500C20 15 12 20 12 20z','wifi-off':'M4 4l16 16M8.500 15.500a5 5 0 0 1 6 -.5M5 12a10 10 0 0 1 4-2.500M14 9.200c2 .5 3.600 1.400 5 2.800M12 19v.1','refresh':'M20 11a8 8 0 0 0-14.500-3.500L4 9.500M4 4.500v5h5M4 13a8 8 0 0 0 14.500 3.500L20 14.500M20 19.500v-5h-5','gift':'M4 9h16v4H4zM5.500 13v7.500h13V13M12 9v11.500M12 9C9 9 7 8 7 6s3-2.500 5 3c2-5.500 5-5 5-3s-2 3-5 3','link':'M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-5.600-5.600L12 7.300M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 5.600 5.600l1.400-1.400','eye':'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z','send':'M4 12l16-8-5 16-3.500-6.500zM11.500 13.500L20 4','image':'M4 5h16v14H4zM8.500 10.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3zM5 17l5-5 3 3 2.500-2.500L20 17','finger':'M7 18c-1-2-1.500-4-1.500-6a6.500 6.500 0 0 1 13 0c0 2-.2 4-.8 6M9 20c-.7-2.500-1-5-1-8a4 4 0 0 1 8 0c0 3-.3 6-1.200 8.500M12 12c0 3-.1 6-.8 9','bank':'M4 9.500L12 4l8 5.500zM6 10v7M10 10v7M14 10v7M18 10v7M4 20h16','upi':'M7 4l5 8-5 8M12 4l5 8-5 8','book':'M5 4.500h6.500A2 2 0 0 1 12 5a2 2 0 0 1 .5-.5H19V19h-6.500l-.5.700-.5-.700H5zM12 5v14.500','swap':'M4 8.500h15M15.500 5L19 8.500 15.500 12M20 15.500H5M8.500 12L5 15.500 8.500 19','sad':'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9 10v.1M15 10v.1M8.500 16c1-1.500 2-2 3.500-2s2.500.5 3.500 2','walk':'M13 5.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3zM9 21l2.500-6 -1.500-3 1-5 3 1 1.500 3 2.500 1M11.500 15l3 2 1 4M11 7L8 9.500 7.500 13',
'driver':'M4 16v-3.500l2-5.500h12l2 5.500V16zM4 12.500h16M6 16v2.500M18 16v2.500M7.500 14.300v.1M16.500 14.300v.1','cleaning':'M14 3.500l-3 8M7 11.500h8l1.500 9h-11zM9 16v4.500M12.500 16v4.500','cook':'M7 13v7h10v-7M7 13a3.800 3.800 0 1 1 1.200-7.300 4 4 0 0 1 7.600 0A3.800 3.800 0 1 1 17 13zM7 17h10','helper':'M4 9l8-4.500L20 9v8l-8 4.500L4 17zM4 9l8 4.500L20 9M12 13.500v8','delivery':'M6 18.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 18.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 16.500h8c0-4 -1-7-2.500-9H16M3.500 7.500h6v5h-6zM3.500 14c1-1.500 5-2 7-1.500','sales':'M5 9l1.500-5h11L19 9M5 9v11.500h14V9M5 9a2.300 2.300 0 0 0 4.700 0 2.300 2.300 0 0 0 4.600 0A2.300 2.300 0 0 0 19 9M10 20.500v-6h4v6','shop':'M5 9l1.500-5h11L19 9M5 9v11.500h14V9M5 9a2.300 2.300 0 0 0 4.700 0 2.300 2.300 0 0 0 4.600 0A2.300 2.300 0 0 0 19 9M10 20.500v-6h4v6','grid':'M4 4h6.500v6.500H4zM13.500 4H20v6.500h-6.500zM4 13.500h6.500V20H4zM13.500 13.500H20V20h-6.500z','food':'M7 3.500v6M5 3.500V8a2 2 0 0 0 4 0V3.500M7 10v10.500M16 3.500c-2 1-3 3.500-3 6.500h3zM16 10v10.500','bed':'M3.500 18.500v-12M3.500 15.500h17v3M20.500 15.500V12a2 2 0 0 0-2-2H10v5.500M6.800 12.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3z','sun':'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M18.400 5.600L17 7M7 17l-1.400 1.400','moon':'M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z','factory':'M4 20V9l5 3V9l5 3V5h5v15zM8 16h1M12 16h1M16 16h1','scissors':'M6.500 9a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM6.500 20a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM8.500 8l11 9M8.500 16l11-9','say':'M4 9.500h3.500L12.500 5.500v13L7.500 14.500H4zM16 9a4.500 4.500 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11','tool':'M14.500 9.500l-9 9 -1.500-1.500 9-9M13 8a4 4 0 0 1 5-4l-2 2 .5 1.500 1.500.5 2-2a4 4 0 0 1-5 5'}
FILLED={'google':'<svg width="{s}" height="{s}" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.600 12.200c0-.7-.1-1.300-.2-2H12v3.800h5.400a4.600 4.600 0 0 1-2 3v2.500h3.200c1.900-1.700 3-4.300 3-7.300z"/><path fill="#34A853" d="M12 22c2.700 0 5-.9 6.600-2.400l-3.200-2.500c-.9.600-2 1-3.400 1a6 6 0 0 1-5.600-4.100H3.100v2.600A10 10 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.400 14a6 6 0 0 1 0-3.900V7.500H3.100a10 10 0 0 0 0 9z"/><path fill="#EA4335" d="M12 6c1.500 0 2.800.5 3.800 1.500l2.900-2.900A10 10 0 0 0 3.100 7.500l3.300 2.600A6 6 0 0 1 12 6z"/></svg>'}
TABS={'js':[('home','Home','home','J10-Home'),('jobs','Jobs','bag','J14-Jobs'),('apps','Applications','doc','J31-Applications'),('profile','Profile','user','J45-Profile')],
'biz':[('home','Home','home','B10-Home'),('jobs','Vacancies','bag','B14-Jobs'),('people','People','users','B17-Applicants'),('profile','Profile','user','B34-Profile')],
'ref':[('home','Home','home','R10-Home'),('people','My People','users','R14-People'),('earn','Earnings','rupee','R15-Earnings'),('profile','Profile','user','R17-Profile')]}
err=[]
HF=R+'heights.json'
H=json.load(open(HF)) if os.path.exists(HF) else {}
def icon(n,s=22,sw=1.9):
    if n in FILLED: return FILLED[n].replace('{s}',str(s))
    if n not in I: err.append(f'icon? {n}'); return ''
    return f'<svg width="{s}" height="{s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{I[n]}"/></svg>'
def pics(js):
    # inside the design file a picture named from a list is not found, so its address is also written as a style
    use=set(re.findall(r'assets/((?:work|draw|glass)/[a-z-]+\.(?:jpg|svg))',js or ''))
    for d,e in (('work','jpg'),('draw','svg')):
        if js and f'assets/{d}/\' +' in js: use|={f'{d}/{n}.{e}' for n in re.findall(r"""['"]([a-z-]+)['"]""",js) if os.path.exists(R+f'project/assets/{d}/{n}.{e}')}
    return '<style>\n'+''.join(f'img[src$="{u}"]{{content:url(assets/{u})}}\n' for u in sorted(use))+'</style>\n' if use else ''
def build(name):
    src=open(R+f'src/{name}.html',encoding='utf8').read()
    m=re.match(r'\s*<!--(\{.*?\})-->',src,re.S)
    if not m: err.append(f'{name}: first line must be <!--{{"title":..,"h":..}}-->'); return None
    meta=json.loads(m[1]); body=src[m.end():]; h=H.get(name,844)
    jsf=R+f'src/{name}.js'; js=open(jsf,encoding='utf8').read() if os.path.exists(jsf) else None
    if js:
        js=re.sub(r'\[\[p:([a-z-]+)\]\]',lambda k:I[k[1]] if k[1] in I else err.append(f'{name}: icon? {k[1]}') or '',js)
        js=re.sub(r'\[\[to:([A-Za-z0-9-]+)\]\]',r'\1.dc.html',js); js=re.sub(r'\[\[img:([a-z-]+)\]\]',r'assets/work/\1.jpg',js)
    def hero(mm):
        p=mm[1].split('|'); t=p[0]; back=None; right=None
        for q in p[1:]:
            if q.startswith('back:'): back=q[5:]
            if q.startswith('right:'): right=q[6:].split('>')
        l=f'<a class="ib on-blue" href="{back}.dc.html" aria-label="Back">{icon("back",24)}</a>' if back else '<span style="width:44px"></span>'
        r=f'<a class="ib on-blue" href="{right[1]}.dc.html" aria-label="{right[2]}">{icon(right[0],22)}</a>' if right else '<span style="width:44px"></span>'
        return f'<header class="hero blue"><img class="skyline" src="assets/skyline-night.svg" alt=""><div class="hero-row">{l}<h1>{t}</h1>{r}</div></header>'
    def topx(mm):
        t,b=mm[1].split('|back:'); return f'<header class="top"><sc-if value="{{{{ link }}}}" hint-placeholder-val="{{{{ true }}}}"><a class="ib" href="{b}.dc.html" aria-label="Back">{icon("back",24)}</a></sc-if><sc-if value="{{{{ fn }}}}" hint-placeholder-val="{{{{ false }}}}"><button class="ib" onClick="{{{{ onBack }}}}" aria-label="Back">{icon("back",24)}</button></sc-if><h2>{t}</h2><span style="width:44px"></span></header>'
    body=re.sub(r'\[\[topx:([^\]]+)\]\]',topx,body)
    ROW='<div class="row8" aria-hidden="true"%s><i class="sun8"></i><img src="assets/india-row.svg" alt=""><span><img src="assets/india-row.svg" alt=""></span></div>'
    def spot(shape): return f'<span class="spot9" aria-hidden="true"><img src="assets/dots/{shape if shape[0]!="{" else "scooter"}.webp" alt=""></span>'
    def dots(shape,mood='',own=1): return f'<div class="lights8" aria-hidden="true"><canvas class="dots8" data-shape="{shape}"'+(f' data-mood="{mood}"' if mood else '')+'></canvas></div>'
    body=re.sub(r'\[\[dots:(\w+)(?::(\w+))?\]\]',lambda m:dots(m[1],m[2] or ''),body); body=re.sub(r'\[\[spot:(\w+)\]\]',lambda m:spot(m[1]),body)
    name0=name
    def wiz(mm):
        k,name,h1,sub,bk,own=(mm[1].split('|')+['']*6)[:6]; k=int(k); emb=k in (2,3,4) and not own; tot=4
        a=f'<a class="ib" href="{bk}.dc.html" aria-label="Back">{icon("back",24)}</a>'; bar=f'<span class="of5" aria-hidden="true">{k} / {tot}</span>'
        if emb:
            a='<sc-if value="{{ link }}" hint-placeholder-val="{{ true }}">'+a+'</sc-if><sc-if value="{{ fn }}" hint-placeholder-val="{{ false }}"><button class="ib" onClick="{{ onBack }}" aria-label="Back">'+icon('back',24)+'</button></sc-if>'
            bar='<sc-if value="{{ link }}" hint-placeholder-val="{{ true }}">'+bar+'</sc-if>'
        shape=own or {1:'me',2:'{{ shape }}',3:'spot',4:'rupee',5:'shield',6:'shield'}[k]
        line=f'<div class="line9" role="img" aria-label="Step {k} of {tot}" style="--p:{round(k*100/tot)}%"><i></i></div>'
        if emb: line='<sc-if value="{{ link }}" hint-placeholder-val="{{ true }}">'+line+'</sc-if>'
        return f'<div class="morn" aria-hidden="true"></div><header class="deep8 blue wiz8 lit9{" low9" if own=="paper" else ""}">'+dots(shape,'',0)+f'<div class="wiz-bar">{a}<b>{name}</b>{bar}</div><div class="row9"><div class="wiz-t"><h1>{h1}</h1>'+(f'<p class="sub">{sub}</p>' if sub else '')+'</div>'+spot(shape)+'</div>'+line+'</header>'
    body=body.replace('[[row8]]',ROW%' style="--k:3;--w:338px"')
    body=re.sub(r'\[\[wiz:(.+?)\]\]',wiz,body,flags=re.S)
    def step(mm):
        k=int(mm[1]); return f'<sc-if value="{{{{ link }}}}" hint-placeholder-val="{{{{ true }}}}"><div class="step" role="img" aria-label="Step {k} of 5">'+''.join('<i class="on"></i>' if i<k else '<i></i>' for i in range(5))+'</div></sc-if>'
    body=re.sub(r'\[\[step:(\d)\]\]',step,body)
    body=re.sub(r'\[\[hero:([^\]]+)\]\]',hero,body)
    def use(mm):
        p=mm[1].split('|'); at=' '.join(q.split('=',1)[0]+'="'+q.split('=',1)[1]+'"' for q in p[1:])
        return f'<dc-import name="{p[0]}" {at} hint-size="390px,{H.get(p[0],844)}px"></dc-import>'
    body=re.sub(r'\[\[use:([^\]]+)\]\]',use,body)
    def top(mm):
        p=mm[1].split('|'); t=p[0]; back=None; right=None
        for q in p[1:]:
            if q.startswith('back:'): back=q[5:]
            if q.startswith('right:'): right=q[6:].split('>')
        l=f'<a class="ib" href="{back}.dc.html" aria-label="Back">{icon("back",24)}</a>' if back else '<span style="width:44px"></span>'
        r=f'<a class="ib" href="{right[1]}.dc.html" aria-label="{right[2] if len(right)>2 else right[0]}">{icon(right[0],22)}</a>' if right else '<span style="width:44px"></span>'
        return f'<header class="top">{l}<h2>{t}</h2>{r}</header>'
    def tabs(mm):
        k,a=mm[1].split('|'); return '<nav class="tabs" aria-label="Main">'+''.join(f'<a href="{f}.dc.html"'+(' class="on" aria-current="page"' if x==a else '')+f'>{icon(i,23,2.2 if x==a else 1.8)}{l}</a>' for x,l,i,f in TABS[k])+'</nav>'
    body=re.sub(r'\[\[top:([^\]]+)\]\]',top,body); body=re.sub(r'\[\[tabs:([^\]]+)\]\]',tabs,body)
    body=body.replace('[[gold]]','<span class="gold8"><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.500l2.700 2 3.300-.2 1 3.200 2.800 1.800-1.100 3.100 1.100 3.100-2.800 1.800-1 3.200-3.300-.2-2.700 2-2.700-2-3.300.2-1-3.200L2.200 14.500l1.100-3.100-1.100-3.100L5 6.500l1-3.200 3.300.2z" fill="#4A2F00"/><path d="M7.800 11.600l3 3 5.600-5.800" fill="none" stroke="#FFD978" stroke-width="2.500" stroke-linecap="round" stroke-linejoin="round"/></svg>Verified</span>')
    body=re.sub(r'\[\[i:([a-z-]+)(?::(\d+))?\]\]',lambda k:icon(k[1],int(k[2] or 22)),body)
    body=re.sub(r'\[\[img:([a-z-]+)\]\]',lambda k:f'assets/work/{k[1]}.jpg',body)
    body=re.sub(r'\[\[to:([A-Za-z0-9-]+)\]\]',r'\1.dc.html',body)
    for x in re.findall(r'\[\[[^\]]*\]\]',body): err.append(f'{name}: bad macro {x}')
    for x in re.findall(r'assets/[\w./-]+',body+(js or '')):
        if not os.path.exists(R+'project/'+x): err.append(f'{name}: missing {x}')
    for x in re.findall(r'<img(?![^>]*\balt=)[^>]*>',body): err.append(f'{name}: img without alt')
    if re.search(r'<script|onclick',body) or ('{{' in body and not js and not meta.get('wrap')): err.append(f'{name}: no scripts or holes')
    body=re.sub(r'<a (?![^>]*href)','<a href="#" ',body)
    cls=js.strip() if js else 'class Component extends DCLogic {\nrenderVals() {\nreturn {};\n}\n}'
    i=body.find('<nav class="tabs"')
    if i>0:
        m=body.rfind('<div class="foot',0,i); i=m if m>0 else i
        body='<div class="mid10" data-mid="1">\n'+body[:i].rstrip()+'\n</div><!--mid-->\n'+body[i:]
    root=f'<div class="wrapfit" style="width: 390px; height: {h}px">' if meta.get('wrap') else f'<div class="app" style="width: 390px; height: {h}px">'
    out=f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{html.escape(meta["title"])}</title>
<script src="./support.js"></script>
<link rel="stylesheet" href="./assets/laboura.css">
</head>
<body>
<x-dc>
<helmet>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Noto+Sans+Kannada:wght@600;800&family=Noto+Sans+Devanagari:wght@600;800&display=swap" rel="stylesheet">
<style>
body{{margin:0}}
</style>
{pics(js)}</helmet>
{root}
{body.strip()}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":390,"height":{h}}}}}'>
{cls}
</script>
</body>
</html>
'''
    # the company name in its own lettering, wherever it is shown as text
    a,b=out.index('</helmet>'),out.index('</x-dc>'); out=out[:a]+re.sub(r'>([^<>]*Laboura[^<>]*)<',lambda m:'>'+m[1].replace('Laboura','<span class="lb">Laboura</span>')+'<',out[a:b])+out[b:]
    open(R+f'project/{name}.dc.html','w',encoding='utf8').write(out)
    return meta
def links(names):
    allf={os.path.basename(f)[:-5] for f in glob.glob(R+'src/*.html')}
    plan=set(re.findall(r'^([A-Z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)?)\s*\|',open(R+'SCREENS.md').read(),re.M)) if os.path.exists(R+'SCREENS.md') else set()
    for n in names:
        s=open(R+f'project/{n}.dc.html').read()
        for l in set(re.findall(r'([A-Za-z0-9-]+)\.dc\.html',s))|set(re.findall(r'<dc-import name="([^"]+)"',s)):
            if l not in allf and l not in plan: err.append(f'{n}: link to unknown {l}')
NEW={}
def shots(names):
    from playwright.sync_api import sync_playwright
    ff=''.join(f"@font-face{{font-family:'Plus Jakarta Sans';font-weight:{w};src:url(http://p.local/f/plus-jakarta-sans/files/plus-jakarta-sans-latin-{w}-normal.woff2)}}@font-face{{font-family:'PJE';font-weight:{w};src:url(http://p.local/f/plus-jakarta-sans/files/plus-jakarta-sans-latin-ext-{w}-normal.woff2)}}" for w in(500,600,700,800))
    ff+="".join(f"@font-face{{font-family:'Noto Sans {F}';font-weight:{w};src:url(http://p.local/f/noto-sans-{F.lower()}/files/noto-sans-{F.lower()}-{F.lower()}-{w}-normal.woff2)}}" for F in('Kannada','Devanagari') for w in(600,800))
    ff+='.app{font-family:"Plus Jakarta Sans",PJE,"Noto Sans Kannada","Noto Sans Devanagari",sans-serif!important}'
    with sync_playwright() as p:
        b=p.chromium.launch(); pg=b.new_page(viewport={'width':390,'height':900},device_scale_factor=1.5)
        RT=open('/opt/frame-emulator/run/type-7v23mpof/artifact-type/dc-runtime.js').read()
        def serve(rt):
            u=rt.request.url.split('?')[0]
            if u.endswith('/support.js'): return rt.fulfill(body=RT,content_type='text/javascript')
            if u.startswith('http://p.local/f/'): return rt.fulfill(path='/tmp/f/node_modules/@fontsource/'+u[17:])
            if u.startswith('http://p.local/'):
                f=R+'project/'+u[15:]; return rt.fulfill(path=f) if os.path.exists(f) else rt.fulfill(status=404,body='')
            return rt.abort()
        pg.route('**/*',serve); pg.on('pageerror',lambda e:print('JS ERROR',str(e)[:200]))
        for n in names:
            pg.goto(f'http://p.local/{n}.dc.html',wait_until='domcontentloaded'); pg.add_style_tag(content=ff); pg.wait_for_selector('.app',timeout=8000); pg.wait_for_timeout(450)
            pg.evaluate("document.getAnimations().forEach(a=>{try{a.finish()}catch(e){a.cancel()}})"); pg.evaluate("document.fonts.ready")
            nat=pg.evaluate("()=>{const a=document.querySelector('.app');a.classList.add('measure');a.style.height='auto';a.style.minHeight='844px';const h=Math.ceil(a.getBoundingClientRect().height);a.style.minHeight='';a.style.height=h+'px';a.classList.remove('measure');return h}")
            mx=json.loads(re.match(r'\s*<!--(\{.*?\})-->',open(R+f'src/{n}.html').read(),re.S)[1]).get('max'); nat=min(nat,mx or nat)
            if mx: pg.evaluate("h=>document.querySelector('.app').style.height=h+'px'",nat)
            f=R+f'project/{n}.dc.html'; t=open(f).read(); t=re.sub(r'(<x-dc>[\s\S]*?</helmet>\s*<div (?:class="(?:app|wrapfit)" )?style="width: 390px; height: )\d+',lambda m:m[1]+str(nat),t,count=1); t=re.sub(r'("width":390,"height":)\d+',lambda m:m[1]+str(nat),t); open(f,'w').write(t); NEW[n]=nat
            bad=pg.evaluate('''()=>{const a=document.querySelector('.app'),R=a.getBoundingClientRect(),o=[];
 if(a.scrollHeight>a.clientHeight+1)o.push('content '+a.scrollHeight+'px is taller than h='+a.clientHeight+' (raise h)');
 const used=[...a.querySelectorAll('.body')].map(b=>{const k=[...b.children].filter(c=>getComputedStyle(c).position!=='absolute').pop();return k?Math.round(b.getBoundingClientRect().bottom-k.getBoundingClientRect().bottom):0});if(used[0]>230)o.push('empty space '+used[0]+'px at the end of .body');
 a.querySelectorAll('*').forEach(e=>{if(e.closest('svg')||e.closest('.chips.one')||e.closest('.scrollx')||e.closest('.a-drift'))return;const r=e.getBoundingClientRect();if(!r.width)return;const t=(e.textContent||'').trim().slice(0,30);
  if(r.right>R.right+1||r.left<R.left-1)o.push('past the side: '+e.tagName+'.'+e.className+' '+t);
  if(e.scrollWidth>e.clientWidth+2&&e.children.length===0&&e.clientWidth)o.push('text cut: '+t);
  if((e.tagName==='A'||e.tagName==='BUTTON')&&r.height<43&&!e.classList.contains('inline')&&!e.closest('.job h3'))o.push('too small to tap ('+Math.round(r.height)+'): '+t);
  if(e.children.length===0&&t&&parseFloat(getComputedStyle(e).fontSize)<12.5)o.push('tiny text: '+t)});
 a.querySelectorAll('img').forEach(i=>{if(!i.naturalWidth)o.push('picture did not load '+i.src)});return [...new Set(o)].slice(0,8)}''')
            for x in bad: print(f'CHECK {n}: {x}')
            pg.locator('.app').screenshot(path=R+f'shots/{n}.png')
        b.close()
    import fcntl
    with open(HF+'.lock','w') as L:
        fcntl.flock(L,fcntl.LOCK_EX); cur=json.load(open(HF)) if os.path.exists(HF) else {}; cur.update(NEW); json.dump(cur,open(HF,'w'))
def sheet(names,out):
    from PIL import Image,ImageDraw
    ims=[(n,Image.open(R+f'shots/{n}.png').convert('RGB')) for n in names]; w=300; c=min(5,len(ims)); rows=[ims[i:i+c] for i in range(0,len(ims),c)]
    hs=[max(int(i.height*w/i.width) for _,i in r)+26 for r in rows]; S=Image.new('RGB',(c*(w+14),sum(hs)),'#8794AE'); d=ImageDraw.Draw(S); y=0
    for r,h in zip(rows,hs):
        for k,(n,i) in enumerate(r): d.text((k*(w+14)+4,y+6),n,fill='white'); S.paste(i.resize((w,int(i.height*w/i.width))),(k*(w+14),y+22))
        y+=h
    S.save(out)
if __name__=='__main__':
    a=sys.argv[1:]; do='--shots' in a; names=[x for x in a if not x.startswith('--')] or sorted(os.path.basename(f)[:-5] for f in glob.glob(R+'src/*.html'))
    ok=[n for n in names if build(n)]; links(ok)
    for e in sorted(set(err)): print('ERROR',e)
    if do:
        shots(ok); tag=ok[0]
        for k in range(0,len(ok),10): sheet(ok[k:k+10],R+f'shots/_sheet-{tag}-{k//10}.png'); print('sheet',f'shots/_sheet-{tag}-{k//10}.png')
    print('built',len(ok))
