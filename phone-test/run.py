import os, re, subprocess, sys, time, traceback
import uiautomator2 as u2
FONT=sys.argv[1]; PKG='com.laboura.app'; os.makedirs('out',exist_ok=True)
sh=lambda *a:subprocess.run(['adb',*a],capture_output=True,text=True,errors='replace').stdout
sh('shell','settings','put','system','font_scale',FONT); sh('shell','settings','put','secure','show_ime_with_hard_keyboard','1')
d=u2.connect(); d.implicitly_wait(8); log=open('out/log.txt','w'); n=[0]
def say(*a): print(*a,flush=True); print(*a,file=log,flush=True)
def shot(name,wait=.9):
    time.sleep(wait); n[0]+=1
    im=d.screenshot(); im.thumbnail((720,1600)); im.convert('RGB').save(f'out/{n[0]:03d}-{name}.jpg',quality=80)
    if d(textMatches=r"(?i).*(keeps stopping|isn.t responding|has stopped).*").exists(timeout=0): say('!! system error box at',name); d.press('back')
W,H=d.window_size()
class D:
    '''text= also matches the hair space the app puts at the end of words'''
    def __call__(self,**k):
        if 'text' in k: k['textMatches']=re.escape(k.pop('text'))+'\u200a?'
        return raw(**k)
    def __getattr__(self,n): return getattr(raw,n)
raw=d; d=D()
ID=lambda i:d(resourceId=i)
def seek(sel,tries=9,up=False):
    """Scroll until it is on the screen and not under the bottom bar or the keyboard."""
    for k in range(tries):
        if sel.exists(timeout=1.2 if k==0 else .4):
            l,t,r,b=sel.bounds()
            if b-t>8 and t>H*.08 and b<H*.93: return True
            if t<=H*.08: d.swipe(W*.5,H*.4,W*.5,H*.6,.2); continue
        d.swipe(W*.5,H*(.46 if up else .66),W*.5,H*(.72 if up else .42),.25); time.sleep(.35)
    return sel.exists(timeout=.3)
def hide():
    if 'mInputShown=true' in sh('shell','dumpsys','input_method'): d.press('back'); time.sleep(.5)
def tap(x,must=True):
    s=ID(x) if isinstance(x,str) else x
    if not seek(s) and not seek(s,9,True):
        say('MISSING',x if isinstance(x,str) else s.selector); 
        if must: raise RuntimeError('missing '+str(x if isinstance(x,str) else s.selector))
        return False
    s.click(); time.sleep(.5); return True
txt=lambda s,**k:tap(d(text=s),**k)
def put(i,v,keep=False):
    tap(i); d.clear_text() if False else None; sh('shell','input','text',v.replace(' ','%s')); time.sleep(.5)
    if not keep: hide()
def allow():
    for t in ('While using the app','Allow only while using the app','Allow'):
        if d(text=t).exists(timeout=2.5 if t.startswith('While') else .4): shot('phone-asks'); d(text=t).click(); time.sleep(1); return True
def checks():
    seen=0
    for _ in range(12):
        a=d.dump_hierarchy(); d.swipe(W*.5,H*.42,W*.5,H*.72,.12); time.sleep(.3)
        if d.dump_hierarchy()==a: break
    end_terms(3)
    for _ in range(12):
        a=d.dump_hierarchy(); d.swipe(W*.5,H*.45,W*.5,H*.72,.12); time.sleep(.3)
        if d.dump_hierarchy()==a: break
    for _ in range(14):
        c=[e for e in raw(checked=False,checkable=True)]; hit=False
        for e in c:
            l,t,r,b=e.bounds()
            if t>H*.08 and b<H*.86 and b-t>12: e.click(); time.sleep(.35); seen+=1; hit=True; break
        if not hit:
            before=d.dump_hierarchy(); d.swipe(W*.5,H*.6,W*.5,H*.36,.3); time.sleep(.4)
            if d.dump_hierarchy()==before: break
    say('ticks set',seen)
def part(name,f):
    if d.app_current().get('package')!=PKG: d.app_start(PKG); time.sleep(3)
    try: f(); say('OK  ',name)
    except Exception as e: say('FAIL',name,str(e)[:300]); shot('FAIL-'+name); open(f'out/{n[0]:03d}-FAIL.xml','w').write(d.dump_hierarchy())
def start(apk):
    sh('uninstall',PKG); say(apk,sh('install','-g' if False else '-r',f'apk/Laboura-{apk}.apk').strip()); sh('emu','geo','fix','77.5796','12.8896')
    t=time.time(); d.app_start(PKG); ok=ID('s1-continue').exists(timeout=40); say('first page after',round(time.time()-t,1),'s',ok); shot(apk+'-first')
def login(role):
    tap('s1-continue'); shot('login',.6)
    tap('s1-login')
    time.sleep(1); shot('number')
    put('s2-phone','9876543210',keep=True); shot('number-keyboard'); hide(); tap('s2-next'); time.sleep(1.2); shot('code')
    if ID('s2-code').exists(timeout=5): put('s2-code','123456',keep=True); time.sleep(1.5); hide()
    shot('who-are-you'); tap(role); time.sleep(.6); shot('pin')
    for r in range(2):
        for k in '4826': ID('s2-key-'+k).click(); time.sleep(.12)
        time.sleep(.8)
    if ID('s2-pin-save').exists(timeout=2): tap('s2-pin-save')
    time.sleep(3); allow(); shot('after-pin')
def tab(name):
    e=d(descriptionContains=name,clickable=True)
    c=[x for x in e if x.bounds()[1]>H*.85] or [x for x in d(text=name) if x.bounds()[1]>H*.85]
    if not c: raise RuntimeError('no tab '+name)
    c[-1].click(); time.sleep(1.3)
def scroll_all(name,most=5):
    shot(name)
    for k in range(most):
        a=d.dump_hierarchy(); d.swipe(W*.5,H*.6,W*.5,H*.3,.35); time.sleep(.5)
        if d.dump_hierarchy()==a: break
        shot(f'{name}-down{k+1}',.2)

# ------------------------------------------------------------- the real app: only the first pages, nothing is sent
def live():
    start('live')
    def pages():
        shot('live-welcome'); tap('s1-change-lang',must=False); time.sleep(1); shot('live-languages')
        for w in ('ಕನ್ನಡ','English'):
            if d(textContains=w).exists(timeout=2): d(textContains=w).click(); time.sleep(1.2); shot('live-lang-'+('kn' if w!='English' else 'en'))
        if not ID('s1-continue').exists(timeout=2): d.press('back')
        tap('s1-continue'); time.sleep(1.5); shot('live-login'); d.press('back'); time.sleep(1); shot('live-back')
    part('live first pages',pages)
def no_internet():
    start('live')
    def offline():
        sh('shell','svc','wifi','disable'); sh('shell','svc','data','disable'); d.app_stop(PKG); time.sleep(1); d.app_start(PKG); time.sleep(8); shot('live-no-internet')
        sh('shell','svc','wifi','enable'); sh('shell','svc','data','enable'); time.sleep(8)
        if ID('s1-continue').exists(timeout=2): tap('s1-continue')
        time.sleep(2); shot('live-internet-back')
    part('live no internet',offline)

def end_terms(most=45):
    for _ in range(most):
        a=d.dump_hierarchy(); d.swipe(W*.5,H*.62,W*.5,H*.3,.08); time.sleep(.15)
        if d.dump_hierarchy()==a: break
def business():
    start('practice'); part('business login',lambda:login('s2-role-biz'))
    def signup():
        tap('b1-next'); shot('b1-red'); put('b1-name','Example Owner'); txt('Owner'); tap('b1-next'); time.sleep(1)
        put('b1-biz-name','Example tiffins'); time.sleep(2.5); shot('b2-search')
        if ID('b1-shop-0').exists(timeout=5): tap('b1-shop-0'); time.sleep(1.5)
        shot('b2-picked'); txt('1-5 people'); tap(raw(descriptionContains='Restaurant'),must=False) or tap(raw(textContains='Restaurant'),must=False); shot('b2-filled'); tap('b1-next'); time.sleep(1.2)
        shot('b3-work'); txt('Cook'); tap('b1-next'); time.sleep(.8); put('b1-staff-min-0','18000'); put('b1-staff-max-0','22000'); txt('Night',must=False); txt('Now',must=False); txt('2 years',must=False); shot('b4-staff'); tap('b1-next'); time.sleep(2)
        shot('b5-terms'); end_terms(); checks(); shot('b5-ticked'); tap('b1-send'); time.sleep(3.5); shot('b6-done'); tap('b1-home',must=False); time.sleep(2); allow(); shot('biz-home')
    part('business sign-up',signup)
    links('biz',['B2Home','B3People','B5Hiring','B6Staff','B7Account','B8Setup','B8Setup?add=1','B8Setup?shop=1','B8Setup?proof=1','J2fSalaryNudge?for=business','P1Pay?for=business','Q1Payment?for=business','Q6Vacancy','X1Alerts','X2Help','X3Delete','X4Privacy','X5Chat','B4Candidate','B4Candidate?ref=nothing&vacancy=nothing','J3Jobs','R2Home'])
    common('biz'); monkey('biz')

BAD=['laboura://','laboura://v2/','laboura://v2/NoSuchPage','laboura://v2/J4Job?id=%00%FF%E0','laboura://v2/J4Job?id='+'x'*3000,'laboura://%2e%2e/%2e%2e','laboura://v2/J6Interview?id=undefined','laboura://sheet-done','laboura://language','laboura://(app)/home','laboura://verify?token=abc']
def crashed(): return bool(re.search(r'Process: '+re.escape(PKG)+r'|>>> '+re.escape(PKG)+r' <<<|JavascriptException',sh('logcat','-b','crash','-d')))
def link(u): return subprocess.run(['adb','shell',"am start -W -a android.intent.action.VIEW -d '"+u+"' "+PKG],capture_output=True,text=True,errors='replace').stdout
def links(who,pages):
    def f():
        for p in pages:
            link('laboura://v2/'+p); time.sleep(2.2); shot(who+'-page-'+re.sub(r'[^A-Za-z0-9]+','_',p)[:40],.2)
            if d.app_current().get('package')!=PKG: say('left the app at',p)
            if crashed(): say('!! CRASH at',p); break
        for u in BAD:
            link(u); time.sleep(1.5)
            if crashed(): say('!! CRASH at bad link',u[:60]); break
        shot(who+'-after-bad-links')
    part(who+' every page by link',f)
def monkey(who):
    def f():
        for seed in (11,22,33):
            d.app_start(PKG); time.sleep(2)
            r=sh('shell','monkey','-p',PKG,'-s',str(seed),'--throttle','90','--pct-syskeys','2','--pct-appswitch','3','--pct-anyevent','0','--ignore-security-exceptions','-v','4000')
            say(who,'random taps',seed,'crash' if ('// CRASH' in r or 'NOT RESPONDING' in r) else 'no crash',r.strip().split('\n')[-1][:120])
            if '// CRASH' in r or 'NOT RESPONDING' in r: open(f'out/monkey-{who}-{seed}.txt','w').write(r[-20000:])
            m=[l for l in sh('shell','dumpsys','meminfo',PKG).split('\n') if 'TOTAL' in l]; say(who,'memory',m[0].strip()[:90] if m else '?')
            sh('shell','settings','put','system','accelerometer_rotation','0'); shot(f'{who}-after-random-{seed}')
    part(who+' random taps',f)

def common(who):
    def account():
        tab('Account' if who=='biz' else 'Me'); scroll_all(who+'-account',5)
    part(who+' account',account)
    def contact():
        tab('Contact'); scroll_all(who+'-contact',4)
        for w in ('Chat with us','Start a chat','Chat'):
            e=d(descriptionContains=w,clickable=True)
            if e.exists(timeout=1): tap(e); time.sleep(2); shot(who+'-chat'); 
            if e.exists(timeout=0) is False and d(className='android.widget.EditText').exists(timeout=1):
                d(className='android.widget.EditText').click(); time.sleep(1); shot(who+'-chat-keyboard'); hide(); break
        d.press('back'); time.sleep(1)
    part(who+' contact',contact)
    def back():
        for n in (('People','Interviews','Account','Contact') if who=='biz' else ('Jobs','Interviews','Me','Contact')):
            tab('Home'); tab(n); time.sleep(.8); d.press('back'); time.sleep(1.2)
            ok=ID('b2-home').exists(timeout=2) or ID('j2-home').exists(timeout=1); say('back from',n,'-> home',ok); shot(who+'-tab-back-'+n)
    part(who+' tab back',back)
    def life():
        tab('Home'); d.press('home'); time.sleep(2); d.app_start(PKG); time.sleep(2); shot(who+'-came-back')
        d.app_stop(PKG); d.app_start(PKG); time.sleep(6); shot(who+'-opened-again')
        if ID('s2-key-4').exists(timeout=2):
            for k in '4826': ID('s2-key-'+k).click()
            time.sleep(3); shot(who+'-pin-again')
        sh('shell','settings','put','global','always_finish_activities','1'); d.press('home'); time.sleep(1); d.app_start(PKG); time.sleep(2); shot(who+'-phone-killed-page'); sh('shell','settings','put','global','always_finish_activities','0'); d.set_orientation('l'); time.sleep(1.5); shot(who+'-turned'); d.set_orientation('n'); time.sleep(1)
        tab('Home'); d.press('back'); time.sleep(1.5); say('after Back on Home:',d.app_current().get('package')); shot(who+'-back-on-home')
    part(who+' leave, reopen, turn',life)

def seeker():
    start('practice'); part('seeker login',lambda:login('s2-role-job'))
    N=lambda:(tap('j1-next'),time.sleep(.9))
    def signup():
        N(); shot('j1-red'); put('j1-dob-day','04',keep=True); time.sleep(.6); hide(); txt('March'); time.sleep(.6); sh('shell','input','text','1996'); time.sleep(.6); hide(); shot('j1-dob'); N()
        tap('j1-trade-Kitchen helper'); shot('j2-work'); N(); tap(d(textContains='I am new')); N(); time.sleep(1)
        put('j1-area-search','JP Nagar',keep=True); time.sleep(1.5); hide(); tap('j1-area-JP Nagar'); time.sleep(1); txt('8th Phase'); shot('j4-phases'); N(); time.sleep(1); shot('j5-distance')
        e=d(resourceIdMatches='.*-slider')
        if e.exists(timeout=2): l,t,r,b=e.bounds(); d.click(l+(r-l)*.3,(t+b)/2); time.sleep(.6)
        N(); put('j1-salary-min','25000'); put('j1-salary-max','28000'); tap('j1-use-usual',must=False); shot('j6-pay'); N()
        txt('Rotational'); txt('Full time'); txt('Now'); shot('j7-when'); N(); put('j1-name','Example Meena'); txt('Female'); N()
        txt('Kannada'); N(); time.sleep(1.8); shot('j10-terms'); end_terms(); checks(); shot('j10-ticked'); N(); time.sleep(3.5); allow(); shot('j11-done')
    part('seeker sign-up',signup)
    links('seeker',['J2Home','J3Jobs','J4Job?id=j1','J4Job?id=nothing','J5Requests','J6Interview','J7MyJobs','J8Me','J9Verify','J2fSalaryNudge','P1Pay','Q1Payment','Q3InterviewIssues','Q4Appeal','R5Ready','X1Alerts','X2Help','X3Delete','X4Privacy','X5Chat','B2Home','R2Home'])
    def camera():
        link('laboura://v2/J9Verify'); time.sleep(2); checks()
        for _ in range(4):
            if ID('j9-next').exists(timeout=.5): tap('j9-next')
            for w in ('Continue','Take my photo','Take photo','Open the camera','Start','Start scanning'):
                e=d(text=w)
                if e.exists(timeout=.4): e.click(); time.sleep(2); allow(); time.sleep(2); shot('camera'); break
        d.press('home'); time.sleep(1.5); d.app_start(PKG); time.sleep(2); shot('camera-came-back'); d.press('back')
    part('seeker camera step',camera)
    common('seeker'); monkey('seeker')

sh('logcat','-c')
only=os.environ.get('ONLY','')
def save():
    open('out/crash.txt','w').write(sh('logcat','-b','crash','-d'))
for f in (live,business,seeker,no_internet):
    save()
    if not only or f.__name__ in only: 
        try: f()
        except Exception: say('STOPPED',f.__name__,traceback.format_exc()[-600:]); shot('STOPPED')
open('out/crash.txt','w').write(sh('logcat','-b','crash','-d'))
js=[l for l in sh('logcat','-d').split('\n') if re.search(r'ReactNativeJS|FATAL|ANR in',l)]; open('out/js.txt','w').write('\n'.join(js[-400:])); say('crash lines',len(open('out/crash.txt').read().split('\n')),'js lines',len(js))
# new look, 27 Dec
