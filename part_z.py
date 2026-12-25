# The last buttons nobody had pressed: the shop step from home, taking a photo again, reading and saving the agreement, a UPI app that is not there, a receipt, another work in one sign-up, sending "ask us to check".
import os
exec(open("steps/part_x.py").read().split("def pays_now")[0])
def receipt():
    js(); goto('Me'); tap('j8-payments'); page('z-payments'); outside(RX('^q1-paid-'), 'receipt')
def shop_from_home():
    biz(); tap('b2-shop-go'); time.sleep(2); page('z-shop-from-home')
    if find('shop-search', must=False, wait=3): type_('shop-search', 'Green Leaf'); time.sleep(2); tap(RX('^Green Leaf Cafe'))
    adb('emu', 'geo', 'fix', '77.5838', '12.9308'); n = find('shop-photo-allow', must=False, wait=4)
    if n: press(n); allow()
    find('shop-photo-take', wait=20); time.sleep(3); tap('shop-photo-take'); find('shop-photo-use', wait=20); tap('shop-photo-retake'); find('shop-photo-take', wait=20); page('z-photo-again'); time.sleep(2); tap('shop-photo-take'); find('shop-photo-use', wait=20); tap('shop-photo-use'); allow(); time.sleep(3); page('z-shop-result')
def reads_and_signs():
    business_fixes(); tap(RX('^match-.*-sign$')); page('agree-start')
    for i in range(8):
        for cam in ('owner-selfie', 'owner-shop'):
            if find(cam + '-take', must=False, wait=1) or find(cam + '-allow', must=False, wait=1): photo(cam); allow()
        if find('agree-sign', must=False, wait=2): break
        n = find(RX('^(Continue|Next)'), must=False, wait=2); n and press(n)
    tap('agree-legal-toggle'); time.sleep(1); page('z-full-terms'); tap('agree-legal-toggle'); [press(x) for x in dump() if x.id.startswith('agree-tick') and not x.checked]; swipe(); [press(x) for x in dump() if x.id.startswith('agree-tick') and not x.checked]
    n = find('agree-name', must=False, wait=1)
    if n and not n.text.strip(): type_('agree-name', 'Meena Rao')
    tap('agree-sign'); time.sleep(3); page('z-signed'); outside('agree-copy', 'signed-copy'); page('z-after-copy'); tap('j9-hiring'); time.sleep(2); page('z-hiring')
def upi_app():
    business_fixes(); tap(RX(r'^\d+:\d\d (AM|PM)$')); tap(RX('-plan-single$')); tap(RX('-start$')); time.sleep(3); tap('p1-upi'); time.sleep(2); page('z-no-upi-app')
warm(); people('9000000042', '9000000051'); stage('a receipt', receipt, tries=1)
people('9000000043', '9000000052')
tell([('job seeker signs up', j.seeker_signs_up), ('business signs up', j.business_signs_up), ('business opens the job', j.business_opens_job), ('the shop step from home, and the photo again', shop_from_home), ('business says Interested', j.business_interested), ('job seeker says Interested', j.seeker_interested), ('the full terms, and the signed copy', reads_and_signs), ('no UPI app on this phone', upi_app)])
