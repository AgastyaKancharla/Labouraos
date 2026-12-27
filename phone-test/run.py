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
        d.swipe(W*.5,H*(.34 if up else .58),W*.5,H*(.58 if up else .34),.25); time.sleep(.35)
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
    def offline():
        sh('shell','svc','wifi','disable'); sh('shell','svc','data','disable'); d.app_stop(PKG); time.sleep(1); d.app_start(PKG); time.sleep(8); shot('live-no-internet')
        sh('shell','svc','wifi','enable'); sh('shell','svc','data','enable'); time.sleep(8)
        if ID('s1-continue').exists(timeout=2): tap('s1-continue')
        time.sleep(2); shot('live-internet-back')
    part('live no internet',offline)

def business():
    start('practice'); part('business login',lambda:login('s2-role-biz'))
    def signup():
        tap('b1-next'); shot('b1-red'); put('b1-name','Example Owner'); txt('Owner'); shot('b1-filled'); tap('b1-next')
        put('b1-biz-name','Example Tiffins'); tap(d(textContains='Restaurant')); txt('1-5 people'); shot('b2-filled'); tap('b1-next'); time.sleep(2); shot('b3-shop')
        if ID('b1-shop-0').exists(timeout=6): tap('b1-shop-0'); time.sleep(1.5); shot('b3-picked')
        else: say('no shop suggestion')
        own=ID('b1-own-pin')
        if own.exists(timeout=2): tap('b1-own-pin'); time.sleep(3); allow(); time.sleep(4); shot('b3-own-pin')
        else: say('no own pin button')
        scroll_all('b3',3); tap('b1-next'); time.sleep(1)
        if ID('b1-street-red').exists(timeout=1): put('b1-street','4th Cross'); tap('b1-next')
        shot('b4-work'); txt('Cook'); tap('b1-next'); shot('b4-red'); put('b1-staff-min-0','18000',keep=True); shot('b4-keyboard'); hide(); put('b1-staff-max-0','22000'); txt('Night'); txt('In 15 days'); txt('2 years'); scroll_all('b4',2); tap('b1-next'); time.sleep(1.5)
        scroll_all('b5-agreement',5); tap('b1-send'); time.sleep(1); shot('b5-red')
        for _ in range(6): d.swipe(W*.5,H*.3,W*.5,H*.75,.2)
        checks(); shot('b5-ticked'); tap('b1-send'); time.sleep(3.5); scroll_all('b6-done',2)
    part('business sign-up',signup)
    def home():
        tap('b1-home',must=False); time.sleep(2); allow(); scroll_all('home',4)
    part('business home',home)
    def golive():
        tab('People'); shot('people-not-live'); tab('Interviews'); shot('interviews'); tab('Home')
        tab('People'); time.sleep(1); e=d(textContains='not live')
        if e.exists(timeout=2): e.click(); time.sleep(1)
        tap('b3-draft-go'); time.sleep(1.5); shot('make-live')
        if ID('b8-confirm-go').exists(timeout=3): tap('b8-confirm-go'); shot('make-live-red'); checks()
        put('b8-confirm-pin','4826'); tap('b8-confirm-go'); time.sleep(2.5); scroll_all('vacancies',3)
    part('make vacancy live',golive)
    def people():
        d.press('back'); time.sleep(1); shot('back-from-vacancies'); tab('People'); time.sleep(1.5); scroll_all('people',3)
        e=d(resourceIdMatches='b3-see-.*'); seek(e,6,True); e.click(); time.sleep(1.8); scroll_all('person',3)
        for w in ("I'm interested",'Interested'):
            e=d(textContains=w,clickable=True) if d(textContains=w,clickable=True).exists(timeout=.5) else d(descriptionContains=w,clickable=True)
            if e.exists(timeout=1): e.click(); time.sleep(1.5); shot('interested'); break
        d.press('back'); time.sleep(1); shot('back-to-people')
    part('people',people)
    def interviews():
        tab('Interviews'); time.sleep(1.5); scroll_all('interviews-todo',2)
        for w in ('Coming','Done'): tap(d(textStartsWith=w)); time.sleep(1); shot('interviews-'+w)
    part('interviews',interviews)
    common('biz')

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
        d.set_orientation('l'); time.sleep(1.5); shot(who+'-turned'); d.set_orientation('n'); time.sleep(1)
        tab('Home'); d.press('back'); time.sleep(1.5); say('after Back on Home:',d.app_current().get('package')); shot(who+'-back-on-home')
    part(who+' leave, reopen, turn',life)

def seeker():
    start('practice'); part('seeker login',lambda:login('s2-role-job'))
    N=lambda:(tap('j1-next'),time.sleep(.8))
    def signup():
        N(); shot('j1-red'); put('j1-dob-day','04',keep=True); time.sleep(.6); shot('j1-month'); hide(); txt('March'); time.sleep(.6); sh('shell','input','text','1996'); time.sleep(.6); hide(); shot('j1-dob'); N()
        tap('j1-trade-Kitchen helper'); scroll_all('j2-work',2); N(); shot('j3-years'); tap(d(textContains='I am new')); N(); time.sleep(1)
        shot('j4-area'); put('j1-area-search','JP Nagar',keep=True); time.sleep(1.5); shot('j4-search'); hide(); tap('j1-area-JP Nagar'); time.sleep(1); shot('j4-phases'); txt('8th Phase'); N()
        txt('5 km'); time.sleep(1); scroll_all('j5-travel',2); N(); put('j1-salary-min','25000'); put('j1-salary-max','28000'); tap('j1-use-usual',must=False); shot('j6-pay'); N()
        txt('Rotational'); txt('In 1 week'); txt('Full time'); scroll_all('j7-when',2); N(); put('j1-name','Example Meena'); txt('Female'); shot('j8-name'); N()
        txt('Kannada'); shot('j9-languages'); N(); time.sleep(1.5); scroll_all('j10-permissions',4)
        for _ in range(6): d.swipe(W*.5,H*.3,W*.5,H*.75,.2)
        checks(); N(); time.sleep(3.5); allow(); scroll_all('j11-done',2)
    part('seeker sign-up',signup)
    def go():
        for i in ('j1-home','j1-done-home','j1-later'):
            if ID(i).exists(timeout=1): tap(i); break
        else:
            for w in ('Go to my home','Go home','Home','Do it later','Later'):
                e=d(descriptionContains=w,clickable=True)
                if e.exists(timeout=.5): e.click(); break
        time.sleep(2); allow(); scroll_all('seeker-home',4); tab('Jobs'); time.sleep(1.5); scroll_all('jobs',3)
        e=d(resourceIdMatches='j3-.*',clickable=True); say('jobs shown',e.count if e.exists(timeout=2) else 0)
        tab('Interviews'); time.sleep(1.5); scroll_all('seeker-interviews',3)
    part('seeker pages',go)
    def camera():
        tab('Home')
        for w in ('selfie','Selfie','photo','ID'):
            e=d(textContains=w)
            if seek(e,5): e.click(); time.sleep(2); allow(); time.sleep(2); shot('camera'); break
        d.press('back')
    part('seeker camera step',camera)
    common('seeker')

sh('logcat','-c')
only=os.environ.get('ONLY','')
for f in (live,business,seeker):
    if not only or f.__name__ in only: 
        try: f()
        except Exception: say('STOPPED',f.__name__,traceback.format_exc()[-600:]); shot('STOPPED')
open('out/crash.txt','w').write(sh('logcat','-b','crash','-d'))
js=[l for l in sh('logcat','-d').split('\n') if re.search(r'ReactNativeJS|FATAL|ANR in',l)]; open('out/js.txt','w').write('\n'.join(js[-400:])); say('crash lines',len(open('out/crash.txt').read().split('\n')),'js lines',len(js))
# new look, 27 Dec
