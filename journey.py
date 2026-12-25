# Two people on one phone, one after the other, from sign-up to Selected.
from flows import *
J, B = '9000000011', '9000000021'
js = lambda: login(J, 'j2-home')
biz = lambda: login(B, 'b2-home')
RX = re.compile

def seeker_signs_up(): fresh(); welcome(); number(J, 'job'); code_and_pin(J); js_register()
def business_signs_up(): fresh(); welcome(); number(B, 'biz'); code_and_pin(B); biz_register()

def business_opens_job():
    biz()
    if not find('b2-draft-go', must=False, wait=3): return print('  the job opened with the sign-up')
    tap('b2-draft-go'); page('b8-confirm')
    if find(RX('^I know the legal minimum wage'), must=False, wait=1): tap(RX('^I know the legal minimum wage'))
    type_('b8-confirm-pin', '4826'); shot('b8-pin'); tap('b8-confirm-go')
    if find('b8-confirm-ticked', must=False, wait=4): page('b8-tick'); tap(RX('^I know the legal minimum wage')); tap('b8-confirm-ticked')
    find('b8-confirmed', wait=15); page('b8-open'); tap('b8-see-people'); page('b3-people')
def business_interested():
    biz(); goto('People'); page('b3-people')
    n = find(RX('^b3-pick-'), must=False, wait=2); n and press(n); page('b3-list'); tap(RX('^b3-person-')); page('b4-person'); tap('b4-interested'); find('b4-take-back', wait=10); page('b4-interested')
def seeker_interested():
    js(); page('j2-with-news'); goto('Jobs'); page('j3-jobs'); tap(RX('^j3-job-')); page('j4-job')
    f = find('j4-finish', must=False, wait=1)
    if f:
        press(f); page('j9-start')
        for q in ('reg-resume-continue',):
            n = find(q, must=False, wait=2)
            if n: press(n); page('j9-after-continue')
        n = find('reg-consent-agree', must=False, wait=2)
        if n: [press(x) for x in dump() if x.id.startswith('reg-consent-tick')]; tap('reg-consent-agree'); page('j9-consent')
        photo('reg-selfie-camera'); page('j9-after-selfie'); js(); goto('Jobs'); tap(RX('^j3-job-')); page('j4-job-again')
    tap('j4-interested'); find(RX('^You both|^It.s a match|^Match|^You are both'), must=False, wait=6); page('j4-said')

def business_fixes():
    biz(); page('b2-match'); tap('b2-match-go'); page('b5-match'); tap(RX('^match-.*-open$')); page('b5-open')
def shop_check():
    if find('shop-search', must=False, wait=3): type_('shop-search', 'Green Leaf'); time.sleep(2); page('shop-found'); tap(RX('^Green Leaf Cafe'))
    page('shop-photo'); adb('emu', 'geo', 'fix', '77.5838', '12.9308'); photo('shop-photo'); allow(); page('shop-result')
def business_shop():
    business_fixes(); shop_check(); n = find('shop-continue', must=False, wait=3); n and press(n); page('b5-after-shop')
def business_agreement():
    business_fixes(); tap(RX('^match-.*-sign$')); page('agree-start')
    for i in range(8):
        for cam in ('owner-selfie', 'owner-shop'):
            if find(cam + '-take', must=False, wait=1) or find(cam + '-allow', must=False, wait=1): photo(cam); allow(); page(cam + '-done')
        if find('agree-sign', must=False, wait=2): break
        n = find(RX('^(Continue|Next)'), must=False, wait=2)
        if n: press(n); page(f'agree-{i}')
    look(); [press(x) for x in dump() if x.id.startswith('agree-tick')]; swipe(); [press(x) for x in dump() if x.id.startswith('agree-tick') and not x.checked]
    n = find('agree-name', must=False, wait=1)
    if n and not n.text.strip(): type_('agree-name', 'Meena Rao')
    page('agree-ready'); tap('agree-sign'); page('agree-after-sign')
def business_pays(plan='single'):
    business_fixes(); tap(RX(r'^\d+:\d\d (AM|PM)$')); page('b5-time'); tap(RX(f'-plan-{plan}$')); shot('b5-plan'); tap(RX('-start$')); time.sleep(3); page('b5-pay')
    utr(); r = office('money', phone=B); assert r.get('done'), r
    time.sleep(1); c = find('pay-check', must=False, wait=2); c and press(c); page('b5-paid')
def utr():
    type_('pay-utr-input', '431212008877'); shot('utr-typed'); tap('pay-utr-send'); page('utr-sent')
def seeker_accepts():
    js(); page('j2-interview-waits'); tap('j2-match-go'); page('j5-match'); tap(RX('^match-.*-time-')); page('j5-picked')
def seeker_id():
    js(); tap('j2-match-go'); tap(RX('^match-.*-id$')); page('id-start'); n = find('reg-resume-continue', must=False, wait=2); n and press(n); page('id-page')
    if find('reg-selfie-camera-take', must=False, wait=2) or find('reg-selfie-camera-allow', must=False, wait=1): photo('reg-selfie-camera'); time.sleep(3); page('id-after-selfie')
    office('idok', phone=J)
def seeker_pays():
    js(); tap('j2-match-go'); page('j5-to-pay'); tap(RX('^match-.*-pay$')); page('p1'); tap('p1-go'); page('p1-go'); n = find('reg-resume-continue', must=False, wait=2); n and press(n)
    if find('reg-selfie-camera-allow', must=False, wait=3) or find('reg-selfie-camera-take', must=False, wait=1): photo('reg-selfie-camera'); time.sleep(3)
    page('pay-terms')
    tap('reg-pay-agree'); page('pay-qr'); tap('reg-pay-paid'); page('pay-paid-said'); type_('reg-paid-utr', '431212008878'); tap('reg-paid-utr-send'); page('pay-utr-sent')
    r = office('money', phone=J); assert r.get('done'), r
    js(); page('j2-fixed'); goto('Interviews'); page('j5-fixed')
def both_see():
    biz(); goto('Hiring'); page('b5-fixed')
def refund_place():
    # Where a refund goes: a UPI ID, saved with a code to the number on record.
    js(); goto('Me'); tap('j8-payments'); page('q1-payments'); tap('payout-open'); tap('payout-send'); page('q1-upi-missing'); type_('payout-upi', 'ravi.test@okaxis'); page('q1-upi'); tap('payout-send'); find('payout-code'); page('q1-code')
    type_('payout-code', '000000'); tap('payout-save'); page('q1-wrong-code'); type_('payout-code', office('code', phone='')['code']); tap('payout-save'); find('payout-saved'); page('q1-saved')
def old_words(where):
    t = ' '.join(n.words() for n in dump()); bad = re.findall(r'(?i)registration fee|30-day job|UPI_DIRECT|not charged', t); assert not bad, f'OLD WORDS on {where}: {bad}'
def receipts():
    # The paper after paying: the job seeker's receipt in the app and from the server, the business's receipt and invoice.
    js(); goto('Me'); tap('j8-payments'); tap(RX('^q1-paid-')); find('receipt-official'); page('receipt'); old_words('receipt'); tap('receipt-official'); time.sleep(5); shot('receipt-from-server'); print('  SERVER RECEIPT', [n.words()[:90] for n in dump() if n.words().strip()][:30])
    biz(); goto('Account'); tap(RX('^My payments')); page('b-payments')
    for q in ('receipt', 'invoice'):
        n = find(RX(f'^q1-{q}-'), must=False, wait=3)
        if n: press(n); time.sleep(5); shot(f'b-{q}'); print(f'  BUSINESS {q}', [k.words()[:90] for k in dump() if k.words().strip()][:30]); back(); time.sleep(1)
        else: print('  no', q)
def answers():
    office('later', phone=B); biz(); goto('Hiring'); page('b5-how'); tap(RX('^match-.*-selected$')); page('b5-selected'); type_(RX(r'^match-.*-salary$'), '16000'); tap(RX(r'^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d')); page('b5-answer'); tap(RX('^match-.*-send$')); page('b5-answered')
    js(); page('j2-selected'); goto('Interviews'); page('j5-how')
    # The business said Selected: that closes it, and the job seeker is told. He is asked only when the business has not answered yet.
    if find(RX('^match-.*-selected$'), must=False, wait=1): tap(RX('^match-.*-selected$')); tap(RX('^match-.*-send$')); page('j5-answered')
    goto('Home'); tap('j2-my-jobs'); page('j7-selected')
    print(json.dumps(office('meetings'))[:1500])

ALL = [seeker_signs_up, business_signs_up, business_opens_job, business_interested, seeker_interested, business_shop, business_agreement, business_pays, seeker_accepts, seeker_id, seeker_pays, both_see, refund_place, receipts, answers]
def run(first=None):
    names = [f.__name__ for f in ALL]
    for f in ALL[names.index(first) if first else 0:]:
        if not stage(f.__name__.replace('_', ' '), f): break
