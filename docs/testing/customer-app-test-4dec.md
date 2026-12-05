# Customer app — full click-through test (4–5 Dec 2026)

Branch `test/customer-4dec`. How: the app ran as a web page (Expo web, pretend-data mode
`EXPO_PUBLIC_API_MODE=mock`) in headless Chromium at 390×844 (English) and 360×640 (the five
other languages). The real test server is not reachable from here, so every API call the app
makes was also checked by reading the server code (`src/modules/customer-app`,
`customer-account`, `customer-notification`, the link-page controllers): same method, path,
request body and answer shape.

Result words: **Pass** · **Bug — fixed** · **Bug — not fixed** · **Needs decision**.
Pretend-data quirks (things only the test server on the phone does) are listed at the end; they
are not app bugs.

## 1. API calls against the server

| Area | Result |
|---|---|
| Every `/customer-api/v1` route the app calls (auth, `/me`, sign-ups, registrations, links, home, shifts, vacancy drafts, workers, referral leads, first hire, reuse details, callbacks, deletion, inbox, device, notification settings) | Pass — all exist with the same method and path |
| Link-page routes the in-app steps call (`/registration/:token/…`, `/referral-registration/:token/…`, `/consent/…`, `/interviews/result/:token…`, `/payout-accounts/…`, `/payments/request/:token/…`, `/legal/documents/:key`) | Pass |
| Registration bodies (job seeker, business staff rows, partner) | Pass (field names match the server's allow-lists and DTOs) |
| First hire status / plan / pay / add guarantee | Pass |
| Workers list and "worker left" report; reasons match `placement/claim-reasons.ts` | Pass |
| Interview result details / code / submit; not-selected reasons | Pass |
| Payout details link, code, submit; partner UPI | Pass |
| Updated terms: legal document and accept | Pass |
| `GET /me/profiles/:id/reuse-details` — the server says `kind: "referral"` for a partner profile, the app looked up `back.kind.referral` and showed the raw key in "Filled in from your … profile" | **Bug — fixed** (`live.ts` maps it to `referral_partner`; test) |
| Business Home: a staff-needed row from the sign-up form is a server vacancy with status `draft`; the app showed it as "Open" / "Waiting for visit" | **Bug — fixed** (shown as "Being checked by our team"; test) |
| Business Home: a vacancy our team added or changed (`awaiting_confirmation`) showed "Confirm by OTP" with a button that called the in-app *draft* confirm with the vacancy code → 404 | **Bug — fixed** (only the app's own drafts get the button; others say "Confirm it with the link we sent you by SMS"; test) |
| Job seeker Home: an interview offer waiting for his reply (`interview.state = 'offered'`, time and reply-by, no business) was dropped, so Home showed nothing although the inbox says "You have an interview offer… Open Laboura" | **Bug — fixed** (new "Interview offer" card: time and reply-by only, never the business — no-bypass; test) |
| Codex review: a yes whose business details failed to go out stayed `confirmed` with no details, and the server served it as `offered` (no reply-by) — the app would show a pending offer to someone who already accepted; nothing retried the details | **Bug — fixed** (server state `accepted`, app card "You said yes to an interview"; the interview reply sweep sends the missing message again, at most 10 failed tries; specs and tests) |
| Job seeker Home: another ID waiting for a Team Lead (`idCheck.waitingForTeamLead`) was not shown | **Bug — fixed** (banner "Sent to a Team Lead…"; test) |
| Workers list for a ₹499 first hire without the guarantee said "Free replacement until …" and let the owner report a leaver, although staff must refuse that claim (`PlacementService.reportClaim`, §6) | **Bug — fixed on the server** (state `no_guarantee`, no last day, report refused 409 `no_guarantee`; #278 fixed the same on main — its server code kept at the merge, both specs pass; contract doc updated) |
| Referral Home "signed papers" buttons ask for a link with purpose `document`, which the server does not accept; the server's referral Home sends no `documents`, so the card never shows live | Bug — not fixed (dead path; the signed copies are on Privacy → My signed documents) |
| Job seeker and business sign-up ask "How did you hear about Laboura?" but the server always saves "Laboura app" (it ignores the answer) | **Needs decision**: keep the question and save it on the server, or drop it from the app forms |

## 2. Start

| Flow | Result |
|---|---|
| Language → welcome cards → mobile number (short number refused) → code (wrong code: "4 tries left") → form | Pass |
| Returning number with another profile → "Welcome back, Ravi … Shall we use the same details?" → form filled, "Filled in from your Job seeker profile" | Pass |
| Sign out → landed on the bare sign-in screen with no way back to the welcome cards | **Bug — fixed** (menu and Settings sign out go to the welcome cards, which have "Already registered? Sign in"; test) |
| Second profile from My profiles → Add another → role picker: the form opened empty | **Bug — fixed** (filled from a profile the person already has, with the same "Filled in from…" note; test) |

## 3. Job seeker

| Flow | Result |
|---|---|
| Under 18 blocked ("Nothing has been saved") | Pass |
| Required fields; Full name had no red `*` | **Bug — fixed** (also business contact name, board name, street; partner name; lead name) |
| Locate me fills area and pin code | Pass (camera/GPS faked) |
| Consent ticks (itemised, not pre-ticked), selfie (live camera only) | Pass |
| ₹499: guarantee text, "Suitable for you means…", UPI QR + reference, "Someone else will pay", "screenshot is not proof" | Pass |
| "Paid — confirming" with "Do my ID check now" and the optional UTR | Pass |
| ID check: Aadhaar QR screen, e-Aadhaar PDF, other ID (PAN disabled until valid → card photo → sent) | Pass (the QR reader cannot load in this offline browser; works on the phone with the camera) |
| After sending another ID: "Come back here later to continue — nothing is charged before the check" (he has already paid; partners never pay) | **Bug — fixed** (all 6 languages) |
| "Partly verified" (#267): "Your Aadhaar is genuine… Your 30 days start then", and "asks you for another ID" | Pass |
| Updated-terms screen (blocking), ticks, code, accepted | Pass |
| Guarantee "Day X of 30", hits, interview booked with business name and directions | Pass |
| Hits explanation left out "not replying to an offer within 48 hours" | **Bug — fixed** (6 languages) |
| Help FAQ "When do I pay ₹499? Last, after your consent, selfie and ID check" (old order) | **Bug — fixed** (now: after consent and selfie, before the ID check; 30 days start when paid and ID verified; refund FAQ adds the 48-hour reply) |
| Payout details (Settings → Refund and payment details), code, saved | Pass |

## 4. Business

| Flow | Result |
|---|---|
| Sign-up (no visit), required fields, staff row, code | Pass |
| Agreement 1.4 summary, two live photos, three ticks, code, signed copy | Pass |
| After signing, Home's first-hire card still said "Sign the agreement, then pay ₹499" (stale cache) | **Bug — fixed** (`Verify` refreshes the first-hire status too) |
| ₹499 vs 15% with guarantee (owner only), example figures, pay → QR → "₹499 paid", refund date, Home "First hire paid, 15% with guarantee" | Pass |
| Vacancy status "Waiting for visit" for a shop that gets no visit (rev 211) | **Bug — fixed** (now "Waiting for approval", 6 languages) |
| Add vacancy: min-wage warning + tick, add a shift inline, save draft, confirm by code → VC code | Pass |
| Add vacancy: red "Please fill this in" stayed after the field was filled | **Bug — fixed** (errors follow the form after the first Save; test) |
| Interview cards (first name, age, trade, languages; "Give the result" once due, "from 6:00 AM" before) | Pass |
| Interview result by owner: happened? → selected (salary, joining date) / not selected (reason) / no-show only after the slot → code → done | Pass |
| After "Selected": a disabled "Pay now (coming soon)" button and "Paying in the app is coming soon" (the server sends the fee link at once) | **Bug — fixed** (button removed; text says the payment link was sent by SMS/WhatsApp and a first-hire payment may already cover the person; 6 languages) |
| Worker left: list, form (covered / not covered reasons), required date, note, sent, "We will call you" | Pass |
| ₹499 first hire without the guarantee in that list | Bug — fixed (see section 1) |
| Replacement, invoices/receipts in the app | Not in the app (the claim is filed by staff after the call; receipts and invoices go by SMS/WhatsApp) |
| Payout details for a business (owner only) | Pass (unit tests; same screen as the job seeker's) |

## 5. Referral partner

| Flow | Result |
|---|---|
| Sign-up, ₹150 everywhere (never ₹200), terms 1.0 with the three ticks, selfie, other ID → "Sent to a Team Lead", UPI saved, Home share link / QR / WhatsApp | Pass |
| Send a lead: name + number + agreed → sent, listed "With our team" | Pass |
| Send a lead before registration is finished: the form showed, the server refuses (`registration_unfinished`) with a generic error | **Bug — fixed** ("Finish your partner registration first…", 6 languages; test) |
| Payouts card (due / approved / paid, year total) | Pass |

## 6. Account screens

| Flow | Result |
|---|---|
| Help / call me back (topic required, now or later) | Pass — the calling-hours wording and callback times come from #274 (merged in) |
| Privacy, Delete account (warning, code to the number), Messages (inbox, mark read, notification settings), Settings, Language | Pass |
| Updated terms error showed the server's English message | **Bug — fixed** (shown in the person's language) |

## 7. Languages (hi, kn, te, ta, ml) at 360×640

| Check | Result |
|---|---|
| Payout screen (20 lines) and Privacy "My signed documents" were English in all five languages | **Bug — fixed** (`dec3.*.ts`; new test fails if any screen word is untranslated) |
| Header "Job seeker · JS-2005" cut in kn, te, ta, ml | **Bug — fixed** (two lines) |
| Bottom bar labels cut in ml (and "Add vacancy" in ta) | **Bug — fixed** (11 px, wrap at spaces; shorter Malayalam word for Profiles) |
| A long business type cut in the select box (ml) | **Bug — fixed** (two lines) |
| Welcome, job seeker form, Home, Settings, Payout, Help, Privacy, Delete, business form, Home, agreement, first hire, worker left, interview result: no leftover English, nothing cut | Pass |
| Brand tagline "THE RIGHT PEOPLE. RIGHT WHEN YOU NEED." stays English | **Needs decision** (kept as part of the logo) |

All new and changed words in hi, kn, te, ta, ml are **machine-written** and need a native speaker's check.

## 8. Needs owner decision

1. "How did you hear about Laboura?" is asked in the app but the server ignores the answer.
2. Brand tagline in English on every language's welcome screen.
3. Sign-up draft vacancies: the form says "You confirm it by OTP", but the owner cannot confirm them in the app — our team completes them and sends the SMS link. Wording or flow?

## 9. Pretend-data quirks (not app bugs)

Pretend terms show "Version 1.1"; the pretend link code goes to "••••4321"; a new business shows "1 People hired" and the "worker left" card before anything happened; the pretend partner ID is RF-00001 on the done screen; the pretend inbox says "Your 30-day guarantee has started" on payment. The live server answers with the real values.
