# Blue app: shared brief for every agent

## What we build
The customer app of Laboura (job seekers, businesses, referral partners), remade in the owner's approved "Blue Theme".
Repo: /home/claude/labouraos, branch `app/blue-theme` (already checked out, = app v2 + latest main). App folder: `customer/` (Expo SDK 58, RN 0.88, expo-router, TS strict).
The old app is not live. The owner said: remove its old screens, build only the new one. KEEP the hidden connection code (api/, auth/, verify/, push/, device/, v2/live logic we reuse).
The SAME repo holds the live staff software (src/, web/, field/) used every day, with a WhatsApp bot. Never break it. Server changes are additive only and behind switches that are off by default.

## The approved design (the only source for look, words and flow)
- `/home/claude/laboura/src/NAME.html` + `NAME.js`: one file for each screen. Small macros: `[[i:icon:size]]` icon, `[[to:Screen]]` link, `[[img:photo]]`, `[[top:Title|back:X|right:icon>X>Label]]`, `[[hero:..]]`, `[[tabs:js|home]]`, `[[wiz:step|name|h1|sub|back|shape]]`, `[[dots:shape]]`, `[[gold]]` = gold Verified tag, `[[use:Comp|prop=v]]`. They are explained by the functions in `/home/claude/laboura/build.py`; expanded HTML is in `/home/claude/laboura/project/NAME.dc.html`.
- `/home/claude/laboura/project/assets/laboura.css` (styles; vars at the top; `--hero`, `--cardb`) and `proto/phone.css` (phone sizes). Images in `project/assets/`.
- `/home/claude/laboura/SCREENS.md`: every screen, what it shows, each button and where it goes.
- `/home/claude/blue-ref/NAME.png`: a picture of every screen (390 wide). LOOK at it (Read tool) before building a screen and compare after.
- Words: `/home/claude/laboura/lang/{en,kn,hi,te,ta,ml}.txt` (same line number = same sentence), rules after `# rules`. Legal texts: `/home/claude/laboura/legal/{notice,terms,business}.md`.
- `/home/claude/laboura/proto/journey.js` shows how the pages carry data from tap to tap.

## Owner's rules (do not change)
- Free to join and look, both sides. Every payment is in full, in advance: job seeker ₹499 one time at the first Apply (no 99/400 split in the app); business ₹499 for one person, or 15% of a month's pay for one hire with replacement (60 days, up to 2 times). Amounts, GST and percentages ALWAYS come from the server; never a literal in the app. Laboura has no GST registration now: show GST only when the server sends it above 0.
- Login by mobile number and a WhatsApp code only. No Google, no email. Phone numbers are never shown to the other side; calls go through Laboura.
- Laboura never promises a job. Saying no is not a hit. Hits: no reply for a day, missing an interview without telling.
- No permission box is ticked beforehand. Permissions are asked when needed: account use (number page), show profile (profile ready), ID check + terms (before ₹499), call recording (first call). Business agreement before its first payment.
- Applicant photo is blurred until the business pays (the server must send only a blurred picture).
- LABOURA is always in its own lettering (an image/SVG component), never plain text, where it is shown as the brand. Gold only for the Verified tag. Orange only as a small accent. Black and blue look, not cartoonish, not like a casino.
- Simple words; a person who never used an app must manage. Touch targets at least 48. Works at 360 wide and 640 high. All 6 languages. Sign-up pages fit one screen.
- Words: "vacancies", "People who applied", "business".
- Never a dead end and never pretend: when the server cannot do something yet, say so plainly or hide it. No sample data in the real app.

## Technical rules
- TypeScript strict, no `any`, no new lint errors (`npm run lint`), `npx tsc --noEmit` clean, jest tests for logic you add. Exact versions for any new package, only if clearly needed and working with Expo SDK 58 (use `npx npm@11 install --save-exact`); tell the lead.
- New code lives in `customer/src/blue/`. Do not edit files owned by another agent (listed in your task). Shared kit changes: small additive ones are fine, say so in your report.
- Do NOT commit, push, switch branch, stash, or run git clean/reset/checkout. The lead commits. Do not touch `.env`, secrets, production, Supabase, Render or Expo. Do not read or print personal data.
- The computer has 2 cores and 7 GB: run tsc/jest/lint only on what you need, one at a time (`npx jest path`, `--maxWorkers=1`), stop every server you start.
- Read AGENTS.md sections only when needed with grep (it is very large). Follow its non-negotiables: integer paise, server-side access control, no raw Aadhaar, audit for sensitive writes, UTC stored and IST 12-hour shown, idempotent payments, never invent a business rule.
- Your final report: short. What is done, files, what is not done or uncertain, needs from others. No long prose.

## After a stop
Work can stop at any time because of a usage limit. Finish one thing completely before the next, keep the tree compiling, and do not re-read what you already know. Be economical: no long reading "to be sure", no repeated full test runs.

## Screen agents (start, seeker, business, account)
- Read first: this brief, `customer/src/blue/README.md`, `customer/src/blue/data/README.md` (or the hooks' own top comments while it is missing), your section 1.x of `docs/plans/customer-app-blue-2027-01-02.md` and the parts of section 2 it names. Look at J10Home.tsx and S02Language.tsx as examples.
- Put `heavy` before every big command (`heavy npx tsc --noEmit`, `heavy npx jest …`, `heavy python3 customer/scripts/blue-shots.py …`): it waits its turn, so four agents do not fill the memory. Use your own `--web /tmp/blue-web-<you> --out /tmp/shots-<you>`. Build several screens, then preview them together.
- Your files only: `screens/<you>/`, `registry/<you>.ts`, `i18n/extra/<you>.ts`, and your own tests. The connection agent may still be finishing `src/blue/data/`: use its hooks; if one is missing or wrong, tell it in your report, do not edit it. Do not put server calls in screens.
- Every screen: loading, error with retry, empty, switch off (plan: "gap"), switch on, and each error code of its row. Every button in SCREENS.md goes where it says. No typed-in amounts, no sample people, no "coming soon" dead ends, no "checked"/"verified" unless the server says so.
- Every sentence has all 6 languages (simple spoken words, same tone as the approved lines). Look at each picture beside the approved one, in English, and the group's longest pages also in Tamil at 360x640.
- Your area has many screens: group names that share a layout in one file. Finish and register screen by screen, so nothing is lost at a stop.
- Report: list of names done, list not done with the reason, hooks missing. Short.
