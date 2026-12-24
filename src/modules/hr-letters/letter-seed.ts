/**
 * The first wording of every HR letter and staff policy, copied from the drafted text the owner is sending the
 * lawyer ("Laboura HR letters and policy sign-off: draft for lawyer review", 10 Dec 2026). They are stored as
 * DRAFT version 1 and cannot be issued or signed until the CEO marks that version approved (after the lawyer has
 * signed off). Nothing here is legal advice: the wording, the open points and the flags are the lawyer's to settle.
 *
 * Body markup (see placeholders.ts): {{name}}, {{#flag}}...{{/flag}}; "# " is the letterhead line, "## " a bold
 * heading, "**Label.**" bold words, "|" rows a table ("|*" a header row), a blank line starts a new paragraph.
 * Choices the draft left in square brackets (probation of 1 month, 30 days' notice, hours, leave) are written
 * out as the draft's own example values and listed in `reviewNotes` for the lawyer.
 */
export interface SeedTemplate {
  key: string;
  title: string;
  kind: string;
  refPrefix: string;
  needsMoney: boolean;
  body: string;
  reviewNotes: string;
}

export interface SeedPolicy {
  key: string;
  title: string;
  summary: string;
  appliesTo: string[];
  optionalFor: string[];
}

const LETTERHEAD = `# LABOURA PRIVATE LIMITED
No. 1718, Artemus Heights, Prashant Nagar, Bengaluru 560011`;

const PAY_TABLE = `|* Component | Probation | Confirmed |
| Basic pay (not less than 50% of gross) | {{pay_probation_basic}} | {{pay_confirmed_basic}} |
| House rent allowance | {{pay_probation_hra}} | {{pay_confirmed_hra}} |
| Other allowance | {{pay_probation_other}} | {{pay_confirmed_other}} |
| Gross monthly pay | {{pay_probation_gross}} | {{pay_confirmed_gross}} |
| Statutory deductions | As per law, where applicable (PF, ESI, professional tax) | Same |
| Incentive | Per incentive plan, not guaranteed | Same |`;

const SETTLEMENT = `Your wages up to your last working day, and any other amount due, will be paid within 2 working days of your last working day. A statement of the amounts is attached. Please return all Laboura property and sign the no-dues form. Your service certificate will be issued on request.`;

const SIGN_OFF_HR = `For Laboura Private Limited
{{issuer_name}}, {{issuer_designation}}
Signature: ____________`;

const OFFER = `${LETTERHEAD}

Ref: {{ref_no}} · Date: {{issue_date}}

To: {{employee_name}}, {{employee_code}}

Subject: Offer of employment as {{designation}}

Dear {{employee_first_name}},

Thank you for the time you gave us during the selection process. We are pleased to offer you employment with Laboura Private Limited ("Laboura") on the following terms.

**Position.** You will join as {{designation}}, reporting to {{team_lead_name}}.

**Place of work.** Your place of work is {{place_of_work}}. Laboura may change the place of work within Bengaluru with reasonable notice.

**Date of joining.** {{joining_date}}, 9:30 AM, at the office. If you cannot join on this date, tell us in writing before it.

**Training and probation.** Your first 1 to 2 days are training. Your first 1 month is a probation period, after which you move automatically to confirmed employment — Laboura does not hold a review and does not send a confirmation letter. You continue in employment unless Laboura ends it, under the notice terms explained in your appointment letter.

**Pay.** Your monthly pay is in Annexure A. During probation you are paid the probation pay shown there; from the end of probation you are paid the confirmed pay shown there. The probation pay is not paid up later. Incentives, where they apply, follow the written incentive plan given to you on joining and are not guaranteed. Deductions are only those required by law or agreed with you in writing.

**Working hours and leave.** About 9:30 AM to 7:00 PM, six days a week, with Sunday as the weekly off, and leave as set out in your appointment letter and the leave policy.

**Notice.** After you join, you or Laboura may end the employment by giving {{notice_days}} days' written notice, or pay in place of notice, as your appointment letter explains.

**Conditions of this offer.** The offer depends on: (a) you being 18 years or older; (b) you giving us copies, not originals, of the documents in Annexure B; (c) satisfactory verification of those documents and of your identity and police verification where the role needs it; (d) you not being bound by any other job or agreement that stops you joining; and (e) the information you gave us being true.

**Your documents and data.** We keep copies only and never hold your original certificates. For identity we keep only the last four digits of your Aadhaar number. We use your details only for hiring, payroll, legal compliance and managing your employment.

This letter is an offer, not the contract. Your terms of employment will be in the appointment letter issued on or before your joining date, which replaces this letter.

This offer is open until {{offer_valid_until}}. To accept, sign and return a copy of this letter by that date. Laboura may withdraw the offer if any condition above is not met.

We look forward to welcoming you.

For Laboura Private Limited
Agastya Kancharla, Director
Signature: ____________

Acceptance. I have read and understood this offer and accept it. Name: ____________ · Signature: ____________ · Date: ____________

## Annexure A: monthly pay
${PAY_TABLE}

## Annexure B: documents to bring (copies)
Photo ID and address proof; PAN; bank account proof; education certificates; previous employer's relieving letter, if any; photograph.`;

const APPOINTMENT = `${LETTERHEAD}

Ref: {{ref_no}} · Date: {{issue_date}}

To: {{employee_name}}, {{employee_code}}

Subject: Appointment as {{designation}}

Dear {{employee_first_name}},

Further to our offer dated {{offer_date}}, Laboura Private Limited ("Laboura") appoints you on the following terms. These terms replace the offer letter.

**1. Designation and duties.** You are appointed as {{designation}}, reporting to {{team_lead_name}}. Your duties are in Annexure C and any other reasonable duties of a similar level that Laboura gives you.

**2. Start and place.** Your employment starts on {{joining_date}}. Your place of work is {{place_of_work}}. Laboura may change the place of work within Bengaluru with reasonable notice.

**3. Training and probation.** You are on probation for 1 month from the start date, including 1 to 2 days of training. Probation ends automatically at the end of that month: Laboura does not hold a review and does not send a confirmation letter. You continue in employment after probation unless Laboura ends it, earlier or later, under clause 15.

**4. Pay.** Pay is in Annexure A: the probation pay during probation and the confirmed pay once probation ends. Salary is paid by bank transfer on or before the 7th of the following month. The probation pay is not paid up later. Incentives follow the written incentive plan and are not guaranteed.

**5. Deductions.** Only deductions required by law (such as income tax, and provident fund, ESI and professional tax where they apply to you) and amounts you agree to in writing.

**6. Hours.** 9:30 AM to 7:00 PM, six days a week, with Sunday as the weekly off. Call agents work the shift on the roster. Time is recorded by the Laboura app. Late arrival and short working time are handled under the attendance policy.

**7. Leave and holidays.** As per the leave policy: 1 casual leave and 1 emergency leave a month, public holidays as published, and any leave the law requires. Unapproved absence is treated under the attendance policy.

**8. Statutory benefits.** Provident fund, ESI, gratuity, bonus and other benefits apply as the law requires, based on your pay and eligibility.

**9. Conduct.** You will follow the Code of Conduct and the policies listed in Annexure D, and you will sign the policy acknowledgement on joining. You will deal honestly with job seekers and businesses, never take money for yourself, never share log-in codes, and never help anyone bypass Laboura.

**10. Confidentiality.** You will keep confidential, during and after employment, any non-public information of Laboura and of the job seekers and businesses it serves, including phone numbers, documents, pay figures and business terms. This does not stop you from using your own general skills, or from giving information to a court, regulator or the police when the law requires it.

**11. Work for others.** During employment you will not work for, or earn from, another job, staffing business or Laboura competitor without Laboura's written permission.

**12. Laboura property and data.** Equipment, log-ins, call recordings, lead lists and records belong to Laboura. Return them when you leave. Work you create for Laboura in your job belongs to Laboura.

**13. Monitoring notice.** For quality, training, safety and dispute handling, Laboura records calls, logs work activity and attendance in its app, and, for field staff, records location only while your working day is open — at sign-in, at the start and finish of each shop visit, and at check-in with a business, never in the background, after you log out, or on a day off. Only people with a work reason can see these. Details and retention periods are in the Staff Data Notice (Annexure D).

**14. Safe workplace.** Laboura has a policy and an internal committee against sexual harassment. Complaints can be made as the policy states.

**15. Ending employment.** (a) Either side may end the employment by giving {{notice_days}} days' written notice, or pay for the days of notice not given. (b) Laboura may end the employment without notice for serious misconduct after giving you a written chance to reply, as the disciplinary policy states.

**16. On leaving.** You will complete handover and return all property. Laboura will pay all wages due within 2 working days of your last working day, and will issue your service certificate within 7 days of your request and in any case on leaving.

**17. Documents.** Laboura keeps copies only and does not hold your originals. Of your Aadhaar number only the last four digits are kept.

**18. Law and place.** Indian law applies. Courts in Bengaluru have jurisdiction. Complaints about this employment can first be raised with HR under the grievance policy.

**19. Whole agreement.** This letter, its annexures and the policies listed are the whole agreement. Changes must be in writing and signed by Laboura.

Please sign and return the duplicate copy to accept.

For Laboura Private Limited
Agastya Kancharla, Director
Signature: ____________

Acceptance. I have read this letter in a language I understand, had it explained if I asked, and accept it. Name: ____________ · Signature: ____________ · Date: ____________

## Annexure A: monthly pay
${PAY_TABLE}

## Annexure C: role duties
The duties of the role, from the job description for {{designation}}.

## Annexure D: policies
{{policy_list}}`;

const ACCEPTANCE = `${LETTERHEAD}

Ref: {{ref_no}} · Date: {{issue_date}}

To: {{employee_name}}, {{employee_code}}, {{designation}}

Subject: Acceptance of your resignation

Dear {{employee_first_name}},

We acknowledge your resignation letter dated {{resignation_date}}. Laboura accepts it. Under your appointment letter your notice period is {{notice_days}} days, so your last working day will be {{last_working_day}}.{{#shortened_notice}} Laboura agrees to relieve you on {{effective_date}}; no recovery of notice pay will be made.{{/shortened_notice}}{{#notice_not_served}} Pay in place of the {{notice_days_not_served}} days not served will be adjusted in your final settlement, as clause 15 of your appointment letter allows.{{/notice_not_served}}

Before your last day please: (1) hand over your work to {{team_lead_name}}; (2) return your phone, headset, ID card and any other Laboura property; (3) get your no-dues form signed (attached); (4) arrange your exit conversation with HR. Your final pay will be made within 2 working days of your last working day, with a statement of every item.

${SIGN_OFF_HR}`;

const RELIEVING = `${LETTERHEAD}

Ref: {{ref_no}} · Date: {{issue_date}}

To: {{employee_name}}, {{employee_code}}

Subject: Relieving letter

This is to confirm that {{employee_name}} was employed with Laboura Private Limited as {{designation}} from {{joining_date}} to {{last_working_day}}, and has been relieved from the close of business on {{last_working_day}} after {{notice_outcome}}.

All company property has been returned. Final wages and dues {{#statement_issued}}are settled as per the settlement statement dated {{settlement_date}}{{/statement_issued}}{{^statement_issued}}will be paid by {{payment_due_date}}, within 2 working days of the last working day{{/statement_issued}}. Laboura has no pending claim against the employee except as stated in that statement.

We thank {{employee_first_name}} for the work done and wish them well.

${SIGN_OFF_HR}`;

const CERTIFICATE = `${LETTERHEAD}

Ref: {{ref_no}} · Date: {{issue_date}}

## Service certificate

This is to certify that {{employee_name}}, Employee code {{employee_code}}, was employed with Laboura Private Limited from {{joining_date}} to {{last_working_day}} as {{designation}}. The nature of work was {{nature_of_work}}.{{#conduct_satisfactory}} During this period the employee's conduct was found satisfactory.{{/conduct_satisfactory}}

This certificate is issued at the employee's request.

${SIGN_OFF_HR}`;

const TERMINATION_HEAD = `${LETTERHEAD}

Ref: {{ref_no}} · Date: {{issue_date}}

To: {{employee_name}}, {{employee_code}}`;

const TERMINATION_A = `${TERMINATION_HEAD}

Subject: Outcome of your probation

Your probation, which began on {{probation_start_date}}, was reviewed on {{review_date}} against the role's expectations, including {{review_areas}}. The reviewer's findings were shared with you on {{findings_shared_date}}. Laboura has decided not to confirm you. Your employment will end on {{last_working_day}}, {{#pay_in_lieu}}with pay in place of notice for {{notice_days_not_served}} days{{/pay_in_lieu}}{{^pay_in_lieu}}after the notice period of {{notice_days}} days{{/pay_in_lieu}}.

${SETTLEMENT}

${SIGN_OFF_HR}`;

const TERMINATION_B = `${TERMINATION_HEAD}

Subject: Termination of employment on notice

Following the improvement plan that ran from {{plan_start_date}} to {{plan_end_date}}, and the review dated {{review_date}}, Laboura gives you {{notice_days}} days' notice under clause 15 of your appointment letter. {{#pay_in_lieu}}Laboura relieves you today and pays {{notice_days_not_served}} days' pay in place of notice.{{/pay_in_lieu}}{{^pay_in_lieu}}Your last working day will be {{last_working_day}}.{{/pay_in_lieu}}

${SETTLEMENT}

${SIGN_OFF_HR}`;

const TERMINATION_C = `${TERMINATION_HEAD}

Subject: Termination of employment

A show-cause notice dated {{show_cause_date}} told you of the charge: {{charge}}. {{#replied}}You replied on {{reply_date}}.{{/replied}}{{^replied}}You did not reply by {{reply_date}}.{{/replied}} A hearing was held on {{hearing_date}}; {{#attended_hearing}}you attended.{{/attended_hearing}}{{^attended_hearing}}you did not attend.{{/attended_hearing}} Having considered your reply and the evidence, Laboura finds the charge proved and decides to end your employment with effect from {{effective_date}} without notice. You may appeal in writing to {{appeal_to}} within {{appeal_days}} days.

${SETTLEMENT}

${SIGN_OFF_HR}`;

const ACK_FORM = `${LETTERHEAD}

Ref: {{ref_no}} · Date: {{issue_date}}

## Policy acknowledgement

I, {{employee_name}}, employee code {{employee_code}}, joined Laboura Private Limited on {{joining_date}}.

I have been given the policies listed above, in a language I understand, and had the chance to ask questions.

I understand that these policies are part of my terms of employment and that breaking them can lead to action under the discipline policy.

I have read the staff data notice and the call recording and monitoring policy and understand what is recorded and why.

I know how to raise a grievance and a safe-workplace complaint, and who to go to.

I will tell HR in writing if my address, phone number, bank details or emergency contact change.

Policy versions acknowledged: {{policy_list}}

Name: ____________ · Signature: ____________ · Date: ____________ · Witness (HR): ____________`;

// ---- Version 2 of the offer and appointment letters (15 Dec 2026) ----------------------------------------------
// The final wording after the lawyer's two rounds of comments (14 Dec: working hours of 9 a day including the break
// and 48 a week with overtime beyond, a short incentive clause with the Rs 15 lakh cap, the removal-of-employee
// clause, the closing paragraph, the company letterhead and page layout; 15 Dec: no Act named in the hours clause,
// formatting). Word for word the same as the Word files "Laboura Offer Letter / Appointment Letter - Call Agent /
// Field Agent". One template serves every role: the {{#field_role}} lines (field travel, petrol allowance, location
// notice, two-wheeler licence) appear only when the person is a field agent. The letterhead is drawn by the PDF.

const OFFICE_ADDRESS = 'Shop No. 39, 4th Floor, FFK Tower, near Sagar Hospital, Bannerughatta Approach Road Layout, 4th T Block East, Tilak Nagar, Jayanagar, Bengaluru, Karnataka 560041';

const SIGN_OFF_V2 = `Yours sincerely,
**For Laboura Private Limited**
Signature: ____________
Name: {{issuer_name}}
Designation: {{issuer_designation}}
Authorised Signatory`;

const OFFER_V2 = `# OFFER LETTER

Ref. No.: {{ref_no}}
Date: {{issue_date}}

To,
{{employee_name}}
{{employee_address}}

**Subject: Offer of Employment - {{designation}}**

Dear {{employee_name}},

Following your recent interview with us, we are pleased to offer you employment with Laboura Private Limited ("Laboura" or "the Company") on the terms set out below.

## 1. Position

You are offered the position of {{designation}}. You will report to {{team_lead_name}}, or to any other person the Company nominates.

## 2. Date and place of joining

Your date of joining will be {{joining_date}}. Please report at 9:30 AM on that day at the Company's office at ${OFFICE_ADDRESS}.{{#field_role}} Your work will also involve visiting businesses and locations in the areas of Bengaluru assigned to you.{{/field_role}}

## 3. Salary

(a) During your probation period (your first month): {{pay_probation_gross}} per month (gross).

(b) From your second month onwards: {{pay_confirmed_gross}} per month (gross).

{{#field_role}}(c) In addition, you will receive a flat petrol/travel allowance of {{pay_petrol}} per month.{{/field_role}}

Salary is paid monthly by bank transfer, on or before the 7th of the following month, subject to statutory deductions and tax as applicable under law.

## 4. Incentive

The Company will also provide an incentive if the respective target is achieved, but such incentive will be limited to a maximum revenue of Rs. 15,00,000 (Rupees Fifteen Lakhs) per month. Incentives do not form part of your fixed salary, and their details will be communicated to you separately.

## 5. Probation

You will be on probation for one (1) month from your date of joining. On completing the probation period, your employment continues automatically on the confirmed salary stated above, without a separate review or confirmation letter, unless it has been ended in writing by the Company's HR or CEO.

## 6. Working hours

The Company works six (6) days a week, and your weekly off will be Sunday. You are required to sign in between 9:30 AM and 10:00 AM for a working day of nine (9) hours, including a rest interval of one (1) hour (approximately 9:30 AM to 6:30 PM). Your normal working hours, including the rest interval, will not exceed nine (9) hours in a day or forty-eight (48) hours in a week. If the Company requires you to work beyond these limits, you will be paid overtime wages for the additional hours as required under applicable law. Full details are set out in your Appointment Letter.

## 7. Benefits

(a) You will be enrolled in the Company's group personal accident insurance policy from your date of joining, subject to the terms of the policy.

(b) Leave, including the Company's paid menstrual leave, and holidays will be as per the Company's leave policy, summarised in your Appointment Letter.

## 8. Conditions of this offer

This offer is subject to:

(a) your meeting the minimum educational qualification for the role (12th standard pass for call agent, field agent and team lead roles) and producing proof of it;

(b) your submitting, on or before your date of joining, self-attested copies (with originals for verification) of: government photo identity proof, address proof, PAN card, 12th standard certificate or marksheet, bank account details (cancelled cheque or passbook copy), two passport-size photographs{{#field_role}}, a valid two-wheeler driving licence{{/field_role}}, and previous employment documents, if any;

(c) the information and documents you have given the Company being true and complete; and

(d) satisfactory completion of any verification checks the Company chooses to carry out, to which you consent.

If any information given by you is found to be false or incomplete, the Company may withdraw this offer or end your employment.

## 9. Appointment Letter

On joining, you will be issued an Appointment Letter containing the detailed terms and conditions of your employment, including confidentiality, data protection, call recording, conduct, notice and termination. Your employment will be governed by that Appointment Letter and the Company's policies. If there is any difference between this Offer Letter and the Appointment Letter, the Appointment Letter will apply.

## 10. Validity of this offer

Please confirm your acceptance by signing and returning a copy of this letter on or before {{offer_valid_until}}. If we do not receive your acceptance by that date, or if you do not join on the date of joining, this offer will lapse automatically unless the Company extends it in writing.

## 11. Confidentiality of this offer

The terms of this offer are personal to you and are to be kept confidential.

## 12. Governing law

This offer is governed by the laws of India, and the courts at Bengaluru, Karnataka will have jurisdiction.

We are excited about your joining Laboura and look forward to a beneficial and productive relationship. We also ask that, if you have not already done so, you forthwith fully disclose to Laboura any and all agreements prior to joining that may affect your eligibility to be engaged with Laboura or limit the manner in which you are able to comply with the terms hereof.

We look forward to working together and will provide more details as we finalize our plan. Please indicate your acceptance of the above terms by signing in the space set forth below. Thank you very much, and we look forward to your favorable reply!

${SIGN_OFF_V2}

## ACCEPTANCE BY THE EMPLOYEE

I, {{employee_name}}, have read and understood this Offer Letter and accept the terms stated above. I will join on {{joining_date}}.

Signature: ____________
Name: {{employee_name}}
Date: ____________
Place: ____________`;

const APPOINTMENT_V2 = `# APPOINTMENT LETTER

Ref. No.: {{ref_no}}
Date: {{issue_date}}
Employee ID: {{employee_code}}

To,
{{employee_name}}
{{employee_address}}

**Subject: Letter of Appointment - {{designation}}**

Dear {{employee_name}},

Further to our Offer Letter dated {{offer_date}} and your acceptance of it, we are pleased to appoint you in Laboura Private Limited ("Laboura" or "the Company") on the following terms and conditions.

## 1. Appointment and commencement

1.1 You are appointed as {{designation}} with effect from {{joining_date}} ("Joining Date").

1.2 This appointment is based on the information and documents you have given the Company, and on your meeting the minimum educational qualification for the role (12th standard pass for call agent, field agent and team lead roles).

## 2. Place of work

2.1 Your place of work will be the Company's office at ${OFFICE_ADDRESS}.{{#field_role}} Your work will also require you to travel to and work in the areas of Bengaluru assigned to you from time to time.{{/field_role}}

2.2 The Company may, as its business requires, change your place of work or assigned area (within Bengaluru), with reasonable prior intimation.

## 3. Duties and reporting

3.1 You will report to {{team_lead_name}}, or to any other person the Company nominates from time to time.

3.2 You will carry out the duties of your role as explained to you, and any other reasonable duties assigned to you, honestly, diligently and to the best of your ability.

3.3 The Company may set work targets and performance measures for your role and may revise them from time to time.

## 4. Probation

4.1 You will be on probation for one (1) month from your Joining Date.

4.2 On completing the probation period, your employment will continue automatically and the confirmed salary in Schedule A will apply. No separate confirmation letter or review is required.

4.3 Your employment continues unless and until it is formally ended in writing by the Company's HR or CEO, or by you, in accordance with Clause 18.

## 5. Working hours and attendance

5.1 The Company works six (6) days a week. Your weekly off will be Sunday.

5.2 You are required to sign in between 9:30 AM and 10:00 AM for a working day of nine (9) hours (approximately 9:30 AM to 6:30 PM), including a rest interval of one (1) hour. Your normal working hours, including the rest interval, will not exceed nine (9) hours in a day or forty-eight (48) hours in a week.

5.3 If you are required by the Company to work beyond the daily or weekly limits in Clause 5.2, you will be paid overtime wages for the additional hours worked, calculated and paid as required under applicable law.

5.4 You must record your attendance by signing in and out on the Company's software, and inform your reporting manager in advance, wherever possible, of any absence.

## 6. Remuneration

6.1 Your remuneration is set out in Schedule A to this letter. A reduced salary applies during the one-month probation period, and the confirmed salary applies from your second month.

6.2 Salary will be paid monthly, on or before the 7th of the following month, by bank transfer to the account you provide.

6.3 Salary for a part month will be calculated in proportion to the days you were in employment in that month, as per the Company's payroll policy.

6.4 Any future revision in salary will be at the Company's discretion, based on performance and the Company's policies, and is not automatic.

6.5 Your remuneration is confidential between you and the Company.

## 7. Incentive

7.1 The Company will also provide an incentive if the respective target is achieved, but such incentive will be limited to a maximum revenue of Rs. 15,00,000 (Rupees Fifteen Lakhs) per month.

7.2 Incentives are not part of your fixed salary. Their details will be communicated to you separately, and the Company may change or withdraw them, with notice to you.

## 8. Statutory deductions and tax

8.1 Statutory deductions and contributions will apply as applicable under law.

8.2 Income tax, if any, on your remuneration will be deducted as required by law. You are responsible for your own tax liabilities.

## 9. Leave and holidays

9.1 You will be entitled to one (1) day of casual leave and one (1) day of emergency leave for each month of service, paid holidays as per the Company's holiday list, and any other leave required under applicable law, as per the Company's leave policy communicated from time to time.

9.2 Menstrual leave: As a Company policy, employees who menstruate are entitled to one (1) day of paid menstrual leave per month. This leave is taken on the employee's own declaration; no approval, medical certificate or explanation is required.

9.3 Other leave should be applied for in advance in the manner the Company prescribes, except in an emergency.

9.4 Absence without leave or intimation will be dealt with under the Company's policies.

## 10. Insurance

You will be enrolled in the Company's group personal accident insurance policy from your Joining Date. The cover is subject to the terms and conditions of the policy and of the insurer, as in force from time to time.

## 11. Company policies and code of conduct

11.1 You must follow the Company's rules, policies, procedures and code of conduct, as in force and as amended from time to time and communicated to you. These form part of the terms of your employment.

11.2 You must behave honestly, courteously and professionally with job seekers, businesses, colleagues and the public, and must not do anything that harms the Company's reputation.

11.3 You must not make any promise, statement or commitment on behalf of the Company that you are not authorised to make.

## 12. Full-time employment and conflict of interest

12.1 Your employment is full-time. During your employment you must not take up any other employment, business or paid work without the Company's prior written permission.

12.2 You must not ask for or accept any money, gift or other benefit, directly or indirectly, from any job seeker, business or other person dealing with the Company, other than payments collected for the Company in the manner the Company authorises. All such payments belong to the Company and must be accounted for immediately.

12.3 You must not deal privately or for your own benefit with the Company's job seekers or businesses in respect of services the Company provides.

12.4 You must inform the Company promptly of any situation in which your personal interests conflict with those of the Company.

## 13. Confidentiality and data protection

13.1 In the course of your work you will have access to confidential information of the Company, and to personal information of job seekers, businesses and their representatives, including names, phone numbers, addresses, identity and employment details, and business and payment information ("Confidential Information").

13.2 You must:

(a) use Confidential Information only for carrying out your duties for the Company;

(b) access only the information you need for your work;

(c) not disclose Confidential Information to any person outside the Company, or to any person within the Company who does not need it for work, unless the Company authorises it or the law requires it;

(d) not copy, photograph, download, forward or store Confidential Information on any personal phone, personal email, messaging application, storage device or account, except through the systems and applications provided or approved by the Company;

(e) not contact any job seeker or business using their details for any purpose other than the Company's work;

(f) follow the Company's data-protection and information-security instructions and applicable law; and

(g) report immediately to your reporting manager or HR any loss, misuse or unauthorised access to Confidential Information that you become aware of.

13.3 These obligations apply during your employment and continue after it ends, for any reason.

13.4 You consent to the Company collecting, storing and using your own personal information and documents for purposes connected with your employment, such as payroll, insurance, statutory compliance and verification, and sharing it with service providers and authorities for those purposes.

13.5 A breach of this clause is a serious matter and may result in action under the Company's policies, including termination of employment, in addition to any other remedy available to the Company under law.

## 14. Call recording and monitoring

14.1 Calls made and received on the Company's telephone systems, numbers and applications are recorded and may be monitored and reviewed by the Company for quality, training, compliance, dispute-resolution and security purposes.

14.2 The Company may also monitor your use of its software, applications, systems and devices for the same purposes.

{{#field_role}}14.3 The Company's field application records your location only while your working day is open: when you sign in, at the start and end of each visit, and when you check in at a business. It does not record your location after you log out, on your weekly off, on a holiday or while you are on leave.

14.4 By accepting this letter, you acknowledge this notice and consent to such recording and monitoring as a normal part of your work.{{/field_role}}{{^field_role}}14.3 By accepting this letter, you acknowledge this notice and consent to such recording and monitoring as a normal part of your work.{{/field_role}}

## 15. Company property and system access

15.1 Any device, SIM card, identity card, document, data, login credential or other item given to you by the Company remains the Company's property and is to be used only for the Company's work.

15.2 You must keep your login credentials secret and must not share them or use another person's credentials.

15.3 You must take reasonable care of Company property and return it on request and when your employment ends.

## 16. Intellectual property

All work, material, data, lists, scripts, documents and ideas that you create or contribute to in the course of your employment, or using the Company's resources or information, belong to the Company. You assign all rights in them to the Company, to the extent permitted by law, and will sign any document reasonably needed to give effect to this.

## 17. Verification and accuracy of information

17.1 You confirm that the information and documents you have given the Company are true and complete.

17.2 You consent to the Company carrying out, itself or through an agency, such verification checks as it considers appropriate at any time during your employment.

17.3 If any information or document is found to be false, misleading or deliberately withheld, the Company may take action under its policies, including ending your employment.

17.4 You must inform the Company in writing within seven (7) days of any change in your address, phone number or other personal details. Any communication sent to your last address or phone number on record will be treated as delivered to you.

## 18. Notice and termination

18.1 Either you or the Company may end the employment by giving thirty (30) days' written notice, or salary in lieu of the notice period (or of the part of it not served). This applies both during and after the probation period.

18.2 Your resignation must be given in writing to HR (hello@laboura.com) and will take effect in accordance with this clause.

18.3 Removal of employee: Nothing in this clause limits the Company's right to end your employment, with or without notice or pay in lieu of notice (depending on applicable law and the terms of this letter), where you commit a material breach of this letter or the Company's policies, misconduct, fraud, or wilful neglect of duties, in accordance with the Company's policies and applicable law.

## 19. Obligations on leaving

19.1 On your last working day, or earlier if asked, you must return all Company property, documents and data, hand over your work, and stop using all Company systems and credentials.

19.2 You must not keep any copy of Confidential Information in any form.

19.3 Your final dues will be settled in accordance with the Company's policies and applicable law, after adjusting any amount lawfully recoverable from you.

## 20. Changes and entire agreement

20.1 This letter, its Schedule, and the Company's policies as in force from time to time contain the terms of your employment and replace any earlier discussion, offer or understanding, including the Offer Letter, to the extent of any difference.

20.2 The Company may change its policies, and your duties, targets, reporting line and working arrangements, as its business requires, in accordance with applicable law. Changes will be communicated to you.

20.3 If any part of this letter is found to be unenforceable, the rest will continue to apply.

## 21. Governing law and jurisdiction

This letter is governed by the laws of India. The courts at Bengaluru, Karnataka will have exclusive jurisdiction over any dispute arising from your employment.

Please sign the duplicate copy of this letter, including each page and Schedule A, and return it to us as confirmation of your acceptance.

We welcome you to Laboura and wish you a successful career with us.

${SIGN_OFF_V2}

[[page break]]

# SCHEDULE A - REMUNERATION

Employee: {{employee_name}}
Employee ID: {{employee_code}}
Designation: {{designation}}
Joining Date: {{joining_date}}

|* Item | Amount
| Gross monthly salary during probation (first month) | {{pay_probation_gross}}
| Gross monthly salary from the second month (confirmed salary) | {{pay_confirmed_gross}}
{{#field_role}}| Petrol / travel allowance (flat, per month) | {{pay_petrol}}
{{/field_role}}| Incentive | As per Clause 7

**Notes:**

1. All amounts are gross and are subject to statutory deductions and tax as applicable under law.

{{#field_role}}2. The petrol/travel allowance is a fixed monthly amount towards local travel for work and is not a per-kilometre reimbursement.

3. Incentives, if any, are governed by Clause 7 and the details communicated separately.{{/field_role}}{{^field_role}}2. Incentives, if any, are governed by Clause 7 and the details communicated separately.{{/field_role}}

## ACCEPTANCE BY THE EMPLOYEE

I, {{employee_name}}, have read and understood the terms and conditions of this Appointment Letter and Schedule A, which have been explained to me in a language I understand, and I accept them. I specifically acknowledge and consent to Clause 13 (Confidentiality and data protection) and Clause 14 (Call recording and monitoring).

Signature: ____________
Name: {{employee_name}}
Date: ____________
Place: ____________`;

const V2_NOTES =
  '15 Dec 2026: the final wording after the lawyer\'s two rounds of comments (14 Dec: working hours, short incentive clause with the Rs 15 lakh cap, removal-of-employee clause, closing paragraph, company letterhead and layout; 15 Dec: no Act named in the hours clause, formatting). The same text as the Word letters given to the owner. One template for every role: the field-agent lines (travel, petrol allowance, location notice, two-wheeler licence) appear only for a field agent. Company choices filled in from the owner\'s earlier decisions: Sunday weekly off, 1-hour rest interval, salary by the 7th, part-month pay in proportion to days employed, 1 casual and 1 emergency leave a month plus menstrual leave, 30 days notice or salary in lieu during and after probation. Not yet seen by the lawyer: the field location line, the two-wheeler licence, and the qualification line naming call agent, field agent and team lead roles (so the letter also fits managers and Finance). Letters that carry pay are issued by the CEO only.';

/** Later versions of seeded templates, added as DRAFTS for the CEO to approve. Never changes a version already saved. */
/**
 * Version 3 (16 Dec 2026, owner): Laboura does not provide any insurance at the moment, so every insurance line is
 * taken out of the version 2 wording and nothing else changes. Offer: clause 7 keeps only leave and holidays.
 * Appointment: clause 10 (Insurance) goes, clauses 11-21 become 10-20 and the references follow; the data consent
 * (now 12.4) no longer lists insurance.
 */
function withoutInsurance(body: string, replacements: readonly (readonly [string, string])[]): string {
  let out = body;
  for (const [from, to] of replacements) {
    if (!out.includes(from)) throw new Error(`letter v3: text not found: ${from.slice(0, 60)}`);
    out = out.split(from).join(to);
  }
  return out;
}

const OFFER_V3 = withoutInsurance(OFFER_V2, [
  [
    `## 7. Benefits

(a) You will be enrolled in the Company's group personal accident insurance policy from your date of joining, subject to the terms of the policy.

(b) Leave, including the Company's paid menstrual leave, and holidays will be as per the Company's leave policy, summarised in your Appointment Letter.`,
    `## 7. Leave and holidays

Leave, including the Company's paid menstrual leave, and holidays will be as per the Company's leave policy, summarised in your Appointment Letter.`,
  ],
]);

const renumberAppointment = (body: string): string => {
  let out = withoutInsurance(body, [
    [
      `## 10. Insurance

You will be enrolled in the Company's group personal accident insurance policy from your Joining Date. The cover is subject to the terms and conditions of the policy and of the insurer, as in force from time to time.

`,
      '',
    ],
    ['such as payroll, insurance, statutory compliance and verification', 'such as payroll, statutory compliance and verification'],
    ['in accordance with Clause 18.', 'in accordance with Clause 17.'],
    ['I specifically acknowledge and consent to Clause 13 (Confidentiality and data protection) and Clause 14 (Call recording and monitoring).', 'I specifically acknowledge and consent to Clause 12 (Confidentiality and data protection) and Clause 13 (Call recording and monitoring).'],
  ]);
  // Clauses 11..21 move down by one: headings "## N." and sub-clauses "N.x " at the start of a line.
  for (let n = 11; n <= 21; n += 1) {
    out = out.replace(new RegExp(`^## ${n}\\. `, 'm'), `## ${n - 1}. `);
    out = out.replace(new RegExp(`(^|\\}\\}|\\{\\{[#^/]field_role\\}\\})${n}\\.(\\d+) `, 'gm'), `$1${n - 1}.$2 `);
  }
  return out;
};

const APPOINTMENT_V3 = renumberAppointment(APPOINTMENT_V2);

const V3_NOTES =
  '16 Dec 2026, owner: Laboura does not provide insurance at the moment. Version 2 with every insurance line removed (offer clause 7; appointment clause 10, the later clauses renumbered, and "insurance" taken out of the data consent). Nothing else changed. If insurance is added later, it goes back in a new version.';

export interface SeedTemplateVersion {
  key: string;
  version: number;
  title: string;
  body: string;
  reviewNotes: string;
}

export const SEED_TEMPLATE_VERSIONS: readonly SeedTemplateVersion[] = [
  { key: 'offer_letter', version: 2, title: 'Offer letter', body: OFFER_V2, reviewNotes: V2_NOTES },
  { key: 'appointment_letter', version: 2, title: 'Appointment letter', body: APPOINTMENT_V2, reviewNotes: V2_NOTES },
  { key: 'offer_letter', version: 3, title: 'Offer letter', body: OFFER_V3, reviewNotes: V3_NOTES },
  { key: 'appointment_letter', version: 3, title: 'Appointment letter', body: APPOINTMENT_V3, reviewNotes: V3_NOTES },
];

export const SEED_TEMPLATES: readonly SeedTemplate[] = [
  {
    key: 'offer_letter',
    title: 'Offer letter',
    kind: 'offer',
    refPrefix: 'OFFER',
    needsMoney: true,
    body: OFFER,
    reviewNotes:
      '15 Dec 2026: how probation ENDS is now settled by the owner (1 month, automatic, no review, no confirmation letter — clause text updated to match) and needs no lawyer sign-off; that is a business rule, not a statutory question. Still open for the lawyer — Flag 1: whether 1 month of probation is itself long enough under the Model Standing Orders 2026 (which default to 6 months, extendable by 3) is independent of how it ends, and is unresolved. Flag 2: lower pay during probation, the Karnataka minimum wage floor and the line that the difference is not paid back. Flag 3: 30 days notice either side during probation. Flag 4: PF, ESI and professional tax wording. Confirm the training days (1 to 2), hours, weekly off, place of work, the signatory and board authority, and add the CIN, e-mail and phone to the letterhead once confirmed. Letters that carry pay are issued by the CEO only.',
  },
  {
    key: 'appointment_letter',
    title: 'Appointment letter',
    kind: 'appointment',
    refPrefix: 'APPT',
    needsMoney: true,
    body: APPOINTMENT,
    reviewNotes:
      'Flags 1 to 4 as in the offer letter (Flag 1 on probation LENGTH is still open for the lawyer; probation ending automatically, with no confirmation letter, is already settled — 15 Dec 2026). Clause 15(c): whether a shorter probation notice or pay in lieu is allowed. Clause 5: wording on recovery of advances. Clause 8: which statutory benefits apply at our headcount (lawyer and CA). Karnataka law needs the letter within 30 days of joining; we issue it on day one. Do we also need a Kannada copy? Annexure C (role duties) is attached from the job description and is not generated. Annexure D lists the approved policies for the role. Letters that carry pay are issued by the CEO only.',
  },
  {
    key: 'resignation_acceptance',
    title: 'Acceptance of resignation',
    kind: 'acceptance',
    refPrefix: 'EXIT',
    needsMoney: false,
    body: ACCEPTANCE,
    reviewNotes: 'Goes out within 2 working days of the resignation. The no-dues form is attached separately. Confirm the wording on shortened notice and on pay in place of notice not served.',
  },
  {
    key: 'relieving_letter',
    title: 'Relieving letter',
    kind: 'relieving',
    refPrefix: 'REL',
    needsMoney: false,
    body: RELIEVING,
    reviewNotes:
      'Issued on the last working day and never held back over a pending recovery. (1) Do we need an acknowledgement line on the relieving letter? (2) If the employee leaves without notice or without handover, is different wording needed that still gives a service certificate, as Karnataka requires?',
  },
  {
    key: 'service_certificate',
    title: 'Experience and service certificate',
    kind: 'certificate',
    refPrefix: 'CERT',
    needsMoney: false,
    body: CERTIFICATE,
    reviewNotes:
      'Facts only: role, dates and nature of work. The conduct line is optional and never added if there was a dispute unless the lawyer approves. Should the certificate mention the reason for leaving? Recommendation: no. If the person served less than 30 days, is it still issued? Recommendation: yes. Karnataka: within 7 days of the request.',
  },
  {
    key: 'termination_probation_not_confirmed',
    title: 'Termination variant A: end of probation, not confirmed',
    kind: 'termination',
    refPrefix: 'TERM',
    needsMoney: false,
    body: TERMINATION_A,
    reviewNotes:
      'Only on the written recommendation of HR after the review decision. The letter shows only facts from those records. Nothing about a complaint under the sexual-harassment policy appears in any letter. The software does not yet check for a closed discipline case or review decision: that comes with the discipline and probation pieces.',
  },
  {
    key: 'termination_on_notice',
    title: 'Termination variant B: on notice (performance or other non-misconduct reason)',
    kind: 'termination',
    refPrefix: 'TERM',
    needsMoney: false,
    body: TERMINATION_B,
    reviewNotes:
      'As variant A. The draft says the CEO approves variants B and C; this build lets HR issue them as instructed by the owner, so the CEO approval step is to be confirmed with the lawyer.',
  },
  {
    key: 'termination_misconduct',
    title: 'Termination variant C: misconduct after an enquiry',
    kind: 'termination',
    refPrefix: 'TERM',
    needsMoney: false,
    body: TERMINATION_C,
    reviewNotes:
      'Termination for misconduct is the CEO decision. Confirm the appeal route and period. As variant A, the check for a closed discipline case is not built yet. The draft says the CEO approves this variant; this build lets HR issue it as instructed by the owner, to be confirmed with the lawyer.',
  },
  {
    key: 'policy_acknowledgement_form',
    title: 'Policy acknowledgement form (one page)',
    kind: 'acknowledgement',
    refPrefix: 'ACK',
    needsMoney: false,
    body: ACK_FORM,
    reviewNotes:
      'The form says "understood", not "consent to everything", on purpose: confirm this works for call recording and location, or give the exact wording. A Kannada version is needed. What happens when a policy changes: re-sign by everyone, or notice plus acknowledgement of the change? (This build asks for a fresh acknowledgement of each new approved version.)',
  },
];

const ALL_ROLES = ['call_agent', 'field_agent', 'team_lead', 'manager', 'finance', 'hr'];

export const SEED_POLICIES: readonly SeedPolicy[] = [
  {
    key: 'code_of_conduct',
    title: 'Code of conduct and discipline',
    summary:
      'Be honest and respectful; no abuse of callers; no taking money for yourself; no help to anyone to bypass Laboura; the list of misconduct and the steps before any action (show-cause, reply, hearing, decision, appeal).',
    appliesTo: ALL_ROLES,
    optionalFor: [],
  },
  {
    key: 'confidentiality',
    title: 'Confidentiality',
    summary: 'Job seeker and business details, pay figures and business terms stay inside Laboura, during and after employment.',
    appliesTo: ALL_ROLES,
    optionalFor: [],
  },
  {
    key: 'staff_data_notice',
    title: 'Staff data notice',
    summary: 'What Laboura keeps about you (identity copies, bank details, attendance, reviews), why, who sees it, and how long it is kept after you leave.',
    appliesTo: ALL_ROLES,
    optionalFor: [],
  },
  {
    key: 'field_location_shift_only',
    title: 'Location only during your shift (field staff)',
    summary:
      "Laboura Field reads your phone's location only while your working day is open: when you sign in, when you start and finish a shop visit (board photo and proof), and when you check in at a business. It never tracks you in the background, after you log out, on your weekly off, on a holiday or on leave. Your Team Lead, Manager and the CEO see these points to check visits and for your safety. How long they are kept is in the Staff data notice.",
    appliesTo: ['field_agent'],
    optionalFor: ['team_lead'],
  },
  {
    key: 'call_recording_monitoring',
    title: 'Call recording and monitoring',
    summary:
      'Calls are recorded for quality, training and disputes; app activity and attendance are logged; field staff location is recorded at sign-in only; who can listen and how long recordings are kept.',
    appliesTo: ['call_agent', 'team_lead', 'manager'],
    optionalFor: ['field_agent'],
  },
  {
    key: 'it_device_use',
    title: 'IT and device use',
    summary: 'Never share your log-in or codes; use only approved devices; report a lost phone at once.',
    appliesTo: ALL_ROLES,
    optionalFor: [],
  },
  {
    key: 'leave_attendance_holidays',
    title: 'Leave, attendance and holidays',
    summary: 'Shift roster, late grace, how absence and leave are counted, how to apply for leave.',
    appliesTo: ALL_ROLES,
    optionalFor: [],
  },
  {
    key: 'safe_workplace',
    title: 'Safe workplace (sexual harassment)',
    summary: 'Zero tolerance; names the Internal Committee; how to complain; protection from retaliation.',
    appliesTo: ALL_ROLES,
    optionalFor: [],
  },
  {
    key: 'field_safety_conduct',
    title: 'Field safety and conduct in shops',
    summary: 'Never take cash from a business; wear your ID card; how to report trouble.',
    appliesTo: ['field_agent'],
    optionalFor: ['team_lead'],
  },
  {
    key: 'money_handling',
    title: 'Money handling',
    summary: 'Only Finance releases money; conflicts of interest are declared (for Finance and Managers).',
    appliesTo: ['finance', 'hr'],
    optionalFor: ['manager'],
  },
  {
    key: 'grievance',
    title: 'Grievance',
    summary: 'How to raise a complaint and who answers it within the stated time.',
    appliesTo: ALL_ROLES,
    optionalFor: [],
  },
];
