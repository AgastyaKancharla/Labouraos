# The interview story with things going wrong, on top of journey.py. J and B are changed for each story.
import journey as j
from journey import *
def people(seeker, business): j.J, j.B = seeker, business
def to_match(): return [('job seeker signs up', j.seeker_signs_up), ('business signs up', j.business_signs_up), ('business opens the job', j.business_opens_job), ('business says Interested', j.business_interested), ('job seeker says Interested', j.seeker_interested), ('business shows the shop', j.business_shop), ('business signs the agreement', j.business_agreement)]
def tell(steps):
    for n, f in steps:
        if not stage(n, f, tries=2): return False
    return True
def nothing_private(names):
    """Before both have paid, no phone number and no full name of the other side may be on the screen."""
    for n in dump():
        for x in names: assert x not in n.words(), f'PRIVATE ON THE SCREEN: {x}'
def not_paid_yet():
    # The business opens the payment and leaves without paying, twice; then it is still there.
    business_fixes(); tap(RX(r'^\d+:\d\d (AM|PM)$')); tap(RX('-plan-single$')); tap(RX('-start$')); time.sleep(3); page('pay-open'); biz(); goto('Hiring'); page('pay-left'); tap(RX('^match-.*-open$')); time.sleep(3); page('pay-again')
def finds_payment():
    utr(); r = office('money', phone=j.B); assert r.get('done'), r
    time.sleep(1); c = find('pay-check', must=False, wait=2); c and press(c); page('b5-paid')
def seeker_leaves_it():
    js(); goto('Interviews'); page('j5-waits'); office('late', phone=j.J); js(); page('j2-after-24h'); goto('Interviews'); page('j5-not-taken'); biz(); page('b2-not-taken'); goto('Hiring'); page('b5-not-taken')
def next_person_free():
    biz(); goto('Hiring'); page('b5-next'); tap(RX('^match-.*-open$')); page('b5-next-open'); assert find(RX('-covered$'), must=False, wait=3), 'the position should be paid for already'
    tap(RX(r'^\d+:\d\d (AM|PM)$')); tap(RX('-start$')); time.sleep(3); page('b5-next-sent')
def no_show():
    office('later', phone=j.B); biz(); goto('Hiring'); tap(RX('^match-.*-no-show$')); page('b5-no-show'); tap(RX('^match-.*-send$')); page('b5-no-show-sent')
    js(); page('j2-no-show'); goto('Interviews'); page('j5-no-show')
def appeal():
    n = find(RX('^match-.*-appeal$'), must=False, wait=3)
    if not n: print('  no appeal button here'); return
    press(n); page('q4'); 
def rebook():
    office('sweep'); biz(); goto('Hiring'); page('b5-after-no-show'); tap(RX('^match-.*-open$')); page('b5-rebook'); assert find(RX('-covered$'), must=False, wait=3), 'the new time should be free'
    tap(RX(r'^\d+:\d\d (AM|PM)$')); tap(RX('-start$')); time.sleep(3); page('b5-rebooked')
def differ():
    office('later', phone=j.B); biz(); goto('Hiring'); tap(RX('^match-.*-not-selected$')); page('b5-reasons'); tap(RX('^match-.*-send$')); page('b5-said-no')
    js(); goto('Interviews'); tap(RX('^match-.*-selected$')); tap(RX('^match-.*-send$')); page('j5-said-yes'); biz(); goto('Hiring'); page('b5-team-checks')
def both_no():
    office('later', phone=j.B); biz(); goto('Hiring'); tap(RX('^match-.*-not-selected$')); tap(RX('^match-.*-send$')); page('b5-no'); js(); goto('Interviews'); tap(RX('^match-.*-not-selected$')); tap(RX('^match-.*-send$')); page('j5-no'); biz(); goto('Hiring'); page('b5-after-both-no')
def problem_page():
    js(); goto('Interviews'); tap(RX('^match-.*-issue$')); page('q3'); tap(RX('^The place is closed')); page('q3-picked'); tap('q3-send'); page('q3-sent')
def change_time():
    js(); goto('Interviews'); tap(RX('^match-.*-change$')); page('j6'); tap('j6-change'); page('j6-form'); 
    for n in dump():
        if n.click and n.id.startswith('j6-change-') and n.id not in ('j6-change-back', 'j6-change-send', 'j6-change-words', 'j6-change-form'): press(n); break
    page('j6-form-picked'); tap('j6-change-send'); page('j6-asked')
def offline(on): adb('shell', 'svc', 'wifi', 'disable' if on else 'enable'); adb('shell', 'svc', 'data', 'disable' if on else 'enable'); time.sleep(4)
def no_internet_while_answering():
    js(); goto('Jobs'); offline(True)
    try: goto('Interviews'); page('j5-offline'); goto('Me'); page('j8-offline'); goto('Home'); page('j2-offline')
    finally: offline(False)
    time.sleep(5); goto('Interviews'); page('j5-online-again')
