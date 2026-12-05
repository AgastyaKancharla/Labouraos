# Owner decisions 5 Dec 2026: business check routing + joining message

The owner handed us both decisions on 5 Dec at 15:43. This page says what was built and what still needs him.

## 1. Who does a business's "Team Lead check"

**Bug (fixed):** businesses onboarded by a CEO account, an owner account or a field agent who reports straight to the CEO stayed in "Team Lead check" for ever (for example Reddy mess BZ-00009). None of those people has a Team Lead, so the check had no clear owner. The CEO's list did include them, but nothing said they were his. Also, when a CEO onboarded the business, the check's bell went to nobody (`flagRecipients` returned an empty list for a person whose role is `ceo`).

**Rule built** (`src/modules/business/business-check-route.ts`):
- The onboarding agent is the account agent, else the agent who created the lead. The check goes to that agent's Team Lead.
- If the agent has no Team Lead (or the Team Lead has left) and reports to a Manager, it goes to that Manager.
- If the agent reports to the CEO, or is a CEO account or an owner account, or nobody onboarded the business, it goes to the CEO queue. Any CEO may approve it, including one that a CEO account onboarded.
- If a Team Lead onboarded it himself, it goes to his Manager.
- The route is worked out each time from the reporting line, the same way the bells walk it. Nothing is stored and there is **no migration**. Businesses that are already stuck move to the right queue as soon as this is deployed, and nothing is approved automatically.

**Where it shows:**
- T-Checks ("To check (reasons)" for the CEO; Businesses to check for the Manager and Team Lead):
  - each card has a "Check by" pill and an "Onboarded by" line (name, plus role or "owner account");
  - the viewer's own checks come first and are marked "Waiting for your check" (for the CEO: "Waiting for your check (CEO)");
  - a new stat tile counts them.
- The status label now says whose check it is: "Waiting for the CEO's check" or "Waiting for the Team Lead's check (name)". It appears on:
  - the C-Businesses list and its CSV;
  - the C-Business profile, which also has a new "Verification check" row with who onboarded it;
  - the "Waiting for agreement or approval" tab;
  - the stuck box reason;
  - Laboura Field FA08, where the chip reads "CEO's check" or "Manager's check".
- Bells: when a CEO or an owner account onboarded the business, the check item now rings every CEO.

**Unchanged on purpose:** who may approve. A Team Lead decides only his own team's businesses; a Manager or the CEO decides any business they can see. A Team Lead can still approve a business he onboarded himself. The new label points to his Manager, but we did not block the Team Lead, because that would be a new rule (see the owner list below).

**Tests:**
- `business-check-route.spec.ts`: every routing case;
- `notification-routing.spec.ts`: the bells;
- `business-auto-verification.e2e.spec.ts`: a CEO-onboarded business shows in the CEO queue first, with "Waiting for your check", the onboarder and the label on the list, profile and Waiting tab; no Team Lead sees it; a CEO approves it; an agent's business still waits for his Team Lead;
- web `T-Checks.test.tsx`;
- field `FA08-Business.test.tsx`.

AGENTS.md §6 (Businesses) and §7 now record the rule.

## 1b. The CEO clears a check routed to him (CEO test C2-15, HIGH)

**Bug (fixed):** even with the routing above, the CEO could not clear Reddy mess (BZ-00009) or V Stylish.
- On the Waiting tab, Approve was refused: "No-documents businesses require your answered verification call…".
- "Call the owner" needs a calling phone set for the CEO.
- On "To check", Approve stayed grey because the small-business steps ask for a video call "with the Team Lead", and no Team Lead is involved.

**Fixed (owner decision 15:43, "clear the check"):**
- When the check is routed to the CEO, a CEO can **Approve with a reason (CEO)**. He writes why (at least 10 characters) and may tick what he actually verified: spoke to the owner, saw the owner's ID, saw the workplace, confirmed the address, saw a business proof, knows the owner personally.
- This skips the Team Lead's answered verification call and the small-business steps. It still needs the signed agreement and, where it applies, the visit.
- It is audited as an override:
  - the `business.verification_approved` row carries `ceoOverride`, what was skipped and the ticks, with the reason;
  - a separate `business.verification_ceo_override` row carries the reason;
  - the status history and the closed review items say "override".
- The API is `POST /businesses/:id/verification/approve` with `{ override: { reason, verified } }`.
- A Manager or Team Lead is refused (`CEO_OVERRIDE_ONLY`). So is a CEO for a business whose check waits for a Team Lead or Manager (`CHECK_NOT_ROUTED_TO_CEO`). The normal Team Lead path is unchanged.
- The button is on "To check" when Approve is blocked, and on the Waiting tab for checks routed to the CEO.
- "Call the owner" now tells the CEO where to set his calling phone: Team & Access → Staff & roles → your own row → Access → "Set calling phone". The server's error says the same.

**Tests:**
- `business-check-route.spec.ts`: the reason and tick checks;
- `business-auto-verification.e2e.spec.ts`: an owner account's small business without documents; the usual approve is refused; a Manager is refused; a short reason or unknown tick is refused; a CEO is refused on a Team Lead-routed business; a CEO approves with a reason; the audit rows are checked;
- web `T-Checks.test.tsx`: the modal sends the reason and ticks, there is no button for a Team Lead, and the hint is shown.

## 1c. No-bypass penalty stays 50% (owner, 5 Dec 20:39)

- AGENTS.md §6 now says: the fee plus 50% on top of the fee, which is 15% × 1.5 = 22.5% of the first month's salary (+ GST when on). Settings already holds 50.
- The C-Pricing row no longer says "the fee itself" for 0. It shows "the fee + N% of it on top".
- The legal-document comment and its test now expect 22.5%, with the example "₹15,000 → ₹3,375".
- Fixtures now use 50: `prisma/seed.ts`, the customer app's mock steps and an e2e fixture. The Command Center test expects 22.5%, and the customer agreement test checks "22.5%". `docs/PRODUCTION_SETUP.md` is updated, and the 4 Dec note D9 now says "do not set it to 0".
- The agreement text itself is unchanged, because it already takes `{{bypassPercent}}` from Settings. No data was changed.

## 2. Joining message when the fee is paid

**Template check:** `joining_confirmed` is the approved template, and its text is already about the future: "Hi {{candidateName}}, your joining at {{businessName}} is confirmed for {{joiningDate}}. Please reach on time, and call Laboura if anything changes." The text is unchanged. The SMS backup uses the same text.

**Date variable:** it is always filled. The fee-paid path only sends when the placement has a joining date, and the "selected" result requires a joining date.

**Fixed:** `{{joiningDate}}` now reads like "Tue 8 Dec 2026, 9:00 AM": the weekday, the date and, when the vacancy has a business shift, the shift's start time (IST). Before, it was "8 Dec 2026". The same format is used in all three places that send it (`src/modules/placement/joining-text.ts`):
- fee paid (`payment.service.ts`);
- a free replacement selected (`interview.service.ts`);
- the joining date moved on the joining call (`field-selling.service.ts`).

**App wording (fixed):** the job seeker's app shows no joining date anywhere, so "Open Laboura to see the joining date" sent him to nothing. The app notification now reads "The joining is confirmed for Tue 8 Dec 2026, 9:00 AM. Laboura calls on the joining day to check." It is shown to both sides, contains a date only (lock-screen rule kept) and never says "joined".

**Staff screen wording (fixed):** Laboura Field FA15q said "{name} told: joining {date}, address, contact". The template carries no address or contact, so it now says "{name} told: joining confirmed for {date}".

**Evening-before reminder:** no approved WhatsApp template exists for a joining reminder. The full template list is in `whatsapp-templates.ts`; the only joining templates are `joining_confirmed` and `joining_date_moved`. So no message can be sent. The staff task the day before does exist: the field agent's "Needs you now" lists every joining due by tomorrow (`field-redesign.service.ts`, `joining_due`), for the placement's creator or the business's account agent. The day before, it said "Confirm {name} joined". It now says "Joining tomorrow · call {name} to remind". On the day it still says "Confirm {name} joined".

**Tests:**
- `joining-text.spec.ts`: date and time format, the template text filled, the app wording, never "joined";
- field `FA03-Home.test.tsx`: the day-before label;
- field `FA15q-Paid.test.tsx`: the paid screen line.

## Needs owner decision

1. **Address and contact in the joining message.** The owner's example ("Address/contact: …") needs a new template, because Meta does not allow an approved text to change. A suggested `joining_confirmed_v2`: "Hi {{candidateName}}, your joining at {{businessName}} is confirmed for {{joiningDate}}. Address: {{address}}. Ask for {{contactPerson}}. Please reach on time, and call Laboura if anything changes." It would need Meta approval and a DLT id before we switch to it.
2. **Evening-before reminder template.** If he wants an automatic message the evening before, a new template is needed. A suggested `joining_reminder`: "Laboura reminder: your joining at {{businessName}} is tomorrow, {{joiningDate}}. Please reach on time, and call Laboura if anything changes." Until it is approved, the field agent's day-before call task covers it.
3. **A joining task when no field agent owns the placement.** If a call agent created the placement and the business has no field account agent, nobody gets the day-before task. Should it go on the call agent's list?
4. **A Team Lead approving a business he onboarded himself.** The label now sends it to his Manager, but the Team Lead is still allowed to approve it. Should he be blocked?
5. **A joining date already past at payment.** If the fee is paid after the joining date, the message still says "confirmed for <that date>". We could ask the agent to move the date first.
6. **Job seeker app home after the fee is paid.** It says "You got a job — Congratulations on your new job through Laboura" and does not show the joining date. That is not wrong, but showing "Joining on Tue 8 Dec" there would need new text in all 6 languages.

## 3. Three small owner answers (5 Dec, 21:27) — answers to "Needs owner decision" 3, 4 and 5 above

**3a. Day-before joining task when no field agent owns the placement (answer to question 3).** If a call agent created the placement and the business has no field agent as its account agent, the call agent now gets "Joining tomorrow · call {name} to remind" on his "My work today" list (a follow-up row, read fresh each time, nothing stored, so a moved date moves the task). A business with a field agent keeps it on Laboura Field as before. Code: `src/modules/screens-call-agent/joining-reminder.ts`. Test: `joining-reminder.spec.ts`.

**3b. A Team Lead cannot approve a business he onboarded himself (answer to question 4).** The server refuses him (`403 TEAM_LEAD_OWN_BUSINESS`, "You onboarded this business yourself, so you cannot approve it. Your Manager checks it."); the T-Checks screen shows that sentence instead of the Approve button (`approveRefusedReason`). Laboura Field has no business Approve button, so nothing changed there. A Team Lead still approves his agents' businesses; the Manager and CEO paths are unchanged. AGENTS.md §7 records the rule. Test: `business-tl-own-approve.spec.ts` (refused on his own, allowed on another agent's, Manager and CEO unchanged) and web `T-Checks.test.tsx`.

**3c. Fee paid after the joining date (answer to question 5).** `joining_confirmed` is not sent when the joining day (IST) is before the day the money is confirmed. Instead a follow-up task "Joining date passed — agree a new date" goes to the agent who created the placement (else the business's account agent), and the placement history gets a note (`joining_date_passed_before_fee`). The agent closes the task after an answered call with "New joining date agreed". The customer app's "joining confirmed" notice is also held back for a past date (same wrong wording). A joining today or later is exactly as before. Code: `src/modules/placement/joining-date-task.ts`, `joiningDatePassed` in `joining-text.ts`. Tests: `switch-to-upi.spec.ts` (3b: past, account-agent fallback, today), `joining-date-task.spec.ts`, `customer-notification-hooks.spec.ts`.

**Still open:** there is no office screen to change a placement's joining date. The agent agrees the new date by phone; the date itself is moved today only through the field agent's joining call ("moved"). If the owner wants the call agent to set the new date from the task, that is a new screen.
