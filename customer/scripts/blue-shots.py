#!/usr/bin/env python3
"""Pictures of the blue app beside the approved pictures, with pretend data (no server, no network).

    python3 customer/scripts/blue-shots.py --build J17-JobDetails J20-Pay499      build, then take both
    python3 customer/scripts/blue-shots.py J17-JobDetails --lang ta --size 360x640
    python3 customer/scripts/blue-shots.py J17-JobDetails --params "job=job-1" --tap "Apply" --tap "Close"

Result: <out>/NAME.png = left the approved picture, right ours (only ours with --alone). It also prints what looks wrong:
things past the side, cut text, small buttons, sentences without a line in the language, errors in the page.

  --build        make the web preview first (about 45 s; one at a time on this computer). Needed after every change.
  --web DIR      where the preview is (default /tmp/blue-web). Give each agent its own, e.g. /tmp/blue-web-seeker
  --out DIR      where the pictures go (default /tmp/blue-shots)
  --size WxH     the phone. Default: 390 wide and as tall as the approved picture, so the whole page shows
  --lang xx      kn hi te ta ml (default en)
  --params q     more of the address: "job=job-1&plan=full"
  --as side      signed in as js, js-new, js-paid, biz, biz-new, ref, ref-new or none (default: js, biz or ref from the name)
  --tap TEXT     tap this text, label or testID before the picture (several: in order)
  --type ID=TEXT type into the box with this testID or label before the picture
  --wait MS      extra time before the picture
  --move         keep movement (default: everything stands still)
"""
import argparse, fcntl, json, mimetypes, os, re, subprocess, sys
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

APP = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
REF = os.environ.get('LABOURA_REF', '/home/claude/blue-ref')
ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('names', nargs='*')
ap.add_argument('--build', action='store_true')
ap.add_argument('--web', default='/tmp/blue-web')
ap.add_argument('--out', default='/tmp/blue-shots')
ap.add_argument('--size')
ap.add_argument('--lang', default='en')
ap.add_argument('--params', default='')
ap.add_argument('--as', dest='side', default='')
ap.add_argument('--tap', action='append', default=[])
ap.add_argument('--type', action='append', default=[], dest='typed')
ap.add_argument('--wait', type=int, default=0)
ap.add_argument('--move', action='store_true')
ap.add_argument('--alone', action='store_true')
a = ap.parse_args()

if a.build:
    with open('/tmp/blue-build.lock', 'w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        env = {**os.environ, 'EXPO_PUBLIC_API_MODE': 'mock', 'EXPO_NO_TELEMETRY': '1', 'EXPO_OFFLINE': '1', 'CI': '1', 'EXPO_NO_BUNDLE_SPLITTING': '1'}
        done = subprocess.run(['npx', 'expo', 'export', '--platform', 'web', '--dev', '--output-dir', a.web], cwd=APP, env=env, capture_output=True, text=True)
        if done.returncode:
            sys.exit((done.stdout + done.stderr)[-3000:])
        print('built', a.web)


def serve(route):
    path = route.request.url.split('?')[0].split('#')[0]
    if not path.startswith('http://blue.local/'):
        return route.abort()
    f = os.path.join(a.web, path[len('http://blue.local/'):])
    if not os.path.isfile(f):
        f = os.path.join(a.web, 'index.html')
    return route.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')


def side_of(name):
    if a.side:
        return '' if a.side == 'none' else a.side
    n = re.match(r'([A-Z])(\d\d)', name)
    if not n:
        return ''
    k, d = n[1], int(n[2])
    return 'js' if k == 'J' and d >= 10 or k == 'H' else 'biz' if k == 'B' and d >= 10 else 'ref' if k == 'R' and d >= 10 else ''


CHECK = '''()=>{const o=[],W=innerWidth,seen=(e)=>{const s=getComputedStyle(e);return s.visibility!=='hidden'&&+s.opacity>.05};
document.querySelectorAll('#root *').forEach(e=>{if(e.closest('svg')||e.closest('[aria-hidden=true]')||!seen(e))return;const r=e.getBoundingClientRect();if(!r.width||!r.height)return;const t=(e.textContent||'').trim().slice(0,34);
let p=e.parentElement,clip=false;while(p&&p.id!=='root'){const s=getComputedStyle(p);if(s.overflowX!=='visible'&&p.scrollWidth>p.clientWidth+1){clip=true;break}p=p.parentElement}
if(!clip&&t&&e.children.length===0&&(r.right>W+1||r.left<-1))o.push('past the side: '+t);
if(e.children.length===0&&t&&e.scrollWidth>e.clientWidth+2&&getComputedStyle(e).display!=='inline')o.push('text cut: '+t);
if(/^(button|link|radio|checkbox|switch|tab)$/.test(e.getAttribute('role')||'')&&r.height<36)o.push('too small to tap ('+Math.round(r.height)+'): '+(t||e.getAttribute('aria-label')));
if(e.children.length===0&&t&&parseFloat(getComputedStyle(e).fontSize)<10.4)o.push('tiny text: '+t)});
return [...new Set(o)].slice(0,10)}'''

os.makedirs(a.out, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch()
    for name in a.names:
        ref = os.path.join(REF, name + '.png')
        approved = Image.open(ref).convert('RGB') if os.path.exists(ref) else None
        w, h = (int(x) for x in a.size.split('x')) if a.size else (390, approved.height if approved else 844)
        c = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2, has_touch=True, reduced_motion='no-preference' if a.move else 'reduce')
        c.add_init_script("try{localStorage.setItem('laboura_app_language'," + json.dumps(a.lang) + ")}catch(e){}")
        g = c.new_page()
        g.route('**/*', serve)
        g.route_web_socket(re.compile('.*'), lambda ws: None)  # the bundler's own line: nobody is there
        g.on('pageerror', lambda e: print(f'ERROR {name}:', str(e)[:300]))
        g.on('console', lambda m: m.type == 'error' and 'ERR_FAILED' not in m.text and 'does not recognize the' not in m.text and print(f'CONSOLE {name}:', m.text[:300]))
        side = side_of(name)
        q = '&'.join(x for x in ('stay=1' if name == 'Main' else '', f'as={side}' if side else '', a.params) if x)
        g.goto(f'http://blue.local/b/{name}' + (f'?{q}' if q else ''), wait_until='domcontentloaded')
        g.wait_for_function("document.querySelector('#root')?.children.length>0", timeout=30000)
        g.evaluate('document.fonts.ready')
        # Quiet: nothing on the page has changed for a moment, and nothing says it is loading.
        g.evaluate("()=>{let last=performance.now();new MutationObserver(()=>{last=performance.now()}).observe(document.body,{subtree:true,childList:true,characterData:true});globalThis.__quiet=()=>performance.now()-last>1100&&!document.querySelector('[data-testid=loading]')}")
        try:
            g.wait_for_function('__quiet()', timeout=9000)
        except Exception:
            print(f'NOTE {name}: still loading after 9 s')

        g.add_style_tag(content='[data-testid=test-mode-banner],#error-toast,#error-overlay{display:none!important}')

        def spot(what):
            for find in (g.get_by_test_id(what), g.get_by_label(what, exact=True), g.get_by_text(what, exact=True)):
                if find.count():
                    return find.last if what.startswith('sheet') else find.first
            sys.exit(f'{name}: nothing to tap called {what!r}')
        for x in a.typed:
            k, v = x.split('=', 1)
            spot(k).fill(v)
        for x in a.tap:
            spot(x).click()
            g.wait_for_timeout(600)
        g.wait_for_timeout(a.wait)
        for x in g.evaluate(CHECK):
            print(f'CHECK {name}: {x}')
        if a.lang != 'en':
            for x in g.evaluate('globalThis.__blueMissing?globalThis.__blueMissing():[]'):
                print(f'NO LINE {name} ({a.lang}): {x}')
        tag = '' if a.lang == 'en' and not a.size else f'-{a.lang}-{w}x{h}'
        g.screenshot(path='/tmp/_blue_shot.png')
        mine = Image.open('/tmp/_blue_shot.png').convert('RGB')
        mine = mine.resize((mine.width * 3 // 4, mine.height * 3 // 4))
        if approved and not a.alone:
            left = approved.resize((round(approved.width * 1.5), round(approved.height * 1.5)))
            both = Image.new('RGB', (left.width + 24 + mine.width, max(left.height, mine.height) + 26), '#8794AE')
            d = ImageDraw.Draw(both)
            d.text((6, 6), f'{name}: approved', fill='white')
            d.text((left.width + 30, 6), f'ours {a.lang} {w}x{h}', fill='white')
            both.paste(left, (0, 26))
            both.paste(mine, (left.width + 24, 26))
            mine = both
        out = f'{a.out}/{name}{tag}.png'
        mine.save(out)
        print(out)
        c.close()
    b.close()
