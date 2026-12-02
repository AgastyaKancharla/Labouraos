# Laboura app: store paperwork (3 December 2026)

What to type into Google Play Console and App Store Connect for the Laboura app (`com.laboura.app`). Every answer below was checked against the code on 3 Dec 2026. If the app changes (a new permission, an analytics tool, ads), these answers must change too.

Publish only after everything works end to end (Agastya, 3 Dec).

---

## 1. Links to give both stores

| Field | Value |
| --- | --- |
| Privacy policy | https://www.laboura.in/privacy |
| Account deletion (Google Play asks for this) | https://www.laboura.in/delete-account |
| Website | https://www.laboura.in |
| Support email | hello@laboura.com |

Both pages go live when the website PR (AgastyaKancharla/Laboura-websute #1) is merged.

---

## 2. Sign-in for the reviewers (App access / Sign-in information)

The app signs in only by mobile number and a code, and reviewers can't receive our WhatsApp codes. The server has a store review sign-in that is **off by default**:

1. Keep one spare SIM number only for this (not a customer's, not staff's, not 83284 44057 or 89515 53531, which are used for real testing).
2. On the live server (Render → Environment) set:
   - `STORE_REVIEW_PHONE` = that number
   - `STORE_REVIEW_CODE` = 6 digits you choose, not an easy pattern (the server refuses 123456, 111111 and the like)
3. In **Google Play → App content → App access**: "All or some functionality is restricted", then add instructions:
   > Sign in with mobile number `<number>`. When asked for the code, type `<code>`. Then pick "Find a job", "Hire staff" or "Refer and earn" to see each part of the app.
4. In **App Store Connect → App Review Information → Sign-in required**: user name = the number, password = the code, and the same note.
5. Remove both settings after the review is approved.

Records the reviewers create are real records on the live server. Tell the team to leave anything under that number alone (no calls, no visits).

---

## 3. Google Play: Data safety form

**Does your app collect or share any of the required user data types?** Yes
**Is all of the user data collected by your app encrypted in transit?** Yes (HTTPS only)
**Do you provide a way for users to request that their data is deleted?** Yes: in the app (Menu → Privacy → Delete my account) and at https://www.laboura.in/delete-account
**Account creation method:** username and other authentication (mobile number + one-time code). No Google or Apple sign-in.

### Data types

| Category | Data type | Collected | Shared | Required? | Why |
| --- | --- | --- | --- | --- | --- |
| Personal info | Name | Yes | Yes (a job seeker's first name is shown to matched businesses) | Required | App functionality, Account management |
| Personal info | Email address | Yes (a business's billing email) | No | Optional | App functionality (invoices) |
| Personal info | User IDs | Yes (Laboura ID such as JS-00012) | No | Required | Account management |
| Personal info | Address | Yes (area, pincode; a business's shop address) | No | Required | App functionality |
| Personal info | Phone number | Yes | No (businesses never get it) | Required | Account management, App functionality, Fraud prevention |
| Personal info | Other info | Yes (date of birth, gender, skills, experience, salary wanted) | Yes (age and experience shown to matched businesses) | Required | App functionality |
| Financial info | User payment info | Yes (UPI ID or bank account for refunds and rewards, kept encrypted) | No | Optional | App functionality (refunds, payouts) |
| Financial info | Purchase history | Yes (the ₹499 and fee payments) | No | Required | App functionality, Fraud prevention, Compliance |
| Location | Precise location | Yes, only when the person taps to place home or shop on the map, and with the shop photo | No | Optional | App functionality, Fraud prevention (checking the shop is real) |
| Photos and videos | Photos | Yes (live selfie, live photo of an ID card, shop photo) | Yes (a job seeker's photo is shown to matched businesses) | Required | App functionality, Fraud prevention (ID check) |
| Device or other IDs | Device or other IDs | Yes (an installation ID and the notification address) | No | Required | App functionality (notifications), Fraud prevention (sign-in limits) |

**Not collected:** email for job seekers and partners, race and ethnicity, political or religious beliefs, sexual orientation, health, messages, audio, files and documents (the e-Aadhaar PDF is read on the phone; only the QR text is sent), calendar, contacts, app activity, web browsing, crash logs, diagnostics, approximate location.

**Processed ephemerally?** No.

Notes:
- The Aadhaar check reads the Secure QR; the server keeps only the result, name, date of birth, gender, area, pincode and a reference (last 4 digits + time). This is covered by "Other info" and "Name" above.
- WhatsApp, SMS and notification companies (Meta, Google, Apple, Expo) and our hosting act for us. Google treats these as service providers, so they are not "Shared".
- There are **no ads** and **no analytics or tracking tools** in the app (the "Ad space" box shows only in the test app).

---

## 4. Google Play: other App content answers

| Question | Answer |
| --- | --- |
| Ads | No, the app does not contain ads |
| Target audience | 18 and over only (Laboura registers no one under 18) |
| Content rating questionnaire | Category "All other app types". No violence, sexual content, bad language, drugs, gambling or user-to-user chat. Shares the user's location with others: No. Digital purchases: No (the ₹499 and fees pay for a real-world staffing service, through the person's own UPI app, so Google Play billing does not apply) |
| News app | No |
| Government app | No |
| Financial features | None (no loans, banking, crypto or trading) |
| Health | No |
| COVID-19 | No |
| Data safety | Section 3 |
| Sensitive permissions | None. The app asks only for camera, location while in use, and notifications. It blocks gallery, microphone and background location |

---

## 5. App Store: App Privacy labels

"Data linked to the user", none of it used for tracking:

| Apple category | Types | Purposes |
| --- | --- | --- |
| Contact info | Name, Phone number, Email address (businesses only), Physical address (area, pincode, shop address) | App functionality |
| Financial info | Payment info (UPI ID or bank account) | App functionality |
| Location | Precise location | App functionality |
| User content | Photos | App functionality |
| Identifiers | User ID, Device ID | App functionality |
| Purchases | Purchase history | App functionality |
| Other data | Date of birth, gender, skills, experience, salary wanted | App functionality |

**Tracking:** No. **Data used to track you:** none.

Other App Store points:
- Account deletion is inside the app (guideline 5.1.1(v)): Menu → Privacy → Delete my account.
- Payments are for a real-world service and go through the person's UPI app, so in-app purchase does not apply (guideline 3.1.3(e)).
- No third-party sign-in, so Sign in with Apple is not required.
- Encryption: `ITSAppUsesNonExemptEncryption` is already `false` in the app.

---

## 6. Store listing text

**App name (30):** Laboura: Jobs & Verified Staff

**Short description (Play, 80):** Verified jobs near home, and ID-checked staff for your business, in Bengaluru.

**App Store subtitle (30):** Verified jobs and staff

**Category:** Business. **Tags / keywords:** jobs, staff, hiring, Bengaluru, verified, cook, helper, delivery, security guard, housekeeping

**Full description:**

> Laboura connects people looking for work with businesses that need staff, in Bengaluru. Everyone is checked, and the result is guaranteed on both sides.
>
> FIND A JOB
> • Register in minutes: your work, your area, the shift and salary you want.
> • Check your ID from your Aadhaar QR code. We never keep your Aadhaar number.
> • Pay ₹499 and get a suitable job offer within 30 days, or your ₹499 back.
> • Offers are interviews at real, checked businesses near you, matching your trade, salary, shift and travel distance.
> • Your phone number is never shown to businesses.
>
> HIRE STAFF
> • Tell us who you need: cook, helper, sales staff, delivery, housekeeping, security and more.
> • Every candidate is ID-checked, with a photo and experience.
> • As per company policy, your first hire is ₹499. If nobody is selected within 15 days, you get it back.
> • Or choose 15% of the first month's salary with the guarantee: free replacements, up to 2 times, if they leave within 60 days.
> • See shortlisted candidates and interview times, and give the result in the app.
>
> REFER AND EARN
> • Send people looking for work to Laboura with your own link or QR code.
> • Earn ₹150 when someone you send joins a job, paid to your UPI.
>
> SAFE BY DESIGN
> • Sign in with your mobile number and a one-time code.
> • Your UPI or bank details are kept encrypted and shown only masked.
> • No ads. We never sell your data.
> • Delete your account any time from the app.
>
> Laboura is for adults (18+). Questions? hello@laboura.com

Check before publishing: the amounts (₹499, 15%, 60 days, 2 replacements, 15 days, ₹150, 30 days) must match CEO → Pricing on the live server.

---

## 7. Images (in `customer/store/`)

| File | Use |
| --- | --- |
| `phone-1.jpg` … `phone-6.jpg` | Phone screenshots, 1080 × 1920 (Play: 2–8; App Store: use these for the 6.7" set after resizing to 1290 × 2796 if asked) |
| `feature-graphic.png` | Play feature graphic, 1024 × 500 |
| `icon-512.png` | Play app icon, 512 × 512 (just the logo, no tagline) |

The screenshots show test data (Ravi Kumar, Ravi Tiffins, Manju), which is fine for a listing. `make-store-images.py` rebuilds them.
