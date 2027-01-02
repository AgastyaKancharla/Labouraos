# Blue app: connection plan (2 Jan 2027)

For the four screen agents. Checked against the code on branch `app/blue-theme`, not only the contract. No server code was run.
Where the contract and the code differ, the code is written here.

**Short forms.** `A/` = `/customer-api/v1/`. `P/` = `/customer-api/v1/me/profiles/:profileId/`. `LINK/` = the person's own link at the API
root with no customer token (`/registration/:token/…`, `/consent/…`, `/payments/request/:payPageToken/…`, `/referral-registration/:token/…`).
`live/` = `customer/src/v2/live/`. `api.x()` = a method of `CustomerApi`; `steps.x()` = a method of `StepsApi` (`customer/src/verify/stepsApi.ts`).
**Gap** says what the screen does until the server has it. "chat to team" = `api.sendChat({ text, profileId, language, toTeam: true })`.
`[S1]`…`[S18]` = the additive server changes of section 2.20. Seven of them are being built now behind switches; their config flags are in 0.1 and were
read from the server agent's unfinished work, so contract §30 wins when it is there. "Gap" always describes the app with those flags OFF.

---

## 0. Before any screen: shared work (one owner, first)

### 0.1 Switches the app reads (`GET A/config`, `api.config()`)

| Field | False or missing: what the app does |
| --- | --- |
| `signInMode`, `pinNeedsCode` | Section 2.1. Production is `pin` + `pinNeedsCode: true` |
| `jobsAndPeople` | No job or people lists. Say "Jobs open here soon" / "People open here soon". Never an empty list as if there were none |
| `appInterviews` | No apply-pay-interview flow. `P/matches`, `shop-check` answer 404 `FEATURE_OFF`. Only staff-booked interviews (`journey`, `home.interview`) show |
| `appPayments` | No pay button, UPI link or QR anywhere. "Paying in the app is not open yet. Nothing is charged." (`live/payParts.tsx:usePaySwitch`, `isPaymentsOff`) |
| `workerLeftReports` | Hide "This worker left" (B31, B32, B33) |
| `referralLeads` | Hide "Send their number" (R11 row, R12, R13) |
| `chat` | H04 hidden; "Message us" opens H03 (call back, email) |
| `shopSearch`, `map.google`, `map.tiles`, `map.credit` | No shop search; OpenStreetMap tiles with the credit. A Google place may be drawn on the map only when `map.google` is true |
| `support`, `company` | Hide each `null` part. Never a typed-in phone number |
| `codeSignIn` (new, §30) | PIN pages and PIN proof (2.1) |
| `payToApply` (new) | The app itself holds the application (2.3) |
| `blurredPhotos` (new) | No photo of a person before booking, no "Add photo" (2.14) |
| `stagedPermissions` (new) | The one permission sheet at J07 (2.2) |
| `appTerms` (new) | Live texts 1.5 / 1.4 / 1.0 |
| `appCalls` (new) | No call button to the other side (2.13) |
| `appRequests` (new) | Complaints, money back and free times go by chat (2.5, 2.9, 2.12) |

Each screen has both ways: flag off = this plan, flag on = the design through §30.

The blue flow needs `app_jobs_and_people` + `app_interviews` + `app_upi_payment` on together. I did not read production's switch values.

### 0.2 Client additions (additive, `customer/src/api`; the server already sends these, the app drops them today)

| # | File | Add | Needed by |
| --- | --- | --- | --- |
| C1 | `interest.ts` `SuitableJob`, `SuitableJobsPage`, `toSuitableJobs` | `fits: boolean`, `notes: AppNote[]`, `otherOpenings: SuitableJob[]` (page 1) | J10, J14, J16, J17 |
| C2 | `interest.ts` `SuitablePerson` | `fits`, `notes`, `availableFrom`, `wants: string[]` | B17, B17b, B19, B25 |
| C3 | `meetings.ts` `PlanOffer`, `toPlans` | `feePercent`, `salaryBasisPaise` (sent beside `feePaise`, `gstPaise`, `totalPaise`, `gstPercent`, `people`, `freeRebookings`, `replacement{days,times}`) | B20, B21 |
| C4 | `shopCheck.ts` | state `proof` (**today `toShopCheck` turns it into `call`, which is wrong**), `hasPhoto`, `photoUrl`, `proof`, `proofKinds`, `holds`, `photoKm`, `home`; `noPlace` in `ShopPlace`; `giveShopProof()` → `POST P/shop-check/proof` | B03, B04, B10b, B34, B35 |
| C5 | `types.ts` `JobSeekerHome` + `live.ts` | `status`, `currentStep`, `nextAction`, `stopped`, `money{state,feePaise,paidPaise,leftPaise,paidAt,balanceRequest}` | J10*, J20, J50 |
| C6 | `v3b.ts` `VacancyView`, `VacancyEdit` | `extras: string[]` (read and PATCH) | B14, B15, B12 |
| C7 | `types.ts` `VacancyDraft` + `createVacancy` | `extras`, `weeklyOff`, `workingHours` (the DTO takes them) | B11, B12 |
| C8 | `types.ts` `FormOptions`, `JobSeekerForm` | `trades[].paidMaxPaise`, `jobSeeker.maxTrades`, `vacancy.extras`; `wantedExtras` | J03, J05, B12 |
| C9 | `types.ts` `DeletionInfo` | `canDeleteNow`, `blockers[]`, `refundOwed`; `deleteNow()` → `POST A/me/deletion/now` | H11 |
| C10 | `types.ts` `AppConfig` | the new flags of section 2.20, all optional | all |

### 0.3 One hook file each screen group shares (pure logic, tested)

| Hook | Made from |
| --- | --- |
| `useMe(kind)` | `live/accountParts.tsx:useMyProfile` (give it blue routes instead of `routes.start`) |
| `useSeeker()` | `api.home` + `api.profileDetails`; `live/designSeeker.tsx:useSeekerDetails, seekerFacts, nextMeeting, jobFound` |
| `useJobs(profileId)` | `live/interestParts.tsx:useSuitableJobs, useJobInterest, interestProblem, listProblem` |
| `useApplications(profileId)` | the table in 1.3 |
| `useSeekerPay()` | `live/designForms.tsx:SeekerSteps` (split it: link token → status → consent, selfie, id, terms, pay); `live/payParts.tsx:useAskedPayment, cleanUtr, useRefreshMoney` |
| `usePeople(profileId, vacancyId)` | `live/interestParts.tsx:useSuitablePeople, usePersonInterest, usePeopleCounts` |
| `useMeetings(profileId)` | `live/matchParts.tsx:useMatches, stateOf, needsYou, businessTab, seekerTab, meetingProblem, pickable, mapUrl, visitOf`; `useMeetingAction` must be exported |
| `useTeamMessage()` | `live/LiveX5Chat.tsx` send mutation with `toTeam: true` |
| `alertScreen()` | section 2.11 |

Most parts return v2 drawings and call `nav.go('J9Verify')`. **Take the calls, checks and error words; do not render the v2 components.**

---

## 1. Screens

### 1.1 START: start and sign-up (Main, S02–S08, J01–J07c, B01–B06b, R01–R03)

| Screen | Data | Endpoint and fields | Reuse | Gap → until closed |
| --- | --- | --- | --- | --- |
| Main | session, config | `POST A/auth/refresh`, `GET A/me`, `GET A/config` | `auth/AuthProvider.tsx`, `api/client.ts` | None. Signed in → `lastProfileId`'s home |
| S02-Language | language | local; `PATCH A/me {language}` after sign-in | `i18n/I18nProvider.tsx`, `live/LanguageRow.tsx` | Server stores `en` always (`productLanguage`): keep the real choice on the phone |
| S04-Mobile | number, tick | `POST A/auth/pin/start {phone}` → `state`, `codeNeeded`, `resetByCode`, `lockedUntil`; then `POST A/auth/pin/code/send` → `requestId`, `resendsLeft` | `live/LiveS2Login.tsx:mobileOf, start, askCode, fail`; `screens/shared/useSignInMode.ts` | Tick "Use my details" has no place on the server [S2]. Keep `{at, language, words}` on the phone; button waits for the tick. Never map it to `contactMe` |
| S04b-YourData | text | `GET /legal/documents/{job_seeker_terms,business_agreement}?in=app` → `consents[]`, `signupPermissions[]` | `steps.legalDocument`, `v2/i18n/reading.ts:permissionReading` | Show the permissions the server really asks (2.2), not the design's list, until [S2] |
| S05-Code | 6 digits | `POST A/auth/pin/code/check {phone, requestId, code}` → `checked`, `found[]` `{kind,name,work,area,photoUrl}` | `LiveS2Login.tsx:checkCode, sendCodeAgain`, `RESEND_AFTER_MS`, `CODE_LIVES_MS` | In PIN mode a PIN page follows (2.1). "Code works for 4:32" is counted on the phone from the send |
| S06-WrongCode | tries left | `OTP_INVALID.attemptsLeft` or count to 5; `OTP_EXPIRED`, `OTP_LIMIT.retryAfterSeconds`, `OTP_PAUSED`, `CODE_NOT_DELIVERED` | `LiveS2Login.tsx:fail` | None |
| S07-WelcomeBack | name, work, area, steps left | before session `found[]`; after it `GET P/home`, `P/details` | `LiveS2Login.tsx:FoundCard, openFound`; `live/journeyParts.tsx:stepsLeft` | Steps left come from `home.steps`, not "2 steps". Change my details → J46 rows, not J01 (the record exists; registering again answers `PROFILE_EXISTS`) |
| S07b-WelcomeBusiness | business, kind, owner | same + `P/shop-check`, `P/agreement` | `live/LiveB2Home.tsx:businessStatus` | `found[]` has no owner name: leave the row out |
| S07c-PickProfile | profiles | `GET A/me` → `profiles[] {id,kind,code,title,branchName}`; `PUT A/me/last-profile` | `LiveS2Login.tsx:pickProfile`, `live/accountParts.tsx:OtherProfiles` | None. `kind` is `referral` on the wire, `referral_partner` in the app |
| S07d-NotMe | – | none | – | No route hides an old owner's record [S3]. Button "Message us" → H03, text "Our team checks and gives you a clean start". Do not show "Start new". The code already linked the record, so sign the person out |
| S08-WhoAreYou | kinds, reward | `POST A/me/signups {kind, source, contactMe?}` → `withTeam`; `409 PROFILE_EXISTS.profileId`; reward `form-options.referral.rewardPaise` | `LiveS2Login.tsx:begin`; `auth/signupIntent.ts`; `lib/useReferralReward.ts` | `withTeam: true` → "This number is with our team" + chat. ₹150 never typed in |
| J01-AboutYou | name, dob, gender, photo | `POST A/me/register/age-check {dateOfBirth}` | `live/jobSeekerForm.ts:dobKey, dobUsable`; `LiveJ1Register.tsx:confirmAge` | No profile photo upload [S10]: hide "Add photo" |
| J02-Under18 | – | `422 UNDER_18` | `LiveJ1Register.tsx` under-18 branch (clears the draft) | None |
| J03-Work | works, years, languages | `GET A/me/form-options` → `trades[] {name,category,alsoCalled}`, `jobSeeker.maxTrades` (3), `languages.spokenSuggestions` | `live/workSearch.tsx:findWork, workGroups`; `jobSeekerForm.ts:toggleTrade, addOwnTrade`; `live/LanguagePicker.tsx` | At most 3 works: say it. "4 jobs open near you" has no source before the profile [S9]: hide |
| J03b-AddOwnWork | typed work | sent as `trades[].trade = 'other'` + `otherName` | `jobSeekerForm.ts:addOwnTrade` | With ONLY an unlisted work the server takes no ₹499 (`waitingForTrade`) and lists no jobs (`waiting: 'details'`): say "We add it first, then you can apply" |
| J04-Area | area, pin, km | `GET A/me/places?q&lat&lng`; `GET A/me/places/around?lat&lng`; `form-options.areas[]` (pincode) | `live/placePicker.tsx:PlacePicker, placePoint`; `device/location.ts:readPin`; `lib/areaFromLocation.ts` | 2, 5, 10, 20 km are all accepted. Jobs inside the circle: hide [S9]. `pincode` needed: take the nearest area's |
| J04b-AreasList | areas, km | `GET A/me/places/around` → `areas[] {name, km}` (20 km at most) | `LiveJ1Register.tsx` `covered` | None |
| J05-PayTime | least pay, shift, hours, start | `POST A/me/register/job-seeker` `minSalary,maxSalary` (paise), `salaryPeriod: monthly`, `shiftPreference day/night/any`, `jobType`, `availableFrom`; hint `trades[].marketSalaryMin/MaxPaise`, `paidMaxPaise` | `LiveJ1Register.tsx:send`; `screens/RegisterJobSeeker/form.ts:toJobSeekerForm, salaryHint`; `jobSeekerForm.ts:startDate` | Design asks only least pay: send `maxSalary = max(minSalary, top of usual pay)`. Hours: full/part → `jobType`. Bars of "today's jobs" [S9]: draw the usual-pay range only. OTP mode also needs `otp` (2.1) |
| J07-ProfileReady | name, work, area, pay, tick | permissions: 2.2. Today `POST P/links {purpose:'registration'}` → `steps.registrationStatus` → `steps.submitConsent(token, 'page-pass', purposes, hash)` | `LiveJ1Register.tsx:savePermission` | Today the tick alone is not enough to see jobs: 2.2 |
| J07b-YourName | name | local | – | None |
| J07c-Morning | ID card | `RegisterResult.profile.code`, `P/details` | `live/designForms.tsx:cardOfDetails` | No Verified tag here |
| B01-AboutYou | name, role | `contactPersonName`, `contactPersonRole` `owner/manager` | `screens/RegisterBusiness/form.ts:toBusinessForm` | "Manager or HR" → `manager`. A manager cannot sign or pay: say so |
| B02-YourBusiness | name, kind, size | `name`, `businessType` (`form-options.business.businessTypeGroups[]`), `employeeCountBand` | `LiveB1Register.tsx:kindGroups, kindLabel`; `designForms.tsx:pictured` | Server bands are `1-5, 6-20, 21-50, 51-200, 200+`: show these |
| B02b-OtherBusiness | typed kind | `businessType: 'other'`, `businessTypeOther` (80) | `LiveB1Register.tsx:takeTypedKind` | None |
| B03-Location | pin, address | `POST A/me/shop-search`, `/pick` → `latitude, longitude, address, shopNumber, street, area, pincode, mapsLink`; register body `shopNumber, street, landmark, locality, pincode, latitude, longitude, mapsLink` | `live/shopFinder.tsx:ShopFinder, useShopSearchOn, OwnPinButton`; `live/RealMap.tsx`; `lib/mapTiles.ts` | "Do it later": ask only the area, and do NOT send the area's centre as if it were the door (`toBusinessForm` does) |
| B03b-PlaceFound | accuracy | phone location | `device/location.ts:readPin` | None |
| B03c-WeakSignal | accuracy | phone location | `readPin` (`accuracyM`) | The 40 m rule is the app's own. The server only ignores a photo's place above 200 m |
| B03d-SetPinLater | pin | `PATCH P/details {latitude, longitude, shopNumber, street, landmark, locality, pincode}` | `live/LiveJ2fSalaryNudge.tsx` save | Locked `agreement_signed` after signing (`409 FIELD_LOCKED`): then chat to team. So the pin comes before the agreement |
| B04-ShopPhoto | live photo | `POST P/shop-check` multipart `photo, captureSource=live_camera, latitude, longitude, accuracyMeters` or `locationStatus`, `samePlace=true` or `placeId+sessionToken+placeName` or `mapsLink` or `noPlace=true` | `live/shopParts.tsx:useShopCheck, ShopPhoto, PlacePicker`; `verify/photo.ts:preparePhoto` | Needs the profile, so register first, then send the photo. Camera only, no gallery. 404 `FEATURE_OFF` → skip the step. Job seekers do not see this photo today [S11]: do not say "Job seekers see it too" |
| B06-Ready | business name | `POST A/me/register/business` `{…, staffNeededRows: [], permissions: ['business_matching','business_profile_sharing'], contactMe}` | `LiveB1Register.tsx:send` | The two permissions are required and must be ticked, not assumed: put them on this page. **Do not sign the agreement at sign-up** (v2 did): the design signs at B20b |
| B06b-Open | BZ code, prices | `RegisterResult`; prices `GET P/first-hire` → `firstHireFeePaise, laterHireFeePercent, gstPercent` | `api.firstHire` | Draw "+ GST" only when `gstPercent > 0` |
| R01-HowYouEarn | reward | `form-options.referral.rewardPaise` | `useReferralReward` | None |
| R02-AboutYou | name, area, role, tick | `POST A/me/register/referral` `name, type:'individual', individualRole, locality, pincode, latitude, longitude, whatsappPhone` | `LiveR1Register.tsx`; `screens/RegisterReferral/form.ts:toReferralForm`; `live/designPartner.tsx:PARTNER_ROLE_WORDS` | Roles: `auto_driver, shop_owner, existing_worker, other` (+ `shop_staff, security_guard`). "Student" → `other`. The tick does not sign anything: the server's three ticks come in R16 (2.17) |
| R03-Ready | code, link, QR | `GET P/home` → `share.link, share.qrText, share.whatsappText`, `code` (`RF-…`) | `LiveR3Refer.tsx:ShareCard`; `designPartner.tsx:LinkQr` | Code is `RF-00034`, not `MANJU150`; link is `…/p/ref/<slug>` |

### 1.2 SEEKER: finding, paying, after applying (J10–J44, S10)

| Screen | Data | Endpoint and fields | Reuse | Gap → until closed |
| --- | --- | --- | --- | --- |
| J10-Home | card, now card, jobs | `GET P/home`, `P/details`, `P/suitable-jobs?page=1`, `P/matches`, `P/journey`, `A/me/inbox` (unread) | `LiveJ2Home.tsx:newsOf, matchNews, leftToDo, aboutJob`; `designSeeker.tsx` | Verified tag only when `steps.idCheck`. Other work with numbers and "35 jobs": no source [S9], show names without numbers. Listen: no speech package, hide |
| J10b-HomeApplied | newest application | 1.3 state `sent` | `useApplications` | None |
| J10c-HomePicked | invite | `suitable-jobs` rows with `interest: 'other_side'` (always on page 1) | `LiveJ2Home.tsx` | No answer clock exists on an invite today [S5]: hide "24 hours" |
| J10d-HomeInterview | interview tomorrow | `matches[].meeting.startsAt`, else `home.interview` | `matchParts.tsx:fixedNext`, `designSeeker.tsx:nextMeeting` | None |
| J10e-HomeGotTheJob | job, first day | `journey.entries[]` `interview_done` + `result:'selected'` `selectedSalaryPaise, joiningDate`; `joined` | `designSeeker.tsx:jobFound` | None |
| J10f-HomeMoneyBack | refund due | `home.refund.state === 'due'` only | `designSeeker.tsx:RefundPart` | 2.9 |
| J10h-HomeChecking | payment looked at | `home.payment.state === 'confirming'` | `LiveP1Pay.tsx` | None |
| J10i-HomePaid | paid, ID left | `home.guarantee.paidWaitingForId` | `LiveJ2Home.tsx:leftToDo` | None |
| J10z-HomeBefore | – | – | – | Earlier design: **do not build** |
| J11-Menu | name, photo, links | `home.photoUrl` (own selfie), `GET A/me` | `live/LiveJ8Me.tsx` | None |
| J12-AllWork | works by group | `form-options.trades[] {name, category}` | `workSearch.tsx:workGroups` | No counts and no list of all jobs [S9]: show works without numbers; a tap filters the person's own list or offers "Add this work" |
| J13-Search | words, areas | `trades[]`, `A/me/places?q=` ; recents on the phone | `workSearch.tsx:findWork` | Server has no job search: it filters loaded jobs by `trade` and `area`. Popular areas: hide |
| J14-Jobs | jobs | `GET P/suitable-jobs?page=` → `jobs[] {id, trade, roleTitle, businessKind, area, salaryMinPaise, salaryMaxPaise, shift, workingHours, weeklyOff, extras, distanceKm, fits, notes, interest}`, `waiting`, `total`, `otherOpenings[]` | `LiveJ3Jobs.tsx:inOrder`; `interestParts.tsx:useKeepLooking, JobsWaitingCard` words, `hoursWords, extraWords, distanceWords, jobPay` | Only jobs in the person's works + 10 others. Pictures are the app's own, by trade. Alert for one work [S9]: use the one `jobUpdates` switch |
| J14-Driver, J14-Housekeeping, J14-Security, J14-Cook, J14-Helper, J14-Delivery, J14-Sales | same, one trade | same list, filtered on `trade`; for a work not in `details.trades`: `otherOpenings` | same | One component with a `work` param. Empty → J16 with "Add this work" (`PATCH P/details {trades}`, 3 at most) |
| J15-Filter | filter | on the phone over loaded pages: `salaryMaxPaise, distanceKm, shift, extras` | `LiveJ3Jobs.tsx:inOrder` | Full/part time and "newest" are not sent: hide both [S9] |
| J16-JobsEmpty | why empty | `almost[] {reason, jobs, payUpToPaise, nearestKm}`, `otherOpenings[]` | `interestParts.tsx:almostWords, AlmostCards` | "Look farther": `PATCH P/details {travelDistanceKm}`. "Tell me": `PUT A/me/notification-settings {jobUpdates:true}` |
| J17-JobDetails | one job | the row from J14 (no single-job route) | `LiveJ4Job.tsx`; `designSeeker.tsx:fitLines, paysEnough` | People needed, experience, days, about, kind of job are not sent [S9]: draw only rows that exist; `weeklyOff` gives the day off. Opened from an alert whose job is not on page 1 → load on, then "This job is closed" |
| J18-Business | six facts | `businessKind, area, distanceKm, workingHours, weeklyOff, extras` of the job row | `interestParts.tsx:businessKindWords` | Pay day, team size, owner, "what Laboura checked", other jobs: not sent [S11]. Hide. Never print "Laboura checked this business" today |
| J18b-BusinessOpen | name, address, person | `matches[].business {name, address, area, contactPerson, latitude, longitude}` once fixed | `matchParts.tsx:Fixed, mapUrl` | No shop photo for job seekers [S11]: drawn picture |
| J20-Pay499 | job, fee | `home.payment.amountPaise` or `money.feePaise`; job row | `LiveP1Pay.tsx:JobSeekerPage` | Gate and order: 2.3 |
| J20b-PayPopup | fee, pay | `LINK terms-and-payment {requestId, acceptTerms:true}` → refetch status `payPageToken` → `GET LINK summary` → `pay {amountPaise, payeeName, upiUri, qrSvg}` | `designForms.tsx:PaymentStep`; `payParts.tsx:UpiCard`; `sheet/links.ts:isUpiUri` | No "GST included" line: nothing from the server says it. `state: closed` → never pay on it |
| J20c-NoMoneyBack | rules | `GET LINK terms` → `trade, travelDistanceKm, shiftPreference, guaranteeFloorPaise, guaranteeDays, amountPaise`; words from the live terms | `steps.registrationTerms` | Rules shown must be the live terms (1.5), 2.8 and Q4 |
| J20d-BeforeYouPay | two ticks | `aadhaar_verification` consent and terms: 2.2 | `designForms.tsx:ConsentStep` | 2.2, 2.3 |
| J20e-ConsentForm | full text | `GET /legal/documents/job_seeker_terms?in=app&lang=` `bodyHtml, hash, version` | `verify/LegalBox.tsx`, `steps.legalDocument` | Server's text, not the design's draft |
| J21-PayScan | QR | `summary.pay.qrSvg, upiUri, payeeName, upiReference` | `payParts.tsx:UpiCard` | "Save QR" needs a package: offer "Share" or hide. The page moves by itself only after Finance matched the money |
| J22-PayChecking | state | poll `GET LINK summary` `state: pending/confirming/received/closed`; `POST LINK utr-hint {utr}` 12 digits | `payParts.tsx:AskedPayment, UtrForm, LOOK_AGAIN_MS` | **Matched by hand today.** Add the UPI number box here as in B21c. Never "a few seconds" |
| J22b-PaySlow | state | same | `designForms.tsx:PaidPage` | This is the normal page today. "Continue to ID check" → J26 |
| J23-PayFailed | failed | `status.payment.state: 'failed'` or `summary.state: 'closed'` | `payParts.tsx:Closed` | Nothing tells that a UPI try failed: show it only on those two states. "I did not pay" goes back to J20b |
| J24-PaySuccess | amount, date | `payment.confirmedAt, amountPaise, paymentId`, `receiptToken`; paid to `company.legalName` or `pay.payeeName` | `designForms.tsx:PaidPage`; `verify/stepsApi.ts:receiptUrl` | UPI number: only `P/payments paid[].referenceLast4` |
| J25-Selfie | live photo | `POST LINK selfie` multipart `photo, captureSource=live_camera` | `designForms.tsx:SelfieStep, CapturePage`; `verify/LiveCapture.tsx` | Comes BEFORE the payment today (2.3) |
| J26-IdCard | Aadhaar QR | `POST LINK aadhaar-qr {requestId, qrText}` → `result, offerOtherId, maskedReference` | `designForms.tsx:IdStep, ScanPage`; `verify/AadhaarScanner.tsx` | None |
| J27-IdOther | PAN, licence, voter ID | `POST LINK other-id/capture-nonce`, `POST LINK other-id` `idType pan/driving_licence/voter_id, idNumber, photo, captureNonce` | `IdStep`; `verify/IdCheckPanel.tsx:OTHER_IDS` | The server needs the typed ID number too: add the box |
| J28-IdChecking | result | `status.steps.idCheck`, `idCheck {waitingForTeamLead, partlyVerified, anotherIdRequested}`, `payment.guaranteeEndsAt` | `IdStep` results | "Your 30 days start today" only when `guarantee.startedAt` is set |
| J29-IdNotClear | reason | `AadhaarQrResult.result`: `name_mismatch, under_18, bad_signature, old_qr, unreadable, cert_missing`; `lastResult: photo_expired` | `IdStep` | `under_18` → registration stops, money back on request: words + chat |
| J30-ApplicationSent | the job | `POST P/suitable-jobs/:jobId/interest` → `interest: you/both`; errors `WORK_NOT_ADDED, NO_LONGER_SUITABLE, SIGN_UP_NOT_FINISHED, DELETION_PENDING` | `interestParts.tsx:useJobInterest, interestProblem` | 2.3 for who sends it and when |
| S10-AllowAlerts | phone permission | OS prompt → `PUT A/me/device {pushToken, pushPermission}` | `push/registration.ts:askPermission, registerDevice`; `push/PushBridge.tsx` (`mayAsk` false until here); `live/V2Push.tsx` | None |
| J31-Applications | all applications | 1.3 | `LiveJ7MyJobs.tsx:jobsTab, looseMatches`; `matchParts.tsx` | No list of my applications on the server [S8]: joined on the phone; a closed job drops out of "Sent". Day it was sent: not known |
| J32-ApplicationsEmpty | – | – | – | None |
| J33-ApplicationStatus | accepted, times to pick | `meeting.state: waiting_seeker` `timesOffered[], payBy` | `matchParts.tsx:matchWords` | Take back is refused once both said yes (`ALREADY_BOTH`): offer "No, not interested" (decline) instead |
| J33b-Waiting | sent | `interest: 'you'`; take back `DELETE P/suitable-jobs/:jobId/interest` | `useJobInterest.takeBack` | Also used for `waiting_business`: step 2 done, "The business now gives the times" |
| J33c-Booked | booked | `meeting.startsAt, endsAt`, `business` | `matchParts.tsx:Fixed` | None |
| J33d-Compare | all accepted | `matches[]` with state `waiting_seeker/booked` | `useMatches`, sort on `job.salaryMaxPaise` | "We close the others for you" is not done by the app's server: leave the line out [S8] |
| J44-BusinessWantsYou | the invite | row `interest: 'other_side'`, `notes[]` | `interestParts.tsx`, `fitLines` | 2.4. Button today "Yes, I want this job". "Nothing to pay" only when `steps.payment` |
| J34-PickTime | up to 3 times | `POST P/meetings/:id/accept {time}` (exact ISO from `timesOffered`) → `{booked}`; `payBy` | `matchParts.tsx:TakeInterview` | `payBy: null` = clock stopped: show no time limit. Clash is worked out on the phone (2.5) |
| J34b-MyFreeTime | free times | – | – | No route [S6]. Today "None of these" → J34b sends the picked boxes as chat to team; say "Our team helps you both. This offer still ends at {payBy}." |
| J34c-TimesSent | sent | – | – | Text: "We told our team". Not "the business picks in 24 hours" |
| J34d-SayNo | reason | `POST P/meetings/:id/decline` (no reason taken) | `LiveJ5Requests.tsx:NO_REASONS` | Reason is not saved [S6]: do not ask it, or only confirm. For a staff offer: 2.8 |
| J35-Interview | place, time, person | `matches[].business`, `meeting.startsAt`; staff-booked `journey.entries[]` `interview_booked` | `LiveJ6Interview.tsx`; `matchParts.tsx:visitOf, mapUrl`; `journeyParts.tsx:directionsUrl` | What to bring: general words only. Call: 2.13 |
| J35b-Call, J35c-Calling | call | – | – | No route [S13]: **not built as a call**. J35's button is "Call Laboura" (`support.phone`) or Message us |
| J36-InterviewProblem | problem | chat to team (see 2.12), `tel:112` | `LiveQ3InterviewIssues.tsx:ISSUES` | Change time → `POST P/interviews/:interviewId/time-change-request {text}` |
| J37-HowDidItGo | answer | `POST P/meetings/:id/answer {answer: selected/not_selected}` from `startsAt` on | `matchParts.tsx:HowDidItGo` | "It did not happen" has no answer value [S7]: chat to team, and the question stays open. Staff-booked interviews ask nothing of the job seeker in the app |
| J38-NotSelected | next jobs | `suitable-jobs` page 1 | – | None |
| J39-Selected | job, pay, day, place | `matches` `state: selected` + `journey` `selectedSalaryPaise, joiningDate, address` | `jobFound`, `JobFoundHero` | If only he said "selected" the state is `waiting_other_answer` or `check`: show "We ask the business too", not the party |
| J40-MoneyBack | refund due | `home.refund {state:'due', dueOn}`, `money.paidPaise`, `payments.payoutDetails.masked` | `RefundPart`; `LiveQ1Payment.tsx:refundWords` | 2.9 |
| J41-MoneyBackStatus | steps | `home.refund.state: due/with_finance/paid/not_owed`, `payments.refunds[] {status, paidAt, referenceLast4}` | `LiveQ1Payment.tsx:refundWords` | Dates only when the server has them |
| J42-Hits | hits | `journey.hits[] {id, reason, at, reversed}`, `counts.hits, hitsMax` | `journeyParts.tsx:WARNING_WORDS`; `LiveJ7MyJobs.tsx:Warnings` | Four reasons on the server, two in the design: 2.8 |
| J43-QuestionHit | reason | chat to team, text names the hit's reason and day | `LiveQ4Appeal.tsx` | No route [S12b]. "Our team answers in the chat", no number of days |

### 1.3 My applications: how the list is made (until [S8])

| Shown as | From | Next |
| --- | --- | --- |
| Waiting to be sent | pending apply on the phone (2.3) | J20, J25 or J26 |
| Sent | `suitable-jobs` rows `interest: 'you'` | J33b |
| A business wants you | rows `interest: 'other_side'` | J44 |
| Accepted, times come | match with `meeting: null` or `waiting_business` | J33b |
| Accepted, pick a time | `waiting_seeker` | J33 → J34 |
| Time picked, something left | `accepted`: `needs.payment` → J20; `needs.idCheck` → J25/J26; `needs.idWithTeam` → J28 | |
| Interview | `booked` | J33c → J35 |
| Tell us how it went | `answer_due` | J37 |
| Result | `waiting_other_answer`, `check`, `selected`, `not_selected`, `no_show` | J39, J38, J42 |
| Ended | `not_taken`, `declined`, `cancelled` | words only |
| Staff-booked, needs yes or no | `journey.entries[]` `kind:'offer'`, `canReply` | J34 look, `POST P/interviews/:id/reply` |
| Other staff-booked | `interview_booked, interview_done, interview_missed, interview_cancelled, interview_rescheduled, joined` | J35, J38, J39 |

Drop a journey entry whose interview is also in a match (`LiveJ7MyJobs.tsx:looseMatches`). 30-day number: `journey.guarantee {day, of, endsAt}`.

### 1.4 BUSINESS: jobs, people, pay, interview, staff (B10–B33)

| Screen | Data | Endpoint and fields | Reuse | Gap → until closed |
| --- | --- | --- | --- | --- |
| B10-Home | card, next, numbers, people | `GET P/home`, `P/hiring`, `P/people-counts`, `P/matches`, `P/shop-check`, `P/staff` | `homeNext.ts:homeNext`; `designBusiness.tsx:vacancyRows, useBusinessFacts, peopleLine`; `LiveB2Home.tsx:businessStatus` | "People applied" = sum of `theyInterested + both`. Verified tag = `tracker.verified`. `suspension`/`paused` → plain banner |
| B10b-HomeSetPin | shop not on map | `shop-check.placeName === null` or `state: 'photo'` | `shopParts.tsx:ShopNews` | Real pin is not marked on the server [S14]: also remember "later" on the phone |
| B10c-HomeNew | no vacancy | `hiring.vacancies` empty, no `drafts` | `homeNext` (`add`) | People near the shop: none before a vacancy, hide |
| B10d-HomeJobLive | 1 open | `people-counts.suit` | `homeNext` (`suit`) | None |
| B10e-HomeResult | result due | match `answer_due`; `home.interviews[] state:'result_due'` | `homeNext.ts:RESULT_DUE` | None |
| B10f-HomeHired | joining | `staff[] state:'joining_soon', joiningOn, guarantee` | `LiveB6Staff.tsx:guaranteeLine` | None |
| B11-PostJob | work, number, shift, days, experience | `POST P/vacancy-drafts {form:{tradeSkill, headcount, businessShiftId (best; or shift + workingHours), weeklyOff, experienceRequiredYears, …}}`; shifts `GET/POST P/shifts` | `bizParts.tsx:ShiftPick, experienceValue, VacancyFieldsForm` rules; `screens/AddVacancy/form.ts` | Full/part time has no field: hide [S15]. Times: make a shift with them (12 at most). Days a week → `weeklyOff` words |
| B12-PostJobPay | pay, extras, start, words | `salaryMinPaise, salaryMaxPaise, salaryPeriod, extras[] (food, accommodation, transport), startDate, description`; answer `warnings {belowLegalMinimum, legalMinimumPaise}` | `bizParts.tsx:belowMinimum, LowPay`; `form.ts:belowLegalMinimum` | Pay day: no field, hide [S15]. Petrol → `transport` |
| B12b-PinFirst | pin | as B03d, then confirm the draft | – | Rule lives in the app only [S14] |
| B13-JobPosted | vacancy, 3 people | `POST P/vacancy-drafts/:id/confirm {ownerToldMinimumWage}`; `P/…/suitable-people?page=1` | `LiveB8Setup.tsx`; `bizParts.tsx:PinConfirm` | **Needs a step-up (PIN today) before it is live** [S4]. `status: pending_tl_check` → "Our team looks at this vacancy first" |
| B14-Jobs | vacancies | `GET P/hiring` `vacancies[] {id, code, trade, role, openings, filled, salary…, status, startDate, counts}`; `people-counts` | `designBusiness.tsx:vacancyRows, vacancyTitle`; `bizParts.tsx:payLine, countsLine, VACANCY_WORDS, shownStatus` | Hours, days, extras are not in the list: from `P/vacancies/:vid` for the cards on screen, or leave out |
| B14b-FirstVacancy, B14c-NothingPosted | – | same | `homeNext` | None |
| B14d-Closed | filled ones | rows `filled/closed`, `staff[]` by `vacancyCode` | `designBusiness.tsx:isOver` | "Post again" opens B11 with the values (new draft) |
| B15-OneJob | one vacancy | `GET P/vacancies/:vid` → `openings, filled, shift{name,startTime,endTime}, startDate, description, extras, canEdit, canClose, canConfirm, interviews.upcoming` | `LiveQ6Vacancy.tsx`; `bizParts.tsx:shiftWords` | An edit (`PATCH`) sends an open vacancy back to `awaiting_confirmation`: say it before saving, then confirm again |
| B16-CloseJob | reason | `POST P/vacancies/:vid/close {reason: filled_elsewhere/not_needed/other, note?}` | `LiveQ6Vacancy.tsx:CLOSE_WORDS` | "Pay or work has changed" → `other` + note. Closing cancels the booked interviews and tells both; a paid position is not given back by itself: say "Message us about your payment" when one is open. `409` when someone is selected |
| B17-Applicants | people who applied | `GET P/vacancies/:vid/suitable-people?page=` rows `interest: other_side` (`ref, firstName, age, trade, yearsExperience, languages, distanceKm, shift, fits, notes, availableFrom, wants`) | `LiveB3People.tsx:peopleFilters`; `interestParts.tsx:useSuitablePeople` | They are NOT listed first and there is no filter [S8]: load on until `theyInterested` are found; **60 list calls an hour per account** (`429 LIMIT_REACHED`). No photo, no Verified mark, pay wanted only in a `pay` note. Match %: 2.16 |
| B17b-PeopleWhoSuit | people who suit | rows `none` / `you` | same | Invite = `POST …/:ref/interest` (free, no payment today): 2.4. "2 hours left": hide. `waiting` reasons → words |
| B18-ApplicantsEmpty | none | `people-counts` zero | – | None |
| B19-Person | compare | person row + `P/vacancies/:vid` | `LiveB4Candidate.tsx:whyFits` | Came to interviews, answers, missed calls, "what we checked": not sent, hide. X (no) is kept on the phone only [S8]; Undo works the same way |
| B20-ChoosePlan | prices | `GET …/matches/:ref/plans` → `plans[] {plan: single/full, feePaise, gstPaise, totalPaise, feePercent, salaryBasisPaise, people, freeRebookings, replacement}`, `covered`, `agreementSigned`, `check`, `paymentsOn`, `seekerHours`, `times`. Needs both yes | `matchParts.tsx:PickThisPerson, planPoints` | 2.5, 2.6. `covered` → skip the plan, straight to B23. Example uses the real vacancy, not ₹15,000 |
| B20b-BeforeYouPay | agreement | `POST P/links {purpose:'business_agreement'}` → `GET /consent/:token` → `POST /consent/submit {token, signedName, purposes:[agreement_terms, agreement_authority, call_recording], textHash}` | `LiveB1Register.tsx:sign`; `steps.signAgreementWithoutCode` | Three ticks on the server, two in the design: show the server's three. Owner only: else `OwnerMustSign`. `check !== 'done'` → shop check first |
| B21-Pay | total | `POST …/matches/:ref/meeting {plan, times:[{date, time}]}` → `payment {amountPaise, payPageToken}` | `matchParts.tsx:PayForPosition` | Times come before the payment today (2.5) |
| B21b-ScanToPay | QR | `GET LINK summary` `pay` | `payParts.tsx:UpiCard` | As J21 |
| B21c-PayChecking | UPI number | `POST LINK utr-hint {utr}`; `matches[].meeting.state` leaves `waiting_payment` | `payParts.tsx:AskedPayment, UtrForm` | "Hours, not minutes" wording; no promise of a time |
| B22-PaymentDone | paid | `summary.state: 'received'`, `meeting.paid` | `AskedPayment` | Then the person has `seekerHours`. Invoice from B36 |
| B23-InterviewTime | 1–3 times | same POST, or `POST P/meetings/:id/times {times}` in `waiting_payment/needs_times` | `matchParts.tsx:pickable, TimePicker, NewTimes` | At least `times.notBefore`, inside `times.from–to` (10:30–18:00 by default), up to `times.max`. Where and who: read-only from the shop and contact person |
| B23b-AskedNewTime | his free times | – | – | No route [S6]: screen not reachable |
| B24-Interviews | all | `P/matches` + `home.interviews[]` + `vacancies/:vid.interviews` | `matchParts.tsx:businessTab`; `designBusiness.tsx:InterviewCard` | Waiting = `waiting_payment, needs_times, waiting_seeker`; Fixed = `booked`; Done = rest |
| B25-Interview | one | match `person.name` (full once fixed), `meeting`, person row | `matchParts.tsx:Fixed` | Call: 2.13. Change time: `POST P/interviews/:id/time-change-request` (interview id from `home.interviews[]`), staff then do it. Cancel before it is fixed: `DELETE P/meetings/:id` |
| B25b-Call | – | – | – | As J35b |
| B26-Result | answer | `POST P/meetings/:id/answer` | `matchParts.tsx:HowDidItGo` | Selected / Not selected from `startsAt`; Did not come only after `endsAt`. Staff-booked: `POST P/links {purpose:'interview_result', interviewId}` → `steps.submitInterviewResult` (`screens/InterviewResult`) |
| B27-FirstDay | pay, date | the same call: `{answer:'selected', salaryPaise, joiningDate}` (both required, **cannot be changed after**) | `HowDidItGo` | So "Selected" is saved only here, not at B26. 2-day rule: 2.7 |
| B28-Hired | facts | `staff[]` new row, `guarantee {endsOn, replacementsLeft}` | `LiveB6Staff.tsx:guaranteeLine` | Replacement rows only when `guarantee.plan === 'guarantee'` |
| B29-NotSelected | reason | `{answer:'not_selected', reason}`: experience → `experience`; wanted more pay → `salary_expectation`; timing → `not_suitable`; something else → `other` | – | "Did not come" → `no_show` answer. After it: `covered.peopleLeft` decides between "pick the next person, nothing to pay" and "take a new plan" |
| B30-MyStaff | staff | `GET P/staff` `staff[] {placementId, firstName, trade, joinedOn, joiningOn, salaryPaise, state, guarantee, claim, canReportLeft}` | `LiveB6Staff.tsx` | First name only |
| B31-Worker | one | same row | `guaranteeLine, claimWords` | `state: fee_due` (staff-booked) → B36 |
| B32-WorkerLeft | day, reason | `GET P/workers`; `POST P/workers/:placementId/left {workerLeftOn, reason, note}` | `LiveB6Staff.tsx:reasonWords, reportProblem` | Show the server's `reasons.covered / notCovered / neverJoined`, not the design's six (2.7) |
| B33-ReplacementStatus | steps | `staff[].claim {state, decisionDueAt, replacementDueAt}` | `LiveB6Staff.tsx:claimSteps, claimWords`; `screens/biz/claim.ts` | Laboura fixes replacement interviews (`start` refuses): hide "See people" |

### 1.5 ACCOUNT: profile, help, settings, partner, special (J45–J52, H*, L*, B34–B41, R10–R18, X*)

| Screen | Data | Endpoint and fields | Reuse | Gap → until closed |
| --- | --- | --- | --- | --- |
| J45-Profile | card, numbers, rows | `home`, `details`, `journey.counts`, `payments`, unread | `LiveJ8Me.tsx:workLine, detailRows, payWanted` | Applied = rows of 1.3 that were sent |
| J46-EditProfile | details | `GET/PATCH P/details` `values, locked, pending, canEdit` | `LiveJ2fSalaryNudge.tsx:startDraft, problemsOf, LOCK_WORDS` | Least pay and start date lock `paid` → "Ask us to change" (chat to team). Name, birth date: a change that differs from the ID waits in `pending` |
| J47-Documents | selfie, ID, terms, hits | `home.steps`, `GET P/documents` `documents[] {kind, title, signedAt, copyUrl}`, `journey.hits` | `LiveX4Privacy.tsx:SignedDocuments`; `api.signedCopies` | Day of the selfie and check: not sent, leave out |
| J48-Notifications | alerts | `GET A/me/inbox?cursor&limit`, `POST …/:id/read`, `/read-all` | `LiveX1Alerts.tsx:alertDays, alertLook`; `push/pushApi.ts` | The server writes them in English: put them in the person's language with `live/alertText.ts`. Targets: 2.11 |
| J49-Settings | rows | `GET A/me`, app version | `auth/installation.ts:deviceInfo` | Fingerprint lock: package not installed, hide |
| J50-Payments | paid, due | `GET P/payments` `due[] {id, kind, amountPaise, payPageToken}`, `paid[]`, `refunds[]`, `payoutDetails`; `home.money` | `LiveQ1Payment.tsx:paidLine, refundWords`; `paymentWords.ts` | "Nothing more to pay" only when `money.state === 'full'` (2.3) |
| J51-Receipt | receipt | `paid[].receiptUrl` (signed page) | `screens/Receipt/receipt.ts`; `sheet/links.ts:openReceiptPage` | PDF = the page's own print. GST row only if the receipt has it |
| J52-MoneyBackAccount | UPI or bank | `POST P/links {purpose:'payout_details'}` → `/payout-accounts/link/:token`, `/send-otp`, `/submit {method, upiId or accountNumber+ifsc}` | `live/PayoutForm.tsx`; `api.payoutLink` | The code comes on WhatsApp also in PIN mode (`CODE_NOT_DELIVERED` → chat). Masked afterwards, `activeFrom` = 48 hours |
| H01-Help | links | `config` | `LiveX2Help.tsx` | None |
| H02-FAQ | answers | in the app | `LiveX2Help.tsx` words | Answers must follow today's rules (2.5–2.9), no amounts typed in |
| H03-Contact | call back | `POST A/me/callback-requests {profileId, topic, note, preferredFrom, preferredTo}` | `LiveX2Help.tsx:CALL_WINDOWS, requestLine` | Needs sign-in: before login show `support.email` and `support.phone` only [S16]. One open request at a time: a second answers 200 with the OLD one; read `GET A/me/callback-requests` first and say it |
| H04-Chat | chat | `GET A/me/chat`, `POST …/messages`, `/person`, `/read`, `/close`, `/messages/:id/report` | `LiveX5Chat.tsx` | No photo [S12b]: hide. Assistant only after its own yes |
| H05-Complaint | complaint | – | – | No customer route [S12]: chat to team, text starts "Complaint: {topic}". Button "Send to our team". Hide photo |
| H06-ComplaintStatus | number, steps | – | – | No number exists today: not shown, goes to H04 instead |
| H07-Terms | rules, links | `GET /legal/documents/:key?in=app` `summary[]` | `steps.legalDocument`, `reading.ts:summaryReading` | Main rules = the live summary, not the design's (Q4, Q6) |
| L01-DataNotice | text | privacy part of the live terms | `LiveX4Privacy.tsx` | Server has no separate notice [S17]: open the live text |
| L02-JobTerms | text | `job_seeker_terms` `bodyHtml` v1.5 | `verify/LegalBox.tsx` | Q6 |
| L03-BusinessAgreement | text | `business_agreement` v1.4, app wording with `in=app` | same | Q6 |
| H08-Privacy | summary | `me.grievanceContact`, `company.grievanceOfficer` | `LiveX4Privacy.tsx`; `screens/shared/CompanyInfo.tsx` | Keep only lines that are true today; area names need the OpenStreetMap credit |
| H09-About | company | `config.company` | `CompanyInfo.tsx`, `useCompany.ts` | None |
| H10-Logout | – | `POST A/auth/sign-out` | `AuthProvider.signOut` | SCREENS.md says S03; that screen does not exist: go to S04 |
| H11-DeleteAccount | kept, lost | `GET A/me/deletion`; step-up `delete_account`; `POST A/me/deletion/now`, else `POST A/me/deletion`; `/cancel` | `LiveX3Delete.tsx:keptLine, deleteProblem` | 2.18 |
| H12-ChangeNumber | codes | step-up `change_phone`; `POST A/me/phone-change/send, /verify`; `/lost-old/send, /verify` | `screens/ChangePhone/index.tsx` | In PIN mode all four answer `409 SIGN_IN_BY_PIN`: show "Our team changes it with you" + chat |
| H13-AlertSettings | switches | `GET/PUT A/me/notification-settings {service, jobUpdates, promotions, serviceLocked}` | `LiveX1Alerts.tsx:AlertSwitches` | None |
| H14-SwitchProfile | profiles | `GET A/me`, `PUT A/me/last-profile` | `accountParts.tsx:OtherProfiles` | None |
| H15-MyPermissions | permissions | `GET P/permissions` `permissions[] {purpose, title, description, withdrawal, required, given}`; step-up `permissions`; `POST P/permissions/:purpose {given}` | `live/MyPermissions.tsx` | Show the server's six with its own `withdrawal` line before switching off (it ends the refund, 2.2). "Copy of my details": chat to team |
| B34-Profile | card, rows | `home`, `hiring`, `shop-check.photoUrl`, `people-counts` | `designBusiness.tsx:useBusinessFacts` | "How a job seeker sees us" shows only what is really sent (1.2 J18) |
| B35-Details | details | `GET/PATCH P/details` `name, businessType, shopNumber, street, landmark, locality, pincode, openingTime, closingTime, workingDays, billingName, billingEmail` | `LiveJ2fSalaryNudge.tsx`; `screens/EditDetails/fields.ts` | GST number is not here: `POST P/shop-check/proof {kind:'gst', number}` or chat. Languages at work: no field, hide. Locked after signing |
| B36-Payments | due, paid | `GET P/payments` (owner only, else 403) kinds `position_fee, placement_fee, first_hire, guarantee_upgrade, replacement_upgrade` | `LiveQ1Payment.tsx`, `paymentWords.ts` | Staff-booked hires can still have a fee due: keep "Due now" |
| B37-Invoice | invoice | `paid[].invoiceUrl` else `receiptUrl` | `sheet/links.ts` | `invoiceUrl` comes only for `placement_fee, replacement_upgrade`, **not for `position_fee`** (`INVOICED_ON_PLACEMENT`), though its invoice exists [S15]: show the receipt and say "Ask us for the invoice" |
| B38-Agreement | signed copy | `GET P/agreement` `signedAt, version, summary{…}, signedCopyUrl` | `api.agreement`; `screens/biz/BizAgreement.tsx` | Not signed → "You sign before your first payment" |
| B39-Team | people | `GET P/team`, `DELETE P/team/:memberProfileId` | `api.team, removeTeamMember` | No numbers, no invite route [S18]: hide the form; "To add a manager, message us" |
| B40-Notifications | alerts | as J48 | same | same |
| B41-MyPermissions | permissions | – | – | `P/permissions` is for job seekers only (409 for a business) [S2]: show what was agreed (B38, sign-up ticks) as text and "To stop one, message us" |
| R10-Home | money, people | `GET P/home` `money {duePaise, approvedPaise, paidPaise, rewardPaise}`, `GET P/referrals` | `LiveR2Home.tsx:personPill, personSub`; `partnerParts.tsx:checksLeftHere` | Coming = due + approved. Checks left show on top |
| R11-Refer | link, QR, code | `share` | `LiveR3Refer.tsx:ShareCard` | None |
| R12-SendNumber | lead | `POST P/referral-leads {name, phone, kind, area, personAgreed:true}` | `LiveR3Refer.tsx:checkLead, toLeadBody, leadProblem` | Only with `config.referralLeads` and the four checks done (`403 registration_unfinished`) |
| R13-NumberSent | – | answer `stage: with_team` | – | None |
| R14-People | people | `GET P/referrals` `stage: lead_sent/registered/paid/interview/joined/not_joined`, `earning` | `LiveR4Payouts.tsx:personStage, personLine` | `paid` → "Applied". "Not finished" and the reminder: no number and no such stage, hide |
| R15-Earnings | lines | `GET P/earnings` `lines[], payoutDetails, changePendingUntil` | `LiveR4Payouts.tsx:RewardStages` | None |
| R16-PayoutAccount | ID, UPI | `POST P/links {purpose:'referral_registration'}` → terms, selfie, `aadhaar-qr`/`other-id`, `upi`; later changes `payout_details` | `LiveJ9Verify.tsx` partner part; `screens/Verify/PartnerSteps.tsx` | Steps are terms → selfie → ID → UPI (2.17) |
| R17-Profile | card | `home`, `details` | `LiveR6Me.tsx` | None |
| R18-Notifications | alerts | as J48 | same | "Did not finish": not sent, hide |
| X01-NoInternet | saved copy | phone | `lib/offlineCache.ts, useOfflineQuery.ts` | Jobs page 1 only |
| X02-SomethingWrong | error | – | `components/AppError.tsx`, `api/errorText.ts` | `LIMIT_REACHED`, 401 blocked/deleted have their own words |
| X03-Loading | – | – | – | None |
| X04-UpdateApp | version | – | – | No minimum version in `config` [S16]: page built, never opened |
| X05-OnHold | switched off | `home.guarantee.status: 'deactivated'` / `nextAction: 'pay_again'`, `journey.hits` | `LiveJ2Home.tsx:newsOf` | No way to pay again in the app: `terms-and-payment` refuses a deactivated person [S12b]. Button "Message us to start again" |
| X06-NewTerms | changes, tick | `home.legal {needsReconsent, currentVersion}`; `GET P/legal`; step-up `accept_terms`; `POST P/legal/accept {purposes, language, textHash}`; business: agreement link | `screens/UpdatedTerms/index.tsx`; `accountParts.tsx:TermsChangedCard` | No "what changed" text: show `document.summary`. It blocks before anything else (`409 RECONSENT_REQUIRED`) |

---

## 2. Where the design and the server differ

### 2.1 Sign-in

- **Server now:** `pin` + `app_signup_code`. Number → code once → person makes a 4-digit PIN → later number + PIN, no code. `POST A/auth/otp/*` answers `SIGN_IN_BY_PIN`.
- **App today:** three branches by config. (a) `signInMode:'otp'` → S04 → S05 → home, as designed (`POST A/auth/otp/send, /verify`). (b) `pin` + `pinNeedsCode` → S04 → S05 → **two extra blue pages "Make your PIN" and "Type your PIN"** in S05's look, with "Forgot PIN" by code (`resetByCode`). (c) `pin` only → no S05. Also `locked` and `needs_help` pages.
- **Do not** make a hidden PIN in the app to imitate code-only login: it signs out the person's other phones each time and removes the fresh proof that deleting, permissions and vacancies rely on.
- **Every step-up** (`confirm_vacancy, permissions, accept_terms, delete_account`) is PIN today (`POST A/auth/step-up/pin`), a WhatsApp code in `otp` mode (`/auth/step-up/send, /verify`). One shared sheet "Confirm it is you" with both.
- **Right server change [S1], being built:** switch `app_code_sign_in`, flag `codeSignIn`. `POST A/auth/otp/send, /verify` open the session and `/auth/step-up/send, /verify` work, inside PIN mode; registering needs no second code; PIN stays for older apps and office help. The app then reads `codeSignIn` **before** `signInMode`. Simply setting `CUSTOMER_SIGNIN_MODE=otp` is not enough: the office's PIN help and "no WhatsApp" way in stop (`pinModeOnly`), and every registration needs a second code (`purpose: register`).

### 2.2 Permissions in stages

| Design asks | When | Server purpose | Needed today |
| --- | --- | --- | --- |
| Use my details to run my account | S04 | `job_matching` + `job_updates` | with all five |
| Show my profile to businesses | J07 | `profile_sharing` | with all five |
| Check my selfie and ID | J20d | `aadhaar_verification` | with all five |
| I have read and agree (terms) | J20d | terms acceptance (`textHash`) | at the consent, again at `terms-and-payment` |
| Record calls | first call | `call_recording` | with all five |
| Offers and news | H15 | `promotions` | optional |

- **Server now:** `/consent/submit` accepts any subset, but the person stays `lead` until all five are given, and a `lead` sees no jobs (`waiting: 'consent'`). The ₹499 is refused without all five.
- **App today:** at J07 the button opens one sheet, "Your permission", with the server's own six lines and the terms, nothing ticked, sent as in `savePermission`. The J07 tick and the S04 tick are not sent as consents. J20d then shows the terms tick only. With `stagedPermissions` on, the design's order is used.
- **Right server change [S2], being built:** switch `app_staged_permissions`, flag `stagedPermissions`, with the server's own words in six languages and the exact words kept. What it must do: app links accept stages; app lists need only `job_matching` + `profile_sharing`; payment from the app needs those + `aadhaar_verification` + `job_updates` + terms; staff lists and matching keep needing all five. A business gets `GET/POST P/permissions` too.
- **Traps:** (1) with the flag off, switching off `call_recording` or `job_matching` pauses an active profile and ends the refund, though the design says calls are a free choice; (2) a "No" to recording must not leave a `Consent` row without a permission: with any such row staff can no longer press Call for that person (`call.service.ts` near line 751, 403). Switching it off later in the app leaves exactly such a row (`withdrawnMethod: app_free_choice`), so the call rule needs a look before the switch goes on. And a person who was never asked can still be called: that call is recorded as the consent call, which the new notice ("only if you allow it") does not say; (3) never raise `DEFAULT_NOTICE_VERSION` or the terms version for this: everybody would be asked again.

### 2.3 Free profile, ₹499 at the first Apply, ID check after

- **Server now:** Interested is free; nobody is asked for money before a business has paid and given times. Paying earlier is allowed (the registration link), so the design's order works. The server's own steps are consent → **selfie** → payment → ID.
- **App today, on Apply:** `steps.payment && steps.idCheck` → send Interested at once (J30). Else keep `{jobId, at}` on the phone (per profile) and go J20 → J20d → **J25 selfie** → J20b/J21 → J22/J22b → J24 → J26 → J28 → send → J30. So "1 of 2 / 2 of 2" becomes selfie before paying, ID after: change those two labels. If `payment.state` is `confirming`, never ask for money again; go to J26.
- The kept application is sent when `home.status` is `active` and the app is open. When the ID waits for our team, J28 says "Open the app when we tell you, and your application goes". The app must not say it was sent.
- `waitingForTrade`, `stopped: under_18`, `underReview`, `RECONSENT_REQUIRED` each have their own words; no payment page in those.
- **Amount:** `home.payment.amountPaise`. An app link always asks the full fee, never ₹99. People who paid ₹99 through the bot have `money.state: 'first'` and may apply; `money.leftPaise` is shown only when `money.balanceRequest` or `payments.due[]` has it (Q8).
- **One fee covers 3 interviews** (`appSeekerInterviews`), the design says "as many as you want until selected". Applications are unlimited, so write only "Apply to as many jobs as you want" (Q3).
- **Right server change [S4a], being built:** switch `app_pay_to_apply`, flag `payToApply`, answers `409 PAY_FIRST / ID_FIRST {missing, held}`, table `AppHeldApplication`. With it the phone keeps nothing. What the design still needs from it: for app links, payment before the selfie; an application kept by the server and sent by itself when the ID passes; `409` when an unpaid person applies, so the rule is not only in the app.

### 2.4 Invite ("A business wants you")

- **Server now:** a business can pay and give times only after BOTH said yes. Invite = Interested, free.
- **App today:** B17b "Invite" is free, no plan page. J44 "Yes, I want this job" → (unpaid: 2.3) → `interest` → `both` → J33b "The business now gives the times". On the business side the match appears with `meeting: null` → B20.
- **Applicant:** B17/B19 "Call for interview" → `POST …/:ref/interest` → `both` → `GET …/plans` → B20, or B23 when `covered`.
- **Right server change [S5], partly in `app_pay_to_apply`** (a business can invite someone who did not apply): the business pays and sends times with the invite; the person's yes is the time they pick; an answer deadline.

### 2.5 Plans, prices, times: every number that differs

| Point | Design | Server (code) | App today |
| --- | --- | --- | --- |
| 15% of what | lowest pay (agreement 5.5; example ₹15,000 of 15,000–20,000) | **highest** monthly pay of the vacancy (`app-meeting.service.ts:price`) | print `salaryBasisPaise`: "15% of ₹20,000, the highest pay in your vacancy" (B20, B21) |
| People on 15% | as many as you want | `people` = 3, one after the other | print the server's number (B20, B21, B22, B29) |
| People at once | several | one: the next opens after the last interview is answered (`POSITION_LOCKED`) | say "one after the other" |
| ₹499 | one person | `single`: 1 person; no reply or "no" → next person on the same payment | matches the design's 6.3, better |
| No-show | "one more free" | `freeRebookings` = 1 for the position | print it |
| Price source | ₹499 / 15% | `firstHireFeePaise`; percent = the signed agreement's, else `placementFeePercent` | never typed in |
| GST | +18% in B20, B20b, B21, B36, B37, B38, J20b, J51 | `gstPercent` × fee; AGENTS.md says 0 until registered | rows only when `gstPaise > 0`. **Check that production's pricing has 0** |
| Order | plan → agreement → pay → times | plan **and** times in one call, then pay | B20 → B20b → **B23 → B21** → B22 → B24 |
| Earliest time | tomorrow | 24 hours from now, 10:30–18:00, 1-hour slots | from `times` |
| Times passed while the money was matched | – | `needs_times` | B23 again, "You do not pay again" |
| Money back, business | 15 days / 3 days | staff by hand (`POST /refunds/position-fee`), no number of days | "No interview can be arranged? Message us for your money back." |
| Hired outside | 22.5% | `bypassPenaltyPercent` in `P/agreement` | from the server |
| `FIRST_HIRE_NOT_USED` | – | an old ₹499 first hire without a person | words of `meetingProblem`, chat |

Clash (J34): on the phone, a time less than 1 hour from another `booked` `startsAt` is off, with the reason.
**Right server change [S6a]:** start without times (`needs_times` after payment); fee basis and people as Pricing settings whose defaults keep today's numbers.

### 2.6 Shop check, pin, agreement before the first payment

Order on the way to B21: `plans.check`: `photo` or `proof` → B04 / proof box; `call` → "We call you, {calls.from}–{calls.to}"; `vacancy` → wait; `failed/blocked` → chat. Then `agreementSigned: false` → B20b.
With the business check off (default) `check` is `done` and nothing waits; `holds: false` means the photo is for the card only. "No job goes live without a pin" is the app's own rule (B12b) until [S14].

### 2.7 Replacement

- Closed reasons of the server: covered `resigned, absconded_3_days, never_joined, serious_misconduct, repeated_absence, skill_gap_15_days, misrepresentation, medically_unfit_or_relocated`; not covered `business_closed, role_changed, salary_unpaid, unsafe_workplace, fired_without_reason, hired_own_person`. The design's "I do not know" has no value: leave it out, never guess one.
- Reporting is not the claim: the team calls, then a Team Lead decides. B33 steps from `claim.state`.
- "Tell us within 2 days that the person joined, or no replacement": **no route, no rule on the server and not in the live agreement.** App today: do not print it as a rule; say "We call you both on the first day". [S7] + Q9.

### 2.8 Hits and saying no

- Server hits: `no_pickup, offer_declined, offer_no_reply, interview_no_show`. The automatic rule is paused (`automatic_hits` off); staff can still record all four. Three hits switch the profile off.
- In the app flow a decline or no answer to a business never makes a hit, so "Saying no is not a hit" is true on J34d and J44.
- For a **staff offer** (`journey` `offer`) "no" can be one: send without `confirmHit`; on `409 CONFIRM_HIT {hitsNow, hitsMax}` show it and ask again. Never write "not a hit" there.
- J42: show each reason as it is; the "What is not a hit" box must follow the live terms until Q4 is answered.

### 2.9 Money back for the job seeker

- **Server now:** after 30 days `refund.state` becomes `due` by itself and the person is on the staff's list. Finance or the CEO pays, after a recorded check call. There is no "ask" route and no "keep looking".
- **App today:** J10f / J40 only when `due`. "Give my money back" → no `payoutDetails` → J52 first; then chat to team "I want my money back", remembered on the phone; J41 from `refund.state`. Add "We call you once before we send it." "Keep looking for me" only closes the page. No "7 working days" promise.
- `not_owed`: say "The money back does not apply" + chat, never guess the reason.
- Before a passed ID check (under 18, ID not verified): full amount, only when asked → chat to team.
- **Right server change [S12]:** asking for the money back is being built (`appRequests`); "keep looking" and paying again after 3 hits are not.

### 2.10 Results

Both sides answer once (`MEETING_CHANGED` if twice). `not_selected` by the business leaves the person 24 hours to say something else, and keeps the next person locked. `check` = answers differ, staff look: "Our team asks you both". Nobody sees the other's words.

### 2.11 Alerts

Server sends `deepLink: /home` for almost everything; the app picks the screen from `kind`. Old tables to replace: `push/deepLinks.ts:targetFor`, `LiveX1Alerts.tsx:jobSeekerScreen/businessScreen/partnerScreen`.

| Kind | Job seeker | Business |
| --- | --- | --- |
| `job_match` | J14 | – |
| `interest_from_business` / `interest_from_job_seeker` | J44 (`data.vacancyId`) | B17 |
| `meeting_match`, `interest_both` | J33b | B20 |
| `meeting_waiting` | J34 | – |
| `meeting_fixed`, `interview_booked`, `interview_reminder_*`, `interviews_today` | J35 | B25, B24 |
| `meeting_not_taken`, `meeting_needs_times` | – | B17, B23 |
| `match_gone` | J31 | – |
| `interview_result_due`, `offer_check` | J37 | B26 |
| `interview_selected` / `interview_not_selected`, `selection_cancelled`, `interview_cancelled` | J39 / J38, J31 | B24 |
| `payment_confirmed`, `fee_paid` | J24 (ID left) or J50 | B22 or B36 |
| `refund_*` | J41 | B36 |
| `id_check_approved`, `id_check_retry` | J28, J26 | – |
| `hit_recorded` | J42 | – |
| `joining_*`, `job_checkin` | J39 | B31 |
| `claim_decided`, `replacement_*` | – | B33 |
| `selected_pay_fee` | – | B36 |
| `shop_check_ok`, `shop_check_not_ok`, `vacancy_confirmed`, `candidates_shared` | – | B10, B15, B17 |
| `referral_*`, `payout_*` | R14, R15 (partner) | |
| `chat_reply` | H04 | H04 |
| `signup_reminder`, anything unknown | Home | Home |

Push words never carry names or amounts. Job alerts need the `jobUpdates` switch and the consent.

### 2.12 Help: why chat and not "call me back"

An account can have only one open call-back request; a second is silently the old one, and the office side never closes an `assigned` one (contract §10). So problems (J36, J43, J40, H05, X05, S07d after sign-in) go to chat with `toTeam: true`: 1,000 letters, 60 messages an hour, team hours in `team.open / nextOpensAt`. Urgent ones ("asked me for money", "I feel unsafe") also show `tel:112` and `support.phone`; chat has no "urgent" mark [S12b], so do not promise "We look at this first".

### 2.13 Calls through Laboura and recording

No customer route makes a call; `telephony` and `call` are staff only. Today: "Call Laboura" when `support.phone`, else "Message us". Words: "Your number stays hidden. Our team connects you." No J35b/J35c/B25b page, no recording question. Being built: flag `appCalls`. Its switch text says TeleCMI cannot join two people today, so the team gets a follow-up to call both: then J35b must say "Our team calls you both", **not** "Calling…", and J35c/B25b stay off until a real joined call exists. Each tap then costs staff a task.

### 2.14 Photos

- People lists send no photo at all: show the first letter and the trade picture. No blur made in the app, ever.
- After booking, `home.interviews[].candidate.photoUrl` and the vacancy page carry the clear selfie (5-minute link). For **staff-booked** interviews this is also sent while the interview is only `offered`, before any payment: do not use it in the blue app before `booked` (Q7).
- The only picture of a person is the live selfie. A profile photo at J01/J46 and its blurred copy need [S10].

### 2.15 Job lists

`suitable-jobs` covers the person's works, plus 10 of other works. There is no "all open jobs", no count by work or area, no single job, no search, and nothing before a profile exists. This is the biggest gap between design and server for job seekers [S9]. Every number on J03, J04, J05, J10, J12, J14-* that has no source is left out, not guessed.

### 2.16 Match percent

The data notice says five things, 20 points each: work, distance, pay, shift, first day. People list: work is always met; `notes[]` codes `distance, pay, shift, start` say what is not. Percent = 100 − 20 × notes, **only** when `fits` is true or `notes` is not empty; else "Some details are missing". Job list: the start date is not told, so no percent there: "Suits you" when `fits`, else the notes in words.

### 2.17 Partner

Server steps after R02: terms (three ticks: `agreement_terms, call_recording, aadhaar_verification`), selfie, ID, UPI. Sharing the link works at once; sending a number and money out need all four. R03 and R10 show "Finish 4 short checks to get your money" → R16. 18+ is only a tick here; the ID check decides. `paused` → `partnerParts.tsx:PAUSED_TEXT`.

### 2.18 Delete, terms

- H11: load `GET A/me/deletion`. `canDeleteNow` → step-up → `deletion/now` `200 done` → sign out. `409 DELETE_BLOCKED` → blockers in words + "Ask our team to delete" (`POST A/me/deletion`). `GUARANTEE_WARNING_REQUIRED` → tick, resend `refundLossAcknowledged: true`. `202 in_progress` → "Our team finishes it". "You will lose your ₹499" only when `guaranteeRunning`; when `refundOwed`: "We first send your money".
- X06: the live terms are job seeker 1.5, notice 1.4, business 1.4, partner 1.0. The design's texts are new drafts with `[to be added]` places.

### 2.19 Posting a vacancy

Draft → confirm with a step-up. In v2, jobs typed in the sign-up opened with no PIN (`vacancies.opened`) when `appInterviews` is on. App today: B12 "Post vacancy" → "Confirm it is you" sheet → B13. Only the vacancy's contact person can confirm (else `403`): a manager sees "The owner has to confirm". Edit puts a live vacancy off until confirmed.

### 2.20 Additive server changes, by weight

"Being built" = seen in the working tree on 2 Jan, not finished and not tested by me.

| # | Change (all behind a switch, off by default; new columns nullable) | Opens | State |
| --- | --- | --- | --- |
| S1 | Login by code only; step-up by code beside the PIN | S04–S06, H12 | Being built: `codeSignIn` |
| S2 | Permissions in stages for app people; business `permissions` | S04, J07, J20d, H15, B41 | Being built: `stagedPermissions` |
| S3 | "This is not me": close the link, tell staff; delete nothing | S07d | **Nobody** |
| S4 | Confirm a vacancy without a second proof right after posting | B13 | **Nobody** |
| S4a | Pay before the selfie, kept application | J20–J30 | Being built: `payToApply`; selfie order not seen |
| S5 | Invite with plan and times; answer deadline | B17b, J44 | Partly: `payToApply` |
| S6 | Free times; decline reason | J34b–d, B23b | Being built: `appRequests`; reason not seen |
| S6a | Times after payment; fee basis and people per plan as settings | B20–B23 | **Nobody** |
| S7 | "It did not happen" answer; "the person joined" with the date | J37; B28, B31 | **Nobody** |
| S8 | My applications list with dates; "not this person" saved; people filter | J31, B17, B19 | Partly: "People who applied" in `payToApply` |
| S9 | Open jobs list with trade, area, search, count; one job with openings, experience, days, text | J03–J05, J10, J12–J17 | **Nobody** |
| S10 | Profile photo; the server makes the blurred copy; clear one only after payment | J01, J46, B17, B19 | Being built: `blurredPhotos` |
| S11 | Shop photo and facts for job seekers; true "checked" flags | J18, J18b, B04 | **Nobody** |
| S12 | Complaints with number and steps, refund request | H05, H06, J40, J41 | Being built: `appRequests` |
| S12b | Question a hit, pay again after 3 hits, chat photo, urgent mark | J43, X05, H04 | **Nobody** |
| S13 | Call through Laboura | J35b, J35c, B25b | Being built: `appCalls` (follow-up, not a call, today) |
| S14 | Mark of a real pin; no vacancy live without it | B10b, B12b | **Nobody** |
| S15 | Vacancy pay day, full/part time; `invoiceUrl` for `position_fee` | B11, B12, B37 | **Nobody** |
| S16 | Oldest app version allowed; call back before login | X04, H03 | **Nobody** |
| S17 | Data notice as its own document; new legal texts for the app only | L01–L03, X06 | Being built: `appTerms`, drafts 2.0 |
| S18 | Invite a manager by number | B39 | **Nobody** |

Of the open ones, the design needs S9, S6a, S8 and S4 most. The app works without them as written above.

---

## 3. Risks for the live staff software and the bot

| Do not touch | Why |
| --- | --- |
| `LEGAL_DOCUMENT_VERSIONS`, `DEFAULT_NOTICE_VERSION`, `JOB_SEEKER_REQUIRED_CONSENT_PURPOSES` | Everybody is asked to accept again; payments, bookings and links stop with `RECONSENT_REQUIRED` |
| `ConsentService.hasAllRequired`, `withdraw` | Staff matching, links, calls and refunds read them. Stages need their own check for app people |
| `call.service.ts` recording gate | A stored "no" blocks agents (2.2) |
| `PricingPolicy` values: `activationFeePaise, firstPaymentPaise, firstHireFeePaise, placementFeePercent, gstPercent` | Links, the bot's prices, invoices and refunds use the same ones |
| `UpiCollectionService.createRequest`, `acceptTermsAndCreatePayment` | Shared with staff links; one open request is used again. From the app's ₹499 step it also sends the pay link by WhatsApp or SMS (`deliverRequest`, no `noSend`): the person gets a second way to pay the same request |
| `MatchingService.evaluate` and the staff pool | App rules live in `app*` methods only |
| `MatchInterest`, `mutual_interest` tasks | The matchmaker desk writes the same rows. Old `both` rows become app matches when `app_interviews` is on |
| `InterviewService.applyOwnerResult, bookFromApp`, `PlacementService` position part | One path for results, staff included |
| The edits in progress to `CustomerPinService.state`, `CustomerSignInService.send`, `ConsentService.withdraw` | Shared with PIN accounts, office help and staff consent: staff-side tests with all new switches off must pass unchanged |
| `CUSTOMER_SIGNIN_MODE` | 2.1. Changes office help and every signed-up account at once |
| `/p/…` pages, `/registration`, `/consent`, `/payments/request` routes | The bot and agents send these links daily. Add fields, never change or remove |
| `APP_JOBS_AND_PEOPLE`, `APP_INTERVIEWS`, `APP_UPI_PAYMENT` switches | Turning them on is the owner's act, after a test run |
| Store review accounts (`storeReview`) | They must keep passing payment and ID by example |

Also: (1) an app business is live with no check while `BUSINESS_CHECK_REQUIRED` is off, so never print "checked"; (2) every payment adds work for Finance, matched by hand; (3) every `toTeam` chat lands on staff, so keep S12 close; (4) removing old app screens: `push/deepLinks.ts`, `navigation/routes.ts`, `useMyProfile`, `useMatches` and the tests import them, so repoint first, delete after `tsc` is clean; (5) contract §3.1b and §21.4 routes are staff routes: never call them from the app; (6) a new migration must be additive, with row level security on new tables.

---

## 4. Questions for the owner

| # | Question | Recommended | Built now |
| --- | --- | --- | --- |
| Q1 | Is the 15% taken on the lowest or the highest pay in the vacancy? | Lowest: your new agreement and the design say so | The server's number (highest), with the basis written beside it |
| Q2 | On the 15% plan, how many people may a business meet: 3 or no limit? | No limit, one after the other | The server's 3 |
| Q3 | Does ₹499 cover 3 interviews or all until selected? | All until selected | "Apply to as many jobs as you want"; no word on interviews |
| Q4 | Is saying no to a suitable offer a hit that ends the money back? The live terms say yes, the new design says no | No | "Not a hit" only where it is true now (app interviews) |
| Q5 | Login with only a code each time, no PIN? It needs WhatsApp each time | Yes, PIN kept as help for people without WhatsApp | Follows the server: code once, then PIN |
| Q6 | May the new legal texts go live before the lawyer, the Grievance Officer's name and phone are in? | No | The live texts (1.5, 1.4, 1.0) |
| Q7 | Staff-booked interviews show a clear photo before payment. Keep it? | Keep for staff bookings, never in the blue app | The app hides photos until the interview is booked |
| Q8 | A person who already paid ₹99: may they apply in the app, with the ₹400 only when our team asks? | Yes | Yes |
| Q9 | "Tell us within 2 days that the person joined, or no replacement": from when? | Only for businesses that sign the new agreement, after the button exists | Not written as a rule |
| Q10 | May a person say no to call recording and still use everything? The live terms need it | Yes, with the "no" kept apart so agents can still call | The live rule: needed |
| Q11 | Have the owner and the accountant confirmed the payee name and the account used for app payments? | Yes, before payments open | The app shows the payee name the server sends; with `appPayments` off no payment is asked |

---

## 5. Order of work

1. **Lead:** 0.2 client additions, 0.3 hooks with tests, "Confirm it is you" sheet, Make/Type PIN pages, blue routes for alerts.
2. **Kit:** shared pages used by several groups: pay (J20b, J21, J22 = B21, B21b, B21c), camera (J25–J27 = B04, R16), map (J04, B03), person/job card, chat link.
3. **Start** and **Account** agents first (every other screen needs a signed-in profile), then **Seeker** and **Business** together.
4. Each agent: switch off, switch on, and each error code of its rows; 360 × 640; six languages; no typed-in amount.
5. Server: the seven flags as §30 is ready; then S9, S6a, S8, S4. The app turns each on by its config flag, no second build of a screen.
6. Joined test on a test server with two accounts: sign up both → post → apply → pay → ID → call → pay → times → pick → result → staff.
7. Remove old screens (section 3, point 4). Full `tsc`, lint, tests.

### Checklist: every screen of SCREENS.md (186 names; B12b stands in two groups)

- [ ] **Start (start 11, and 3 pages not in the design):** Main, S02, S04, S04b, S05, S06, S07, S07b, S07c, S07d, S08 + Make PIN, Type PIN, Locked/help
- [ ] **Start (job seeker sign-up 10):** J01, J02, J03, J03b, J04, J04b, J05, J07, J07b, J07c
- [ ] **Start (business sign-up 11):** B01, B02, B02b, B03, B03b, B03c, B03d, B04, B06, B06b, B12b (shared with Business)
- [ ] **Start (partner 3):** R01, R02, R03
- [ ] **Seeker (find 25):** J10, J10b, J10c, J10d, J10e, J10f, J10h, J10i, ~~J10z~~ (not built), J11, J12, J13, J14, J14 × 7 works, J15, J16, J17, J18, J18b
- [ ] **Seeker (pay and ID 17):** J20, J20b, J20c, J20d, J20e, J21, J22, J22b, J23, J24, J25, J26, J27, J28, J29, J30, S10
- [ ] **Seeker (after 22):** J31, J32, J33, J33b, J33c, J33d, J34, J34b, J34c, J34d, J35, J35b (off), J35c (off), J36, J37, J38, J39, J40, J41, J42, J43, J44
- [ ] **Business (jobs 16):** B10, B10b, B10c, B10d, B10e, B10f, B11, B12, B12b, B13, B14, B14b, B14c, B14d, B15, B16
- [ ] **Business (hire 19):** B17, B17b, B18, B19, B20, B20b, B21, B21b, B21c, B22, B23, B23b (off), B24, B25, B25b (off), B26, B27, B28, B29
- [ ] **Business (staff 4):** B30, B31, B32, B33
- [ ] **Account (job seeker 8):** J45, J46, J47, J48, J49, J50, J51, J52
- [ ] **Account (help 18):** H01–H15, L01, L02, L03 (H06 off)
- [ ] **Account (business 8):** B34, B35, B36, B37, B38, B39, B40, B41
- [ ] **Account (partner 9):** R10, R11, R12, R13, R14, R15, R16, R17, R18
- [ ] **Account (special 6):** X01, X02, X03, X04 (built, never opened), X05, X06
