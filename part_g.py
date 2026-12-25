# 15% plan: paid in full, a problem on the day, asking for another time, no internet, answers that differ, and the lock.
from stories import *
warm(); people('9000000081', '9000000091')
if tell(to_match() + [('the business pays 15%', lambda: j.business_pays('full')), ('the job seeker accepts', j.seeker_accepts), ('ID check', j.seeker_id), ('the job seeker pays', j.seeker_pays)]):
    for n, f in (('no internet for a while', no_internet_while_answering), ('a problem on the day', problem_page), ('asking for another time', change_time), ('the answers differ', differ)): stage(n, f, tries=2)
