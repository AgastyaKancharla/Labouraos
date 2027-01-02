import os,sys,json,re
from playwright.sync_api import sync_playwright
from PIL import Image,ImageDraw
P='/home/claude/laboura/proto/'
def serve(rt):
    u=rt.request.url.split('?')[0].split('#')[0]
    if u.startswith('http://p.local/f/'): return rt.fulfill(path='/tmp/f/node_modules/@fontsource/'+u[17:])
    if u.startswith('http://p.local/'):
        f=P+(u[15:] or 'index.html'); return rt.fulfill(path=f) if os.path.exists(f) else (print('404',u),rt.fulfill(status=404,body=''))[1]
    return rt.abort()
ff=''.join(f"@font-face{{font-family:'Plus Jakarta Sans';font-weight:{w};src:url(http://p.local/f/plus-jakarta-sans/files/plus-jakarta-sans-latin-{w}-normal.woff2)}}@font-face{{font-family:'PJE';font-weight:{w};src:url(http://p.local/f/plus-jakarta-sans/files/plus-jakarta-sans-latin-ext-{w}-normal.woff2)}}" for w in(500,600,700,800))
ff+="".join(f"@font-face{{font-family:'Noto Sans {F}';font-weight:{w};src:url(http://p.local/f/noto-sans-{F.lower()}/files/noto-sans-{F.lower()}-{F.lower()}-{w}-normal.woff2)}}" for F in('Kannada','Devanagari','Telugu','Tamil','Malayalam') for w in(500,600,700,800))
ff+='.app{font-family:"Plus Jakarta Sans",PJE,"Noto Sans Kannada","Noto Sans Devanagari","Noto Sans Telugu","Noto Sans Tamil","Noto Sans Malayalam",sans-serif!important}'
def page(b,w,h,s=1,touch=False):
    c=b.new_context(viewport={'width':w,'height':h},device_scale_factor=s,has_touch=touch); g=c.new_page(); g.route('**/*',serve)
    g.on('pageerror',lambda e:print('JSERR',str(e)[:300])); g.on('console',lambda m:m.type=='error' and 'ERR_FAILED' not in m.text and print('CON',m.text[:200]))
    return g
