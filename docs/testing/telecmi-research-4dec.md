# TeleCMI: how it works, how it fits Laboura, and how to set it up (4 Dec 2026)

Written for Agastya. Plain words first, details after. Sources are TeleCMI's own public pages (links at each point; read 4–5 Dec 2026). Where TeleCMI's pages say nothing, this note says so and puts the point on the list of questions for TeleCMI support (section 8). Nothing here was tested against the real trial account yet: the first real calls will confirm it.

Report format (agent rules): each flow is **Pass** (built and matches TeleCMI), **Bug** (what, where, fixed or not) or **Needs owner decision**.

---

## 1. TeleCMI in ten lines

1. Laboura's TeleCMI account is a **CHUB** account (TeleCMI's business phone system). It has an **App ID** and an **App secret** (like a username and password for the software). Every software request to TeleCMI carries them. ([App balance page: "Each request requires an app ID and secret, which you get from the CHUB dashboard"](https://doc.telecmi.com/chub-india/docs/app-balance))
2. Each person who takes calls is a TeleCMI **user (agent)** with a 3-digit **extension**, a **phone number** and a password. TeleCMI gives each one an **agent id** like `101_1111112` (extension + `_` + App ID). ([Add agent API](https://doc.telecmi.com/chub-india/docs/agent-add-agent))
3. **Click to call (outgoing):** Laboura's server asks TeleCMI to connect agent X to number Y. TeleCMI rings **the agent's phone first**; when the agent answers it rings the person and joins them. ([Click to call admin: "The From number (user number) is called first. Once that person answers, the To number is connected."](https://doc.telecmi.com/chub-india/docs/click-to-call-admin)) The agent never types or sees the number: the server sends it.
4. **Incoming calls:** each TeleCMI number has a **call flow** (drag-and-drop: welcome message, team, voicemail …). A **team** rings its agents by a **ringing rule**: equal distribution, one by one, or all at once (simultaneous). ([Call flow FAQ](https://www.telecmi.com/faq/how-do-i-configure-incoming-call-flow-in-telecmi-dashboard/), [Ringing rules FAQ](https://www.telecmi.com/faq/what-are-the-different-types-of-ringing-rules-available-in-the-telecmi-dashboard/))
5. **Call reports (CDR):** after every call TeleCMI sends a short JSON report to a web address we give it ("webhook"): incoming answered / missed, outgoing answered / missed. ([Webhooks overview](https://doc.telecmi.com/chub-india/docs/webhooks-overview))
6. **Live events:** a second kind of webhook ("call notification") sends events *during* a call: waiting, answered, hangup. ([Live events](https://doc.telecmi.com/chub-india/docs/live-events))
7. **Recording:** switched on per team for incoming calls and with one switch for all outgoing calls. ([Recording FAQ](https://www.telecmi.com/faq/how-can-i-enable-call-recording-in-the-telecmi-dashboard/)) The report carries the recording's file name; the file is downloaded with `GET https://piopiy.telecmi.com/v1/play?appid=…&token=…&file=…`. ([Play record](https://doc.telecmi.com/chub-india/docs/play-record))
8. **Webhooks are not signed** by TeleCMI (no secret, no signature, no IP list on any page). Laboura protects its address with a long secret key inside the address, plus the App ID check.
9. **Agents can take calls** on their ordinary mobile (TeleCMI rings it), on TeleCMI's desktop softphone (Windows / Mac / Linux, works with a USB headset), on TeleCMI's mobile app, or inside a web page through TeleCMI's WebRTC SDK. ([Softphone FAQ](https://www.telecmi.com/faq/how-do-i-make-calls-using-the-telecmi-voip-softphone/), [WebRTC SDK](https://doc.telecmi.com/chub/docs/browser-sdk), [call masking page: "mobile, desktop, and web apps"](https://www.telecmi.com/call-masking))
10. Anyone who signs in to the **TeleCMI dashboard** can see full phone numbers in **History** and play recordings. ([Call logs FAQ](https://www.telecmi.com/faq/where-can-i-view-call-logs-and-listen-to-recorded-calls/)) So **only Agastya (CEO) gets a dashboard login**. Agents never do.

---

## 2. Each part, in more detail

### 2.1 Sign-in for the software (App ID, App secret, agent ids)
- App ID + App secret: from the CHUB dashboard; sent as `appid` + `token`/`secret` in each request. A wrong pair answers 401/404. ([Click to call admin](https://doc.telecmi.com/chub-india/docs/click-to-call-admin))
- Agent id `101_<appid>`: shown when an agent is added (`agent_id` in the answer). ([Add agent](https://doc.telecmi.com/chub-india/docs/agent-add-agent))
- There is also an *agent* login (`POST /v1/agentLogin` with agent id + password, token valid 30 days) used by the agent-side APIs and the live-feed SDK. Laboura does not need it for click to call. ([Agent login](https://doc.telecmi.com/chub-india/docs/login-token))

### 2.2 Click to call (outgoing) and hidden numbers
- `POST https://piopiy.telecmi.com/v1/adminConnect` with `agent_id`, `token` (App secret), `to`, and an optional `custom` text ("The custom parameter of the request"). Answer: `{code: 200, msg, request_id}`. ([Click to call admin](https://doc.telecmi.com/chub-india/docs/click-to-call-admin))
- Agent leg first, then the person. The page does not say which number each side sees. Normal for this kind of service: the agent's phone shows Laboura's TeleCMI number, the person sees Laboura's TeleCMI number. **Confirm with support** (question 4).
- The page does **not** say whether `custom` comes back in the call report (open point 1, section 5).

### 2.3 Incoming calls and the toll-free number
- Call flow per number → team block → ringing rule; ring time per user is set in the dashboard. ([Ring time FAQ](https://www.telecmi.com/faq/where-can-i-set-the-user-ring-time-in-the-telecmi-dashboard/))
- TeleCMI can also ask *our* server which agent to ring: the **HTTP Web Flow** ("piopiy script" dragged into the call flow). Our server answers `{code: 200, result: [{agent_id, phone}], welcome_music, waiting_music, loop}`. The page shows only our answer, not what TeleCMI sends us. ([HTTP Web Flow](https://doc.telecmi.com/chub-india/docs/http)) This is the cleanest way to make the incoming-call pop-up and the ringing agent the same person (section 6).
- Toll-free: callers pay nothing, Laboura pays per minute; needs KYC documents and a business registered in India. ([TeleCMI toll-free guide](https://www.telecmi.com/blog/how-to-get-toll-free-number-for-business), [toll-free page](https://www.telecmi.com/toll-free-number)) Toll-free calls are answered exactly like the virtual number: call flow → team → agents (not missed-call only).

### 2.4 Call reports (CDR): the exact fields
TeleCMI's documented samples (all `type: "cdr"`):

| Report | Fields in TeleCMI's sample | Source |
| --- | --- | --- |
| Outgoing answered | `appid, to, cmiuuid, status: answered, user, time, direction: outbound, answeredsec, click_to_call, record, filename` | [link](https://doc.telecmi.com/chub-india/docs/outgoing-answered) |
| Outgoing missed | `appid, to, cmiuuid, status: missed, user, time, direction: outbound, click_to_call` | [link](https://doc.telecmi.com/chub-india/docs/outgoing-missed) |
| Incoming answered | `appid, direction: inbound, cmiuuid, user, status: answered, to, from, time, answeredsec, team, record, filename` | [link](https://doc.telecmi.com/chub-india/docs/incoming-answered) |
| Incoming missed | `appid, direction: inbound, cmiuuid, status: missed, from, time, waitedsec, team, voicemail, voicename` | [link](https://doc.telecmi.com/chub-india/docs/incoming-missed) |

- **No `custom` and no `request_id`** in any call report sample or field table.
- The tables say `app_id`, the samples say `appid`: Laboura accepts both.
- `time` is epoch milliseconds. The pages do not say whether it is the start or the end of the call.
- Nothing tells whether, on an outgoing "missed", it was **the agent** or **the person** who did not answer (question 2).

### 2.5 Live events
- Set up like the reports, with type **call notification**. Incoming: `waiting`, `answered`, `hangup` with `from`, `cmiuuid`, `conversation_uuid`, `to` (our number). No agent in the incoming events. ([waiting](https://doc.telecmi.com/chub-india/docs/live-incoming-waiting), [answered](https://doc.telecmi.com/chub-india/docs/live-incoming-answered), [hangup](https://doc.telecmi.com/chub-india/docs/live-incoming-hangup))
- The leg TeleCMI makes **to the agent** for an incoming call shows as an "outbound" event with `user` and `team`, linked by `conversation_uuid`. ([Outgoing hangup](https://doc.telecmi.com/chub-india/docs/live-outgoing-hangup))
- Click-to-call events carry `leg` (`a` = agent, `b` = person), `callerid` and, in one sample, `request_id`. ([Outgoing started](https://doc.telecmi.com/chub-india/docs/live-outgoing-out-started), [out hangup](https://doc.telecmi.com/chub-india/docs/live-outgoing-out-hangup))
- A separate browser **Live Feed SDK** (`telecmi-agent-livefeed`, WebSocket, needs each agent's token) gives each agent's call states with the caller's `from` number. ([Live feed SDK](https://doc.telecmi.com/chub-india/docs/browser-sdk)) Because it hands the full number to the agent's browser, it does not fit "agents never see numbers".

### 2.6 Recordings: links and how long they are kept
- Download: `GET https://piopiy.telecmi.com/v1/play?appid=…&token=<App secret>&file=<filename>`; 404 = wrong id/secret. ([Play record](https://doc.telecmi.com/chub-india/docs/play-record))
- Kept at TeleCMI by plan: **Basic 3 months, Premium 1 year, Enterprise unlimited.** ([TeleCMI plans page](https://www.telecmi.com/nation_features)) Laboura copies each recording into its own private store anyway (kept 1 year, AGENTS.md §6), so Basic is enough for this.

### 2.7 Browser calling (WebRTC) for call agents with USB headsets
- TeleCMI's WebRTC SDK `piopiyjs`: `piopiy.login('user_id', 'password', 'sbcind.telecmi.com')` (India server), then `call`, `answer`, `reject`, `terminate`, `mute`, `hold`, `transfer`, `merge`; events `inComingCall`, `ringing`, `answered`, `ended` … ([WebRTC SDK](https://doc.telecmi.com/chub/docs/browser-sdk), [npm piopiyjs](https://www.npmjs.com/package/piopiyjs))
- The docs do not say what the `inComingCall` event contains (it may include the caller's number), and the agent's TeleCMI password would have to reach the browser.
- TeleCMI's **desktop softphone** (Windows / Mac / Linux) already works with any USB headset. ([Softphone FAQ](https://www.telecmi.com/faq/how-do-i-make-calls-using-the-telecmi-voip-softphone/))

### 2.8 Field agents (app calling)
- Field agents tap "Call" in Laboura Field; the server asks TeleCMI to ring the agent's **ordinary mobile** first. Nothing to install, numbers stay hidden. Already built.

### 2.9 Trial limits and prices (ask for a written quote)
- Trial: TeleCMI advertises a **14-day free trial**. ([toll-free page](https://www.telecmi.com/toll-free-number)) Exact trial limits (minutes, numbers, agents) are not public: ask (question 10).
- Plans page: **Basic** up to 4 users, ₹300 per extra user per month, 4 channels, one Indian virtual number, recordings 3 months. **Premium** up to 8 users, ₹400 per extra user, 8 channels, a virtual **or toll-free** number, recordings 1 year. **Enterprise** unlimited users, 20 channels, recordings unlimited. Outgoing per minute is written as "0.98p/min" (Premium) and "0.78p/min" (Enterprise) with no currency. Base prices are not shown. ([plans page](https://www.telecmi.com/nation_features))
- TeleCMI's own blog gives: Basic from ₹587 a month (minimum 3 users), Premium ₹755 a month on a yearly plan / ₹944 month to month, Enterprise ₹1,007 / ₹1,259. ([TeleCMI pricing blog](https://www.telecmi.com/blog/cloud-phone-system-pricing)) The two pages do not agree on what is per user: get a written quote.
- **For Laboura:** on the plans page a toll-free number is included only from Premium up (Basic lists a virtual number only; ask whether Basic can add one). Basic's 4 channels means at most 4 calls at the same time for the whole company.

### 2.10 India rules (TRAI / DLT) that touch calling
- TRAI's 2025 change to the commercial-communication rules (TCCCPR): **promotional** calls must come from the **140** series; **service and transactional** calls from the **1600** series; telemarketers may not use 10-digit numbers. Penalties go up to cutting off all of a sender's numbers for 15 days, then 1 year and blacklisting. ([summary](https://www.fonearena.com/blog/446114/trai-tcccpr-2025-tougher-rules-spam-calls-sms.html))
- TRAI clarified (10 July 2026) that the 1600 series is designated for banks/insurers/investment firms (RBI, SEBI, IRDAI, PFRDA) and government; 140 for promotional calls from all sectors. ([SCC Times](https://www.scconline.com/blog/?p=390749))
- **What it means for Laboura (needs lawyer confirmation):** calls to a job seeker, business or partner who registered with Laboura and gave consent, about their own registration, interview, offer or payment, are service calls → a normal TeleCMI virtual number is the usual choice. **Cold sales calls** to businesses that never asked (lead calls, field selling) are promotional → must not come from a normal 10-digit number. Ask TeleCMI (question 9) and the lawyer.
- Toll-free and DLT need Laboura's KYC (registered company documents). Laboura is not GST-registered yet; check with TeleCMI which documents they accept (question 8).

---

## 3. What is built in Laboura and matches TeleCMI (Pass)

| Flow | Where in code | Result |
| --- | --- | --- |
| Pick TeleCMI with `TELEPHONY_PROVIDER_MODE=telecmi` | `src/modules/telephony/telephony.module.ts` | Pass |
| Click to call: `adminConnect` with `agent_id`, `token`, `to`, `custom` = our call record id; agent leg first; refuses with a clear message when the agent has no TeleCMI id, the secret is missing or TeleCMI says no | `src/modules/telephony/telecmi.ts` (`initiateOutboundCall`) | Pass |
| Agent's calling phone → TeleCMI agent id (`TELECMI_AGENTS` JSON) | `teleCmiAgentMap` | Pass |
| Field agents call from Laboura Field through the same path (ordinary mobile rung first) | `src/modules/call/call.service.ts` (`place`) | Pass |
| Webhook address protected without a TeleCMI signature: secret key in the address (`?key=`, at least 32 characters, constant-time compare), App ID must match, reports more than 24 h away refused, junk numbers refused, unknown calls ignored | `POST /telephony/webhook/telecmi`, `teleCmiKeyMatches`, `mapTeleCmiReport` | Pass |
| Both `appid` and `app_id`; time in ms or seconds | `mapTeleCmiReport` | Pass |
| Incoming **missed** call → missed-call list (callback task), handed out by the software; repeats are no-ops | `applyTeleCmiReport` → `handleInboundCall` | Pass |
| Outgoing answered / missed → our call record (answered, length, no answer → retry rules) | `applyTeleCmiReport` → `applyStatus` | Pass (matching fixed, see 4) |
| 3-way calls off for TeleCMI | `supportsThreeWayCalls() = false` | Pass |

---

## 4. What was wrong or missing, and what this branch fixed (Bug)

| # | Bug | Where | Status |
| --- | --- | --- | --- |
| B1 | **Outgoing call reports did not reach our call.** TeleCMI's reports carry neither `custom` nor `request_id`; we store the `request_id` as the call's id, the report has only TeleCMI's `cmiuuid`. Every TeleCMI call would have stayed "Calling…", with no answered/no-answer, no length, no retries, no recording. | `applyTeleCmiReport` | **Fixed.** Still uses `custom` / the call id when present; otherwise matches the agent (`user` → `TELECMI_AGENTS` → the staff member with that calling phone, an active one first) + the number called (`to` = the person's phone on the call) + the agent's own TeleCMI call still open, placed in the 2 hours before the report (10 minutes after, for clock drift). **The match must be unique (5 Dec, PR review):** if the same agent has two or more open calls to the same number in that window, the report is ignored (logged without values) rather than given to the newest; a repeated report goes back to the call it already closed (same agent, same number, the report's exact time saved on that call), so a second delivery can never close a different call. Tests: `src/modules/call/telecmi-reports.spec.ts`. |
| B2 | **Recordings were never copied.** The report's `filename` was dropped. | `mapTeleCmiReport`, `HttpRecordingDownloader` | **Fixed** for outgoing calls. An answered report with `record: "true"` and a plain file name (letters, digits, `._-`, `.mp3`/`.wav`) gives `telecmi-file:<name>`. Only at download time is the play address built with the App ID and secret, so the secret never sits in the job queue, the database or logs. A JSON error answer is refused as "not audio" and retried by the copy job. Needs `TELECMI_APP_ID` + `TELECMI_SECRET` on the worker too (the production Blueprint already shares them). |
| B3 | **Answered incoming calls were dropped** ("no matching TeleCMI call"): no record of who answered whom. | `applyTeleCmiReport` | **Fixed.** Now an inbound call record: the agent who answered (`user` → staff), the caller when he is ours (job seeker, business, partner; the same lookup as the pop-up), length, times. Nothing else moves (no attendance change, retries or hits). Repeats and two copies arriving together are no-ops. Its recording is not copied yet: see D1. |
| B4 | No way to see what TeleCMI really sends during the trial without logging personal data. | `applyTeleCmiReport` | **Fixed.** An ignored report logs its reason and its **field names only** (never a value, never the key), e.g. `TeleCMI report ignored: not a call report (fields: type,direction,cmiuuid,from,app_id,time,status)`. |
| B5 | **The incoming-call pop-up does not work with TeleCMI.** The pop-up runs only from `POST /telephony/inbound`, which needs an HMAC signature (`TELEPHONY_WEBHOOK_SECRET`) and other field names (`CallSid`, `From`); TeleCMI cannot sign. And TeleCMI's team picks the agent, not our router. | `telephony.controller.ts`, `inbound-call-router.service.ts` | **Not fixed (larger).** Recommendation in section 6. `TELEPHONY_WEBHOOK_SECRET` is **not needed for TeleCMI** and is not on production: without it those generic addresses refuse everything, which is safe. |
| B6 | **The recording announcement is not played by TeleCMI on click to call.** `place()` saves `announcementPlayed: true` for every call; `adminConnect` has no announcement option. | `call.service.ts` (`place`) | **Not fixed: needs owner decision D2 / TeleCMI question 3.** |
| B7 | An outgoing "missed" may mean the **agent** did not answer their own phone; Laboura treats it as the person not answering (a no-pickup try, retry, counts toward a no-pickup hit day). | `mapTeleCmiReport` | **Not fixable from the docs** (no field says which side). TeleCMI question 2. Until answered, agents must answer their own leg quickly. |
| B8 | `getCapacity()` says 60 channels unless `TELEPHONY_CHANNELS` is set. Only shown on the capacity screen. | `telecmi.ts` | Set `TELEPHONY_CHANNELS` to the plan's channels (4 on Basic) — optional. |

Local checks: `telecmi.spec.ts` and `telecmi-reports.spec.ts` pass (29 tests after the 5 Dec uniqueness fix), `prisma-write-check.spec.ts` passes; database specs run in CI.

---

## 5. The five open questions from DEPLOY.md, answered from the docs

1. **Does the outgoing report echo `custom` (or `request_id`)?** Not according to the docs: neither is in any call-report sample or table. `request_id` appears only in one live-event sample. → Fixed by B1 (matching by agent + number + time). Still ask (question 1): if TeleCMI does echo `custom`, the exact match is used first.
2. **How to download a recording from its `filename`?** `GET https://piopiy.telecmi.com/v1/play?appid&token&file`. → Built (B2).
3. **The agent (`user`) of an answered incoming call is not turned into our staff member.** `user` is the TeleCMI agent id; `TELECMI_AGENTS` maps calling phone → agent id, so it is read backwards to the calling phone and then the staff member. → Built (B3).
4. **Live events (ringing pop-up)?** They exist: dashboard webhook type "call notification", same address style; incoming events have the caller but not the agent, the agent leg has the agent. Not used yet; the pop-up does not work with TeleCMI (B5, section 6).
5. **Channels and 3-way calls?** Channels by plan: Basic 4, Premium 8, Enterprise 20. No 3-way option on click to call (only `merge` in the WebRTC SDK). Phone interviews stay off. Ask for the trial's channels (question 10).

---

## 6. Larger gaps and recommendations

**G1. Incoming pop-up for TeleCMI calls (B5).** Two ways, both about one day of work *after* the trial shows the real payloads:
- *Recommended:* **HTTP Web Flow.** TeleCMI asks our server who to ring; the server uses the existing router (last agent he spoke to, his own agent, else the free agent with the fewest open items, only Active agents inside their shift), pops the profile up on that agent's screen, and answers TeleCMI with that agent's `agent_id` + phone. The pop-up and the ringing phone are then always the same person. Needs from TeleCMI: what their request to our server contains (question 6), and how fast we must answer.
- *Alternative:* **live events.** Add a "call notification" webhook to the same address; on the agent-leg event (`user`, `conversation_uuid`) pop the caller up on the agent TeleCMI is ringing. Works with TeleCMI's own ringing rules; with "simultaneous" ringing every agent's phone rings but only one gets the pop-up.
- Meanwhile: agents answer from TeleCMI; the call is recorded at TeleCMI and kept in Laboura as an inbound call record (B3); missed calls go on the missed-call list.

**G2. Browser calling with USB headsets for call agents.** Recommendation for go-live: give each call agent either (a) a basic Android phone with a USB-C / Bluetooth headset as their "calling phone" (works today, numbers hidden), or (b) TeleCMI's desktop softphone with a USB headset, **only after** TeleCMI confirms (questions 4, 5) that click to call rings the softphone and the softphone does not show the person's number or a call history with numbers. Building calling into the Laboura console with `piopiyjs` is a later project (each agent's TeleCMI password must reach the browser; what the SDK shows is not documented).

**G3. Inbound recordings (needs owner decision D1).** Once decided, copying them is a one-line change (the file reference is already in the report).

**G4. Test site.** The test Blueprint (`render.yaml`) fixes `TELEPHONY_PROVIDER_MODE=mock` and has no `TELECMI_*` settings. Turning TeleCMI on there also turns off the test-mode "Open link" banners and the "Pretend they answered" buttons (they need every vendor in mock: `src/common/test-mode-link.ts`). Recommendation: keep the test site on mock, and try the TeleCMI trial on **production (app.laboura.in)** before staff start, calling only your own and team phones. Production is already set to `telecmi`. If you want TeleCMI on the test site anyway, ask Claude to change the test Blueprint (both `laboura-api` and `laboura-worker`).

**G5. One TeleCMI account for test and production.** Both servers would have the same App ID, so if both webhook addresses are added in TeleCMI, both servers receive every real call (real numbers on the test site). Keep **only one** call-report webhook at a time; remove the test one before staff start.

---

## 7. Step-by-step set-up for Agastya (beginner)

You type secrets only into Render and the TeleCMI dashboard, never into chat.

### 7.1 Make the webhook key (once per server)
1. Open your password manager and make a new random password of **40 letters and numbers** (no symbols). Name it "Laboura TeleCMI webhook key — production".
2. This is `TELECMI_WEBHOOK_KEY`. It goes into Render (7.4) and into the TeleCMI address (7.3). If it is ever seen by someone else, make a new one and change both places.

### 7.2 In the TeleCMI dashboard (app.telecmi.com/login)
1. **App ID and App secret.** Find them in the dashboard (TeleCMI's docs say they are "in the CHUB dashboard"; if you cannot find them, ask support "where are my App ID and App secret for the API"). Copy each into your password manager.
2. **Add each agent as a user.** Left menu **Team** → **Add user**. Fill: name, a 3-digit extension (101, 102 …), **phone number = exactly the "calling phone" set for that person in Laboura** (Home → "Your calling phone", or Team & Access), a password. Save. Write down the agent id TeleCMI shows (like `101_1111112`). Do this for call agents **and** field agents who will call.
3. **Make a team.** **Team** → **Teams** → add a team, e.g. "Laboura Agents". Add the call agents. Ringing rule: **Equal distribution** (spreads calls). Set the ring time to about 20–25 seconds. Click edit on the team and switch **Record Calls** on.
4. **Incoming call flow.** Left menu **Call Flow** → pick your number in the number bar → drag a **welcome message** block (upload a short audio file saying: "Welcome to Laboura. This call is recorded for quality and service.") → drag the **team** block onto the plus, choose "Laboura Agents" → **Save**. Do the same later for the toll-free number.
5. **Record outgoing calls.** Left menu **Settings** → top menu **Calls** → switch recording **on**.
6. **Caller ID.** Make sure outgoing calls show Laboura's TeleCMI number (Settings → custom caller ID; ask support if unsure).
7. **Call reports webhook.** Click your business number → **Settings** → **Webhooks** → **Add** → type **call report** → method **POST** → address:
   - production: `https://app.laboura.in/telephony/webhook/telecmi?key=` followed by the production `TELECMI_WEBHOOK_KEY`
   - test site (only if the test site is switched to TeleCMI, G4): `https://app.laboura.com/telephony/webhook/telecmi?key=` followed by the test site's own key
   → **Save**. Only one of the two at a time (G5). TeleCMI's incoming-webhooks page also shows adding a **webhook block** in the call flow with the same address: if incoming reports do not arrive, add that block too.
8. *(Optional, helps G1)* Add a second webhook with type **call notification**, same address. Laboura ignores these for now and logs only their field names.
9. **Do not** give agents a dashboard login. They only get their TeleCMI user id and password if they use the TeleCMI softphone/app (G2).

### 7.3 Build the agent list for Render
Write one line of text like this (your real numbers and ids):
`{"98123xxxxx":"101_1111112","98123yyyyy":"102_1111112"}`
Left: each person's calling phone, 10 digits. Right: their TeleCMI agent id. This is `TELECMI_AGENTS`. When someone joins or changes phone, update it (and their TeleCMI user).

### 7.4 In Render (production: service `laboura-api`, **Environment**)
Fill these (the names only are listed here; you type the values):

| Setting | What to type |
| --- | --- |
| `TELEPHONY_PROVIDER_MODE` | already `telecmi` on production — leave it |
| `TELECMI_APP_ID` | the App ID |
| `TELECMI_SECRET` | the App secret |
| `TELECMI_AGENTS` | the line from 7.3 |
| `TELECMI_WEBHOOK_KEY` | the 40-character key from 7.1 |
| `TOLL_FREE_NUMBER` | Laboura's TeleCMI number (shown on missed-call items) |
| `TELEPHONY_CHANNELS` *(optional)* | the plan's channels, e.g. `4` |
| `TELEPHONY_WEBHOOK_SECRET` | not on production and not needed for TeleCMI: do not add it |

Click **Save Changes**. `laboura-worker` takes `TELECMI_APP_ID`, `TELECMI_SECRET` and `TELECMI_AGENTS` from `laboura-api` by itself (production Blueprint); check they show "from laboura-api".

### 7.5 First test (your own phones)
1. Sign in to app.laboura.in as a call agent whose calling phone is in `TELECMI_AGENTS`; set status **Active**.
2. Open a test job seeker (your second phone, with call-recording consent) → **Call**. Your agent phone rings first (it should show the Laboura number), answer, then the second phone rings (it should also show the Laboura number).
3. Talk 20 seconds, hang up. Within a minute the call screen should leave "Calling…" and show the length; a Team Lead should be able to play the recording.
4. Call the TeleCMI number from a phone and do not answer → it appears on the missed-call list. Call again and answer → no missed call; the call is kept as an inbound call.
5. Tell Claude the results; the Render log lines "TeleCMI report ignored: …" (field names only) show anything TeleCMI sent that Laboura did not use.

---

## 8. Questions to ask TeleCMI support (copy and send)

1. When we place a call with `POST /v1/adminConnect` and pass `custom`, does the call report (CDR) webhook send `custom` back? Does it send the `request_id`? Please send a real sample.
2. For an outgoing click-to-call report with `status: "missed"`, how can we tell whether **our agent** did not answer their leg or **the customer** did not answer? Is there a hangup cause or leg field?
3. Can click to call play a pre-recorded announcement to the customer when they answer ("This call is recorded for quality and service."), or to both sides? How do we set it?
4. Number masking: on click to call, what number does the agent's phone show, and what number does the customer see? On an incoming call forwarded to an agent's mobile, can the agent see our TeleCMI number instead of the caller's number?
5. If an agent is signed in to the desktop softphone or mobile app, does `adminConnect` ring the softphone/app or their mobile number? Do the softphone and app show the customer's number or a call history with numbers? Can that be hidden?
6. HTTP Web Flow (piopiy script): what does TeleCMI send to our server on an incoming call (fields, method), how long do you wait for our answer, and what happens if we do not answer?
7. Webhooks: do you sign them or send from fixed IP addresses we can allow? Do you retry a failed delivery, how many times, and how long after the call?
8. Toll-free number: which plan, what price per minute, and which KYC documents for a company that is not GST-registered yet? How long does activation take?
9. Our virtual number: is it a 10-digit number? Can we use it for service calls to customers who registered with us (TRAI rules)? Do you offer 140-series or 1600-series numbers, and does DLT registration apply to our calls?
10. Our trial: how many days, minutes, channels (calls at the same time) and agents? Will the same App ID, agents and number carry over when we pay?
11. How long are recordings kept on our plan, and can we download them by the API after that?
12. Written quote for 4–8 users, one virtual number plus one toll-free number, recording, API and webhooks: monthly price, per-minute rates (incoming toll-free and outgoing), extra users.

---

## 9. Needs owner decision

- **D1. Recording incoming calls.** Laboura's code keeps an incoming recording only with an explicit consent signal (DPDP rule in `RealTelephonyProvider`). TeleCMI can record every incoming call with the welcome message announcing it. Decide (with the lawyer) whether "announced in the welcome message" is enough to keep incoming recordings in Laboura. If yes, Claude switches on the copy (G3).
- **D2. The recording announcement on outgoing calls.** If TeleCMI cannot play it (question 3), either agents say the sentence at the start of every call (and the call record should then not claim `announcementPlayed`), or another option TeleCMI offers.
- **D3. Cold calls to businesses.** Decide whether lead calls / field-selling calls to businesses that never contacted Laboura will be made, given the 140-series rule (section 2.10), after the lawyer's view.
- **D4. Plan.** The plans page includes a toll-free number only from Premium up (question 12 for a quote). Basic (4 channels, 4 users) is enough only without toll-free and with at most 4 calls at the same time.
