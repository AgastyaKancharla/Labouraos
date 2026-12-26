# The buttons no run had pressed: the first page, call and map links, taking Interested back, saying no, another ID, reading and saving the agreement.
import os, subprocess
from stories import *
import flows
def outside(q, name, **k):
    """Presses a button that leaves the app, says which app opened, and comes back."""
    tap(q, **k); time.sleep(3)
    top = adb('shell', 'dumpsys', 'activity', 'activities'); m = re.search(r'(?:topResumedActivity|mResumedActivity)[^\n]* (\S+/\S+)', top); print(f'  * outside / {name} "{name}": opened {m[1] if m else "?"}'); shot('out-' + name)
    for _ in range(4):
        if any(n.pkg == PKG for n in dump()): break
        back()
    if not any(n.pkg == PKG for n in dump()): start()
    time.sleep(1)
def home_again(): adb('shell', 'am', 'force-stop', PKG); start(); time.sleep(2)
def first_page():
    fresh(); welcome(); outside('s1-help', 'help-call'); find('s1-start')
    tap('s1-video'); time.sleep(3); page('s1-film'); print('  FILM:', [n.words()[:40] for n in dump() if n.click][:8]); back(); time.sleep(1)
    if not find('s1-start', must=False, wait=3): home_again()
    tap('s1-privacy'); time.sleep(2); page('s1-privacy-page'); back(); find('s1-start'); tap('s1-change-lang'); find('s1-lang-Hindi'); page('s1-lang-again'); tap('s1-lang-English'); tap('s1-continue'); find('s1-start')
    tap('s1-start'); find('s2-role-job'); tap('s2-role-job'); find('s2-phone'); tap(RX('^Read the privacy policy')); time.sleep(2); page('s2-privacy'); back(); find('s2-phone')
def place_buttons():
    # "Use my location" in the sign-ups: the phone stands in Jayanagar.
    adb('emu', 'geo', 'fix', '77.5838', '12.9308'); real = flows.shot
    def s(name, *a, **k):
        r = real(name, *a, **k)
        if name in ('j1-area', 'b1-area-open'):
            n = find(RX('^[jb]1-locate$'), must=False, wait=2)
            if n: press(n); allow(); time.sleep(5); look(); real(name + '-by-location')
        return r
    flows.shot = s
    try: j.seeker_signs_up()
    finally: flows.shot = real
def takes_back():
    biz(); goto('People'); n = find(RX('^b3-pick-'), must=False, wait=2); n and press(n); tap(RX('^b3-person-')); tap('b4-take-back'); time.sleep(3); page('b4-taken-back'); tap('b4-interested'); find('b4-take-back', wait=10); page('b4-again')
def says_no():
    js(); tap('j2-match-go'); tap(RX('^match-.*-no$')); page('j5-no-sure'); tap(RX('^match-.*-no-sure$')); time.sleep(3); page('j5-said-no'); biz(); page('b2-after-no'); goto('Hiring'); page('b5-after-no')
def let_go():
    biz(); goto('Hiring'); tap(RX('^match-.*-cancel$')); page('b5-let-go'); tap(RX('^match-.*-keep$')); find(RX('^match-.*-cancel$')); page('b5-kept')
def other_id():
    js(); tap('j2-match-go'); tap(RX('^match-.*-id$')); n = find('reg-resume-continue', must=False, wait=3); n and press(n)
    if find('reg-selfie-camera-take', must=False, wait=2) or find('reg-selfie-camera-allow', must=False, wait=1): photo('reg-selfie-camera'); time.sleep(3)
    page('id-panel'); tap('id-other'); page('id-other-list')
    kinds = [n.id for n in dump() if n.id.startswith('id-type-')]; print('  kinds', kinds)
    for k in kinds: tap(k); time.sleep(.4)
    v = next(k for k in kinds if 'voter' in k); tap(v); type_('id-number', 'ABC1234567'); page('id-number'); tap('id-next'); page('id-card'); photo('id-card-camera'); time.sleep(3); page('id-with-team')
    js(); page('j2-id-with-team'); goto('Interviews'); page('j5-id-with-team'); office('idok', phone=j.J); js(); page('j2-id-ok')
def after_fixed():
    js(); goto('Interviews'); outside(RX('^match-.*-map$'), 'seeker-directions'); js(); goto('Interviews'); outside(RX('^match-.*-call$'), 'seeker-call'); biz(); goto('Hiring'); outside(RX('^match-.*-call$'), 'business-call')
def pays_now(): biz(); goto('Hiring'); tap(RX('^match-.*-open$')); time.sleep(3); finds_payment()
def seeker_language():
    js(); goto('Me'); tap('j8-language'); time.sleep(2); page('j8-language-page'); back()
warm(); stage('the first page: call, film, privacy, language', first_page, tries=2)
people('9000000041', '9000000051')
if tell([('job seeker signs up, place found by the phone', place_buttons), ('business signs up', j.business_signs_up), ('business opens the job', j.business_opens_job), ('business says Interested', j.business_interested), ('business takes it back and says it again', takes_back), ('job seeker says Interested', j.seeker_interested), ('shop check', j.business_shop), ('agreement', j.business_agreement), ('the business opens the payment', not_paid_yet), ('let this person go, then keep', let_go), ('the business pays', pays_now)]):
    stage('language in Me', seeker_language, tries=1); stage('the job seeker says no', says_no, tries=1)
    people('9000000042', '9000000051')
    tell([('second job seeker signs up', j.seeker_signs_up), ('business says Interested', j.business_interested), ('second job seeker says Interested', j.seeker_interested), ('no second payment', next_person_free), ('the job seeker accepts', j.seeker_accepts), ('another ID, checked by the team', other_id), ('the job seeker pays', j.seeker_pays), ('directions and calls', after_fixed)])
