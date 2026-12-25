from flows import *
from journey import seeker_signs_up
warm()
if stage('job seeker sign-up', seeker_signs_up):
    stage('job seeker: every button from home', lambda: crawl('j2-home'))
