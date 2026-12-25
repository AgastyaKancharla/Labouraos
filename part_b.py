from flows import *
P = '9000000021'
def sign_up(): fresh(); welcome(); number(P, 'biz'); code_and_pin(P); biz_register()
warm(); ok = stage('business sign-up', sign_up)
if ok: stage('business: every button from home', lambda: crawl('b2-home'), lambda: login(P, 'b2-home'))
