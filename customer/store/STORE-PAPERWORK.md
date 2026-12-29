# Laboura app: what to type into Google Play and the App Store (28 December 2026, version 1.3.5)

The two reviewer numbers and their PINs are never written here: this repository is public.

# D. Text to paste

## D1. Links

| Field | Value |
| --- | --- |
| Privacy policy | https://www.laboura.in/privacy |
| Account deletion | https://www.laboura.in/delete-account |
| Website / support | https://www.laboura.in · hello@laboura.com · 080 4831 8000 |

## D2. Google Play: Data safety

- Collects or shares required user data types: **Yes**
- All data encrypted in transit: **Yes** (the live address is https; no plain http address was found in the app code)
- Account creation: **phone number + one-time code + PIN** (choose "Username and other authentication")
- Users can ask for deletion: **Yes**, in the app and at the link above
- Independent security review: **No**

| Type | Collected | Shared | Needed? | Purpose |
| --- | --- | --- | --- | --- |
| Name | Yes | Yes: a job seeker's first name, then full name once an interview is fixed; the shop's contact name | Required | App functionality, Account management |
| Email | Yes (business billing email) | No | Optional | App functionality |
| User IDs (Laboura ID) | Yes | No | Required | Account management |
| Address | Yes (area, PIN code, shop address) | Yes: shop address, to a job seeker with a fixed interview | Required | App functionality |
| Phone number | Yes (also a number typed before sign-up is finished; also a person a partner refers) | No | Required | Account management, App functionality, Fraud prevention, Analytics, **Advertising or marketing** (the optional "Offers and promotions" switch) |
| Other personal info (date of birth, gender, work, experience, languages, pay wanted, result and last 4 digits of the ID check, business numbers) | Yes | Yes: age, work, experience, languages, distance, pay wanted | Required | App functionality, Fraud prevention |
| User payment info (UPI ID or bank account for refunds and rewards; UPI reference number) | Yes | No | Optional | App functionality, Fraud prevention |
| Purchase history | Yes | No | Optional | App functionality, Fraud prevention |
| Approximate location | Yes | No | Optional | App functionality |
| Precise location | Yes | Yes: the shop's map pin, to a job seeker with a fixed interview | Optional | App functionality, Fraud prevention |
| Photos (selfie, ID card photo, shop photo, business paper) | Yes | Yes: the selfie may be shown to a matched business | Required | App functionality, Fraud prevention |
| Other in-app messages (chat with our team) | Yes | No | Optional | App functionality |
| App interactions (first open, last open, sign-up step reached) | **Yes** | No | Required | **Analytics**, App functionality |
| Device or other IDs (app installation ID, notification address) | Yes | No | Required | App functionality, Fraud prevention, Analytics, **Advertising or marketing** |

Not collected by the app: contacts, calendar, SMS, call log, audio, videos, files, web browsing, health, race, religion, political views, sexual orientation, advertising ID, crash logs (no crash or analytics SDK is in `package.json`).

"Shared" is answered on the cautious side. Hosting, WhatsApp, calling, maps and notification companies act for us as service providers.
If the assistant switch is ever turned **on**: Anthropic receives the question, first name and progress, after the person says yes. Update the policy first (Part E, P9).

## D3. Google Play: other App content answers

| Item | Answer |
| --- | --- |
| Ads | No |
| App access | Restricted. Use D5 |
| Target audience | 18 and over only |
| Content rating | Category "All other app types". Violence, sex, bad language, drugs, gambling: No. Users interact or exchange content: **Yes** (businesses post jobs that job seekers read; people write to our team). Shares users' location with other users: **Yes** if the form counts a shop's pin shown to a job seeker with a fixed interview; no live location is ever shared. Digital purchases: No |
| Financial features | None of the listed features (no loans, wallet, banking, insurance, trading) |
| Health / News / Government | No. The app reads the QR code on an Aadhaar card but is **not** a government app and not linked to UIDAI |
| AI-generated content | Assistant is off in this release. If turned on: text only, asked for first, labelled "Assistant (computer)", with "Report this answer" |
| Category | Business |

## D4. Google Play: precise location declaration

Google's page says the declaration is available from December 2026 and compliance is mandatory from 27 January 2027 for all apps asking for precise location. The app targets API 36, so the new Android location button is not available to it yet; that rule applies from API 37. Fill the form anyway.

**Features:** location tagging (shop photo); one-time address picker.

**Why precise location:**
> A business owner takes a photo of the shop inside the app. When the owner sends it, the app reads the phone's position once and our server compares it with the shop the owner picked on the map, to see that the photo was taken there (within about 200 metres). Approximate location can be off by more than a kilometre, so it cannot show this. The app also reads the position once when a person taps "Use my location" to fill in their area or place their shop on the map; they can type the area or move the pin instead.

**Why coarse location or the location button is not enough:**
> Approximate location is enough for a person's home area and the app works with it. It is not enough to confirm the shop photo. This version targets Android 16 (API 36), where the location button is not available to us. We will move the one-time uses to it when we target Android 17. Location is read only while the app is open and only after a tap. It is never read in the background, and never used for advertising or analytics.


## D5. Review notes (both stores)

Google: App content → App access. Apple: App Review Information; user name = the number, password = the PIN.

> **What Laboura is.** Laboura is a staffing service in India run by LABOURA PRIVATE LIMITED (CIN U78100KA2026PTC232414). Local businesses post jobs. Job seekers say which ones interest them. When both say yes, the business offers times and an interview takes place in person at the shop. Our own team supports both sides by phone and chat.
>
> **Sign in.** The app needs an Indian mobile number. Please use these:
> Job seeker: number `<NUMBER 1>`, PIN `<PIN 1>`
> Business: number `<NUMBER 2>`, PIN `<PIN 2>`
> Choose a language → "I already have an account · Log in" → number → PIN. If a code is asked, type `<CODE>`; no message is sent to these numbers.
> These two accounts are test accounts. They see only each other, never a real person or shop.
>
> **Business (number 2).** See the vacancy, tap Interested on the person shown, open Interviews, offer a time and choose a plan. On the payment page do not pay: type any 12 digits as the UPI reference number and send. For these accounts only, that opens the next page. No money moves.
> **Job seeker (number 1).** See the job, tap Interested, pick the offered time, and confirm the interview in the same way.
> **Referral partner.** With number 1, open Me and sign up as a partner too. A partner gets a link to share, and a reward when a person they referred joins a job.
>
> **Payment.** The fees pay for a real-world service: our team arranges an in-person interview at a real business. Nothing digital is sold and no app feature is opened by paying. Joining, looking at jobs or people and tapping Interested are free. A job seeker pays ₹499 once, when an interview is waiting; it covers up to 3 interviews. A business pays ₹499 for one interview, or 15% of one month's salary with replacement. Payment goes from the person's own UPI app to our company's bank account. Apple: guideline 3.1.3(e). Google: physical services under the Payments policy.
>
> **ID check.** Real job seekers show an Indian government ID before an interview is fixed: the app reads the QR code on their Aadhaar card, or takes a photo of a PAN card, driving licence or voter ID. Aadhaar is optional. Because you do not have an Indian ID, this step is skipped for the test accounts. A screen recording of it is here: `<VIDEO LINK>`.
>
> **Permissions.** Camera: selfie, reading the ID, photo of another ID, photo of the shop or a business paper. Location: once, to fill in an area, place a shop on the map, or confirm a shop photo; typing the area also works. Notifications: interviews, payments and replies from our team; optional. The gallery, microphone and background location are never used.
>
> **Delete account.** Me (or Account) → Delete my account. It asks for the PIN and deletes at once when nothing is pending. If a payment, interview or vacancy is open, the app names it and offers to send the request to our team. Please leave this test until last.
>
> **Chat.** Contact → Start a chat reaches our own staff only. Users cannot message each other. The computer assistant is off in this version.
>
> Contact for the review: `<NAME>`, `<PHONE>`, hello@laboura.com.

## D6. Apple: App Privacy labels

Tracking: **No**. All types below: linked to the user.

| Apple type | What | Purpose |
| --- | --- | --- |
| Name, Phone Number, Email Address, Physical Address | As in D2 | App Functionality (phone number: also Analytics and Developer's Advertising or Marketing, because of the optional "Offers and promotions" switch) |
| Payment Info | UPI ID or bank account for refunds and rewards | App Functionality |
| Purchase History | Fees paid | App Functionality |
| Precise Location, Coarse Location | Shop pin and photo, home area | App Functionality |
| Photos or Videos | Selfie, ID card, shop, business paper | App Functionality |
| Customer Support | Chat and call-back requests | App Functionality |
| Other User Content | Vacancy text | App Functionality |
| User ID | Laboura ID | App Functionality |
| Device ID | Installation ID, notification address | App Functionality, Analytics, Developer's Advertising or Marketing |
| **Product Interaction** | First open, last open, sign-up step | **Analytics** |
| Other Data Types | Date of birth, gender, work, experience, languages, pay wanted, ID check result and last 4 digits | App Functionality |

## D7. Apple: age rating

| Question | Answer |
| --- | --- |
| Violence, sexual content, language, drugs, gambling, horror, contests, medical | None / No |
| Unrestricted web access | No |
| Advertising | No |
| User-generated content | **Yes** (vacancies written by businesses) |
| Messaging and chat | **Yes** if the form counts chat with company staff; users cannot message each other |
| Shared Location (new, due 12 Jan 2027) | **No**, a judgement: only a shop's fixed address is shown, never a person's live position |
| Dating and Relationships (new, due 12 Jan 2027) | **No** |
| Age override | Choose **18+**, because Laboura registers adults only |

Exact question wording in App Store Connect: UNVERIFIED.

## D8. Store listing

**Name (Google and Apple, 30 max):** `Laboura: Jobs and Staff`
**Google short description (80 max):** `Find work near home, or find staff for your shop. Interviews arranged for you.`
**Apple subtitle (30 max):** `Local work and local hiring`
**Category:** Business
**Apple keywords:** `jobs,staff,hiring,cook,helper,delivery,driver,security,housekeeping,interview,work,shop`

**Full description:**

> Laboura connects people who want work with local businesses that need staff, and arranges the interview between them.
>
> LOOKING FOR WORK
> • Join free. Say what work you do, where you live, and the shift and pay you want.
> • Look at jobs that suit you and tap Interested. This is free.
> • When a business is interested too, it offers interview times and you pick one.
> • You pay ₹499 once, only when an interview is waiting for you. It covers up to 3 interviews.
> • If you go to your interviews and no business selects you within 30 days, you can ask for your ₹499 back. The 30 days start when your payment and your ID check are both done. The full rules are in the app.
> • The business decides whom to hire. Laboura does not promise a job.
>
> LOOKING FOR STAFF
> • Post what you need: cook, helper, sales, delivery, housekeeping, security and more.
> • See people who suit your vacancy and tap Interested. This is free.
> • A job seeker's government ID is checked before an interview is fixed.
> • Pay for a position only after you and a person both say yes: ₹499 for one interview, or 15% of one month's salary with replacement. You see the full amount before you pay.
>
> REFER SOMEONE
> • Share your link. When a person you referred joins a job, you can earn a reward. The terms are in the app.
>
> YOUR PRIVACY
> • The app does not show your phone number to the other side.
> • Aadhaar is your choice. You can use a PAN card, driving licence or voter ID. We never keep your full Aadhaar number.
> • No ads. We do not sell your data.
> • You can delete your account in the app.
>
> Payments pay for our staffing service and are made from your own UPI app. Laboura is a private company. It is not a government service and is not linked to UIDAI.
>
> For adults aged 18 and over. The app works in English, Hindi, Kannada, Telugu, Tamil and Malayalam.
> LABOURA PRIVATE LIMITED, Bengaluru · hello@laboura.com

Checked against the live prices on 29 Dec 2026: ₹499, 15%, 30 days and 3 interviews match. LAWYER: the refund line.

**What's new (first version):** `First release.`

**Pictures (new, 28 Dec 2026):** `phone-1.jpg` to `phone-6.jpg` and `feature-graphic.png` for Google, `iphone-medium/` (1206x2622) for Apple, which now asks for that size; `iphone/` is the large size; made with `make-store-images.py`, all names made up.
