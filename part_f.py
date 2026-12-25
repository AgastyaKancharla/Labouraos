# ₹499 plan: leaving the payment page, a job seeker who lets 24 hours pass, the next person free, nobody turning up, a free new time.
from stories import *
warm(); people('9000000061', '9000000071')
if tell(to_match() + [('the business leaves the payment page', not_paid_yet), ('the business pays', finds_payment), ('the job seeker lets 24 hours pass', seeker_leaves_it)]):
    people('9000000062', '9000000071')
    if tell([('second job seeker signs up', j.seeker_signs_up), ('business says Interested', j.business_interested), ('second job seeker says Interested', j.seeker_interested), ('no second payment', next_person_free), ('second job seeker accepts', j.seeker_accepts), ('ID check', j.seeker_id), ('second job seeker pays', j.seeker_pays), ('nobody turns up', no_show)]):
        stage('asking for a check', appeal, tries=1); stage('one free new time', rebook, tries=2)
