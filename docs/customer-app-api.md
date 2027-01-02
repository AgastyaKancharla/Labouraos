# Laboura customer app API (contract)

The API the Laboura app (`customer/`, Expo) calls. It is the contract between
Agent A (sign-in and customer APIs), Agent B (the app), Agent C (notifications)
and Agent D (back office). Source of the rules: the customer app proposal,
confirmed 14 Nov ("All recommended OK": every recommended answer and C1 to C24),
and the Master Guide.

**Status column** in each table: `foundation` = live after the foundation PR;
`A` / `C` / `D` = the agent who builds it. Shapes below are final; if a builder
must change one, they change this file in the same PR and say so.

---

## 1. Ground rules

### 1.1 Base address and versions

- Base: `https://app.laboura.com/customer-api/v1` (test: the Render test address + `/customer-api/v1`).
- Every request: `Accept: application/json`. Bodies are JSON (`Content-Type: application/json`).
- Store apps cannot be updated instantly, so `v1` never changes shape in a
  breaking way. New fields may be added at any time; the app must ignore unknown fields.
- Times are ISO 8601 in UTC (`2026-11-28T06:00:00.000Z`). The app shows IST.
  Calendar dates (date of birth, available from) are `YYYY-MM-DD`.
- Money is always integer **paise** (`49900` = ₹499), in fields ending `Paise`.

### 1.2 A separate door (customer realm)

- Customers sign in only through `/customer-api/v1/auth/...`. A customer
  **access token** is a short JWT (15 minutes) signed with the customer key
  (`CUSTOMER_JWT_SECRET`), audience `laboura-customer`, claim `realm: "customer"`.
- Send it as `Authorization: Bearer <accessToken>` on every route marked 🔒.
- A customer token is refused by every staff route; a staff token is refused by
  every customer route (401 `CUSTOMER_TOKEN_INVALID`). Tested in
  `src/common/customer-auth/customer-realm.spec.ts`.
- The server works out who "me" is from the token. **The app never sends a job
  seeker, business or referral id.** Where a path has `:profileId`, it is the id
  of one of *my* profiles (from `GET /me`); any other id answers 404
  `PROFILE_NOT_FOUND`, exactly as if it did not exist.
- Server code: guard every handler with `@CustomerRoute()` from
  `src/common/customer-auth/customer-auth.decorators.ts`, read the caller with
  `@CurrentCustomer()` (`{ accountId, sessionId, deviceId }`). Never read `req.user`
  (that is the staff realm).

### 1.3 Device header

Send `X-Laboura-Installation: <installationId>` on every request: a random id
(UUID) the app makes once per install and keeps. It is used for the OTP limits
per device and to tie a session to a phone. Never the phone's IMEI or ad id.
**Required** on every OTP send, on `POST /auth/google`, `POST /auth/apple` and
`POST /auth/refresh` (`400 INSTALLATION_REQUIRED` without it): every session is
tied to one phone. Every customer OTP code is bound to the installation (and,
when signed in, the account) that asked for it and to its purpose: it is
accepted only by the same flow on the same phone. A code from any other flow
(an agent's registration call, a vacancy confirmation…) never signs anyone in.
Codes are always 6 digits.

### 1.4 Errors

Every error body is:

```json
{ "statusCode": 409, "code": "PROFILE_EXISTS", "message": "You already have a job seeker profile", "...": "extra fields" }
```

`message` is English, for logs and testers. **The app chooses its own words
from `code`**, in the person's language. Validation errors from the existing
forms (job seeker, business, referral) keep the existing English message and
also carry `code: "VALIDATION_FAILED"` and, when known, `field`.

| code | HTTP | Meaning / what the app does |
| --- | --- | --- |
| `CUSTOMER_TOKEN_MISSING` | 401 | No token: go to sign-in |
| `CUSTOMER_TOKEN_EXPIRED` | 401 | Access token expired: call `POST /auth/refresh`, then retry once |
| `CUSTOMER_TOKEN_INVALID` | 401 | Not a customer token (or tampered): go to sign-in |
| `CUSTOMER_SESSION_ENDED` | 401 | Signed out, replaced or past 90 days: go to sign-in |
| `CUSTOMER_REFRESH_INVALID` | 401 | Refresh token unknown, used twice or expired: go to sign-in |
| `CUSTOMER_ACCOUNT_BLOCKED` | 401 | Blocked by Laboura: show "Call Laboura" |
| `CUSTOMER_ACCOUNT_DELETED` | 401 | Deleted: show "This account was deleted" |
| `PHONE_INVALID` | 400 | Not a 10-digit Indian mobile (+91 fixed, starts 6 to 9) |
| `PHONE_NOT_VERIFIED` | 403 | This action needs a verified mobile first (Google accounts): go to "Your mobile number" |
| `PHONE_IN_USE` | 409 | That mobile already belongs to another account that cannot be joined to this one (both have profiles): show "Call Laboura" |
| `OTP_INVALID` | 400 | Wrong code. `attemptsLeft` tells how many tries remain |
| `OTP_EXPIRED` | 400 | Code expired or used up: ask for a new one |
| `OTP_LIMIT` | 429 | Too many codes or wrong tries. `retryAfterSeconds` says when to try again |
| `GOOGLE_TOKEN_INVALID` | 401 | Google sign-in token not valid for Laboura: try again or use mobile |
| `GOOGLE_NOT_CONFIGURED` | 503 | Google sign-in is not switched on for this server: hide the button (see `GET /config`) |
| `STEP_UP_REQUIRED` | 403 | Sensitive action: send a fresh OTP (`POST /auth/step-up/send`), verify, retry. `purpose` names the action |
| `PROFILE_NOT_FOUND` | 404 | Not one of my profiles |
| `PROFILE_KIND_MISMATCH` | 400 | Route is for another profile kind (e.g. vacancy drafts on a job seeker profile) |
| `PROFILE_EXISTS` | 409 | I already have this kind of profile. `profileId` is returned |
| `ALREADY_REGISTERED_OTHER_KIND` | 409 | Reserved: not used in v1 (a job seeker may also be a partner, and so on) |
| `UNDER_18` | 422 | Date of birth under 18: stop, polite message. Nothing is saved |
| `VALIDATION_FAILED` | 400 | A field is wrong; `field` when known |
| `REFERRAL_UNUSABLE` | 422 | The referral code cannot be used: unknown, paused, or the partner's own (one answer for all, so codes cannot be probed; security INF-14). After 5 refused codes in an hour the account gets `429 LIMIT_REACHED` |
| `REFERRAL_SELF` | 422 | No longer sent (replaced by `REFERRAL_UNUSABLE`) |
| `REFERRAL_PAUSED` | 422 | No longer sent (replaced by `REFERRAL_UNUSABLE`); the sign-up continues without the code if the app resends without `referralCode` |
| `NOT_ALLOWED` | 403 | The action is not allowed for my role on this profile (e.g. a branch manager opening the agreement) |
| `GUARANTEE_WARNING_REQUIRED` | 409 | Deleting while the 30-day guarantee runs, or while a refund is still owed: show the warning (`guaranteeRunning`, `refundOwed`), resend with `refundLossAcknowledged: true` |
| `BELOW_MINIMUM_WAGE_TICK_REQUIRED` | 409 | Vacancy salary below the legal minimum: show the warning and the tick, resend with `ownerToldMinimumWage: true`. `legalMinimumPaise` included |
| `SERVICE_LOCKED` | 409 | Service notifications cannot be switched off while a guarantee is running |
| `MESSAGE_NOT_FOUND` | 404 | Not one of my inbox messages (or no such message) |
| `PUSH_TOKEN_IN_USE` | 409 | `PUT /me/device`: that push token belongs to a phone signed in to another account (a different app installation) |
| `DELETE_BLOCKED` | 409 | "Delete now": something is in the way. `blockers: [{ code, profileKind }]` (§11) |
| `DELETION_PENDING` | 409 | A deletion request is open: no new requests, links, drafts or vacancies, and no sign-in on a new phone until it is cancelled |
| `NOT_IMPLEMENTED` | 501 | Route exists but not built yet on this server |
| `UNDER_REVIEW` | 409 | The person's details are being checked by Laboura's team: the ID check and the ₹499 wait (including a ₹499 request already sent; its public summary has `underReview: true` and `pay: null`). Show the message as it comes ("being checked … we will call you"); never a ban |
| `RECONSENT_REQUIRED` | 409 | Accept the updated terms first (§7.4): paying, ID checks, interview bookings and accepting an offer wait until then. `documentKey`, `currentVersion`, `acceptedVersion` included |
| `INSTALLATION_REQUIRED` | 400 | The `X-Laboura-Installation` header is missing |
| `HUMAN_CHECK_REQUIRED` | 403 | Only with a real human-check provider (none yet, so not sent since 28 Dec 2026): show the check (`provider` says which), then resend with `humanCheckToken` |
| `OTP_PAUSED` | 503 | System-wide code limit reached (abuse protection): show "Try again later or call Laboura" |
| `APPLE_TOKEN_INVALID` | 401 | Apple sign-in token not valid for Laboura |
| `APPLE_NOT_CONFIGURED` | 503 | Sign in with Apple is not switched on: hide the button (see `GET /config`) |
| `LIMIT_REACHED` | 409 / 429 | Too many open vacancy drafts (20), too many links in an hour (10 per profile), or the list of people opened too often (60 an hour per account, §24) |
| `FIELD_LOCKED` | 409 | "Edit my details" (§21): this detail is locked (`field`, `reason`: `paid`, `agreement_signed`, `owner_only`). Show why and offer "Ask us to change" (callback topic `profile_change`) |
| `SMS_NOT_AVAILABLE` | 409 | A code was asked for by SMS (`channel: "sms"`) while SMS is off on the server (`SMS_PROVIDER_MODE=off`, production: WhatsApp only). `GET /config` says `smsCodes: false`: offer no "Send by SMS" |
| `FEATURE_OFF` | 404 | "Jobs for me" / "People for my vacancy" (§24) is switched off on this server: hide it (`GET /config` says `jobsAndPeople: false`) |
| `PAY_FIRST` / `ID_FIRST` | 409 | New app (§30.2): the registration fee / the ID check comes before the application. `missing[]`, `held: true` (the tap is kept) |
| `SELFIE_FIRST` | 409 | New app (§30.2): the selfie comes before the payment |
| `PERMISSION_FIRST` | 409 | New app (§30.4): a permission this step needs is not given; `missing[]` names it |
| `TEXT_CHANGED` | 409 | New app (§30.4, §30.5): the text shown is not today's text; load it again and send the new `textHash` |
| `SIGN_UP_NOT_FINISHED` | 409 | Interested (§24) needs a finished sign-up (paid and ID checked): show the next sign-up step |
| `NO_LONGER_SUITABLE` | 409 | The person and the vacancy no longer pass the matching rules (§24): load the list again |
| `PAYMENTS_OFF` | 409 | Paying in the app (§25) is switched off on this server: no request was made and nothing was charged (`GET /config` says `appPayments: false`) |
| `ALREADY_BOTH` | 409 | Both already said Interested (§24): it cannot be taken back in the app, Laboura calls both |

Plain `429` without a code: more than 300 requests a minute from one internet
address (the server's general limit for routes outside the staff login).

---

## 2. Config (public)

| Method and path | Auth | Status |
| --- | --- | --- |
| `GET /config` | none | A |

Response:

```json
{
  "googleClientIds": { "android": "…apps.googleusercontent.com", "ios": "…", "web": "…" },
  "googleSignIn": true,
  "appleClientIds": { "ios": "com.laboura.app", "web": null },
  "appleSignIn": false,
  "humanCheckProvider": "mock",
  "otpTestMode": false,
  "languages": ["en"],
  "otpResendSeconds": 30,
  "otpMaxResends": 3,
  "sessionDays": 90,
  "referralLeads": false,
  "workerLeftReports": false,
  "jobsAndPeople": false,
  "appPayments": false,
  "smsCodes": true,
  "support": { "phone": "+91 80 4567 8900", "email": "help@laboura.com" },
  "company": {
    "legalName": "LABOURA PRIVATE LIMITED",
    "cin": "U78100KA2026PTC232414",
    "registeredOffice": null,
    "gstin": null,
    "grievanceOfficer": { "name": null, "phone": null, "email": null }
  }
}
```

`googleSignIn` is false (and the ids null) when no Google client id is set on
the server: the app hides "Continue with Google"; `appleSignIn` likewise for
"Sign in with Apple". `otpTestMode` true means the server returns the OTP in
`testModeCode`: only when `CUSTOMER_OTP_TEST_MODE=on` on a server marked
`LABOURA_SETUP=test` with pretend SMS (the server refuses to start with it on
anywhere else). The staff OTP test mode never turns it on. `referralLeads`:
the partners' "Send a lead" form (§7.3b) is switched on (`CUSTOMER_REFERRAL_LEADS=on`);
`workerLeftReports`: the businesses' "a worker left" report (§8.2, `CUSTOMER_WORKER_LEFT_REPORTS=on`).
`jobsAndPeople`: "Jobs for me", "People for my vacancy" and "Interested" (§24, the CEO's switch `app_jobs_and_people`); false or
absent means the feature is off.
`appPayments`: paying by UPI in the app (§25, the CEO's switch `app_upi_payment`); false or absent means the app makes no payment
request and shows no UPI link or QR code.
`pinNeedsCode` (25 Dec 2026): with `signInMode: "pin"`, a WhatsApp code comes once before the PIN is set, and "Forgot PIN" works by a
code (§3.1c, the CEO's switch `app_signup_code`); false or absent means no code is ever sent.
`smsCodes`: a code may be asked for by SMS (`channel: "sms"`); false while SMS is off on the
server (`SMS_PROVIDER_MODE=off`, production), when such a request answers `409 SMS_NOT_AVAILABLE`.
`support` (owner, 7 Dec 2026): "Contact Laboura" — `SUPPORT_PHONE` / `SUPPORT_EMAIL` on the server; each is `null` when
unset or when it does not look like a phone number (8–15 digits, optional leading `+`, spaces or dashes) or an email,
and the app then hides that way of contact.
`company` (10 Dec 2026): the registered company and its Grievance Officer, for the app's Privacy and Help
screens, receipts and the "Paid to" line. The CEO's Settings win; otherwise `COMPANY_LEGAL_NAME`, `COMPANY_CIN`,
`COMPANY_ADDRESS`, `COMPANY_GSTIN`, `GRIEVANCE_OFFICER_NAME`, `GRIEVANCE_OFFICER_PHONE`, `GRIEVANCE_OFFICER_EMAIL`.
Every field but `legalName` is `null` when not set, and the app hides it.
`codeSignIn`, `payToApply`, `blurredPhotos`, `stagedPermissions`, `appTerms`, `appCalls`, `appRequests` (2 Jan 2027): the parts of
the new app (§30), each its own switch; false or absent means that part is off.

---

## 3. Sign-in

Two ways in (decided 14 Nov, D2): mobile + OTP, or Google. Either creates the
account. **A verified mobile is required before any profile is registered or
linked.** Sessions last 90 days per phone, renewed on every refresh (C16).

### 3.1 Mobile + OTP

| Method and path | Auth | Status |
| --- | --- | --- |
| `POST /auth/otp/send` | none | A |
| `POST /auth/otp/verify` | none | A |

`POST /auth/otp/send`

```json
{ "phone": "9876543210", "requestId": "otp_… (only for a resend)", "humanCheckToken": "(only when asked)" }
```

→ `200`

```json
{ "requestId": "otp_ab12cd34_…", "resendAvailableAt": "…", "resendsLeft": 3, "testModeCode": "123456" }
```

Rules: +91 fixed, 10 digits. Resend after 30 seconds, at most 3 resends (Forms
rules). Abuse limits (proposal 7.6), each answering `429 OTP_LIMIT` with
`retryAfterSeconds`: per phone at most 5 codes an hour and 10 a day; per
internet address at most 200 codes an hour (many phones share a carrier address);
per installation at most 10 codes an hour; 5 wrong codes on one request end that
request (`OTP_EXPIRED`); 10 wrong codes for one phone from one installation, 50
for one address or 20 for one installation in an hour block further tries for an
hour (someone else's wrong codes never lock a person's own phone). A code tried
with a different phone, flow or installation is refused without counting
against that phone. With a real human-check provider, from the 4th code in an
hour for a phone or installation the answer is `403 HUMAN_CHECK_REQUIRED` until
the app sends a `humanCheckToken`. None exists yet, and since 28 Dec 2026 the
check is **not asked** while the only one is the mock (or a mode nothing
implements): the app had no check to show, so every phone was stopped at 3 codes
an hour. The limits above are what hold. Add a real CAPTCHA or Play Integrity /
App Attest check before the public launch. Above a
system-wide daily total (`CUSTOMER_OTP_DAILY_LIMIT`, default 3000) sending
pauses for new numbers (`503 OTP_PAUSED`) and an alert goes out; numbers that
already have an account keep getting codes, within their own limits. A send the
SMS provider could not make does not count against the limits. Codes the person
asks for themselves are sent at any hour, including 9 PM to 9 AM (owner rule:
OTPs are allowed in quiet hours). `testModeCode` appears only in customer OTP
test mode (§2). The live setup refuses to start with the mock human check.

`POST /auth/otp/verify`

```json
{
  "phone": "9876543210",
  "requestId": "otp_…",
  "code": "123456",
  "device": { "installationId": "uuid", "platform": "android", "appVersion": "1.0.0" },
  "language": "kn"
}
```

→ `200` the **session answer** (below). Wrong code: `400 OTP_INVALID` with
`attemptsLeft`.

### 3.1b Mobile + PIN (CUSTOMER_SIGNIN_MODE=pin, owner 10 Dec 2026)

While WhatsApp codes wait for Meta's approval the server runs in PIN mode: `GET /config` answers `signInMode: "pin"` (and `pinLength: 4`), every code route answers `409 SIGN_IN_BY_PIN`, and the app signs in with the mobile number and a 4-digit PIN. Switching back to codes is the setting alone (`otp`); the same app follows the config.

| Route | Body | Answer |
| --- | --- | --- |
| `POST /auth/pin/start` (public) | `{ phone }` | `{ state }`: `create_pin` (new number, or a staff reset window is open), `enter_pin`, `locked` (+ `lockedUntil`), `needs_help` (the number has profiles but no PIN: call Laboura) |
| `POST /auth/pin/set` (public) | `{ phone, pin, pinAgain?, device, language? }` | the session answer (§3.3). `400` weak PIN (`0000`, `1234`… field `pin`) or mismatch (field `pinAgain`); `409 PIN_ALREADY_SET`; `403 PIN_NEEDS_HELP`; `429 OTP_LIMIT` (`retryAfterSeconds`) after 10 new accounts an hour from one installation or 60 from one address (25 Dec 2026: nothing proves the number, so nobody may take many) |
| `POST /auth/pin/verify` (public) | `{ phone, pin, device }` | the session answer. `400 PIN_INVALID` (+ `attemptsLeft`; an unknown number gets the same answer); `429 PIN_LOCKED` (+ `lockedUntil`) |
| `POST /auth/step-up/pin` | `{ purpose, pin }` | `{ purpose, validUntil }`: the same step-up as §3.6, for deleting the account, confirming a vacancy, accepting updated terms and the rest |

Rules:
- The number is **not** proven: the account has `phoneVerified: false` and `pinSet: true`; records made in the app have `phoneVerified=false` (a business then goes to the Team Lead check), and records the office made with the same number are **never linked** by a PIN alone on a number nobody checked (see "Connect to the app" and "Linking later" below).
- **Linking later (28 Dec 2026):** `POST /auth/pin/verify` answers `linked` too. For an account whose number a code has proven, a record the office made since joins at that sign-in (`phone_match`). A number staff checked on a call (the 30-minute window) is linked when its PIN is set (`staff_confirmed`), and again when that kind is picked (`POST /me/signups`). A job seeker's or partner's link that was cut because the number was corrected is made again for the account that now proves the new number; a record active on another account is never moved. Only the record's own mobile (and a branch's contact number) links, never a WhatsApp or extra number.
- 5 wrong PINs lock the account: 15 minutes, then 1 hour, then 24 hours. Wrong PINs also count on the phone, address and installation limits used for codes.
- **Forgot PIN / an account from before PIN sign-in:** the person calls or WhatsApps Laboura. A Team Lead, Manager or the CEO checks it is them and calls `POST /customer-accounts/pin-reset` `{ phone, reason }` (staff route): a 30-minute window in which `create_pin` is offered; setting the PIN closes it and signs every other phone out. `404 PROFILE_NOT_FOUND` when no app account has the number; `409 NOT_ALLOWED` for a blocked account (no window opens). Audited with the reason.
- **Connect to the app (owner's call, 25 Dec 2026):** a person the office registered on a call sees a fresh, empty account until a Team Lead, Manager or the CEO checks on a call that the number is theirs and calls `POST /customer-accounts/connect-records` `{ phone, reason }` (staff route) → `{ accountId, allowedUntil, linked: [{ kind, code }] }`. It links the office's records with that number to the number's account (making the account when the person has not opened the app yet; `linkedVia: "staff_confirmed"`), **clears the account's PIN and signs every phone out** (whoever set that PIN was never checked), and opens the same 30-minute window in which `create_pin` is offered. After the window the number answers `needs_help` until staff open it again. `404` when the office has no unlinked record with the number (nothing changes); `409 NOT_ALLOWED` for a blocked or deleting account. Audited with the reason. Known and open until codes are back: on a number with no office record and no account, whoever sets the first PIN owns the account.
- **Staff screen for both routes: "App sign-in help"** (web, `screens/shared/App-SignInHelp`, `/app-sign-in-help` in each portal): Team Lead (a card on Records), Manager (menu, under App sign-ups) and CEO (a tab of Job Seekers), and a button on a person's or business's own page for those three roles that fills the number in. The staff member picks "Join a call record to the app" or "They forgot their PIN", ticks that they called the number and it is the person, writes how they checked, and confirms on the last 4 digits. The screen then says until when (India time) the person can set a new PIN and what to tell them. The whole number is not shown again once the request is sent, and no PIN is ever shown.
- Changing the mobile in the app answers `409 SIGN_IN_BY_PIN` (an agent changes it after a call).

### 3.1c A code once, then the PIN (switch `app_signup_code`, off by default; owner, 25 Dec 2026)

With `CUSTOMER_SIGNIN_MODE=pin` and the switch on, a WhatsApp code proves the number once. The person then makes the PIN, and every
later sign-in is number + PIN with no code. `RUNTIME_SWITCH_APP_SIGNUP_CODE=off` on the server forces it off. Off: §3.1b exactly as it stands.

| Route | Body | Answer |
| --- | --- | --- |
| `POST /auth/pin/start` | `{ phone }` | as in §3.1b, plus `codeNeeded: true` with `create_pin` (send a code first) and `resetByCode: true` with `enter_pin` and `locked` ("Forgot PIN" by code) |
| `POST /auth/pin/code/send` (public) | `{ phone, requestId?, channel?, humanCheckToken? }` | `{ requestId, resendAvailableAt, resendsLeft }`. `requestId` asks again for the same request (after 30 seconds, 3 times). `409 SIGN_IN_BY_PIN` (switch off), `409 CODE_NOT_DELIVERED` (WhatsApp did not take it), `403 PIN_NEEDS_HELP` (blocked), `403 HUMAN_CHECK_REQUIRED`, `429 OTP_LIMIT`, `503 OTP_PAUSED` |
| `POST /auth/pin/code/check` (public) | `{ phone, requestId, code }` | `{ checked: true, found? }`. `found`: the profiles this number opens, `[{ kind: "job_seeker"/"business"/"referral", name, work, area, photoUrl }]` (own ones and the ones the office made), `[]` when there is none, absent when it could not be read. Opens **no** session. `400 OTP_INVALID` (+ `attemptsLeft`), `400 OTP_EXPIRED`, `429 OTP_LIMIT` |
| `POST /auth/pin/set` | §3.1b + `otpRequestId` | the session answer, with `linked`. `403 PIN_CODE_NEEDED` with no checked code; `400 OTP_EXPIRED` when the code was used, is older than 5 minutes, or belongs to another number or installation |

Rules:
- **Who types a code:** a new number; an account with no PIN; an account whose number was never proven, also when it has a PIN (its old PIN answers `403 PIN_CODE_NEEDED` and a new one is set); and "Forgot PIN".
- A PIN set with a code gives `phoneVerified: true`, clears a lock, signs every other phone out, and links the records the office made with that number (`phone_match`), so nobody has to call. A record made on a call later joins at `POST /me/signups` (`409 PROFILE_EXISTS` with `profileId`). Records registered in the app then have `phoneVerified=true`.
- **No WhatsApp on the number:** staff check the person on a call and open the 30 minutes (`/customer-accounts/pin-reset`; with the switch on it also makes the account of a number the app has never seen). No code is asked for in that window or later: the number is kept as checked by staff (`CustomerIdentity.provider = staff_call`, never listed in `signInMethods`).
- **New phone, same number:** number + PIN, no code. **New number:** staff change it, as in §3.1b.
- Codes for anything else in the app (step-up, add or change a number) stay off in PIN mode.
- The limits are the ones of every customer code (§3.1). A human check is asked for only once a real provider exists.

### 3.2 Google

| Method and path | Auth | Status |
| --- | --- | --- |
| `POST /auth/google` | none | A |

```json
{ "idToken": "<Google ID token from the Google sign-in SDK>", "device": { "installationId": "uuid", "platform": "android", "appVersion": "1.0.0" }, "language": "en" }
```

The server checks the ID token's signature against Google's public keys, the
issuer (`accounts.google.com`), the audience (one of the Google client ids in
`GOOGLE_CLIENT_ID_ANDROID`, `GOOGLE_CLIENT_ID_IOS`, `GOOGLE_CLIENT_ID_WEB`), the
expiry and `email_verified`. It keeps Google's `sub`, the email and the name;
**never the Google picture**. → `200` session answer. If the Google account has
no verified mobile yet, `next` is `"add_phone"`.

`nonce` (both Google and Apple): when the app passes a nonce to the sign-in SDK,
send the same raw nonce here; the token's `nonce` must equal it or its SHA-256
(hex). **Apple:** the app sends one on every sign-in (21 Nov): it gives Apple the
SHA-256 of a fresh random value and sends the raw value here. **Google:** the app
cannot send one: the free Google sign-in library it uses
(`@react-native-google-signin/google-signin` 17, "Original" sign-in) has no
nonce option; only the paid "Universal" module does. So `GOOGLE_NONCE_REQUIRED`
must stay **off** (with it on, every Google sign-in from the app is refused).
The session is still tied to one installation (§1.3) and the token's audience,
issuer and expiry are checked.

### 3.2b Sign in with Apple (iPhone)

| Method and path | Auth | Status |
| --- | --- | --- |
| `POST /auth/apple` | none | A |

```json
{ "idToken": "<Apple identity token>", "nonce": "raw nonce", "name": "Name the app got from Apple the first time", "device": { "installationId": "uuid", "platform": "ios" }, "language": "en" }
```

Checked like Google: Apple's published keys, issuer `https://appleid.apple.com`,
audience = `APPLE_CLIENT_ID_IOS` (bundle id) or `APPLE_CLIENT_ID_WEB`, expiry,
nonce. **Off and refused (`503 APPLE_NOT_CONFIGURED`) until an Apple client id
is set**; `GET /config` says `appleSignIn`. Apple gives the name only once, to
the app, so the app passes it. As with Google, a mobile must be verified (§3.4)
before any profile.

### 3.3 The session answer

Returned by `otp/verify`, `google`, `phone/verify` (when the account changed) and `refresh`:

```json
{
  "accessToken": "eyJ…",
  "accessTokenExpiresIn": 900,
  "refreshToken": "opaque-random-string",
  "refreshTokenExpiresAt": "2027-02-26T06:00:00.000Z",
  "account": { "…": "same shape as GET /me" },
  "linked": [ { "profileId": "uuid", "kind": "job_seeker", "code": "JS-01234", "linkedVia": "phone_match" } ],
  "next": "choose_role"
}
```

- `refreshToken` is shown once. Keep it in secure storage (Expo SecureStore). The
  server keeps only its hash.
- `linked`: records an agent already made with this verified mobile, attached to
  the account just now (proposal 3.4). Empty when nothing new was linked. A PIN
  sign-in can carry it too (§3.1b, "Linking later").
- `next` tells the app where to go:

| next | When | Screen |
| --- | --- | --- |
| `add_phone` | Google account, no verified mobile | "Your mobile number" + OTP (§3.4) |
| `choose_role` | Verified mobile, no profile | Role picker: "I want a job" / "I need staff" / "I refer people and earn" |
| `choose_profile` | Two or more profiles | My profiles (profile chooser) |
| `home` | Exactly one profile | That profile's Home (`lastProfileId`) |

### 3.4 Adding the mobile to a Google account

| Method and path | Auth | Status |
| --- | --- | --- |
| `POST /auth/phone/send` | 🔒 | A |
| `POST /auth/phone/verify` | 🔒 | A |

`send` body `{ "phone": "9876543210", "requestId": "(resend only)" }`, answer as
`otp/send`. `verify` body `{ "phone": "…", "requestId": "…", "code": "…" }`.

- Mobile not used by any account: it becomes this account's verified mobile;
  records an agent made with it are linked. Answer: session answer with the
  **same** tokens fields omitted (`accessToken` etc. absent), `account`, `linked`, `next`.
- Mobile already belongs to another account (someone who signed in by mobile
  before) and **this** Google account has no profiles: the Google sign-in is
  joined to that account and this empty account is closed. Answer: a full
  session answer with **new tokens for the other account**; the app replaces its tokens.
- Both accounts have profiles: `409 PHONE_IN_USE` (an agent sorts it out).

### 3.5 Refresh, sign out

| Method and path | Auth | Status |
| --- | --- | --- |
| `POST /auth/refresh` | none (refresh token in body) | A |
| `POST /auth/sign-out` | 🔒 | A |

`POST /auth/refresh` `{ "refreshToken": "…" }` (with the same
`X-Laboura-Installation` as at sign-in: a refresh token works only on its own
phone) → session answer with a **new** refresh token (the old one stops
working). If two renewals race, the old token used again within 30 seconds on
the same phone gets a new access token with `"refreshToken": null` (keep the
refresh token the other renewal returned). Using an old refresh token later ends
that session (`401 CUSTOMER_REFRESH_INVALID`): it may have been stolen. Each
refresh moves the session's end to 90 days from now.

`POST /auth/sign-out` → `204`. Ends this session and removes this phone's push
token (no more notifications to it).

### 3.6 Fresh OTP for sensitive actions (step-up)

| Method and path | Auth | Status |
| --- | --- | --- |
| `POST /auth/step-up/send` | 🔒 | A |
| `POST /auth/step-up/verify` | 🔒 | A |

Sensitive actions always need a fresh OTP to the account's verified mobile
(proposal 3, point 5): `delete_account`, `payout_details`, `sign_agreement`,
`interview_result`, `confirm_vacancy`, `accept_terms` (re-consent, §7.4), `change_phone` (§21.2: the
code goes to the CURRENT number before a new number is set). Registering a profile (§5) also needs a
fresh OTP (purpose `register`), because the existing job seeker, business and
referral services require an OTP-verified mobile for every registration (guide,
Forms); for `register` the app sends the code in the registration body instead
of calling `verify`.

`send` `{ "purpose": "delete_account", "requestId": "(resend only)" }` →
`{ "requestId", "resendAvailableAt", "resendsLeft", "testModeCode"? }` (same
limits as sign-in). `verify` `{ "purpose": "delete_account", "requestId": "…", "code": "…" }`
→ `{ "purpose": "delete_account", "validUntil": "…" }`. The code is bound to
the action it was sent for (a `delete_account` code never confirms a vacancy)
and to this account and installation. The step-up is good for **5 minutes and
one action** of that purpose on this session. A sensitive route without it
answers `403 STEP_UP_REQUIRED` with `purpose`. `verify` refuses `register`.

---

## 4. Account and profiles

| Method and path | Auth | Status |
| --- | --- | --- |
| `GET /me` | 🔒 | **foundation** |
| `PATCH /me` | 🔒 | A |
| `PUT /me/last-profile` | 🔒 | A |
| `POST /me/signups` | 🔒 | A |

`GET /me` →

```json
{
  "id": "uuid",
  "phone": "+919876543210",
  "phoneVerified": true,
  "email": "name@gmail.com",
  "displayName": "Ravi Kumar",
  "language": "kn",
  "contactMeConsent": true,
  "status": "active",
  "signInMethods": ["google", "phone"],
  "lastProfileId": "uuid",
  "createdAt": "…",
  "profiles": [
    { "id": "uuid", "kind": "job_seeker", "role": "self", "code": "JS-01234", "title": "Ravi", "branchName": null },
    { "id": "uuid", "kind": "business", "role": "manager", "code": "BZ-00456", "title": "Sri Sai Bakery", "branchName": "Jayanagar" }
  ]
}
```

`status`: `active`, `deletion_requested`. `role`: `self` for job seeker and
partner profiles; `owner`, `manager`, `hr`, `supervisor` for business profiles.
A profile with `branchName` is limited to that branch.

`PATCH /me` `{ "language": "hi", "displayName": "…", "contactMe": true }` → `GET /me` shape.
`contactMe` is the tick "Laboura may call, SMS or WhatsApp me to help me finish
registering" (C7); turning it off stops sign-up help calls.

`PUT /me/last-profile` `{ "profileId": "uuid" }` → `204`. Remembers the profile
Home opens next time (proposal 3.3).

`GET /me/places?q=&lat=&lng=` 🔒 → `{ "places": [{ "name": "JP Nagar 8th Phase", "city": "Bengaluru", "latitude", "longitude" }] }`: up to 25
named areas across India for a typed word, nearest first when a point is sent. `GET /me/places/around?lat=&lng=` 🔒 →
`{ "areas": [{ "name", "km" }] }`: the areas within 20 km, so the distance page can say what each distance covers.
Area names and points © OpenStreetMap contributors, Open Database License 1.0 (https://www.openstreetmap.org/copyright);
the app says so on its privacy page.

`GET /me/form-options` 🔒 (A) — what the registration and vacancy forms show:

```json
{
  "languages": { "app": ["en"], "spokenSuggestions": ["Kannada", "Hindi", "…"] },
  "areas": [{ "name": "Jayanagar", "pincode": "560041", "latitude": 12.93, "longitude": 77.58 }],
  "trades": [{ "name": "Cook", "category": "Food & hotel", "alsoCalled": ["chef", "commis"], "marketSalaryMinPaise": 1800000, "marketSalaryMaxPaise": 2600000, "minimumWageLevel": "semi_skilled", "legalMinimumPaise": 2571400, "paidMaxPaise": 2200000, "fresherMaxPaise": 2000000, "experiencedMaxPaise": 3500000, "experiencedFromYears": 2 }],
  "legalMinimumWagePaise": { "unskilled": 2337600, "semi_skilled": 2571400, "skilled": 2828600, "highly_skilled": 3111400 },
  "legalMinimumWageEffectiveFrom": "2026-05-22", "salaryDaysPerMonth": 26, "adultMinimumAge": 18,
  "jobSeeker": { "bestTimeToCall": ["09-12", "12-15", "15-18", "18-21", "09-21"], "shiftPreferences": ["day", "night", "rotational", "any"], "jobTypes": ["full_time", "part_time", "live_in"], "salaryPeriods": ["monthly", "daily"], "maxTrades": 3 },
  "business": { "businessTypes": ["the grouped list's values (22 Nov), never household"], "businessTypeGroups": [{ "key": "food", "label": "Food & hospitality", "types": [{ "value": "restaurant", "label": "Restaurant" }, "…"] }, "…"], "businessTypeOtherMax": 80, "contactRoles": ["owner", "manager", "hr", "supervisor"], "employeeCountBands": ["…"], "yearsRunningBands": ["…"], "hiringFrequencies": ["…"] },
  "referral": { "types": ["individual", "business"], "individualRoles": ["auto_driver", "…"], "rewardPaise": 15000 },
  "vacancy": { "extras": ["…"], "interviewTypes": ["walk_in", "scheduled"], "salaryPeriods": ["monthly", "daily"] },
  "callbackTopics": ["signup", "…"]
}
```

`trades[].paidMaxPaise` (28 Dec 2026): the highest monthly maximum among the vacancies of that trade saved in the last
180 days (a daily wage counted per month; drafts, cancelled ones and store review shops left out), only when at least 2
such vacancies exist, else `null`. It is what was offered, not a promise of pay.

An unlisted trade ("Other") is checked against the unskilled minimum. The
salary hint under a trade is its market range; a job seeker's guarantee floor
is the lower of their minimum and the top of that range (guide).

`GET /me/profiles/:profileId/documents` 🔒 (A) — my signed papers:
`{ "consents": [{ "purpose", "noticeVersion", "language", "method", "grantedAt", "withdrawnAt" }], "documents": [{ "kind": "referral_terms" | "business_agreement", "title", "signedAt", "download": "documents/<kind>" }] }`.
`GET /me/profiles/:profileId/documents/:kind` returns the signed document as
HTML (`referral_terms`: the exact terms on the partner link that was completed,
so available once the partner finished their link; `business_agreement`: owner
only). `404 PROFILE_NOT_FOUND` when there is none. A branch manager's profile
lists no consents (they belong to the whole business). The ₹499 receipt link
is on the job seeker's Home in a later version.

`POST /me/signups` — the role picker and "+ Add another" (proposal 3.3). Starts
a sign-up of one kind and creates its tracker row at stage A (proposal 4.1).

```json
{ "kind": "job_seeker", "source": "store", "sourceDetail": "play_store", "referralCode": "RF-00012", "contactMe": true }
```

→ `201 { "signupId": "uuid", "kind": "job_seeker", "stage": "A", "withTeam": false }`.
`withTeam` (25 Dec 2026, PIN sign-in only): `true` when the team already registered this
number for this kind, so the form would be refused at its end. The app then shows "talk to
Laboura" instead of the form. Never whose record it is, its code or any detail: a PIN does
not prove the number. If an open
sign-up of that kind exists it is returned (`200`). If I already have that kind
of profile: `409 PROFILE_EXISTS` with `profileId`. Needs a verified mobile
(`403 PHONE_NOT_VERIFIED`). `source`: `store`, `referral_link`, `ad`, `organic`,
`agent_link`.

---

## 5. Self-registration

All three call the **existing** job seeker, business and referral services, so
the same validation, duplicate check, consent, minimum wage and 18+ rules apply
as on the agent's forms. The mobile is the account's verified mobile (never sent
in the body). `heardFrom` is always `laboura_app` (C3), or `referral_partner`
when a partner's `referralCode` is used; a `heardFrom` in the body is ignored. The record is created
with no registering agent (`registeredByStaffId` / `leadCreatedByStaffId` null),
labelled "Registered in the app" by the back office. Each moves the sign-up to stage B.

| Method and path | Auth | Status |
| --- | --- | --- |
| `POST /me/register/age-check` | 🔒 | A |
| `POST /me/register/job-seeker` | 🔒 | A |
| `POST /me/register/business` | 🔒 | A |
| `POST /me/register/referral` | 🔒 | A |

**Fresh OTP on every registration.** Before submitting a registration form the
app calls `POST /auth/step-up/send { "purpose": "register" }` (a code to the
account's own verified mobile) and sends the result in the form body:
`"otp": { "requestId": "otp_…", "code": "123456" }`. A wrong code answers
`400 OTP_INVALID`; an expired or already used one `400 OTP_EXPIRED`. The code is
used up by the registration (one code, one record), the same as on the agent's form.

**Jobs typed in a business sign-up** (`staffNeededRows`). With paid interviews on (`appInterviews`), they open right
after the sign-up and the answer says so: `"vacancies": { "opened": ["VC-00007"], "waiting": 1 }`. One that waits (pay
under the legal minimum needs the owner's tick) is a vacancy draft on Home, opened with the PIN as in 8. With it off,
they stay drafts for Laboura's team, as before.

### 5.1 Age first

`POST /me/register/age-check` `{ "dateOfBirth": "2004-05-17" }` → `200 { "adult": true }`
or `422 UNDER_18`. Nothing is stored (the guide: under 18 stops before anything
else is collected). The job seeker form sends the same date again and the server
checks it again.

### 5.2 Job seeker

`POST /me/register/job-seeker` — the fields of the agent's form (guide, "What is recorded"):

```json
{
  "name": "Ravi Kumar",
  "messageLanguage": "kn",
  "bestTimeToCall": "18-21",
  "dateOfBirth": "2004-05-17",
  "gender": "male",
  "locality": "Jayanagar",
  "pincode": "560041",
  "latitude": 12.93,
  "longitude": 77.58,
  "travelDistanceKm": 10,
  "trades": [{ "trade": "Cook", "yearsExperience": 3 }],
  "availableFrom": "2026-12-01",
  "lookingSince": "2026-11-01",
  "minSalary": 1800000,
  "maxSalary": 2200000,
  "salaryPeriod": "monthly",
  "shiftPreference": "day",
  "jobType": "full_time",
  "spokenLanguages": ["Kannada", "Hindi"],
  "heardFrom": "laboura_app",
  "referralCode": "RF-00012",
  "otp": { "requestId": "otp_…", "code": "123456" }
}
```

`minSalary` / `maxSalary` are paise. The agent form's optional fields (WhatsApp
number, preferred areas, qualification and so on) are not taken in v1; the
agent adds them on the first call. A `referralCode` sets `heardFrom` to
`referral_partner` and the partner as "referred by". → `201`

```json
{ "profileId": "uuid", "kind": "job_seeker", "code": "JS-01234", "status": "lead", "next": "registration_link" }
```

Errors: `422 UNDER_18`; `409 PROFILE_EXISTS` (the mobile already has a job
seeker record: it is linked instead and `profileId` returned); `400 VALIDATION_FAILED`;
`422 REFERRAL_SELF` / `REFERRAL_PAUSED`. Then the app opens the registration link (§6)
for consent, selfie, ID check and the ₹499.

### 5.3 Business (a lead)

The business becomes a **lead**, not a live business (guide: a business that
comes in is a lead until a field agent's verification visit; no candidate is
shown before the visit, the agreement and the Team Lead's approval).

```json
{
  "contactPersonName": "Lakshmi",
  "contactPersonRole": "owner",
  "name": "Sri Sai Bakery",
  "legalName": "…",
  "businessType": "bakery",
  "employeeCountBand": "1-5",
  "shopNumber": "12", "street": "…", "landmark": "…", "locality": "Jayanagar", "pincode": "560041",
  "latitude": 12.93, "longitude": 77.58,
  "openingTime": "08:00", "closingTime": "21:00", "workingDays": ["mon", "tue"],
  "gstNumber": "…", "licenceNumber": "…", "noDocuments": false,
  "billingEmail": "…",
  "staffNeededRows": [{ "trade": "Baker", "headcount": 1, "salaryMinPaise": 1800000, "salaryMaxPaise": 2200000, "shift": "day", "startDate": "2026-12-01" }],
  "heardFrom": "laboura_app",
  "referralCode": "RF-00012",
  "visitPreferredAt": "2026-11-29T05:30:00.000Z",
  "contactMe": true,
  "otp": { "requestId": "otp_…", "code": "123456" }
}
```

`contactPersonRole`: `owner`, `manager`, `hr`, `supervisor` (my profile role).
Households are hidden in v1 (C24). → `201`

```json
{ "profileId": "uuid", "kind": "business", "code": "BZ-00456", "verificationStatus": "lead", "next": "agreement" }
```

**Changed 8 Dec 2026.** `businessTypeOther` (string, up to 80 characters) is accepted and stored when `businessType` is `other`; with other staff rows it is required (the business service checks that). It is ignored for any other type.

**Changed 25 Nov (Master Guide rev 211, automatic business verification).** Two optional
fields are accepted: `runsFromHome` (boolean — the business runs from the owner's home, so
the second owner photo on the agreement page is the owner holding the FSSAI licence) and
`mapsLink` (a Google Maps link to the shop, one of the proofs; the server reads its pin).
Only a **household** (`businessType` `household` or `villa_gated_community`) still gets the
verification visit request at once (proposal 4.2): a `VisitAssignment` with purpose
`business_signup`, status `pending`, `requestedFor` = `visitPreferredAt` and
`signupTrackerId` set, with no field agent yet; **the back office (D) suggests and assigns
the field agent on that row and never creates a second one.** Every other business gets
**no visit request**: after it signs the agreement (owner selfie and shop photo taken on the
agreement page first, see §16) the automatic check verifies it, or sends it to a Team Lead
when something is missing; `visitPreferredAt` is then ignored. Branches, a visit, a selfie or a
household cannot be sent from the app (an agent adds branches; households wait, C24).
Errors: `409 PROFILE_EXISTS` (my mobile already has a business: linked);
`409 VALIDATION_FAILED` with the generic message "We couldn't finish this
sign-up in the app. Our team will call you to complete it." when a GST or
licence number is already on another business — the app never says so, or
which business (security AC-6); the sign-up gets a `needs_help` event for the
back office, and the app offers "Call me back"; `422 REFERRAL_UNUSABLE`;
`400 VALIDATION_FAILED`.

### 5.4 Referral partner

```json
{
  "name": "Manju",
  "type": "individual",
  "individualRole": "auto_driver",
  "partnerBusinessType": null, "partnerBusinessName": null,
  "whatsappPhone": "9876543210",
  "language": "kn",
  "locality": "Jayanagar", "pincode": "560041", "latitude": 12.93, "longitude": 77.58,
  "heardFrom": "laboura_app",
  "otp": { "requestId": "otp_…", "code": "123456" }
}
```

→ `201 { "profileId", "kind": "referral", "code": "RF-00034", "next": "registration_link" }`.
Then the partner link (§6) for terms and recording consent, selfie, ID check and UPI.

---

## 6. The person's own link (verification steps in the app)

The server issues a fresh link for the signed-in person; no SMS is sent. Since
21 Nov the app shows the verification steps in its **own screens**: it keeps
only the link's token (the last part of the URL) and calls the link page's own
public endpoints with it (`/registration/:token/...`,
`/referral-registration/:token/...`, `/consent/send-otp`, `/consent/submit`,
`/consent/:token`, `/payments/request/:payPageToken/...`, `/legal/documents/:key`),
exactly as the `/p/...` page does — so every check is the link page's (the
code bound to that link, live camera, the Aadhaar QR, the terms hash, the bank
confirming the payment). Documents and the e-Aadhaar PDF still open the page
itself in a secure browser sheet (proposal 10, question 4).

| Method and path | Auth | Status |
| --- | --- | --- |
| `POST /me/profiles/:profileId/links` | 🔒 | A |

```json
{ "purpose": "registration" }
```

| purpose | Profile | Opens | Notes |
| --- | --- | --- | --- |
| `registration` | job seeker | `/p/register/<token>` | consent → selfie → ID check → terms and ₹499. Does **not** switch off a link an agent sent by SMS: both resume the same steps |
| `referral_registration` | referral | `/p/partner/<token>` | terms and recording consent → selfie → ID check → UPI |
| `business_agreement` | business, role `owner` | `/p/agreement/<token>` | agreement signed by OTP. A non-owner: `403 NOT_ALLOWED` |
| `payout_details` | job seeker; business, role `owner` | `/p/payout/<token>` | where Laboura sends refunds: UPI ID or bank account, saved by a code to the number on record (3 Dec 2026). A partner: `400` (partners add it in their own steps) |

→ `201 { "url": "https://app.laboura.com/p/register/…", "purpose": "registration", "expiresAt": "…" }`.
No SMS is sent for a link issued to the app (the existing link services are
called with SMS off); the link records `issuedTo: customer:<accountId>`.
The steps (in the app or on the page) still ask for the OTP to the person's own
number, as today. When the person leaves the steps, the app reloads Home.

---

## 7. Home (status)

| Method and path | Auth | Status |
| --- | --- | --- |
| `GET /me/profiles/:profileId/home` | 🔒 | A |

The answer depends on the profile kind (`kind`).

### 7.1 Job seeker

```json
{
  "kind": "job_seeker",
  "code": "JS-01234",
  "firstName": "Ravi",
  "status": "active",
  "steps": { "phone": true, "profile": true, "consent": true, "selfie": true, "idCheck": true, "terms": true, "payment": true },
  "currentStep": "complete",
  "stopped": null,
  "idCheck": { "lastResult": "verified", "waitingForTeamLead": false, "partlyVerified": false, "anotherIdRequested": false },
  "payment": { "state": "confirmed", "amountPaise": 49900, "confirmedAt": "…" },
  "money": { "state": "full", "feePaise": 49900, "paidPaise": 49900, "leftPaise": 0, "paidAt": "…", "balanceRequest": null },
  "guarantee": { "active": true, "day": 12, "days": 30, "startedAt": "…", "endsAt": "…", "paidWaitingForId": false },
  "hits": { "count": 0, "max": 3 },
  "interview": null,
  "refund": { "state": "none", "dueOn": null, "paidAt": null, "reference": null },
  "nextAction": "wait_for_offer"
}
```

- `idCheck.lastResult`: `none`, `verified`, `pending` (another ID waits for a Team Lead's check by
  eye: `waitingForTeamLead` is true and `nextAction` is `wait_for_id_check`), `name_mismatch`,
  `under_18` (registration stops; a Manager can lift it), `photo_expired` (the photo of the ID card
  expired before the check: take a new one on the registration link), `failed`. There is no outside
  ID company, so no "service down" state.
- `idCheck.partlyVerified` (4 Dec 2026): `pending` because his Aadhaar is genuine (UIDAI's
  signature, 18+) but its name is written differently from the registered name; a Team Lead is
  checking it. The app says "Your Aadhaar is genuine. Our team is checking your name…"; the name on
  the Aadhaar is never sent here. `idCheck.anotherIdRequested`: the Team Lead asked him for another
  ID (PAN, driving licence or voter ID) meanwhile. The same two fields are on the registration
  link's status (`/registration/:token/status`).
- `money` (28 Dec 2026; job seeker Home only). **The app shows these figures and never works out an amount itself.**
  - `state`: `unpaid` (nothing received, or given back), `first` (the first payment of ₹99 is in, the balance is not),
    `full` (the whole fee is in).
  - `feePaise`: the registration fee. `paidPaise`: what was received for the current registration (0 when `unpaid`).
  - `leftPaise`: what is left after the first payment; 0 when `full` and also when `unpaid` (Home names no fee to
    someone who paid nothing).
  - `paidAt`: when the registration payment was confirmed, or `null`.
  - `balanceRequest`: `{ paymentId, amountPaise }` when staff have asked for the balance and it is still open, else
    `null`. It is the same payment as the row in `GET .../payments` `due[]`, paid on the same pay page.
- `payment.state`: `not_started`, `pending`, `confirming` ("Paid, confirming" until the
  bank credit is matched), `failed`, `confirmed`.
- **Order (Master Guide rev 211, 25 Nov): Consent → Selfie → Payment → ID check.**
  `currentStep` goes `consent` → `selfie` → `payment` → `id_check` → `complete`; payment no
  longer waits for the ID check (an ID check done before payment still counts).
- **The 30 days start when he is paid AND his ID is verified** (Aadhaar QR passed, or another
  ID approved by a Team Lead, Manager or the CEO): the later of the two. Paid with no passed ID
  check, `status` is `paid_waiting_id` and `guarantee.paidWaitingForId` is true: not matched, no
  offers, no hits, `guarantee.active` false, `startedAt` / `endsAt` / `day` null. Show
  "Your 30 days start only after your government ID is verified. Until then your registration is
  paused." and lead him to the ID check (`nextAction` `open_registration_link`, or
  `wait_for_id_check` while another ID waits for a Team Lead).
- `guarantee.startedAt` is that start (`JobSeeker.guaranteeStartsAt`, no longer the payment);
  `guarantee.day` counts from it, 1 to 30 (null before it). `endsAt` = start + 30 days.
- The payment notification (`payment_confirmed`) now reads "Your receipt is in Laboura. Your
  {days}-day guarantee runs from when your ID is verified."
- Account deletion: `guaranteeRunning` is also true while he is `paid_waiting_id` (his ₹499 can
  still come back on request; deleting gives that up).
- `interview`: `null` until an interview is **booked**. Then
  `{ "at": "…", "businessName": "…", "address": "…", "latitude": …, "longitude": …, "replyBy": "…", "state": "booked" }`.
  **The business name and address never appear before an interview is booked**
  (no-bypass rule). `interviewType` (7 Dec 2026): `'in_person' | 'phone' | null` — see "Interview type" below.
- **Interview type** (owner, 7 Dec 2026; `customer-interview-type.ts`), on the job seeker Home `interview`, every
  interview entry of `/journey` (§23) and every business interview card (Home `interviews[]`, vacancy page
  `interviews.upcoming/past[]`, §22): from `Interview.interviewType` — `phone` and `in_shop_call` (the call from the
  shop is the interview) → `phone`; `at_shop`, `walk_in`, `laboura_office` → `in_person`; an older booking with no
  type → `in_person` when the vacancy is walk-in, else `null` (not known; the app shows no type).
- `refund.state`: `none`, `not_owed`, `due` (`dueOn` set), `with_finance`, `paid`
  (`paidAt`, `reference` = UPI reference). Status only; refunds are released by a person.
- `nextAction`: `open_registration_link`, `wait_for_id_check`, `pay`, `wait_for_payment_confirmation`,
  `wait_for_offer`, `reply_to_offer`, `go_to_interview`, `pay_again` (after 3 hits), `none`.

### 7.2 Business

```json
{
  "kind": "business",
  "code": "BZ-00456",
  "name": "Sri Sai Bakery",
  "role": "owner",
  "branch": null,
  "verificationStatus": "lead",
  "tracker": { "phoneVerified": true, "agreement": false, "visitBooked": true, "visitDone": false, "approved": false, "verified": false },
  "visit": { "state": "booked", "requestedFor": "…", "agentFirstName": "Suresh" },
  "vacancies": [
    { "code": "VC-00078", "trade": "Baker", "headcount": 1, "status": "open", "belowLegalMinimum": false, "interviewsUpcoming": 0, "placements": 0 }
  ],
  "paused": false,  // paused by Laboura (25 Dec 2026): no candidates until staff resume it; the reason is never sent
  "drafts": [ { "id": "uuid", "trade": "Helper", "headcount": 2, "salaryMinPaise": 1500000, "salaryMaxPaise": 1800000, "salaryPeriod": "monthly", "updatedAt": "…" } ],
  "counts": { "interviewsUpcoming": 0, "placements": 0, "workersPlaced": 0 },
  "nextAction": "sign_agreement"
}
```

A branch manager sees only that branch's vacancies, drafts and counts, and
`tracker.agreement` only as true/false. **No candidate is listed here in v1**, and
never a phone number. `nextAction`: `sign_agreement`, `wait_for_visit`,
`wait_for_approval`, `add_vacancy`, `none` (25 Nov: `wait_for_visit` only for households; a
signed business that is not verified yet answers `wait_for_approval`). `counts.workersPlaced`: workers whose
fee is paid (working now, or due to join); the app shows "Report a worker left"
when it is above 0 (§8.2).

### 7.3 Referral partner

```json
{
  "kind": "referral",
  "code": "RF-00034",
  "firstName": "Manju",
  "paused": false,
  "steps": { "terms": true, "selfie": true, "idCheck": true, "upi": true },
  "share": {
    "link": "https://app.laboura.com/p/ref/k3v9q2m8xa",
    "qrText": "https://app.laboura.com/p/ref/k3v9q2m8xa",
    "whatsappText": "…"
  },
  "referred": [ { "firstName": "Ravi", "stage": "joined", "since": "…" } ],
  "money": {
    "rewardPaise": 15000,
    "duePaise": 15000, "approvedPaise": 0, "paidPaise": 30000, "yearTotalPaise": 30000,
    "statement": [ { "amountPaise": 15000, "status": "paid", "date": "…", "upiReference": "…" } ]
  },
  "nextAction": "share_link"
}
```

- `referred`: **first name and stage only** (`registered`, `paid`, `interview`, `joined`).
  Never a phone number, surname or workplace (decided, question 18).
- `money`: `rewardPaise` per referred person who **joins** (the CEO's setting,
  `PricingPolicy.referralPayoutPaise`: ₹150 from 28 Nov, was ₹200; a payout already
  made keeps its own amount in `statement`); a payout statement, not an invoice. Business referrals are listed without an amount (not decided).
- `paused`: true when the CEO has paused the partner: new referrals are refused;
  earned money is still paid.
- `share.link` is the partner's personal share link page, `PUBLIC_APP_URL` + `/p/ref/<slug>`
  (21 Nov, rev 202: a random 10-character slug made on first use, never the RF code; the
  page is built in `web/`, see §15). `qrText` is what the app turns into a QR code;
  `whatsappText` still carries the RF code for people who use the app.

### 7.3b Referral partner: send a lead (21 Nov)

| Method and path | Auth | Status |
| --- | --- | --- |
| `GET /me/profiles/:profileId/referral-leads` | 🔒 | A |
| `POST /me/profiles/:profileId/referral-leads` | 🔒 | A |

Master Guide, 21 Nov: referral partners get a submit-a-lead form in the app.
A lead is someone who wants a job, or a business that needs staff, who agreed
to be called by Laboura. **It is not a registration:** the call team calls, and
if the person registers, "referred by" is this partner (`referralCode`). The
reward does not change: `rewardPaise` (₹150) only when a referred candidate joins a job.

**Switched off until the office software picks leads up** (a call list):
`CUSTOMER_REFERRAL_LEADS=on` on the server turns it on; `GET /config` says
`referralLeads`; while off, `POST` answers `501 NOT_IMPLEMENTED`.

`POST` body `{ "name": "Manju Nath", "phone": "9876543210", "personAgreed": true, "kind": "job_seeker" | "business", "area": "BTM Layout" }`.
**Name and mobile are enough** (Agastya, 21 Nov: our team calls them); `kind` and `area` are optional.
**No daily limit** (Agastya, 21 Nov).
→ `201 { "leadId": "uuid", "stage": "with_team" }`. The same number from the same
partner again → `200` with that lead. The answer never says whether Laboura
already knew the number (no oracle, AC-6). `area`, when given, must be one of
the managed areas (`GET /me/form-options`); `personAgreed` must be `true`; not
the partner's own number; no phone or ID number in the name. A lead stays with
Laboura when the referral partner deletes their account (`accountId` set to null). `400 VALIDATION_FAILED` with `field`; `403 REFERRAL_PAUSED`;
`403 NOT_ALLOWED` (`reason: registration_unfinished`) until the partner finished
registering (terms, selfie, ID check, UPI — the same steps the app shows).

`GET` → `{ "open": true, "leads": [ { "id": "uuid", "firstName": "Manju", "kind": "job_seeker", "stage": "with_team", "sentAt": "…" } ] }`.
`firstName` is a person's first name, or a business lead's whole name; `kind` is null when not given.
`stage`: `with_team` (new or being called), `registered`, `closed` (not
interested, already with Laboura, or closed for any other reason — the
partner is not told which). Never the phone.

**For the office session (not in the customer folders):** put `status = 'new'`
leads on the call team's lists (like missed calls, oldest first); when the
person registers, fill "referred by" from `referralCode` and set
`status = 'registered'`, `subjectType`, `subjectId`; otherwise `contacted`,
`not_interested` or `closed`. Then switch `CUSTOMER_REFERRAL_LEADS` on.

**Done (21 Nov, Builder D, §15):** the WhatsApp sweep (every 2 minutes) picks every
`new` lead up into the office's partner lead list (`ReferralLead`, `customerLeadId`),
assigns it like a missed call (the partner's own agent if on shift, else the
on-shift agent with the fewest open items), sets `contacted` when an agent has it,
and on closing sets `registered` (+ `subjectType` / `subjectId`), `not_interested`
or `closed`. The agent's Register button fills "referred by" with the partner.
`CUSTOMER_REFERRAL_LEADS` can be switched on once this is deployed.

### 7.4 Terms, re-consent and suspension (legal documents, Master Guide rev 176)

| Method and path | Auth | Status |
| --- | --- | --- |
| `GET /me/profiles/:profileId/legal?lang=kn` | 🔒 | A |
| `POST /me/profiles/:profileId/legal/accept` | 🔒 + step-up `accept_terms` | A |
| `GET /me/profiles/:profileId/permissions` | 🔒 | A |
| `POST /me/profiles/:profileId/permissions/:purpose` `{ "given": false }` | 🔒 + step-up `permissions` | A |

Every home answer (§7.1–7.3) carries
`"legal": { "documentKey": "job_seeker_terms", "currentVersion": "1.1", "acceptedVersion": "1.1" | null, "needsReconsent": false }`.
When `needsReconsent` is true the app shows the blocking "We've updated our
terms" screen before anything else. A business's branch manager is never
blocked (only the owner signs); a business owner signs the new agreement on
its `business_agreement` link (§6), so `accept` answers `409 NOT_ALLOWED` for a
business.

`GET …/legal` → `{ "status": { …as above, "noticeVersion", "currentNoticeVersion" }, "document": { "key", "version", "language", "title", "summary": ["…"], "summaryHtml", "bodyHtml", "hash", "noticeVersion", "consents": [{ "purpose", "required", "title", "description", "withdrawal" }] } }`.
Show the "In short" (`summary`) first and the full text behind "Read the full
terms"; the ticks are itemised and never pre-ticked.

`GET …/permissions` (job seekers) → `{ "permissions": [{ "purpose": "job_matching", "title", "description", "withdrawal", "required": true, "given": true, "givenAt" }] }`.
`POST …/permissions/:purpose` takes one back or gives it again and answers the same list. Taking back `job_matching` or
`call_recording` pauses the profile; giving every needed one again starts it again. The same answer twice asks for no PIN.

`POST …/legal/accept` `{ "purposes": ["job_matching", …], "language": "kn", "textHash": "(document.hash)" }`
after a step-up for `accept_terms` → `{ "success": true, "version": "1.1" }`.
Every required purpose must be ticked (`400` otherwise). The server records the
acceptance (version, language, the exact text's hash) and grants the consents
under notice 1.2. `textHash` is required (`400` without it). A `textHash` that is not the text the server would record
(Settings or the version changed while the person read it) answers `400`: load
the document again. Promotions left unticked withdraws an earlier "yes" to
promotions. Only someone who already did the first consent step can re-consent
(`400` otherwise); a second Accept on the current version answers
`{ "success": true, "alreadyAccepted": true }`.

A suspended business (D6) also gets
`"suspension": { "until": "…" | null, "permanent": false, "reason": "…" }` on
its home: show the banner; no new vacancies, candidates or interviews while it
lasts. `GET /me` carries `grievanceContact` (the Grievance Officer line for
the Privacy screen, in the account's language; "to be added after
registration" until the CEO fills it in Settings).

---

## 8. Business: vacancy drafts

| Method and path | Auth | Status |
| --- | --- | --- |
| `POST /me/profiles/:profileId/vacancy-drafts` | 🔒 | A |
| `PATCH /me/profiles/:profileId/vacancy-drafts/:draftId` | 🔒 | A |
| `DELETE /me/profiles/:profileId/vacancy-drafts/:draftId` | 🔒 | A |
| `POST /me/profiles/:profileId/vacancy-drafts/:draftId/confirm` | 🔒 + step-up `confirm_vacancy` | A |

Body: `{ "form": { … the agent's vacancy form: tradeSkill, headcount, salaryMinPaise, salaryMaxPaise, salaryPeriod, shift, workingHours, weeklyOff, startDate, branchId?, … } }`.
→ `{ "id": "uuid", "status": "draft", "form": { … }, "warnings": { "belowLegalMinimum": true, "legalMinimumPaise": 2340000 } }`.

`confirm` `{ "ownerToldMinimumWage": true }` → `201 { "vacancy": { "code": "VC-00079", "status": "open" } }`.
Confirmed by a fresh OTP on the contact person's verified mobile (C8); below the
legal minimum it needs the tick (`409 BELOW_MINIMUM_WAGE_TICK_REQUIRED` otherwise).
The vacancy still waits for the verification visit before any candidate is shown.
A branch manager can only use their own branch. At most 20 open drafts per
account (`409 LIMIT_REACHED`). `confirm` checks the form, the minimum-wage tick
and that the caller is the vacancy's contact person **before** using up the
fresh OTP; if anything fails after that, the half-made vacancy is cancelled and
the draft stays a draft. Consent given on a link opened from the app is
recorded with method `in_app`.

### 8.1 The business's shifts (17 Nov, Master Guide rev 193)

| Method and path | Auth |
| --- | --- |
| `GET /me/profiles/:profileId/shifts` | 🔒 |
| `POST /me/profiles/:profileId/shifts` | 🔒 |
| `PATCH /me/profiles/:profileId/shifts/:shiftId` | 🔒 |
| `DELETE /me/profiles/:profileId/shifts/:shiftId` | 🔒 → `204` |

The owner's own business only. Body `{ "name": "Morning", "startTime": "07:00", "endTime": "15:00" }`
(IST, 24-hour; an end before the start runs past midnight) → `{ id, name, startTime, endTime, label: "Morning 7:00 AM–3:00 PM", category: "day" | "night" }`;
`GET` → `{ "shifts": [ … ] }`. Errors: `400 VALIDATION_FAILED` with `field` (and `fields`), `409 VALIDATION_FAILED` (`field: "name"`, a shift
with that name exists), `409 LIMIT_REACHED` (12 shifts), `404 VALIDATION_FAILED` (`field: "shiftId"`). A vacancy draft's form takes
`businessShiftId` (one of these shifts); the posted vacancy keeps the shift's label and times even if the shift is later changed or removed.

---

### 8.2 A worker left (21 Nov)

| Method and path | Auth | Status |
| --- | --- | --- |
| `GET /me/profiles/:profileId/workers` | 🔒 | A |
| `POST /me/profiles/:profileId/workers/:placementId/left` | 🔒 | A |

Master Guide, customer app (14 Nov): a business may report a worker leaving in
the app; claims still go to the Team Lead. **This is a report, not the
replacement claim.** The claim needs an answered, recorded call with the owner,
so staff still file it (`POST /placements/:id/claims`, unchanged). The report
saves when the business told Laboura and makes its own "Call me back" request
(topic `worker_left`, note `PL-…: worker left on <day>`, for this business
profile) so the call team gets a call task at once (§10). Only an *open*
`worker_left` request of the same profile is reused; never an older request of
the account (an `assigned` one is never closed again, and it may be about
another profile).

**Switched off until the office software uses the reports:**
`CUSTOMER_WORKER_LEFT_REPORTS=on` turns it on; `GET /config` says
`workerLeftReports`; `GET` answers `open`; while off, `POST` answers
`501 NOT_IMPLEMENTED` and the app hides "Report a worker left". Reason: until the
office counts the report's time, a claim filed later by staff would be counted
from the filing, and a report made on day 6 and filed on day 8 would be turned
down as late for good.

`GET` → the business's paid workers (placement `active`, or `confirmed` = paid but
not joined yet), a branch profile only its branch's:

```json
{
  "open": true,
  "reasons": { "covered": ["resigned", "absconded_3_days", "…"], "notCovered": ["business_closed", "…"], "neverJoined": ["never_joined"] },
  "reportWithinDays": 7,
  "windowDays": 60,
  "workers": [
    { "placementId": "uuid", "placementCode": "PL-00012", "workerFirstName": "Ravi", "trade": "Cook",
      "joinedOn": "2026-11-01", "joiningOn": "2026-11-01", "neverJoined": false,
      "guaranteeLastDay": "2026-12-31", "leftOnEarliest": "2026-11-01", "leftOnLatest": "2026-11-21",
      "state": "can_report" }
  ],
  "reports": [
    { "id": "uuid", "placementCode": "PL-00012", "workerFirstName": "Ravi", "workerLeftOn": "2026-11-19",
      "reason": "resigned", "status": "open", "claimDecision": null, "reportedAt": "…" }
  ]
}
```

`state`: `can_report`, `reported` (an open report waits for the call team),
`claim_open` (a claim waits for the Team Lead), `not_again` (an earlier claim
was turned down and the staff refile rule, `claim-refile.ts`, does not let a
call agent file it again), `guarantee_over` (more than 7 days after the
guarantee's last day — staff check the leaving day against the window, then the
7-day rule), `not_started` (due to join later), `no_guarantee` (the
₹499 first hire without the guarantee — no free replacement, `guaranteeLastDay`
null; the business can add the guarantee on the first-hire screen while the
worker is in the job). The reasons are the staff form's
closed list (`placement/claim-reasons.ts`): covered and not covered, or only
`never_joined` for a paid worker who never came (D2). First name only, never a
phone number or money.

`POST` body `{ "workerLeftOn": "2026-11-19", "reason": "resigned", "note": "optional, 200 characters, no ID or phone numbers" }`
→ `201 { "reportId": "uuid", "status": "open", "reportedAt": "…" }`, or `200` with the open
report when one is already waiting (one open report per worker, also a partial
unique index). The day must be from the worker's own joining day to today and not
after the guarantee's last day, as the staff claim checks it. `404 PROFILE_NOT_FOUND`
for a worker that is not this business's (or this branch's), not paid for, or not
found; `409 NOT_ALLOWED` with `reason` `no_guarantee`, `claim_open`, `not_again`, `not_started` or `guarantee_over`;
`400 VALIDATION_FAILED` with `field`. No fresh OTP: it only asks for a call.

Deleting the account keeps the report (`accountId` set to null): it is the record of when the business told Laboura.

**For the office session (not in the customer folders):** show open reports and
the topic and note of a `worker_left` callback on the call task; when the claim
is filed from a report, set `CustomerWorkerLeftReport.status = 'claim_filed'`
and `claimId` (or `closed` + `closedAt`); count the report's `createdAt` as the day the
business told Laboura (7-day rule). Then switch `CUSTOMER_WORKER_LEFT_REPORTS` on.

## 9. Inbox, push token and settings (Agent C)

| Method and path | Auth | Status |
| --- | --- | --- |
| `GET /me/inbox?cursor=&limit=` | 🔒 | C (built) |
| `POST /me/inbox/:messageId/read` | 🔒 | C (built) |
| `POST /me/inbox/read-all` | 🔒 | C (built) |
| `PUT /me/device` | 🔒 | C (built) |
| `DELETE /me/device/push-token` | 🔒 | C (built) |
| `GET /me/notification-settings` | 🔒 | C (built) |
| `PUT /me/notification-settings` | 🔒 | C (built) |

`GET /me/inbox` → `{ "items": [Message], "nextCursor": "…" | null, "unreadCount": 3 }`, newest first, `limit` 1 to 50 (default 20). `cursor` is the `nextCursor` of the previous page (opaque).
The inbox holds account-level messages and messages about profiles that are
still mine: a profile revoked (number corrected, record anonymised, link
removed) takes its messages with it, and `unreadCount` counts only what is listed.

```json
{
  "id": "uuid", "profileId": "uuid", "kind": "payment_confirmed", "category": "service", "priority": "normal",
  "title": "…", "body": "…", "deepLink": "/home", "data": {}, "createdAt": "…", "readAt": null
}
```

Wording is in the account's language (`kn`, `hi`, `en`). Lock-screen text never
carries private details (proposal 5.4): no business name, address, phone number,
rupee amount or reason; the app shows those after sign-in. `read` / `read-all` → `204`.
Someone else's message id (or one that does not exist) answers
`404 MESSAGE_NOT_FOUND`, the same in both cases.

`PUT /me/device` — called after sign-in and whenever the push token or
permission changes:

```json
{ "installationId": "uuid", "platform": "android", "appVersion": "1.0.0", "pushToken": "ExponentPushToken[…]", "pushPermission": "granted" }
```

→ `204`. It always saves onto the phone this sign-in belongs to: `installationId`
may be left out, and if sent it must be that phone's (else `400 VALIDATION_FAILED`,
`field: "installationId"`); a session with no phone answers `400 INSTALLATION_REQUIRED`.
`platform`: `android`, `ios`, `web`. `pushPermission`: `granted`,
`denied`, `undetermined`. `pushToken` must be an Expo push token
(`ExponentPushToken[…]` or `ExpoPushToken[…]`) or null; anything else is
`400 VALIDATION_FAILED` with `field`. One push token belongs to one account at a
time: it moves here from another account only when that was this same app
installation or that phone is no longer signed in; a token on another account's
signed-in phone answers `409 PUSH_TOKEN_IN_USE`. An account keeps push tokens on at
most 5 phones (saving a 6th drops the one seen longest ago). Pushes go only to
phones with a live sign-in, and never to an account being deleted or blocked (its
phones' tokens are dropped, the requesting phone's too). `pushToken: null` or
`DELETE /me/device/push-token` stops push to this phone (the session's phone, or
the `X-Laboura-Installation` one). Tokens Expo reports as `DeviceNotRegistered`
(app uninstalled) are removed by the server.

**What a push carries** (`data` of the notification): `messageId`, `kind`,
`category`, `deepLink`, `profileId` (never the server's internal keys). A referral
push says "Someone you referred …" on the lock screen; the first name is only in
the inbox copy. The app opens `deepLink` (only `/home`,
`/inbox`, `/settings`, `/help`; anything else opens the inbox), switches to
`profileId` if it is one of mine, and marks `messageId` read. Android channels:
`service`, `job-updates`, `promotions`.

`GET /me/notification-settings` →
`{ "service": true, "jobUpdates": false, "promotions": false, "quietStart": "21:00", "quietEnd": "09:00", "dailyCap": 3, "serviceLocked": true }`.
`PUT` `{ "service": true, "jobUpdates": true, "promotions": false }` (any of the three) → same shape.
`service: false` while a guarantee is running (a job seeker's 30 days, or a
business placement that is confirmed or active) → `409 SERVICE_LOCKED`. A value
that is not `true`/`false` → `400 VALIDATION_FAILED`. Quiet hours and the daily
cap are fixed in v1 (9 PM to 9 AM IST, 3 non-urgent pushes a day). The switches
start from the consents already given (job seeker `job_updates`, `promotions`).

Consent rows (Q22): **promotions** is kept in step both ways (on = granted with
method `in_app` for every record the account acts for; off = withdrawn).
**Job updates on** grants the job seeker's `job_updates` consent if it is not
given. **Job updates off only stops app job alerts**: `job_updates` is one of the
consents given at registration, and the guide lets it be withdrawn only on an
answered, recorded call with an agent, so the app never withdraws it (change from
the earlier line "C keeps the job_updates consent in step", made in this PR).

### 9.1 Server side: `notify` (for other modules)

`src/modules/customer-notification/` exports `CustomerNotificationService`:

```ts
notify(target, kind, vars?, { urgent?, promotional?, selfAction?, dedupeKey?, data? })
notifySafely(...)   // same, never throws (for calls from other services)
```

- `target`: `{ accountId, profileId? }`, `{ jobSeekerId }`, `{ referralId }` or
  `{ businessId, branchId? }` (without `branchId`: owner-level people only; with
  it: those plus that branch's managers). Money events (`fee_paid`,
  `refund_approved`, `refund_paid`) reach business owners with no branch limit
  only. A record with no app account gets nothing, and neither does a profile
  that is no longer the account's (`CustomerScopeService.stillMine`: number
  corrected or record anonymised).
- `kind`: one of the events below; `vars` fills its placeholders (a missing one throws).
- It writes the `CustomerInboxMessage` (in the account's language), a `MessageLog`
  row (channel `push`, or `in_app` when there is no push; `subjectType`
  `customer_account`, `relatedType`/`relatedId` = the record), and leaves the push
  to the background worker (`src/jobs/customer-push.job.ts`, every minute plus a
  "send now" kick). **A push or in-app message is never a contact attempt** and
  never counts toward a hit (C17): no `ContactAttempt` is written and the log's
  subject is never the job seeker.
- Rules: quiet hours 9 PM to 9 AM IST: everything waits until 9 AM, urgent
  pushes included, except sign-in codes (SMS, never through here) and
  `selfAction` receipts for something the person just did, which go at once
  (Q21). `selfAction: true` is honoured only for receipt events and only when the
  event reaches exactly one account; the payment hooks pass it only for a card
  payment the gateway confirmed (a credit matched by the bank feed or Finance
  waits for 9 AM). At most 3 non-urgent pushes a day per account (urgent ones and
  receipts never count, also when they go out at 9 AM; counted under a
  per-account database lock, so two rounds at once cannot exceed it); over the
  cap the message stays in the inbox without a push. Service off = inbox only,
  except while a guarantee runs (Service is on then, even if it was switched off
  before). `job_updates` and `promotions` events (or `promotional: true`) only with
  the switch on **and** the matching consent for every record the message is
  about, whatever its kind (an account with no record gets none). The worker
  checks the account, the profile, the switch and the consent again before
  sending; a message whose profile or consent is gone is cancelled (not pushed,
  not listed).
- `CustomerNotificationHooks` turns existing events into notifications (payment
  confirmed, fee paid, refund/payout approved and paid, offer, interview
  result, visit booked, business approved, vacancy confirmed).

Events (`kind`, placeholders, category; all `service` unless said):

| kind | for | placeholders | notes |
| --- | --- | --- | --- |
| `signup_reminder` | all | `stepsLeft` | sent by the sign-up tracker (D) |
| `id_check_approved`, `id_check_retry` | job seeker, partner | | |
| `payment_confirmed` | job seeker | `days` | receipt (card payment: at once, not capped) |
| `fee_paid` | business | | receipt; owners only |
| `replacement_cancelled` | business | | the salary difference was not paid in time, so the replacement was cancelled (rev 178); owners only |
| `job_match` | job seeker | | `job_updates` |
| `interest_from_business` | job seeker | | `job_updates`; §24 |
| `interest_from_job_seeker` | business | | §24 |
| `interest_both` | job seeker, business | | §24 |
| `meeting_match` | job seeker, business | | §26 |
| `meeting_waiting` | job seeker | `hours` | §26 |
| `meeting_fixed` | job seeker, business | | §26 |
| `meeting_not_taken` | business | | §26 |
| `meeting_needs_times` | business | | §26 |
| `interview_booked` | job seeker | `hours` | urgent |
| `interview_cancelled` | job seeker, business | | urgent; the business was suspended, so its upcoming interview is off |
| `selection_cancelled` | job seeker | | the replacement he was selected for was cancelled (also by SMS) |
| `interview_reminder_tomorrow`, `interview_reminder_soon` | job seeker, business | | |
| `interview_selected` | job seeker | | sent once when the result "selected" is saved, whoever recorded it; says the team will call, promises nothing |
| `interview_not_selected` | job seeker | | sent once when "not selected" is saved, only while he is `active` (still in matching); never the reason. A no-show sends neither |
| `offer_check` | job seeker | | "Did they offer you?" |
| `joining_confirmed`, `joining_moved`, `joining_day_check` | job seeker, business | | |
| `hit_recorded` | job seeker | | |
| `guarantee_countdown` | job seeker, business | `daysLeft` | |
| `refund_approved`, `refund_paid` | job seeker, business | | business: owners only |
| `visit_booked` | business | `agentFirstName`, `when` | |
| `business_approved` | business | | |
| `vacancy_confirmed` | business | `vacancyCode` | |
| `candidates_shared` | business | | |
| `interview_result_due` | business | | |
| `selected_pay_fee` | business | `hours` | urgent |
| `claim_decided`, `replacement_found` | business | | |
| `referral_registered`, `referral_paid`, `referral_joined` | partner | `firstName` | first name in the inbox only; the push says "Someone you referred" |
| `payout_approved`, `payout_paid` | partner | | |
| `promotion` | all | | `promotions` |

---

## 10. Call me back

| Method and path | Auth | Status |
| --- | --- | --- |
| `POST /me/callback-requests` | 🔒 | A |
| `GET /me/callback-requests` | 🔒 | A |

```json
{ "profileId": "uuid", "topic": "signup", "note": "UPI failed", "preferredFrom": "18:00", "preferredTo": "21:00" }
```

`topic`: `signup`, `payment`, `interview`, `refund`, `payout`, `vacancy`, `profile_change` ("Ask us to change" a
locked detail, §21; the note names the fields, never their values; the call agent's list shows "Change of details"), `other`
(and `worker_left`, made only by "a worker left", §8.2 — not sent by the app here).
Times are IST inside 09:00 to 21:00. → `201 { "id": "uuid", "status": "open", "createdAt": "…" }`.
One open request per account (a `worker_left` one does not count): a second answers `200` with the open one.
*Known gap (21 Nov, office side):* nothing moves a request from `assigned` to `done` when its call task is done, so after one "Call me back" a person can never ask again; asked of the office session. `note`
is short (200 characters) and must not carry ID numbers. The back office (D)
turns it into a call task (CallTask kind `callback`, or `signup_help` during a sign-up).
`GET` lists my last 10 with `status` (`open`, `assigned`, `done`, `cancelled`).

---

## 11. Delete my account

| Method and path | Auth | Status |
| --- | --- | --- |
| `GET /me/deletion` | 🔒 | A |
| `POST /me/deletion` | 🔒 + step-up `delete_account` (or a fresh Google / Apple sign-in, see below) | A |
| `POST /me/deletion/cancel` | 🔒 | A |
| `POST /me/deletion/now` | 🔒 + the same proof as `POST /me/deletion` | A |

`GET /me/deletion` → what to show before confirming:

```json
{
  "guaranteeRunning": true, "endsRefund": true,
  "refundOwed": false, "completesAfterRefund": false,
  "warningRequired": true,
  "proof": "otp",
  "keptByLaw": ["payments", "invoices", "refunds", "payouts"],
  "openRequest": null,
  "canDeleteNow": true,
  "blockers": []
}
```

`canDeleteNow` is `true` when nothing is in the way (and the back office has not already started on a request).
`blockers` is `[{ "code": "…", "profileKind": "job_seeker" | "business" | "referral" }]`, codes only:
`refund_owed`, `refund_pending`, `refund_check_failed`, `money_pending`, `open_interview`, `live_placement`,
`open_vacancy`, `open_claim`, `bypass_flag`, `staff_member` (works for a business, not its owner),
`shared_business` (other people use the business in the app). A running guarantee is not a blocker: it needs the tick.

### Delete now (28 Dec 2026)

`POST /me/deletion/now` `{ "reason": "…", "refundLossAcknowledged": true, "proof": { … } }` (all optional except as below)

| Answer | When |
| --- | --- |
| `200 { "status": "done", "keptByLaw": ["payments", "invoices", "refunds", "payouts"] }` | Erased and the account closed. Every session has ended, this one too: sign the app out |
| `202 { "status": "in_progress" }` | It stopped part-way, or the back office had already started: the team finishes it |
| `409 DELETE_BLOCKED` with `blockers` | Something is in the way. The PIN / code proof is **not** used up. Offer `POST /me/deletion` (the request) |
| `409 GUARANTEE_WARNING_REQUIRED` with `guaranteeRunning`, `refundOwed` | The guarantee is running: show the warning, send `refundLossAcknowledged: true`. Proof not used up |
| `403 STEP_UP_REQUIRED` | No fresh `delete_account` step-up (PIN or code), or no fresh Google / Apple proof |

It runs the same checks, the same erase (`AnonymisationService`), the same register rows (DR-, logged and closed by
the software, staff id `system`) and the same closing of the account as the desk (§11.1). Payments, invoices,
refunds, payouts, permission and terms records, the audit log and permanent bans stay. A waiting `requested` request
is taken over, not doubled. The CEO gets one bell with no name. Audit: `customer.deletion_requested` (`atOnce`),
`customer.deletion_records_erased`, `customer.deletion_done` (`by: "self"`).

`POST /me/deletion` `{ "reason": "…", "refundLossAcknowledged": true, "proof": { "provider": "google", "idToken": "…", "nonce": "…" } }` →
`201 { "id": "uuid", "status": "requested", "createdAt": "…", "completesAfterRefund": false }`.

- **Proof**: an account with a verified mobile uses a step-up OTP
  (`delete_account`). A Google- or Apple-only account (`proof` is `google` or
  `apple` in `GET`) has no mobile: it signs in again with the same Google or
  Apple account and sends that fresh ID token (issued in the last 10 minutes) as
  `proof`.
- **Warning** (`warningRequired`) when a job seeker's 30-day guarantee is
  running — deleting is the same as withdrawing consent after paying and **ends
  the refund** (decided, question 20) — or when a refund is owed and not yet
  paid: **the owed refund is still paid, and the account is deleted only after
  it is paid** (`completesAfterRefund`; rule for now, the owner may change it).
  Without `refundLossAcknowledged: true` the answer is `409 GUARANTEE_WARNING_REQUIRED`,
  before any proof is used up.
- The account becomes `deletion_requested`. Other phones are signed out and
  their push tokens removed; this phone stays signed in to see or cancel the
  request. While it is pending the account cannot issue links, write or confirm
  vacancy drafts, start sign-ups or be opened on a new phone (`409 DELETION_PENDING`).
- `POST /me/deletion/cancel` → `200 { "id", "status": "cancelled" }` while the
  back office has not started (`status` still `requested`).
- The back office works it like a data request (erasure), keeping payments and
  invoices for the years the law requires, anonymises the profiles, and **removes
  the account's phone identity** (`CustomerIdentity` provider `phone`) so the
  number can sign up again as a new person.
- A second request while one is open: `409 DELETION_PENDING`.

### 11.1 The staff side (25 Dec 2026)

`customer-deletion-desk.service.ts` / `.controller.ts`, staff routes (never `/customer-api`), **CEO only**, like the
register of data requests. Screen: Consent & privacy (C-Privacy), card "Delete my account requests from the app".
The desk handles what "Delete now" (above) could not: something in the way, staff of a business, or a deletion that stopped part-way. On the desk a person presses every step.

| Method and path | What it does |
| --- | --- |
| `GET /data-requests/app-deletions` | The open requests, oldest first: who asked (name, mobile), each record's code and name, what they asked, age in days, the refund flags when they asked and now, the DR- codes, and what stands in the way |
| `POST /data-requests/app-deletions/:id/start` | `requested` → `in_progress` (the person can no longer cancel). Logs an erasure request (DR-) for each of the person's records through `DataRequestService`, or takes the one already open; the first is `dataRequestId`. An account with no record has no DR- (the register names a person by code) |
| `POST /data-requests/app-deletions/:id/erase` | Anonymises every record with `AnonymisationService`, the same erase as `POST /job-seekers/:id/erase` and `/businesses/:id/erase`; a referral partner's record too. All checks run first, so it erases all of them or none |
| `POST /data-requests/app-deletions/:id/close` | `{ "outcome": "done" \| "refused", "outcomeNote": "…" }` (note required, no phone or ID numbers); closes the DR- rows with the same outcome |

- **Done** is refused (`409`, with the reason) until every record is erased (here or from its own erase route) and no
  refund is owed. It then sets the account to `deleted` with its mobile, email, name and PIN removed, removes its
  sign-in identities, ends every session (`deleted`), removes push tokens, ends the profile links, and sets `accountId`
  to null on "a worker left" reports and partners' leads. Payments, invoices, refunds and payouts stay.
- **Refused** gives the account back (`active`), as after a cancel. It is not possible once a record is erased. The app
  is not told by itself: somebody calls the person.
- **Erase** is refused (`409`) while: a refund is owed; the guarantee runs and the person did not accept losing it; the
  anonymise service refuses (open claim, bypass flag, unpaid money); an interview or vacancy is open. It is also refused
  where **no rule exists yet** (the owner decides): a live placement, a business that other people use in the app, and a
  person who only works for a business in the app.
- Audit: `customer.deletion_started`, `customer.deletion_records_erased`, `customer.deletion_done`,
  `customer.deletion_refused` (codes and statuses only, never the note), beside `data_request.*` and
  `dpdp.erasure_requested`.

---

## 12. Tables (for the back office and notifications)

All in `prisma/schema.prisma` (foundation migration `20261128000000_customer_app_foundation`),
every one with row level security on.

| Table | What it holds | Written by |
| --- | --- | --- |
| `CustomerAccount` | One signed-in person: verified mobile, Google email, language, contact-me tick, status | A |
| `CustomerIdentity` | Sign-in methods: `phone` (+91 mobile) or `google` (Google `sub`) | A |
| `CustomerProfile` | Which job seeker / business (+ branch) / partner an account acts for, as what | A |
| `CustomerSession` | 90-day sessions per phone; refresh token hash; step-up time | A |
| `CustomerDevice` | Installation, platform, app version, Expo push token | A (create on sign-in), C (push token) |
| `CustomerOtpAttempt` | OTP sends and wrong codes, hashed, for abuse limits; also refused referral codes and openings of the list of people (§24), by account | A |
| `MatchInterest` | "Interested" (§24): one row per job seeker and vacancy, with an opaque `ref`; no name or number. Migration `20270119000100_match_interest` | the app (§24); staff's answer to the follow-up task sets `booked` or `closed` |
| `SignupTracker` | One app sign-up: stage A to done, source, contact consent, assignee, outcome | A creates it (stage A) and sets the record and stage B on registration; **D owns everything after** (later stages read from the records, assignment, timing, tasks, closing). D's job picks up trackers whose `nextActionAt` is null |
| `VisitAssignment` (existing) | Business sign-up visit request | A creates the `business_signup` row at registration; D suggests and assigns |
| `SignupTrackerEvent` | History of a sign-up | A (stage A/B), D (all else) |
| `CustomerInboxMessage` | Inbox and push copies | C |
| `CustomerNotificationSetting` | The three switches, quiet hours, cap | C |
| `CustomerDeletionRequest` | Delete-my-account requests | A creates; the CEO handles them on C-Privacy (§11.1) |
| `CustomerCallbackRequest` | Call me back | A creates; D turns into call tasks |
| `CustomerVacancyDraft` | Vacancies a business writes before confirming by OTP | A |
| `CustomerWorkerLeftReport` | "A worker left" reports from businesses (§8.2), migration `20261204100000_customer_worker_left_reports` | A creates; the office session links the claim (`status`, `claimId`) |
| `CustomerReferralLead` | Leads sent by referral partners (§7.3b), migration `20261204200000_customer_referral_leads` | A creates; the office session calls them and sets `status`, `subjectType`, `subjectId` |

Changes to existing tables and values:

- `Staff.spokenLanguages` (text list): languages a staff member speaks with customers (C5).
- `CallTask.kind` value `signup_help`; `CallTask.signupTrackerId` (C4).
- `VisitAssignment.purpose` value `business_signup`; `VisitAssignment.requestedFor`
  (time the owner picked) and `VisitAssignment.signupTrackerId`.
- `heardFrom` value `laboura_app` on job seekers, businesses and referral partners (C3).
- `MessageLog.channel` values `push` and `in_app` (C17).
- `PricingPolicy` (CEO settings) gains the sign-up tracker timing, nullable with
  defaults and database range checks (migration `20261128000400_signup_tracker_settings`):
  `signupFirstReminderMinutes` (30), `signupSecondReminderMinutes` (240),
  `signupBusinessCallMinutes` (240), `signupPaymentStopWorkingMinutes` (120),
  `signupMaxCallTries` (3), `signupCallTryDays` (3), `signupReengageDays` (30),
  `signupAreaClusterMin` (3), `signupStuckHours` (24). A new pricing version keeps
  them and refuses values out of range. Not yet on the CEO's Pricing & policy
  screen (`web/`, outside Agent A's folders).
- `JobSeeker_heardFrom_check` allows `laboura_app` (migration `20261128000200_heard_from_laboura_app`).
  Businesses and referral partners have no database check on `heardFrom`.

Shared constants: `src/common/customer-auth/customer-app.constants.ts`.

**Profiles stay tied to the mobile.** A profile linked by phone, or
self-registered, is revoked (`CustomerProfile.status = revoked`) as soon as the
record's mobile no longer equals the account's verified mobile (an agent
corrected it) or the record is anonymised. Only `Business.phone` (the
OTP-verified contact) links a business; an "additional contact" number links
nothing; a branch's contact person links that branch only.

**Edit rights on app sign-ups (for D).** A record self-registered in the app has
no registering agent. The edit policy (`src/common/edit-policy`) lets only the
agent in `SignupTracker.assignedStaffId` edit it, plus that agent's Team Lead
(any Team Lead while nobody is assigned) and management. D's Team Lead
registration check and stuck-registration lists should use the same field (the
tracker assignee and their team) for app sign-ups.

---

## 13. Settings on the server

| Variable | Where | What |
| --- | --- | --- |
| `CUSTOMER_JWT_SECRET` | render.yaml (generated) | Key for customer tokens, 32+ characters, different from `JWT_SECRET`. If unset (local, tests), one is derived from `JWT_SECRET` |
| `GOOGLE_CLIENT_ID_ANDROID`, `GOOGLE_CLIENT_ID_IOS`, `GOOGLE_CLIENT_ID_WEB` | render.yaml, `sync: false` | OAuth client ids from the Firebase / Google Cloud project. None set: Google sign-in is off |
| `CUSTOMER_ACCESS_TOKEN_MINUTES` | optional | Access token life, 1 to 60, default 15 |
| `CUSTOMER_PUSH_PROVIDER_MODE` | render.yaml (web and worker), render.free.yaml | `mock` (default: logs instead of sending) or `real` (Expo's push service) |
| `EXPO_ACCESS_TOKEN` | render.yaml, `sync: false` (worker copies it) | Optional: only if "enhanced push security" is on in the Expo account |
| `CUSTOMER_WORKER_LEFT_REPORTS` | optional (Render → Environment) | `on` switches on the businesses' "a worker left" report (§8.2). Off by default until the office software uses the reports |
| `CUSTOMER_REFERRAL_LEADS` | optional (Render → Environment) | `on` switches on the partners' "Send a lead" form (§7.3b). Off by default until the office software picks leads up |

---

## 14. Back office: the sign-up tracker (Agent D)

Code: `src/modules/signup-tracker/`. The customer app module imports
`SignupTrackerModule` and calls `SignupTrackerService`. Every method re-reads the
records, so calling it twice is harmless; without a call the tracker job
(`src/jobs/signup-tracker.job.ts`, every 5 minutes, job name `sweep-signup-tracker` on the shared `laboura-jobs` queue) finds the sign-up anyway
(trackers whose `nextActionAt` is null or due).

| Method | Call it when |
| --- | --- |
| `onSignupChanged(trackerId)` | After creating a tracker (stage A), after a registration sets its record and stage B, after any step finished in the app |
| `onSubjectChanged(subjectType, subjectId)` | When only the record is known (a link page step finished) |
| `onCallbackRequested(requestId)` | After `POST /me/callback-requests`: becomes a `signup_help` call task during an open sign-up (topic `signup`), else `callback`. Stays `open` when no record exists yet or nobody is on shift; the job retries |
| `requestSeekerVisit(trackerId, note?)` | A job seeker stuck at the ID step asks for an agent to come (question 11). Recorded as a tracker event `visit_request`; the Team Lead sees it |

What D does with each sign-up (one run at a time per sign-up: Postgres advisory lock; tries and reminders are claimed with conditional updates):

- **Stage** is read from the records (`signup-stage.ts`): job seeker consent → selfie
  → terms and ₹499 (D) → paid, waiting for ID (E) → paid and ID verified (done; rev 211:
  the agent's credit counts then); business agreement →
  visit booked → visit done (`pending_tl_check`) → `verified`; partner terms →
  selfie and ID → UPI added → UPI verified. Moving forward resets the reminders
  and call tries (a new stop) and reopens a closed sign-up.
- **Timing** (`signup-plan.ts`, `signup-timing.ts`): reminders 30 min and 4 h after
  stopping (one for a business), checked against quiet hours (9 PM–9 AM) when sent;
  a call task the next working morning, after 2 working hours when a job seeker
  stopped at payment (stage E), or 4 h after a business stopped; 3 tries on 3 working
  days, then closed `no_response` onto the monthly re-engagement list (push/in-app
  nudge every 30 days, out of quiet hours, at most 3). Working days skip
  `weeklyOffDays` and the Holiday table; calls are only handed out inside calling
  hours ∩ shift ∩ the person's window. Every processed sign-up gets a later
  `nextActionAt` (never overdue forever).
- **Contact-me tick**: the account's `contactMeConsent` is the truth (the tracker's
  copy only when there is no account). Without it, or before a record exists: push
  and in-app reminders only, no calls, open sign-up help tasks cancelled, and the
  sign-up is closed when the tries window ends. An account that is deleted, blocked
  or asked to be deleted stops everything (`gave_up`, no re-engagement). "Not
  interested" on any answered call: `gave_up`, never nudged again.
- **Reminders** go through the token `SIGNUP_REMINDER_SENDER`
  (`signup-reminder.port.ts`). Agent C: provide and export it from
  `CustomerNotificationModule` (`{ provide: SIGNUP_REMINDER_SENDER, useExisting: CustomerNotificationService }`)
  and implement `sendSignupReminder({ accountId, profileId, trackerId, profileKind, stage, reminder: 1 | 2 | 'reengage', missing, dedupeKey })`.
  Until then each reminder is recorded as an event `reminder_due` ("not sent: sender
  not connected") and `remindersSent` is not increased.
- **Assignment** (`signup-assignment.ts`): existing agent (assigned before,
  registered the record, or last answered call) → on shift (open attendance day;
  an owner account counts while signed in) → speaks the person's language
  (`Staff.spokenLanguages`) → fewest open `signup_help` tasks, ties to whoever got one
  least recently. A Team Lead's or Manager's move sticks: later tries go to the chosen
  agent and wait for them. Creates `CallTask { kind: 'signup_help', signupTrackerId }`.
  An unanswered sign-up help call gets no automatic retry or no-answer WhatsApp.
- **Business visit**: Agent A creates the `business_signup` VisitAssignment. D never
  creates another: it moves the business `lead → pending_visit` and suggests the
  nearest available field agent on that row. Who confirms: a business with an owner
  (lead created by / account agent) — that team's Team Lead; no owner — the Team Lead
  of the suggested field agent; neither — Managers and the CEO (owner rule). The field
  agent sent is always the Team Lead's own (`OwnTeam`). Route:
  `POST /signup-tracker/visit-requests/:id/assign`. `business_signup` is treated as the
  verification visit everywhere (owner OTP, photo, GPS, Team Lead check).
- **Credit** (question 13): finished without help → `outcome: 'self'`, no agent. With
  the assigned call agent's answered call of at least 60 seconds
  (`ASSISTED_CALL_MIN_SECONDS`) after the assignment and before the payment
  (business: verification), and the assignment before the payment → `assisted`,
  counted in that call agent's "candidates activated" (`signup-credit.ts`; never for
  owner accounts). GPS visits give no assisted credit (a field agent's visit is not
  the call agent's, and no field agent metric counts assisted sign-ups).
- **Team scope** (owner rule): a sign-up belongs to the team of its assigned agent,
  or, with no agent yet, of whoever registered the record. Team Leads see and move
  only their own team's; sign-ups with neither belong to no team and are given out by
  Managers and the CEO.

Office routes (staff realm, `/signup-tracker/...`):

| Route | Roles | What |
| --- | --- | --- |
| `GET team-lead?days=` | Team Lead | Own team's open sign-ups, funnel, overdue, unassigned, job seeker visit requests, area tasks, re-engagement list |
| `GET manager?days=` | Manager | Counts and funnels only (no names, phones or money), plus open sign-ups no team holds |
| `GET ceo?days=&kind=&stage=&outcome=` | CEO | Funnels by stage, kind, area and source; the list; timing settings in force |
| `POST :id/reassign { staffId, reason? }` | Team Lead (own team), Manager (own tree), CEO | Moves the sign-up and its open call task |
| `POST visit-requests/:assignmentId/assign { assignedStaffId }` | Team Lead (own field agents), Manager (own tree), CEO | Confirms or changes the field agent on a `business_signup` visit request (the business routes' team check cannot place an app sign-up, which has no agent yet). T-Visits uses it for those rows |
| `GET app-labels?type=&ids=` | office roles (Team Leads: own team's records only) | `{ [id]: { registeredInApp, hasApp, pushOn } }` for the "Registered in the app" label |
| `GET staff-languages`, `PUT staff-languages/:staffId { languages }` | CEO | Languages each staff member speaks |

Settings: the timing numbers are read from `PricingPolicy` fields named
`signupFirstReminderMinutes`, `signupSecondReminderMinutes`, `signupBusinessCallMinutes`,
`signupPaymentStopWorkingMinutes`, `signupMaxCallTries`, `signupCallTryDays`,
`signupReengageDays`, `signupAreaClusterMin`, `signupStuckHours` when those columns
exist, else the confirmed defaults (`signup-settings.ts`). The columns are not in the
schema yet (prisma/ belongs to Agent A).

---

## 15. Referral partner: personal share link (21 Nov, Master Guide rev 202) — for the customer-app session

> **For the customer-app session (Builder D, 21 Nov):** nothing here changes the
> partner's reward (₹150 when the referred person joins, the CEO's setting) or any other rule.
> "Send a lead" stays your route (§7.3b); the office now picks those leads up.

Every partner has a **personal share link and QR**: `https://app.laboura.com/p/ref/<slug>`
(the slug is random, 10 characters, made on first use; never the RF code, so nobody can
walk through partners by counting). It is what Home's `share.link` / `share.qrText` now
return (§7.3), so the app needs no change. A person who opens it on the web leaves their
name and their own mobile (checked by a code sent from that page), says whether they want
a job or staff, and the lead goes to the same office list as the app's leads (assigned
like a missed call); registering them fills "referred by" with the partner. The partner
gets a WhatsApp (SMS as fallback) "We received the lead you sent (<first name>)".

### 15.1 `GET /customer-api/v1/me/profiles/:profileId/referral/share-link`

Optional (Home already carries the link): the partner's own referral profile only
(another person's profile is `404 PROFILE_NOT_FOUND`, a job seeker or business profile
`400 PROFILE_KIND_MISMATCH`).

```json
{ "code": "RF-00007", "url": "https://app.laboura.com/p/ref/k7m4q2pxab", "qrSvg": "<svg …>", "paused": false }
```

Render `qrSvg` as an image (e.g. a `data:image/svg+xml` URI), never as markup. While
`paused` is true the link page answers "This link is not active".

### 15.2 Web link page (built)

`/p/ref/<slug>` is a public page in the office web app (`web/src/screens/public/P-ReferralLink`);
its API is `GET /referral-links/:slug`, `POST /referral-links/:slug/send-code { phone }`,
`POST /referral-links/:slug/leads { name, phone, lookingFor: job|staff, area?, consent: true, requestId, code }`
(always `{ received: true }`, no oracle; at most 30 leads and 60 codes a day per link,
the usual public-page code limits per number). The app does not need these.

## 25 Nov changes (Master Guide rev 211: job seeker order)

Server endpoints the app uses changed; the app (`customer/`) itself is not changed here.

- **Order: Consent → Selfie → Payment → ID check.** The job seeker home's `currentStep`, `steps`
  and `nextAction` follow it (section 7.1). The registration link pages do the same.
- **New status `paid_waiting_id`** ("Paid, waiting for ID"): paid, no ID check passed. Not active
  (no matching, offers or hits); `guarantee.paidWaitingForId: true`, `guarantee.active: false`.
- **`guarantee.startedAt` / `endsAt` / `day`** count from when he is paid AND ID-verified (the later
  of the two), not from the payment.
- **Legal:** job seeker terms **v1.4** (15 Dec 2026: the joining reward clause is gone and later clauses are renumbered; anyone on 1.3 or older accepts again) and consent notice **1.3**. `GET /legal/documents/job_seeker_terms`
  also returns `consentNotice` ("Your 30 days start only after your government ID is verified. Until
  then your registration is paused."): show it above the ticks. Anyone who accepted 1.1, 1.2 or 1.3 / notice 1.2
  gets the usual `RECONSENT_REQUIRED` re-consent.
- **Messages** (WhatsApp first, SMS backup): `details_saved_pay_next`, `payment_received_id_left`,
  `guarantee_started`, `id_check_failed_refund`, `id_check_reminder` (at most 3, one a day, 9 AM–9 PM).
  `registration_done` is no longer sent to job seekers.
- **Refund before a passed ID check** (under 18, or an ID that could not be verified): full ₹499,
  only when he contacts Laboura and asks (staff record it); the app's `refund.state` shows it as
  `with_finance` / `paid` like any refund. A forged or altered ID gets no refund.

## 16. Automatic business verification (changed 25 Nov, Master Guide rev 211)

What changed on the server for the app (no app change is required):

- **Agreement page (`/p/agreement/<token>`, the same link the app opens).** Before signing,
  the page asks for the owner's live selfie and a live photo of the shop's name board (home
  business: the owner holding the FSSAI licence), camera only, with the phone's location on
  the shop photo: `POST /consent/:token/owner-photo` (multipart `photo`, `kind` = `selfie` |
  `shop`, `captureSource=live_camera`, `latitude`, `longitude`, `accuracyMeters` or
  `locationStatus=refused`). `GET /consent/:token` now carries
  `ownerPhotos: { selfie, shop, shopKind }`; `POST /consent/submit` answers
  `400 OWNER_PHOTOS_REQUIRED` until both photos exist.
- **Business agreement version 1.2** (clauses 3.2–3.4). A business that signed 1.1 is asked to
  sign 1.2 like any re-consent (`needsReconsent` on Home).
- **Verification.** Right after signing, the business is verified automatically (no visit)
  when every condition holds, else it waits for a Team Lead (`verificationStatus`
  `pending_tl_check`). Home's `nextAction` follows (above).
- **Vacancies.** A vacancy with a salary more than 1.5 times its trade's usual top, or more
  than 5 openings, goes to `status: "pending_tl_check"` after the owner confirms it (instead
  of `open`) until a Team Lead approves it (`open`) or rejects it (`cancelled`). The app shows
  any status it does not know as text.
- **Interviews.** The candidate page "Did they offer you the job?" may also ask "Was the shop
  real, at this address, and was the job as described?" (`askShopCheck` on
  `GET /interviews/check/:token`, `shopAnswer` on `POST /interviews/check/:token`). A "No"
  pauses the business (the existing paused state).

## 17. WhatsApp first, SMS as backup (25 Nov, Master Guide rev 211) — for the customer-app session

What changed on the server (no endpoint was removed or renamed; the app needs no change to keep working):

- **Codes go on WhatsApp first.** While the server's WhatsApp is live (`WHATSAPP_PROVIDER_MODE=meta`), every code the app asks for (`POST /auth/otp/send`, add-mobile, fresh-OTP / step-up sends) goes as a WhatsApp Authentication message (copy-code button); SMS is the backup (sent at once if WhatsApp refuses it or later reports it failed). The `requestId` stays the same for the whole request; either code (WhatsApp or SMS) is accepted, with the same 5 minutes, 5 wrong tries, 30-second resend wait and 3 resends. Request ids of WhatsApp codes start `wa_otp_`; treat `requestId` as opaque as before.
- **New optional body field `channel` on every code send:** `"sms"` asks for the code by SMS instead ("Send by SMS"). The guide wants the code screen to offer **"Send by SMS" 30 seconds after a code went** (with Resend): send the same body as a resend (`requestId` of the open request) plus `"channel": "sms"`. Any other value is ignored on the customer routes. Example: `{ "phone": "9876543210", "requestId": "wa_otp_…", "channel": "sms" }`.
- **Test-mode code:** `testModeCode` is now also returned while WhatsApp is live, as long as the OTP and SMS vendors are still mock (customer OTP test mode rules otherwise unchanged).
- **Messages to the person** (receipts, invoices, interview booked / offer check, joining confirmed, payout-details link and so on) now go on WhatsApp first with SMS as backup; interview offers and "we tried to call you" still go on both. The in-app inbox and pushes are unchanged.
- The SMS link pages (`/p/...`) that the app opens or shares accept the same optional `channel: "sms"` on their "Send code" calls (`POST /consent/send-otp`, `/registration/payment/:token/send-otp`, `/interviews/result/:token/otp`, `/vacancy-confirm/:token/send-otp`, `/referral-links/:slug/send-code`, `/payout-accounts/send-otp`).

## 18. The ₹499 first hire (owner, 1–2 Dec 2026)

A business's own first hire. Anyone on the business may look; only its owner (not a manager, HR, supervisor or branch contact, 403 `NOT_ALLOWED`) chooses the plan, pays or adds the guarantee, and not while the account is being deleted (409 `DELETION_PENDING`). Only the caller's own business profile (`CustomerScopeService.profile(…, 'business')`); the rules, money and UPI requests are `FirstHireService`'s (`src/modules/first-hire/`), recorded with actor `customer:<accountId>`. Errors: a refusal from the rules is `409 NOT_ALLOWED` (for example an older agreement, already paid), a bad input `400 VALIDATION_FAILED` (for example "sign the agreement first"), with the server's message.

| Route | Body | Answer |
| --- | --- | --- |
| `GET /me/profiles/:profileId/first-hire` | — | the status below |
| `POST /me/profiles/:profileId/first-hire/plan` | `{ plan: 'starter' \| 'guarantee' }` | the status; refused once the first person is selected |
| `POST /me/profiles/:profileId/first-hire/pay` | — | the status with `payment.upiUri` and `payment.qrSvg`; a request still waiting for the bank is shown again, never a second one |
| `POST /me/profiles/:profileId/first-hire/add-guarantee` | — | the status with `firstPlacement.upgradePayment` (15% + GST less the ₹499) while the worker is still in the job |

Status: `businessCode`, `required` (agreement 1.3+ signed), `agreementSigned`, `agreementVersion`, `plan`, `planLocked`, `firstHireFeePaise`, `laterHireFeePercent`, `gstPercent`, `paid`, `paidAt`, `paidOutside`, `payment` (`code`, `status`, `amountPaise`, and `upiUri`/`qrSvg` while pending), `refund` (`days`, `turnDowns`, `after`), `guarantee` (`windowDays`, `freeReplacements`, `searchDays`, from Settings), `firstPlacement` (`code`, `status`, `plan`, `upgradedAt`, `canUpgrade`, `cannotUpgradeReason`, `upgradeDuePaise`, `upgradePayment`). No internal business id.

App: Business Home shows "As per company policy, your first hire is ₹499" until paid; the screen `/first-hire` has the two choices (₹499: one suitable person, no replacement, no refund once given, refunded if no one is selected in time; 15%: ID-verified person, 2 free replacements in 60 days, refund if no replacement in 15 days, the ₹499 counts toward the fee), the UPI QR and "Add the guarantee". After signing the agreement the app goes to it. No police check is offered for now.

## 19. "Welcome back: shall we use the same details?" (owner, 2 Dec 2026)

`GET /me/profiles/:profileId/reuse-details` → `{ kind, name, area, pincode, latitude, longitude, businessName }` from one of the caller's own profiles (a business's owner name only to its owner). The app's flow: language → welcome cards (Find a job / Hire staff / Refer and earn) → mobile + OTP → a new number opens that sign-up; a number that already has that kind of profile opens it; a number with another kind sees "Welcome back" and "Yes, use my details" opens the form with `?from=<profileId>`, filling only empty fields. The new profile's own consent or agreement is always asked. Nothing new is stored.

## 20. "Ask to change the time" on an interview (owner, 4 Dec 2026)

Policy: `docs/api/phase-15.md`. Staff can now change an interview's time or cancel it; the app
only **asks**.

- Home: the job seeker's `interview` now has `id`, `canAskTimeChange` (offered or booked, no
  result, still ahead) and `timeChangeRequested` (his request is open). `state` can also be
  `needs_new_time`: he said yes after the interview time had passed — show "This interview time
  has passed. We'll call you with a new time."; `replyBy` is null and `nextAction` is `none`.
  It stays on Home until the agent moves or cancels it, even more than a day after the slot
  (an upcoming offered or booked interview is shown first).
  `state` `accepted` (5 Dec 2026): he said yes (confirmed) but the business details have not gone
  out yet — the app shows "You said yes to an interview" with the time only (no business, no reply
  deadline); `nextAction` is `wait_for_interview_details`. The interview reply sweep sends the
  details again (only the message not delivered yet, at most 10 failed tries each,
  `InterviewService.processUnsentConfirmationDetails`). An `offered` interview always has `replyBy`.
  Each business interview card has `canAskTimeChange` and `timeChangeRequested` too.
- `POST /customer-api/v1/me/profiles/:profileId/interviews/:interviewId/time-change-request`
  with `{ "text": "…" }` (optional, at most 300 characters) → `201`
  `{ "interviewId", "requested": true, "alreadyAsked": false }`. A follow-up task with the text goes
  to the job seeker's agent or the business's account agent; asking again while it is open adds
  nothing (`alreadyAsked: true`). Only one's own interview (`404 NOT_ALLOWED` otherwise; a branch
  manager only his branch's); `409 NOT_ALLOWED` when it can no longer be changed; `400` for a
  partner profile or a longer text; `409 DELETION_PENDING` while the account is being deleted.
- A moved interview reaches the job seeker as a new offer (`interview_booked` push, reply as
  usual); a cancelled one as the app notification `interview_cancelled`, whose text no longer
  names a reason (the approved WhatsApp texts are unchanged).
- The app (4 Dec 2026): "Ask to change the time" on the job seeker's booked interview card and on
  the business's upcoming interview cards (with optional words); an open request shows "You asked
  to change the time. Our team will call you."; `needs_new_time` shows "This interview time has
  passed. We'll call you with a new time." without naming the business.

## 21. Edit my details and change my mobile (owner, 6 Dec 2026)

Decisions (AGENTS.md §6 "Customer self-service edits"): what was checked is locked and changed
through the team ("Ask us to change" = `POST /me/callback-requests` with topic `profile_change` and
`note` "Wants to change: <field labels in English>", no values). Audited: `customer.profile_updated`
(field names only), `customer.phone_changed`, `customer.phone_change_requested`,
`customer.phone_changed_by_staff`, `customer.phone_follow_skipped` (never a number).

### 21.1 `GET` / `PATCH /me/profiles/:profileId/details`

| Method and path | Auth | Status |
| --- | --- | --- |
| `GET /me/profiles/:profileId/details` | 🔒 | A |
| `PATCH /me/profiles/:profileId/details` | 🔒 | A |

```json
{ "profileId": "uuid", "kind": "job_seeker", "code": "JS-00013", "canEdit": true,
  "values": { "name": "…", "dateOfBirth": "1995-04-02", "trades": [{ "trade": "Cook", "yearsExperience": 3 }], "…": "…" },
  "locked": { "minSalary": "paid" },
  "pending": { "name": { "requestedAt": "2026-12-07T09:30:00.000Z" } } }
```

**Changed 7 Dec 2026 (owner):** `name`, `dateOfBirth` and `gender` (job seeker) and a partner's `name` are no longer
locked by an ID check (`id_verified` / `id_checking` are not sent for them any more). A new value that matches what the
ID check recorded (name after case / spaces / dots, date of birth and gender exactly) is saved at once. Any other value,
or one with nothing to compare, is **not** saved: `PATCH` answers `200` with the usual `GET` shape, the field keeps its
old value in `values` and appears in `pending` (`{ <field>: { requestedAt } }`, never the requested value); the Laboura
team gets a "Change of details" call task (§21.4). `pending` is `{}` when nothing waits. A newer request for the same
field replaces the older one; a matching edit clears it. Under 18 → `422 UNDER_18` as before.

`values` use the registration body's names (§5); dates `YYYY-MM-DD`, money in paise:
- **job_seeker:** `name`, `dateOfBirth`, `gender`, `messageLanguage`, `locality`, `pincode`, `latitude`, `longitude`,
  `travelDistanceKm`, `preferredLocalities` (up to 3 area names from the Area list, owner 21 Dec 2026; matching measures the travel distance from his home or any of them), `trades` (`[{ trade, yearsExperience }]`, primary first), `availableFrom`, `minSalary`, `maxSalary`,
  `salaryPeriod`, `shiftPreference`, `jobType`, `spokenLanguages`. `name`/`dateOfBirth`/`gender` never lock (7 Dec 2026):
  after an ID check passed or is waiting, a value that differs from the ID check waits for the team (`pending`, above).
  Only `minSalary`, `maxSalary`, `salaryPeriod` and `availableFrom` lock `paid` once the ₹499 is paid; `trades`,
  `travelDistanceKm`, `shiftPreference`, `jobType`, `locality`, `pincode`, `latitude`, `longitude`, `preferredLocalities` stay editable after
  payment. `messageLanguage` (stored as English, rev 193) and `spokenLanguages`
  always change. A date of birth under 18 → `422 UNDER_18`. New trades or salary before payment work the guarantee
  floor out again.
- **business:** `name`, `legalName`, `ownerName`, `contactPersonName`, `businessType`, `shopNumber`, `street`, `landmark`,
  `locality`, `pincode`, `latitude`, `longitude`, `address`, `openingTime`, `closingTime`, `workingDays`,
  `employeeCountBand`, `billingName`, `billingAddress`, `billingEmail`. Only an `owner` profile without a branch edits
  (`canEdit`); others get every field `owner_only`. Name, legal and owner name, type and address/location lock
  `agreement_signed` once the agreement is signed (or the business is past `lead`). No GST / licence / PAN / FSSAI /
  Udyam / shop-establishment number and no Maps link here (team only); a household type is refused. An address change
  moves the minimum-wage zone unless staff set it.
- **referral:** `name`, `language`, `individualRole` (individual partners), `partnerBusinessType`, `partnerBusinessName`
  (business partners), `locality`, `pincode`, `latitude`, `longitude`; `values.type` is shown, never changed. `name`
  follows the same ID-check rule as the job seeker's (matching: applied; otherwise `pending`). UPI stays on its own screen (48-hour rule).

`PATCH` takes any subset. A key not listed → `400 VALIDATION_FAILED` (`field`); a value equal to the saved one is
ignored (the app may send the whole form back, read-only values included); a locked key with another value →
`409 FIELD_LOCKED` (`field`, `reason`; the ID and payment locks are checked again in the write itself, so a
check or payment landing meanwhile wins); otherwise the registration form's checks (`400` with `field`). Answer: the
`GET` answer after the save.

### 21.4 Staff: decide a "Change of details" (owner, 7 Dec 2026)

| Method and path | Auth | Roles |
| --- | --- | --- |
| `GET /identity/:subjects/:id/detail-changes` | staff | `team_lead` (own team), `manager` (own tree), `ceo` |
| `POST /identity/:subjects/:id/detail-changes/:changeId/decision` | staff | same |

`:subjects` is `job-seekers` or `referrals`. Another team's or tree's record, or any other role: `404`/`403`. `GET` →
`{ subjectType, code, idCheck: { name, dateOfBirth, gender } | null, changes: [{ id, field, requestedValue, status,
requestedAt, decidedAt, decidedByStaffId, decisionReason }] }` (newest first; `status` `pending` | `approved` | `rejected` |
`replaced`). `POST { decision: "approve" | "reject", reason? }` (`reason` up to 300 characters, no ID or phone numbers)
→ the same list. Approve writes the value after the edit checks (valid name, real date, 18+, gender up to 30 characters)
run again; a change already decided → `409`. Audit `customer.profile_change_requested` (by the person),
`customer.profile_change_approved` / `_rejected` hold the field name only. The values are deleted when the person's data is anonymised.

### 21.2 Change my mobile (I have my old number)

| Method and path | Auth | Status |
| --- | --- | --- |
| `POST /me/phone-change/send` | 🔒 + step-up `change_phone` (not used up) | A |
| `POST /me/phone-change/verify` | 🔒 + step-up `change_phone` (used up) | A |

1. `POST /auth/step-up/send { "purpose": "change_phone" }` (code to the CURRENT number), then `verify`.
2. `send { "newPhone": "98765 43210", "requestId"?, "humanCheckToken"?, "channel"? }` → the sign-in send answer; a code
   to the NEW number (purpose `customer_change_phone`, the usual customer limits). The current number → `400`
   (`field: newPhone`); a number on another account, another job seeker / partner / business, or banned → one generic
   `409 PHONE_IN_USE` "This number can't be used for your account. Call Laboura for help.".
3. `verify { "newPhone", "requestId", "code" }` → `200 { "account": <GET /me> }`. In one transaction: the account phone
   and its phone sign-in, every record of this account on the old number (job seeker, partner, business, branch
   contact) move to the new number; the account's OTHER sessions end (this one stays). Then the old number's
   registration links are revoked and the old number gets `phone_number_changed` per record. A business's own number
   moves only with its owner: a manager or supervisor whose number is the business's contact number gets
   `409 NOT_ALLOWED` ("ask us to change it"). The step-up lasts
   5 minutes: steps 2–3 inside it. A deletion request open → `409 DELETION_PENDING`.

### 21.3 "I don't have my old number" (lost SIM)

| Method and path | Auth | Status |
| --- | --- | --- |
| `POST /me/phone-change/lost-old/send` | 🔒 (no step-up) | A |
| `POST /me/phone-change/lost-old/verify` | 🔒 | A |

`send` is like 21.2 step 2 without the step-up. `verify { "newPhone", "requestId", "code" }` checks the code and
swaps **nothing**: the new number goes on the missed-call list (`CallbackTask`, `callId`
`phone-change:<accountId>:<requestId>`, `callerName` "Change of mobile (old SIM lost) · <codes>") → `{ "requested": true }`;
one open request per account, checked under a per-account lock (`{ "requested": true, "alreadyOpen": true }`). The agent calls the new number, checks
it is him and changes the number with the staff edit (OTP on the new number). **Staff edits follow through:** when a
job seeker's, partner's or business's number is changed by staff, the app account on the old number with an active
profile on that record (a business: its owner's profile, no branch) moves to the new number too and all its sessions end;
the account's OTHER records and branch contacts on the old number move with it in the same transaction (so none of
its profiles is revoked; each moved record's old number gets `phone_number_changed`; a record whose move would clash
with another record, or a banned new number, is skipped and logged as `customer.phone_follow_record_skipped`);
if another app account already has the new number it is left alone (`customer.phone_follow_skipped`).


## 22. Business: Hiring tab, vacancy page, owner edit / confirm / close, My staff, Team (customer app v3, owner 6 Dec 2026)

Routes in `CustomerHiringController` (`src/modules/customer-app/customer-hiring.{controller,service}.ts`). Business
profiles only (a job seeker or partner profile → `400 PROFILE_KIND_MISMATCH`); a branch profile sees only its branch's
vacancies, interviews and staff. Candidates are never shown with a surname or phone number (first name, age, trade,
years, languages only); the job salary is shown, never a fee. Owner-only actions (`assertBusinessOwner`: role `owner`,
no branch) answer `403 NOT_ALLOWED` to anyone else.

**`GET /me/profiles/:pid/hiring`** →
`{ vacancies: [{ id, code, trade, role, openings, filled, salaryMinPaise, salaryMaxPaise, salaryPeriod, status,
startDate: 'YYYY-MM-DD'|null, counts: { shown, interviews, selected, joined } }], interviewsToday, staffUnderGuarantee }`
— newest first (100 at most). `shown` = shortlist introductions, `selected` = placements not cancelled, `filled`
= placements that hold a seat.

**`GET /me/profiles/:pid/vacancies/:vid[?pastBefore=<time>]`** (id or VC code; another business's → `404
VACANCY_NOT_FOUND`) → `{ id, code, trade, role, openings, filled, experienceYears, salaryMinPaise, salaryMaxPaise,
salaryPeriod, shift: { id, name, startTime, endTime }|null, startDate, description, status, belowLegalMinimum,
legalMinimumPaise, canEdit, canClose, canConfirm, pipeline: [...], interviews: { upcoming: [...], past: [...],
pastNextBefore } }`.
- `pipeline[]`: `{ candidate: { firstName, age, trade, yearsExperience, languages, photoUrl }, shownAt, stage, interview:
  { id, startsAt, state, result, reason }|null, placement: { joinedOn, joiningOn, salaryPaise }|null }`; `stage` ∈
  `shown | interview_booked | came | did_not_come | selected | not_selected | fee_paid | joined | left`, furthest first.
- `interviews.upcoming/past[]`: the Home `BusinessInterview` card shape (with `interviewType`, §7.1); `state` adds
  `cancelled` and `did_not_come` for history. Past interviews are kept for good (50 per page; pass `pastNextBefore` as `pastBefore`).
- `canConfirm`: the vacancy waits for confirmation and the signed-in number is the vacancy's contact person.

**`PATCH /me/profiles/:pid/vacancies/:vid`** (owner) — `{ openings?, salaryMinPaise?, salaryMaxPaise?, salaryPeriod?,
shiftId?, startDate?: 'YYYY-MM-DD', experienceYears?, description?, ownerToldMinimumWage? }`; any other key → `400
VALIDATION {field}`. Runs `VacancyService.update` with every staff-edit rule (M2: past the draft it goes back to
`awaiting_confirmation` with a new confirmation round, the minimum-wage check runs again — `409
BELOW_MINIMUM_WAGE_TICK_REQUIRED {legalMinimumPaise}` until `ownerToldMinimumWage: true` —, M2-R1 lock, M2-R3), with
the owner instead of the staff permission (audit actor `customer:<account>`, no staff id in status history). Answer:
the vacancy page + `ownerMustConfirmAgain`. The vacancy's agent and account agent get a `vacancy_owner_changed` bell.

**`POST /me/profiles/:pid/vacancies/:vid/confirm`** — the contact person confirms the current round after a fresh
step-up `confirm_vacancy` (`POST /auth/step-up/send|verify`); `{ ownerToldMinimumWage? }`. Not waiting → `409
VALIDATION`; not the contact person → `403 NOT_ALLOWED` (checked before the code is used). Same lock and round checks as
the confirmation link. Answer: the vacancy page.

**`POST /me/profiles/:pid/vacancies/:vid/close`** (owner) — `{ reason: 'filled_elsewhere'|'not_needed'|'other', note? }`.
Closes it (`cancelled`) from open / draft / awaiting confirmation / waiting for the Team Lead's check; `409
VACANCY_NOT_CLOSABLE {why: 'status'|'hire_in_progress'}` when already closed or filled, or while a selected person's fee
is unpaid or a paid person has not joined. Its offered and booked interviews with no result are cancelled the usual way
(`InterviewChangeService.cancelForOwner`: no hit, he is freed, both told; reason `business_filled_elsewhere` or
`vacancy_changed`). The agents get a `vacancy_owner_changed` bell. Answer: the vacancy page + `interviewsCancelled`.

**`GET /me/profiles/:pid/staff`** → `{ staff: [{ placementId, placementCode, firstName, trade, vacancyCode, joinedOn,
joiningOn, salaryPaise, state: 'fee_due'|'joining_soon'|'working'|'left'|'replaced'|'completed'|'other', guarantee: {
plan: 'starter'|'guarantee', day, of: 60, endsOn, replacementsLeft, ended }|null, canReportLeft, claim }] }` — every placement
(not cancelled), newest first. A ₹499 first hire (`starter`) has no guarantee days. `canReportLeft` follows
`CUSTOMER_WORKER_LEFT_REPORTS` and the workers-list rules (section 8.2).

`claim` (owner, 7 Dec 2026; read-only, `customer-claim-state.ts`): `{ state, reportedAt, decisionDueAt, replacementDueAt } | null`
— `null` when nothing was reported for that person. From the latest `ReplacementClaim` on the placement (else an open
in-app "worker left" report), its replacement candidates, the next placement of the guarantee chain and the refund:

| `state` | from the records |
| --- | --- |
| `reported` | an open `CustomerWorkerLeftReport` with no claim filed yet (the call team calls first) |
| `checking` | claim `decision` null — waiting for the Team Lead / Manager (`decisionDueAt` = the claim's `decisionDueAt`, 48 h) |
| `rejected` | claim `decision` = `rejected` |
| `accepted` | `accepted`, no replacement picked, the 15 days not over |
| `replacing` | `accepted` and a replacement candidate `accepted`, or the next placement in the chain exists (awaiting payment / confirmed, not joined) |
| `replaced` | the next placement in the chain joined (`joinedDate`, or `active` / `completed` / later) |
| `ended` | the chain's `guaranteeEndedReason` is set (not `refunded`: second replacement left, two replacements rejected), or Finance / the CEO decided no refund is owed (`RefundRejection`) |
| `refund_due` | `accepted`, no replacement, and `replacementDueAt` passed (clock paused while the business is suspended, M10; a refund due before the pause stays due, M3); or a refund payment raised and not yet paid |
| `refunded` | the refund payment on the placement or its root is `succeeded` / `completed` |

`replacementDueAt` = the claim's `reportedAt` + `replacementSearchDays` (15) + the time the clock stood still
(`claim-clock.ts`, as the refund screens count it), for `checking`, `accepted` and `refund_due`; `null` otherwise.
`reportedAt` is the claim's report time (`reported`: when the business told us in the app). All times UTC.

**`GET /me/profiles/:pid/agreement`** (owner, no branch; a manager / supervisor / branch profile → `403 NOT_ALLOWED`; a job
seeker or partner profile → `400 PROFILE_KIND_MISMATCH`; owner 7 Dec 2026, `customer-agreement.service.ts`) →
`{ signedAt, version, summary: { firstHireFeePaise, placementFeePercent, gstPercent, guaranteeDays, freeReplacements,
replacementRefundDays, claimReportDays, bypassMonths, bypassPenaltyPercent }, signedCopyUrl }`; all `null` before the
agreement is signed. The numbers frozen with the signed agreement are used, never today's Settings for them:
`placementFeePercent`, `gstPercent`, `bypassMonths`, `bypassPenaltyPercent` (`BusinessAgreement`) and `firstHireFeePaise`
(`Business.firstHireFeePaise`, frozen on signing 1.3; `null` for an agreement with no ₹499 first hire). `guaranteeDays`
(60), `freeReplacements` (2), `replacementRefundDays` (15) and `claimReportDays` (7) are not frozen on any record — the
claim and refund rules apply today's Settings for them, so those are shown. `signedCopyUrl`: a fresh signed link
(7 days, `legal-copy-link.ts`, the same page as "My documents" `copyUrl`) to the exact text he accepted; `null` when the
signing kept no acceptance record.

**`GET /me/profiles/:pid/team`** (owner) → `{ members: [{ profileId, firstName, role, branchName, since, isMe,
canRemove }] }`. **`DELETE /me/profiles/:pid/team/:memberProfileId`** (owner): revokes that member's access to the
business (`CustomerProfile.status = 'revoked'`); never the owner or himself (`403 NOT_ALLOWED`); audited
`customer.business_member_removed` (the role only). Answer: the team list.

**9 AM "interviews today"** (`BusinessInterviewDayJob`, daily 9:00 IST, `InterviewDayService`): each business with
booked interviews that IST day gets one in-app message + push `interviews_today` ("{count} candidate interviews at your
business today. Open Laboura for the times."), once per business per day (dedupe key), no WhatsApp or SMS.
## 23. Customer app v3: My jobs, Payments, partner referrals and earnings (owner, 6 Dec 2026)

Read-only over the existing records, plus the offer answer and the partner's payout change.
Every route: `@CustomerRoute()`, the caller's own profile only (`scope.profile`). Money in paise.
Code: `customer-journey.service.ts`, `customer-payments.service.ts`, `customer-partner.service.ts`
(controllers `customer-journey.controller.ts`, `customer-partner.controller.ts`).

### `GET /me/profiles/:profileId/journey` (job seeker)
```
{ guarantee: { day, of: 30, startsAt, endsAt } | null,
  counts: { shared, offers, interviews, hits, hitsMax: 3 },
  entries: [{ id, kind, at, trade, area?, salaryMinPaise?, salaryMaxPaise?, salaryPeriod?, startsAt?, interviewType?,
    replyDueAt?, businessName?, address?, latitude?, longitude?, result?, resultReason?,
    selectedSalaryPaise?, joiningDate?, hit?, interviewId?, canReply?, needsNewTime?,
    canAskTimeChange?, timeChangeRequested?, cancelReason?, newStartsAt? }],
  hits: [{ id, reason: 'no_pickup'|'offer_declined'|'offer_no_reply'|'interview_no_show', at, interviewId?, reversed }] }
```
`kind`: `shared` (profile sent to a business: trade and area only), `offer`, `offer_declined`,
`offer_no_reply`, `interview_booked`, `interview_done` (`result` selected / not_selected),
`interview_missed`, `interview_cancelled`, `interview_rescheduled` (`newStartsAt`), `joined`. Newest first,
the last 100 of each source. **No-bypass:** `businessName`, `address` and the pin only once the interview
was booked (its details sent); never on `shared`, an offer, a declined offer or one not answered.
`interviewType` (interview entries): `'in_person' | 'phone' | null` (§7.1, 7 Dec 2026).
`hit` = a live (not reversed) hit on that interview. `offered` rows with `needsNewTime` are a "yes" after
the slot ended (his agent gives a new time).

### `POST /me/profiles/:profileId/interviews/:interviewId/reply` (job seeker)
Body `{ answer: 'yes'|'no', reason?, confirmHit? }`. The same service and rules as the offer link (P03):
48 hours, "yes after the slot ended", `RECONSENT_REQUIRED`, a suspended business, business details sent
on yes. `no` that would be a hit (not below his guaranteed floor) without `confirmHit: true` → `409
CONFIRM_HIT { hitsNow, hitsMax }`, nothing saved. Not his interview → 404; no longer waiting for a reply
→ `409 NOT_ALLOWED`. Answer: the journey. Audited `customer.offer_replied` (no personal data).

### `GET /me/profiles/:profileId/payments` (job seeker; business owner, no branch — else 403)
```
{ due: [{ id, kind, amountPaise, label, payPageToken? }],
  paid: [{ id, kind, amountPaise, paidAt, method, referenceLast4?, receiptUrl, invoiceUrl? }],
  refunds: [{ id, amountPaise, status: 'due'|'approved'|'paid', paidAt?, referenceLast4? }],
  payoutDetails: { type: 'upi'|'bank', masked, activeFrom } | null }
```
`kind`: job_seeker_fee, first_hire, placement_fee, guarantee_upgrade, replacement_upgrade. The pay page is
`/p/fee/<payPageToken>` (only for a request that has a page token, INF-1). Receipt and invoice links are the
signed, expiring links (AC-5); the invoice copy only for a placement fee or salary difference. A partner's
money out is on Earnings.

### `GET /me/profiles/:profileId/referrals` (partner)
`[{ id, firstName, kind: 'job_seeker'|'lead', leadFor?: 'job'|'staff', referredAt, stage:
'lead_sent'|'registered'|'paid'|'interview'|'joined'|'not_joined', next?, earning?: { amountPaise, status:
'due'|'approved'|'paid', paidAt?, referenceLast4? } }]`. First names only (a business lead: its shop name).
A lead that became a registration shows once, as the person. `next`: `team_will_call`,
`waiting_for_payment`, `finding_interview`, `waiting_for_job`.

### `GET /me/profiles/:profileId/earnings` (partner)
`{ rewardPaise, duePaise, approvedPaise, paidThisYearPaise, lines: [{ firstName, joinedOn, amountPaise,
status, paidAt?, referenceLast4? }], payoutDetails: { type, masked } | null, changePendingUntil? }`.
`rewardPaise` = `PricingPolicy.referralPayoutPaise` (₹150); the year is the Indian financial year.
**Changing payout details:** `POST /me/profiles/:id/links` with purpose `payout_details` now works for a
partner whose ID check passed (before that: 400, his first details come in his own steps); the page asks a
code to his number and a change is used only after the 48-hour wait (`changePendingUntil`).

### Reminders (in-app inbox + push only; no new WhatsApp or SMS template)
`CustomerRemindersService`, run by the 5-minute notification sweep: `interview_reminder_tomorrow` from
7 PM IST for a booked interview the next IST day, `interview_reminder_soon` about 2 hours before, and the new
`job_checkin` ("How is your new job?", category `job_updates`, var `day`) on day 7 and day 30 after the
joining day (from 10 AM IST, placements confirmed or active). Each once (dedupe key per interview /
placement and kind); quiet hours, switches and the daily cap apply. Push data carries `interviewId` /
`placementId`.

---

## 24. "Jobs for me", "People for my vacancy" and "Interested" (switch `app_jobs_and_people`, off by default)

A job seeker sees the jobs that suit them, a business sees the people who suit its vacancy, and each can tap Interested.
When both did, staff get one follow-up task, call both and book the interview exactly as today
(`customer-interest.service.ts`, `MatchingService.appJobsForSeeker` / `appPeopleForVacancy` / `appPairCheck`).

**Switch.** The CEO turns it on under Switches (`app_jobs_and_people`, default `off`; `RUNTIME_SWITCH_APP_JOBS_AND_PEOPLE=off` on
the server forces it off). `GET /config` carries `jobsAndPeople`. While it is off every route below answers `404 FEATURE_OFF` and
nothing is read or written.

**What it never does.** The app books nothing, shares no phone number or business name, and charges nothing. A job seeker's
Interested (said, taken back or never said) is **never a hit, never affects a refund or the 30 days, and never blocks or changes what
staff can offer**: staff matching and booking do not read it.

| Method and path | Auth | Who |
| --- | --- | --- |
| `GET /me/profiles/:profileId/suitable-jobs?page=1` | 🔒 | job seeker |
| `POST` / `DELETE /me/profiles/:profileId/suitable-jobs/:jobId/interest` | 🔒 | job seeker |
| `GET /me/profiles/:profileId/vacancies/:vacancyId/suitable-people?page=1` | 🔒 | business (a branch profile: its branch) |
| `POST` / `DELETE /me/profiles/:profileId/vacancies/:vacancyId/suitable-people/:ref/interest` | 🔒 | business (a branch profile: its branch) |

### Jobs for a job seeker
```
{ page, pageSize, total, waiting, canSayInterested,
  jobs: [{ id, trade, roleTitle|null, businessKind|null, area|null, salaryMinPaise, salaryMaxPaise, shift|null,
           workingHours|null, weeklyOff|null, extras: string[], distanceKm|null, fits, notes: [note], interest }],
  otherOpenings: [ the same job card ],
  almost: [{ reason: pay|distance|shift, jobs, payUpToPaise|null, nearestKm|null }] }
```
**Who waits for the person comes first (owner, 28 Dec 2026).** Jobs whose business already said Interested
(`interest: other_side`) lead `jobs`, so page 1 always has them: Home shows a small banner for them.

**Shop check:** `photoKm` (whole km, or null) with reason `too_far`: how far the last photo was from the picked shop. The owner may
pick another shop and send a photo again also while `state` is `call`.

**One proof of the business (owner, 28 Dec 2026).** After the shop photo passed by itself, `state` is `proof` until the owner gives one:
`POST /me/profiles/:id/shop-check/proof` with `kind` (one of `proofKinds`) and `number`, or multipart `photo` + `captureSource=live_camera`.
"I have none" = `POST …/shop-check/call` (a staff call decides). `proof` = `{ kind, last4|null }`. `hasPhoto`/`photoUrl` = the owner's own shop
photo (5-minute link) for his ID card. No proof and no shop photo is ever in an answer to a job seeker. `noPlace: true` with the shop photo: the shop is
not on Google Maps; the photo is kept and staff call.

**What a person wants besides the pay (owner, 28 Dec 2026).** Stored as `JobSeeker.jobNeeds`, one list with the office form (whose weekly day off the app neither gets nor changes). `wantedExtras` (from `vacancy.extras` of form-options) at the job
seeker sign-up and in the profile details; the people list gives it as `wants: string[]`. It is told, and never hides a job or a
person. **Who a business sees:** everyone with both permissions (`job_matching`, `profile_sharing`), also people registered by our
team who do not use the app; when a business says Interested in one of those, a follow-up task goes to the agent.

**Similar work (owner, 28 Dec 2026).** `otherOpenings` on page 1 also comes while `jobs` is not empty: then it holds only
close work (`related-trades.ts`, no missing experience), as for a Store keeper the Store helper jobs. With no job of the
person's own it holds every other work, close work first. Interested there still needs the work added.

**Never a dead end (owner, 28 Dec 2026).** These lists, the people list, the pair check and Interested work the same way,
whether `app_interviews` is on or off. The office's matching is not changed.

- **Every open job in any of his works is listed.** Distance, pay, shift, start date and kind of job never hide one.
  The other way round, a business sees every allowed person who does the work.
- **Order:** `fits: true` first (nearest, then best paid), then the rest by nearest, then newest. A missing map point:
  shown, `distanceKm: null`, `fits: false`, last. Paging and `total` cover the whole list.
- **`fits`** is true when distance, pay and shift are all within what was asked (for the people list, the start date too).
- **`notes`** says what is outside, and can be empty even when `fits` is false (no map point, no pay or shift saved):
  - `{ code: 'distance', distanceKm, limitKm }`
  - `{ code: 'pay', payUpToPaise, wantedPaise }` (a month: the most the job pays, and the least the person asked)
  - `{ code: 'shift', shift }` (the job's shift in the jobs list, the person's choice in the people list)
  - `{ code: 'start', date }` (people list only: a late start never counts against a job seeker's own list)
- **Still never shown:** no permission (job matching and profile sharing), under 18 or no date of birth, banned, closed or
  erased people, a business that may not hire now (suspended, paused, turned down, unpaid where the fee gates it), store
  review records, someone the business said no to or marked "not for this job", a job he declined or has an interview
  offered or fixed for, closed or full vacancies, and a language, licence, age or gender the business requires.
- **`otherOpenings`** (first page; empty otherwise): when no job of his works is listed, up to 10 open jobs of other works,
  nearest first. Interested on one answers `409 WORK_NOT_ADDED` until the work is added to his details.
- **`almost`** (for older apps; first page): filled only when no job fits. Counts of the jobs ONE answer keeps from
  fitting: his lowest pay (`payUpToPaise`), how far he goes (`nearestKm`, up to 40 km) or his shift. Those jobs are also in
  `jobs`.

Salaries are per month. `distanceKm` is in whole kilometres, rounded up when beyond his limit.

| waiting | why |
| --- | --- |
| `consent` | job matching or profile sharing consent is not given (or the first consent step is not finished) |
| `details` | no listed work on file |
| `placed` | already in a job |
| `offer_open` | an interview offer is waiting or booked, or a selection is under way |
| `paused` | paused, deactivated, closed, refunded, banned, details under review, under 18, or the account is being deleted |

`canSayInterested` is true only when the job seeker is `active` (paid and ID checked). Someone who gave consent but is not finished
(`consented`, `pending_activation`, `paid_waiting_id`) sees the same jobs as a preview, with `canSayInterested: false`.
Never sent: the business's name, address, pin, phone, contact person, licence or id, the vacancy code, slots or times. Free text
(`roleTitle`, `shift`, `workingHours`, `weeklyOff`) that names the business or carries a phone number comes as `null`.

### People for a vacancy
```
{ page, pageSize, total, waiting,
  people: [{ ref, firstName, age|null, trade, yearsExperience|null, languages: string[], distanceKm|null, shift|null,
             availableFrom|null, fits, notes: [note], interest }] }
```
`availableFrom` (28 Dec 2026): the day the person says they can join, `YYYY-MM-DD`, or `null`. Show it: it can be later
than the vacancy's start date.

Those who fit come first, in the office matching's order; then everyone else who does the work, marked with `fits` and
`notes` (above). Only while the business may see candidates (`businessCandidateAccess`). `waiting`: `not_confirmed` (the vacancy waits for the contact person), `not_approved` (the
business is not verified, or the vacancy waits for the Team Lead), `fee_due` (the ₹499 comes first), `paused` (paused or suspended),
`full`, `closed`. `ref` is random and belongs to this person on this vacancy only (`MatchInterest.ref`, the row is made when the
person is first listed). Never sent: surname, phone, address or home area, date of birth, photo, score, hits, priority, days left,
refund state, salary wish (except `wantedPaise` in a pay note), ID data, JS code, near misses or left-out counts. At most 60 openings an hour per account (pages count),
then `429 LIMIT_REACHED`.

### Interested
`interest`: `none`, `you`, `other_side`, `both`.
- `POST` → `200 { interest: 'you' | 'both' }`. Saying it again changes nothing. The pair is checked again with the staff matching
  rules first (a job that does not fit is allowed): `409 SIGN_UP_NOT_FINISHED` (job seeker not active yet), `409 WORK_NOT_ADDED` (a job from `otherOpenings`), `409 NO_LONGER_SUITABLE` (also for an unknown `ref`, or a
  pair staff closed).
- `DELETE` → `200 { interest: 'none' | 'other_side' }`, only while not `both`; then `409 ALREADY_BOTH`.
- `404 PROFILE_NOT_FOUND`, `404 VACANCY_NOT_FOUND`, `409 DELETION_PENDING` as on the other routes.

**Messages** (in-app inbox; push as for every other message, nothing new is switched on), once per pair and side: the first yes
sends `interest_from_business` or `interest_from_job_seeker` to the other side; both yes sends `interest_both` to both. Never a
name, a business name or a number. `data.vacancyId` is the job (`id` above).

**Staff.** Both yes makes ONE follow-up task per job seeker and vacancy, ever: kind `mutual_interest` ("Both said Interested: call
both and fix the interview"), due now, on the job seeker's agent (assigned, else who registered them), else the business's account
agent. It closes after an answered call with `interview_booked` (the pair becomes `booked`, the app still says `both`) or
`not_going_ahead` (the pair becomes `closed`: the two are no longer shown to each other for this vacancy; staff can still match them).
Audited with codes only: `customer.interest_said`, `customer.interest_withdrawn`, `customer.interest_both`.
Anonymising the person or the business deletes the pair.


**Who gets it (25 Dec 2026).** The job seeker's agent, else the business's. Two people who both signed up in the app have
neither: the task is then made for nobody and the sign-up desk's sweep (every few minutes) gives it to the agent the job
seeker's sign-up is with, else the business's, when on shift, else to whoever is on shift
(`SignupTrackerService.takeUnassignedInterests`). While a number was never checked by a code (PIN sign-up), the task's note
also tells the agent to ask first whether the person signed up in the app themselves.

---

## 25. Paying by UPI in the app (switch `app_upi_payment`, off by default)

The money goes by UPI straight into the company account and **Finance matches it by hand** (FN-MoneyIn, FN-Match), exactly as for the
links staff send. Nothing here changes an amount, GST, a refund rule or the 30 days, and nothing counts as paid before the match.

**Switch.** The CEO turns it on under Switches (`app_upi_payment`; `RUNTIME_SWITCH_APP_UPI_PAYMENT=off` on the server forces it off).
`GET /config` carries `appPayments`: true only when the switch is on **and** the company UPI ID and payee name are set on the server.
Code: `src/common/customer-auth/app-payment.ts`.

**While it is off** these answer `409 PAYMENTS_OFF`, before anything is saved (no terms tick, no request):

- `POST /me/profiles/:profileId/first-hire/pay` and `/first-hire/add-guarantee`;
- on a link **the app opened** (`POST /me/profiles/:profileId/links`): `POST /registration/:token/terms-and-payment`,
  `POST /registration/:token/payment-only-link`, `POST /consent/:token/journey/payment` (and `/journey/first-hire-plan`).

`GET …/first-hire` then leaves out `upiUri` and `qrSvg`; the request's code, amount and status stay. Links staff or the software send,
their web pages and the staff buttons are **not** affected. `due[].payPageToken` (§23) stays too, so a person who already paid can still
give the UTR: the app must not show the pay page's UPI link or QR code while `appPayments` is false.

**One request, however it was made.** An open request for the same person, kind and amount is used again, whether staff or the app made it.

**States** (`GET /payments/request/:payPageToken/summary`): `pending` (asked, no word from the payer), `confirming` (he gave a UTR:
`POST …/utr-hint { utr }`, 12 digits; it can be given again to correct it), `received` (Finance matched it), `closed` (the request was
closed: never pay on it). The server has no state of its own for "wrong amount" or "not found": the request stays `confirming`. Finance sees a
different amount for a typed UTR on FN-Match ("Paid a different amount", `typedThisUtr`), returns the money there, and the person is called.

---

## 26. Paid interviews (switch `app_interviews`, off by default)

The owner's flow of 26 December 2026. Rules: `src/modules/app-meeting/app-meeting.rules.ts`. It works only while `app_jobs_and_people`
(§24) is on too, and asking for money also needs `app_upi_payment` (§25). `GET /config` carries `appInterviews`. While it is off every
route here answers `404 FEATURE_OFF` and §24 works as written there.

**What changes in §24 while it is on.** The lists and Interested are free on both sides, before any fee or ID check. When both said
Interested nobody gets a staff task; both get `meeting_match` and the pair shows in `GET …/matches`.

**The steps**

1. The business owner picks one to three times (at least `seekerHours` ahead, inside the in-person hours) and a plan, and pays for the **position**.
   - `single`: the fixed fee + GST. One person, one interview, no replacement promise.
   - `full`: the percent of the vacancy's highest monthly pay + GST, in full before the first interview. Up to three people, one after
     the other, with the replacement promise.
2. The job seeker picks a time, pays the registration fee **once** (it covers up to three interviews) and passes the ID check. Without his
   part in 24 hours the meeting is `not_taken` and the business picks someone else on the same payment. If only our check of his money or
   ID is left, he keeps the place.
3. Then a normal confirmed interview exists, and both see the name, the time and the place. **Phone numbers are never in an answer**: a call
   goes through the company line.
4. After the interview both tap Selected or Not selected (the business may also tap Did not come). Selected closes the position. No answer from
   the business, or answers that differ (`check`), keep the next person locked. After Not selected the job seeker has 24 hours to say
   something else. A no-show gives one free rebooking for the position.

**Nobody waits for us to come in.** While this is on, a new business and an unusual vacancy hold back nothing in §24. Before the
business pays, `check` in `…/plans` must be `done`; `POST …/meeting` else answers `409 CHECK_FIRST` with the same `check`:
`photo` or `call` (the shop check, §27), `vacancy` (an unusual vacancy the Team Lead still looks at). `failed` and `blocked` answer
`409 NOT_ALLOWED`. The switch `app_business_check` (on by default) turns `photo`, `call` and `vacancy` off.

**His hours stop while our team looks at another ID.** `payBy` is then null and `needs.idWithTeam` is true (job seeker only). Once the ID
passes, the time that was left when he sent it is his again. The business is never told that a person is checked or not.

People per payment, free rebookings, interviews per job seeker fee and the hours to pay are Pricing settings (`app*`), frozen on a position
when it is bought. With the switch `app_job_seekers_free` on, step 2 needs only the ID check.

| Route | Who | Answer |
|---|---|---|
| `GET /me/profiles/:id/matches` | both | `matches[]`: `vacancyId`, `job`, `person { ref, name }` (business), `business { name, address, area, contactPerson, latitude, longitude }` (job seeker, once fixed), `meeting` or null |
| `GET …/vacancies/:vacancyId/matches/:ref/plans` | owner | `covered { plan, peopleLeft }` or null, `plans[]` with `feePaise`, `gstPaise`, `totalPaise`, `people`, `freeRebookings`, `replacement`, and `agreementSigned`, `paymentsOn`, `seekerHours`, `times` |
| `POST …/vacancies/:vacancyId/matches/:ref/meeting` `{ plan, times: [{ date, time }] }` | owner | `{ meetingId, state, payment { id, amountPaise, payPageToken } or null }`. `plan` is not needed on a covered position. Sent again: the same meeting and payment |
| `POST …/meetings/:meetingId/times` `{ times }` | owner | while `waiting_payment` or `needs_times` |
| `DELETE …/meetings/:meetingId` | owner | before it is fixed; refused once he typed a UPI reference |
| `POST …/meetings/:meetingId/accept` `{ time }` | job seeker | `{ booked }`: true when it is fixed at once |
| `POST …/meetings/:meetingId/decline` | job seeker | |
| `POST …/meetings/:meetingId/answer` `{ answer, reason?, salaryPaise?, joiningDate? }` | both | business `selected` (with the monthly pay and joining date), `not_selected`, `no_show`; job seeker `selected`, `not_selected` |

`meeting.state`: `waiting_business`, `waiting_payment`, `needs_times`, `waiting_seeker`, `accepted`, `booked`, `answer_due`, `waiting_other_answer`,
`check`, `selected`, `not_selected`, `no_show`, `not_taken`, `declined`, `cancelled`.

Errors: `CHECK_FIRST`, `MEETING_NOT_FOUND`, `MEETING_CHANGED`, `POSITION_LOCKED`, `AGREEMENT_NEEDED`, `PERSON_NOT_AVAILABLE`, `FIRST_HIRE_NOT_USED`,
`NO_LONGER_SUITABLE`, `PAYMENTS_OFF`.

## 27. Shop check of a business (switches `app_interviews` and `app_business_check`)

At its first job the owner takes a live photo at the shop, with the phone's location, and picks the shop on Google Maps. The app
passes it by itself when the photo was taken within 200 m of that place, no other business has the same shop and the business is not
blocked. Nobody looks. A GST or Udyam number passes nothing here. What does not pass becomes one call (follow-up kind
`app_shop_check`, answers `shop_ok` and `shop_not_ok`). The business waits only before its first payment.

With the business check off (`BUSINESS_CHECK_REQUIRED`, the default since 27 Dec 2026) nothing waits: `holds` is false. The owner is still
asked for the shop photo (his ID card) and one proof; `state` is `done` only when both are given, and no staff task is made unless he asks
for a call.

- **Same shop:** the same Google Maps place, or the same FSSAI, trade or shop licence. Two places in one building are two shops. Where
  the places cannot be compared, the same name within 30 m is the same shop.
- **Not asked:** a business staff already visited or called.
- **Tries:** a photo that was too far or had no location can be taken again; after three tries, or for the same shop, staff call.
- **Agreement:** signed in the app before the first payment, on the owner's own code. The selfie and shop photo of the agreement page
  are not asked again once this check was done.
- **Failed on the call:** its jobs and matches are not shown, the owner and the matched job seekers are told, and nobody has paid.

| Route | What |
|---|---|
| `GET me/profiles/:id/shop-check` | `state` (`done`, `photo`, `call`, `failed`, `blocked`), `asked` (a job is posted and the step is due), `canDo` (the owner), `reason` (`too_far`, `no_location`, `no_place`, `same_shop`), `placeName`, `placeSearch`, `home`, `calls` (`days`, `from`, `to`) |
| `POST …/shop-check/places` | `{ text, sessionToken }` → up to 5 `suggestions` (`placeId`, `name`, `secondary`); `enabled: false` without a Google key |
| `POST …/shop-check` | multipart: `photo`, `captureSource=live_camera`, `latitude`, `longitude`, `accuracyMeters` or `locationStatus`, and `placeId` + `sessionToken` + `placeName`, or `mapsLink` (the short link Share gives) |
| `POST …/shop-check/call` | no Google Maps place, a home, or "call me": staff call |

## 28. Contact (27 Dec 2026)

`GET /config` gives `chat: true` and `map: { tiles, credit, google }` (picture address with `{z}/{x}/{y}`; the credit must be shown on the map).
Every route is about the signed-in account's own chat; there is no chat id. All but `unread` and `read` answer with the same page:

`{ "assistant": { "on", "agreed", "company": "Anthropic" }, "team": { "open", "nextOpensAt" }, "unread", "chat": null | { "id", "status", "messages": [{ "id", "sender", "text", "at", "reported", "name" }] } }`

- `status`: `assistant`, `waiting` (for a person), `with_staff`, `closed` (shown so it can be read again; the next message opens a new chat).
- `sender`: `customer`, `assistant`, `staff` (`name` = first name).

| Route | Body | What |
|---|---|---|
| `GET /me/chat` | | the page |
| `GET /me/chat/unread` | | `{ unread }`: the team's answers not read yet |
| `POST /me/chat/messages` | `{ text (1-1000), profileId?, language?, assistantAgreed?, toTeam? }` | the assistant answers in the same call (up to 20 s). It is asked only when `assistantAgreed` was sent once; otherwise, or with `toTeam: true`, the chat waits for the team. 60 an hour: `429 LIMIT_REACHED` |
| `POST /me/chat/person` | | "Talk to our team" |
| `POST /me/chat/read` | | the team's answers were seen |
| `POST /me/chat/close` | | "This is solved" |
| `POST /me/chat/messages/:id/report` | | reports one answer of the assistant |

The person must be told, before the first question to the assistant, that a computer answers and that the question goes to
Anthropic (`assistant.company`), and say yes. Notification `chat_reply` (`/contact`) goes out with each answer of the team.
Staff side: `GET /app-chats?view=waiting|assistant|closed`, `GET /app-chats/waiting`, `GET /app-chats/numbers?days=` (CEO), `GET /app-chats/:id`, `POST /app-chats/:id/take|reply|close`.

## 29. The shop on Google, and the agreement at the sign-up (27 Dec 2026)

`GET /config` gives `shopSearch: true` while the server has a Google key, and `map.google: true` while the map pictures are Google's.
**A place found with Google's search may be shown on a map only when `map.google` is true** (Google's rule); on the OpenStreetMap map
the app shows the shop as words, with "Google Maps" beside it.

| Route | What |
|---|---|
| `POST me/shop-search` | `{ text, sessionToken, latitude?, longitude? }` → up to 5 `suggestions` (`placeId`, `name`, `secondary`). The point is rounded to about 1 km and only puts near shops first |
| `POST me/shop-search/pick` | `{ placeId, sessionToken }` → `latitude`, `longitude`, `address`, `shopNumber`, `street`, `area`, `city`, `pincode`, `mapsLink` |
| `GET map-tiles/:z/:x/:y` | one picture of Google's map; public; 404 when there is none (no key, API off, the day's cap) |

`POST me/register/business` takes the `mapsLink`: the shop is then known, and the shop check (§27) asks only for the photo
(`placeName` is set; send `samePlace=true` with the photo).

**Agreement at the sign-up.** The owner reads the business agreement (`GET /legal/documents/business_agreement?in=app`) on the last step of
the sign-up and ticks it there. Right after the record is made the app opens its own agreement link and signs with the same text (`POST /consent/submit`
with `textHash`, the hash of the text shown; 400 when the link holds another text: nothing is signed and the step stays on the home). No selfie or shop photo is asked for this
signature, and no field visit is requested: the shop check still comes before the first payment. A manager cannot sign.

`GET /legal/documents/business_agreement?in=app` also gives `signupPermissions[]` (`purpose`, `title`, `description`, `required`). They are asked
apart from the agreement; `POST me/register/business` takes `permissions: [purpose]` and stores each as a consent with its notice version.

`GET me/profiles/:id/people-counts` → `vacancies[]` (`vacancyId`, `suit`, `theyInterested`, `youInterested`, `both`) for the 10 newest live
vacancies. Counts only; `suit` leaves out the people both sides said yes to, and is kept five minutes. 404 FEATURE_OFF with `app_jobs_and_people` off.

## 30. The new ("blue") app (2 Jan 2027)

Seven switches, all **off by default**, changed by the CEO only. Off: the routes answer `404 FEATURE_OFF` and nothing else changes. `P` below is
`/me/profiles/:profileId`. Money is in paise, moments are UTC (`…Z`), days are Indian days (`YYYY-MM-DD`). No answer ever holds a phone number.

| Switch | `GET /config` | Needs | What |
|---|---|---|---|
| `app_code_sign_in` | `codeSignIn` | `CUSTOMER_SIGNIN_MODE=pin` | §30.1 (`codeSignIn` is also true in `otp` mode) |
| `app_pay_to_apply` | `payToApply` | `app_jobs_and_people`, `app_interviews`; `app_upi_payment` to pay | §30.2 |
| `app_blurred_photos` | `blurredPhotos` | | §30.3 |
| `app_staged_permissions` | `stagedPermissions` | | §30.4 |
| `app_blue_terms` | `appTerms` | | §30.5 (DRAFT texts: only after the lawyer) |
| `app_calls` | `appCalls` | `app_jobs_and_people`, `app_interviews` | §30.6 |
| `app_requests` | `appRequests` | | §30.7 |

§30.8 (all jobs) has no switch of its own: it is there while `app_jobs_and_people` is on.

### 30.1 Sign-in by code only

Read `codeSignIn` **before** `signInMode`. With it on, `POST /auth/otp/send`, `/auth/otp/verify` (§3), `/auth/step-up/send`, `/auth/step-up/verify` and the
mobile change (§21.2) work on a server in PIN mode. The bodies and answers are the ones in §3. A registration needs no second code. The PIN routes stay for older
apps. Nobody can set a **first** PIN on a number that a code has proven: `auth/pin/start` says `needs_help`, `auth/pin/set` answers `403`.

### 30.2 Pay and ID check, then apply

Looking is free. `POST P/suitable-jobs/:jobId/interest` ("Apply") answers, until both are done:

`409 { "code": "PAY_FIRST" | "ID_FIRST", "missing": ["payment", "id_check"], "held": true }`

The tap is **kept** and goes to the business by itself once the fee is confirmed and the ID passed (within about two minutes, or when he opens his
applications). The business sees nothing before that. With `app_job_seekers_free` on only the ID check is asked.

| Route | Body → answer |
|---|---|
| `GET P/apply-status` | `ready`; `missing[]` in the order to do them: `permissions`, `selfie`, `payment`, `id_check`; `missingPermissions[]` (names of §30.4, or `consent_page` while `app_staged_permissions` is off); `fee { state, amountPaise, again, paymentId, payPageToken, paymentsOn }`; `id { selfie, passed, lastResult, withTeam, anotherIdRequested }`; `stopped`; `waitingForWork`; `heldApplications` |
| `GET P/apply-terms` | `amountPaise`, `offer { works[], withinKm, shift, payFromPaise, days }`, `document { key, version, textHash }` |
| `POST P/apply-fee` | `{ acceptTerms: true, textHash }` → `{ paymentId, amountPaise, payPageToken, state }` (`pending`, `confirming`). Again: the same payment. Then §25 |
| `POST P/id-check/selfie` | multipart `photo`, `captureSource=live_camera` → the `apply-status` answer |
| `POST P/id-check/aadhaar-qr` | `{ qrText }` → the answer of the link step (§6) |
| `POST P/id-check/other-id/capture-nonce` | → the nonce for the next row |
| `POST P/id-check/other-id` | multipart `photo`, `idType`, `idNumber`, `captureSource`, `captureNonce` → as on the link |
| `GET P/applications` | `counts { all, held, sent, accepted, booked, results }`; `applications[]`; `compare[]` (job ids, best paid first); `invites[] { jobId, job, invitedAt }`; `notSent[] { jobId, job, why: work_not_added or job_gone, at }` |
| `DELETE P/applications/:jobId` | `{ takenBack: true }`, while `canTakeBack` |
| `GET P/home-counts` | job seeker: `{ kind, applications { all, held, sent, accepted, booked, results }, invites }`; business: `{ kind, openVacancies, applied, interviews { waiting, fixed, answerDue, done } }` |

- `fee.state`: `free`, `due`, `pending` (asked, not paid), `confirming` (a UPI number was typed; Finance looks), `paid`. `again`: he left earlier and pays again.
- `apply-fee` may answer, in this order: `PHONE_REQUIRED`, `NOT_ALLOWED` (`why`: `free`, `paid`, `work_being_added`), `PAYMENTS_OFF`, `VALIDATION_FAILED`, `PERMISSION_FIRST`, `SELFIE_FIRST`, `TEXT_CHANGED`.
  **The selfie still comes before the payment, as in every registration today.**
- `applications[]`: `jobId`, `job` (null when it cannot be shown any more), `stage` (`held`, `sent`, `accepted`, `booked`, `result`), `result` (`selected`, `not_selected`,
  `no_show`, `not_taken`, `you_said_no`, `not_now`, `job_closed` or null), `invited`, `appliedAt`, `acceptedAt`, `startsAt`, `meetingId`, `canTakeBack`.
  `job`: `trade`, `roleTitle`, `businessKind`, `area`, `distanceKm`, `salaryMinPaise`, `salaryMaxPaise`, `shift`, `workingHours`, `weeklyOff`, `extras[]`, `startDate`.
  `meetingId` is `matches[].meeting.id` (§26), where its times and steps are.

**For a business**

| Route | Answer |
|---|---|
| `GET P/vacancies/:vacancyId/applied?sort=match` | `sort` (`match`, `nearest`, `experience`), `waiting`, `counts { applied, suit }`, `people[]` (the card of §24 and `picked`: an interview is under way) |
| `GET …/suitable-people?applied=no` | the list of §24 without the people who applied |
| `GET …/suitable-people/:ref` | one card, with `picked` |
| `POST` / `DELETE …/suitable-people/:ref/no` | "No, not this one" and Undo → `{ no }`. The two leave each other's lists for this vacancy. Never a hit |
| `POST` / `DELETE P/suitable-jobs/:jobId/no` | the same for the job seeker ("No, thanks") |

`…/matches/:ref/plans` and `/meeting` (§26) also take a person who applied without the business tapping Interested, and a person who did **not** apply: an invitation.
He hears of it once it is paid, as a row in `matches[]` with `invited: true`; picking a time is his yes, `decline` his no.

**New fields on the lists of §24** (always there): `parts { work, distance, pay, shift, start }` (true, false, or null when one side did not say it) and `matchPercent`
(20 for each true); on jobs also `experienceYears`, `openings`, `startDate`, `postedAt`. On people, only while `payToApply`: `wantedPayPaise`, `verified` (ID check passed), `appliedAt`.

### 30.3 Photo

| Route | Body → answer |
|---|---|
| `GET P/photo` | `{ hasPhoto, photoUrl, photoBlurredUrl }` (links live five minutes) |
| `POST P/photo` | multipart `photo`: a JPEG up to 5 MB; `400` when it cannot be read |
| `DELETE P/photo` | both files are deleted |

- People lists, `applied` and the single card carry `photoBlurredUrl` (or null). It is a separate small picture with nothing to sharpen. **The clear link is never in these answers.**
- After this business paid for this person, `matches[].person` has `photoUrl` (clear) and `fullName`. Before: null. Both close again when he takes "Show my profile" back or the business lets him go.
- Someone who agreed in the app and added no photo has none: the selfie of the ID check is not used here. Someone who agreed on a staff link, whose text names the photo: the selfie, blurred.
  `fullName` then comes when the interview is fixed.

### 30.4 Permissions one by one

| Route | Body → answer |
|---|---|
| `GET /me/app-permissions/account?lang=` | before a profile exists: `given`, `givenAt`, `noticeVersion`, `jobSeeker { title, uses, why, language, textHash }`, `business { … }` |
| `POST /me/app-permissions/account` | `{ given, textHash }` → the same. It counts for the profile made after it |
| `GET P/app-permissions?lang=` | `noticeVersion`, `canChange` (a business: its owner), `teamCallsRecorded`, `permissions[]` |
| `POST P/app-permissions/:permission` | `{ given, textHash }` → the same. Taking back needs no code |

`permissions[]`: `permission`, `moment`, `freeChoice`, `given`, `givenAt`, `answered` (said yes or no before: do not ask again), `title`, `uses`, `why`, `language`, `textHash`.
`lang`: `en`, `kn`, `hi`, `te`, `ta`, `ml`; `language` is the one the words are really in (English where a translation is missing).

| `permission` | `moment` | Who | Taken back |
|---|---|---|---|
| `account` | `start` | both | job seeker: matching stops (an active one is paused); business: its vacancies are hidden in the app |
| `profile` | `profile_ready` | both | the same; his photo and name close |
| `id_check` | `before_payment` | job seeker | asked again before the next ID step |
| `calls` | `first_call` | both, free choice | nothing else changes |
| `offers` | `settings` | both, free choice | nothing else changes |

`calls` is only about calls made in the app (§30.6). **It never changes whether our team may call, or a recorded call the person agreed to on a link** (`teamCallsRecorded`).
It has its own purpose, `app_call_recording`; `call_recording` is never written here.

### 30.5 The app's own legal texts (DRAFT 2.0, English)

| Route | Body → answer |
|---|---|
| `GET /app-legal/:key` (public) | `key`, `version`, `draft: true`, `language`, `title`, `summary`, `sections[]`, `hash`, `openPlaces[]` (places nobody filled yet) |
| `GET P/app-legal` | `key`, `currentVersion`, `acceptedVersion`, `acceptedAt`, `needed`, `copyUrl` |
| `POST P/app-legal/agreement` | owner: `{ keepDetailsSafe: true, agree: true, textHash }` → `{ signed, version, signedAt, alreadySigned, copyUrl }` |

Keys: `app_data_notice` (read only), `app_job_seeker_terms` (agreed in `apply-fee`), `app_business_agreement`. The amounts come from Settings at the moment of reading, so a changed
price changes the hash. While the switch is on, a business that has not signed this agreement gets `agreementSigned: false` in `plans` and `409 AGREEMENT_NEEDED` on its first payment,
also when it signed the older one. The texts in use today (`/legal/documents/…`) and links staff send do not change.

### 30.6 Call through Laboura

| Route | Answer |
|---|---|
| `GET P/meetings/:meetingId/call` | `{ canCall, way }`: `canCall` from the moment the interview is fixed until it is over |
| `POST P/meetings/:meetingId/call` | `{ way, placed, recorded }`; `429 LIMIT_REACHED` after 5 an hour |

`way`: `joined_call` (Laboura rings the caller first, then the other side) or `team_calls_both`: our team calls both and passes it on. **Today it is always `team_calls_both`: the calling
company cannot join two people.** A joined call is recorded only when both gave `calls`.

### 30.7 Requests

| Route | Body → answer |
|---|---|
| `GET P/complaints` | `topics[] { topic, label, urgent }`, `complaints[]` |
| `POST P/complaints` | `{ topic, text (10-500, no ID or phone number) }` → `201` the complaint; `429` after 5 a day |
| `POST P/complaints/:id/say` | `{ says: "more" or "not_solved" or "solved", text }` (no text with `solved`) |
| `GET P/money-back` | `state`, `canAsk`, `why` (`no_offer`, `id_not_checked`), `amountPaise`, `guaranteeEndsAt`, `askedAt`, `sentAt`, `reference`, `sentTo { type, masked, activeFrom }` |
| `POST P/money-back` | → the same; `409 NOT_ALLOWED` when it is not due |
| `POST P/not-me` | `{ asked, alreadyAsked }`: our team calls. Nothing is unlinked or hidden |
| `POST P/workers/:placementId/joined` | business: `{ joinedOn: "YYYY-MM-DD" }` → `{ placementId, saidJoinedOn, confirmed }`. Our team still confirms the joining with both |
| `POST P/meetings/:meetingId/free-times` | job seeker, while `canSendFreeTimes`: `{ freeTimes: [{ date, part }] }`, `part` = `morning`, `afternoon`, `evening`; 1 to 12, within 14 days → `{ ok, teamCalls }` |

- Complaint: `id`, `number`, `topic` (the label), `text`, `state` (`sent`, `checking`, `waiting_for_you`, `answered`, `solved`), `sentAt`, `checkingSince`, `answeredAt`, `answerBy`, `canAdd`, `canSaySolved`, `canSayNotSolved`.
  What staff wrote is not in it.
- Money back `state`: `not_due`, `can_ask`, `asked`, `checking`, `sent`, `not_owed`. Finance checks and pays as for every refund.
- Free times: the meeting is then `needs_times`, and `matches[].meeting.freeTimes[]` has `date`, `part`, `from`, `to`. When the business answers `POST …/times` with **one** time inside them, it is fixed at once
  (`booked: true`) if his fee and ID are done. Sent a second time, or not answered by the business in the usual hours: our team calls both (`teamCalls`).
- `POST …/meetings/:id/decline` takes `{ reason }`: `better_pay`, `too_far`, `by_mistake`, `other` (this one works without the switch; no reason is fine too). The business is not told the reason.
- `POST …/meetings/:id/answer` takes `did_not_happen` from both sides: our team looks at it, and it counts against nobody.

### 30.8 All jobs

Only while `app_jobs_and_people` is on. The same rules about who sees which job as §24, and never a name, an address, a pin or a code of a business.

| Route | Answer |
|---|---|
| `POST /me/open-jobs/summary` `{ latitude?, longitude? }` | for the sign-up, no profile needed: `jobs`, `withinKm { "2", "5", "10", "20" }` or null, `works[] { trade, category, jobs, withinKm, pays[] { paise, jobs } }` (pay in steps of ₹1,000) |
| `GET P/open-jobs` | `page`, `pageSize` (20), `total`, `open`, `waiting`, `jobs[]`, `works[] { trade, category, jobs }`, `areas[] { area, jobs }` |
| `GET P/open-jobs/:jobId` | the card and `about` (null when the text gives the shop away); `404 VACANCY_NOT_FOUND` |
| `GET P/open-jobs/:jobId/business` | `kind`, `area`, `distanceKm`, `checked`, `checks { realPlace, ownerNumber }` or null, `staffBand`, `jobsHere[]` |

Query of the list: `q`, `work` (names with commas), `area`, `maxKm`, `minPayPaise`, `shift` (`day`, `night`), `extras` (with commas), `sort` (`match`, `nearest`, `pay`, `newest`), `page`; a value that cannot be read: `400` with `field`.
Card: `id`, `trade`, `category`, `roleTitle`, `businessKind`, `area`, `salaryMinPaise`, `salaryMaxPaise`, `shift`, `shiftKind`, `workingHours`, `weeklyOff`, `extras[]`, `experienceYears`, `openings`, `startDate`, `postedAt`,
`distanceKm`, `fits`, `notes[]`, `parts`, `matchPercent`, `mine`, `interest`, `held`. `mine: false`: this work is not on his profile; Apply then answers `409 WORK_NOT_ADDED`.

Facts of a business (`checks`, `staffBand`) come only after its shop check passed. Its photo shows the sign, so it comes with the name: `matches[].business.photoUrl`, once the interview is fixed and the shop check passed.

`P/payments` rows of a `position_fee` have `invoiceUrl` once its invoice exists.

### 30.9 Call list

New topics staff may see in "Call me back" (§10): `app_call`, `money_back`, `not_me`, `person_joined`. Each note holds codes only.
