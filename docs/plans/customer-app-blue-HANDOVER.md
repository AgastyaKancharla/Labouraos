# Blue app: handover (2 Jan 2027, 17:30 IST)

Read this first, then `docs/design/blue/AGENT-BRIEF.md`, `customer/src/blue/README.md` and `docs/plans/customer-app-blue-2027-01-02.md`.
Branch: `app/blue-theme` (app v2 of PR #598 + `main` of 1 Jan 2027). **Work in progress. Do not merge, deploy or release without the owner's clear yes.**

## What the owner asked (Agastya)
"Start building this one. Plan it properly, do not miss anything." The old customer app is not live: remove its old screens fully and build only the new Blue Theme app. Use parallel agents. Keep the hidden connection code (api, auth, verify, push).
The live staff software and the WhatsApp bot share this server: nothing of theirs may change. He writes short, often by voice; answer in short, plain, simple English with one question at the end. Say "vacancies", "People who applied", "business".

## Rules already agreed
In `docs/design/blue/AGENT-BRIEF.md` ("Owner's rules"). Its paths `/home/claude/laboura` and `/home/claude/blue-ref` are now in this repo; run `sh docs/design/blue/restore.sh` once to put them back where the scripts and the brief expect them.
`docs/design/blue/BRIEF.md` is the OLD design brief: its money rules (₹499 now and the rest later, hits) are out of date. The newest design is in `src/`, `pictures/` and `SCREENS.md`.
Live prototype: https://claude.ai/artifact/1jdaMke7N6HsCeCj1XAUUq

## Where things are
| Part | Place | State |
|---|---|---|
| Plan: each screen → server, gaps, risks, owner questions | `docs/plans/customer-app-blue-2027-01-02.md` | Done |
| Look, kit, words, pictures, navigation, app state, preview tool | `customer/src/blue/`, `customer/assets/blue/`, `customer/scripts/blue-*.py` | Done, compared with the design in a web preview only |
| Connection hooks | `customer/src/blue/data/`, `customer/src/api/` | Written. Tests half done, `data/README.md` missing |
| Screens | `customer/src/blue/screens/{start,seeker,business,account}` | All 188 names are registered (J10z is not built on purpose). FIRST versions: the four agents were stopped early, and nobody has reviewed or walked them yet |
| Server additions, 7 new switches, all OFF | `src/modules/app-blue/`, migration `20270209000000_app_blue`, small edits in other modules | Written, type check clean. Its tests were NOT finished or reported. Contract: `docs/customer-app-api.md` §30 (maybe incomplete) |

The migration was never run on any real database. Nothing was deployed, no build was made, production was not touched.

## Known problems
1. `customer/src/blue/data/hooks.test.tsx` and `rules.test.ts`: 5 type errors. The tests expect `useBusiness().next`, `useMeetingPlans().first` and a `waitingForTrade` field that the hooks or types do not have yet.
2. Running jest on `src/blue src/api` did not end in 10 minutes (probably `hooks.test.tsx`). Run test files one by one.
3. So the GitHub check on this branch may be red. Never disable a test to make it green: finish it.

## Next steps, in order
1. Review the server diff (`git diff origin/main...HEAD -- src prisma`). Run the specs of every touched module with all new switches off: nothing may change for staff. Then the new specs, lint, `tsc`. Use throwaway Postgres and Redis (env in `.github/workflows/test.yml`), Node 24.
   Must be tested: a person who switches off "Record calls" in the app can still get normal staff calls (`call.service.ts`, near line 751).
2. Finish the hook tests and `data/README.md`.
3. Each area (start, seeker, business, account): compare every screen with its picture using `customer/scripts/blue-shots.py` (English 390, Tamil 360x640), all 6 languages, loading / error / empty / switch off / switch on, every button of SCREENS.md. Walk both journeys from the first page to the end.
4. Remove the old app: `customer/src/screens`, `customer/src/v2`, old routes `customer/app/(app)`, `(auth)`, `v2`, unused old components, theme and words. First move what the new app still uses: `v2/live/RealMap`, `v2/sampleBuild`, parts of `v2/i18n`, `components/AppError`, `components/TestModeBanner`, old theme fonts, old error words, `push/deepLinks.ts`, `navigation/routes.ts`. Then `tsc`, lint, tests, and `blue-css.py --prune`.
5. Point notification links to the new pages (old addresses need `EXPO_PUBLIC_V2=1` today).
6. Make a test APK (never takes payment), check on a real Android phone: gradients, shadows, lettering, opening film, camera, map.
7. Pull request marked "do not merge without the owner's yes". Going live, running the migration and turning on any switch are the owner's decisions, one by one.

Work in small finished steps: usage limits stopped the agents twice. On a small computer run one heavy command at a time.

## Waiting for the owner
1. Is the 15% taken on the LOWEST or the HIGHEST pay of the vacancy? (Asked, not answered. Suggested: lowest, as in the new agreement. The server uses the highest, and the app shows the server's number.)
2. The other questions are in section 4 of the plan.
3. Before app payments open: payee name confirmed, lawyer's check of the new legal drafts, grievance officer's name and phone, GST setting.
