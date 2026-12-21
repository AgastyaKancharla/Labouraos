/*
 * "What to tell them" boxes (owner, 20 and 21 Dec 2026): what the call agent says to a job seeker or a business owner
 * after saving the registration. The English text was approved by the owner on 21 Dec 2026; the Kannada
 * (knAgentScripts.ts) is for the agent to read aloud and is display only: nothing here is recorded or sent.
 * Every number and amount is a {placeholder} filled from Settings (`useScriptTerms`); none is written here.
 */
export const agentScriptsEn = {
  'script.box.title': 'What to tell them',
  'script.box.note': 'Read this out in your own words. Nothing on this box is recorded or sent.',
  'script.box.language': 'Language of this box',

  // Fee plan cards on the business form (owner's labels, 20 Dec 2026)
  'reg.planTitle.starter': '{fee} first hire (no guarantee)',
  'reg.planTitle.guarantee': '{percent}% — {fee} now, rest at selection',
  'reg.planTitle.full_at_selection': '{percent}% at selection (nothing now)',
  'reg.planNote.full_at_selection': 'No {fee}. When a person is selected we ask {percent}% of their first-month salary{gst}; free replacements for {window} days.',

  // "Find on Google" (owner approved 20 Dec 2026; never blocks a registration)
  'google.label': 'Find the business on Google',
  'google.placeholder': 'Type the shop name (e.g. Annapoorna Mess, JP Nagar)',
  'google.help': 'Optional. Pick the shop to fill the name, address and map pin. You can still type everything yourself.',
  'google.searching': 'Searching…',
  'google.none': 'Nothing found. Type the details below.',
  'google.unavailable': 'Google search is not answering. Type the details below.',
  'google.filled': 'Filled from Google — check and correct',
  'google.suggestions': 'Google suggestions',
  'google.area.label': 'Find the place on Google',
  'google.area.placeholder': 'Type the area (e.g. Banashankari)',
  'google.area.help': 'Optional. Pick the place to fill the area, PIN code and map pin. You can still pick the area from the list.',
  'google.area.noMatch': 'That place is not in our area list yet. Pick the nearest area from the list below.',
  'google.pref.label': 'Find a work area on Google',
  'google.pref.help': 'Optional. Pick a place to add it as a preferred work area (up to 3).',
  'google.pref.added': 'Added to the preferred work areas',
  'google.pref.full': 'He already has 3 preferred work areas. Remove one first.',

  // Job seeker
  'script.js.saved': 'Your details are saved with Laboura. Your ID is {code}.',
  'script.js.link': "I've sent you one link on WhatsApp. Open it and do three short steps:",
  'script.js.step1': 'Step 1 — Permissions: read the short points and tick each one yourself. Laboura uses your details only to find you a job, our calls are recorded, and businesses never see your phone number.',
  'script.js.step2': 'Step 2 — Selfie: take a live photo with your phone.',
  'script.js.step3': 'Step 3 — ID check: scan the QR on your Aadhaar, or show your PAN, driving licence or voter ID. We keep only the result — never your Aadhaar number or a picture of the card.',
  'script.js.pay': 'There is nothing to pay now. You pay {fee} only when we have found a suitable job for you. Then our promise starts: a suitable job offer within {days} days, or {refund} back.',
  'script.js.safe': "It's safe: we never ask for an OTP, PIN or bank details on a call, and you only ever pay on a Laboura link or QR in Laboura's name.",
  'script.js.next': 'As soon as you finish the link, our team starts looking for jobs that match your trade, salary and area, and we will call you.',
  'script.js.feeWords': 'the registration fee',
  'script.js.refund': 'your {fee}',

  // Business
  'script.biz.saved': '{name} is saved with Laboura. Your business ID is {code}.',
  'script.biz.link': "I've sent one link to your WhatsApp. On it:",
  'script.biz.agreement': "Read the agreement. In short: you are the employer, not Laboura; every candidate is ID-checked; calls go through Laboura's number and are recorded; if you hire someone we introduced without Laboura within {months} months, you pay {bypass}% of their first month's salary; keep candidates' details private.",
  'script.biz.otp': 'Agree to it with the code sent to your phone.',
  'script.biz.proofs': 'Add your ID, one business proof and one address proof.',
  'script.biz.vacancies': 'Confirm the vacancies we noted.',
  'script.biz.plan.starter': "Your first hire is {fee}, paid after you sign. It covers your first person only, with no replacement. If no one is selected within {refundDays} days you get {refund} back, unless you turn down {turnDowns} suitable people. Every later hire is {percent}% of the first month's salary{gst}.",
  'script.biz.plan.guarantee': "You pay {fee} after signing, and when you select a person, the rest of {percent}% of their first month's salary{gst}. If they leave within {window} days, we replace them free, up to {times} times.",
  'script.biz.plan.full_at_selection': "Nothing to pay now. When you select a person, you pay {percent}% of their first month's salary{gst}. If they leave within {window} days, we replace them free, up to {times} times.",
  'script.biz.safe': "It's safe: you pay only on Laboura's UPI link or QR, to the company account; we never ask for an OTP or card details on a call; candidates' numbers stay hidden.",
  'script.biz.next': 'Once you finish the link, our team starts sending you verified candidates.',
  'script.biz.feeWords': 'the first-hire fee',
  'script.biz.refund': 'the {fee}',
  'script.biz.gst': ' plus {gstPercent}% GST',
} as const;
