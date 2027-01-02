"""Pictures of the finished shapes for the design file, taken from the moving version. Run after shapes.py"""
import base64
from playwright.sync_api import sync_playwright
import io; from PIL import Image
P='/home/claude/laboura/proto/'
with sync_playwright() as p:
    b=p.chromium.launch(); g=b.new_context(reduced_motion='reduce').new_page()
    g.set_content('<div id=h></div><style>canvas{width:390px;height:340px}</style>'); g.add_script_tag(path=P+'dots-data.js'); g.add_script_tag(path=P+'dots.js')
    for s in ('logo','lock','boss','store','spot','cam','paper','me','tools','india','rupee','shield'):
        g.evaluate("s=>{h.innerHTML='<canvas class=dots8 width=780 height=680 data-shape='+s+'></canvas>';Dots(h)}",s); g.wait_for_timeout(500)
        d=g.evaluate("document.querySelector('canvas').toDataURL()"); Image.open(io.BytesIO(base64.b64decode(d.split(',')[1]))).save(f'/home/claude/laboura/project/assets/dots/{s}.webp',quality=84,method=6)
