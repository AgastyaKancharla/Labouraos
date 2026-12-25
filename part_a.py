from flows import *
P = '9000000011'
def sign_up(): fresh(); welcome(); number(P, 'job'); code_and_pin(P); js_register()
warm(); ok = stage('job seeker sign-up', sign_up)
if ok: stage('job seeker: every button from home', lambda: crawl('j2-home'), lambda: login(P, 'j2-home'))
