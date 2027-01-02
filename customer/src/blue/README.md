# The blue app: how to build a screen

Look first: `/home/claude/blue-ref/NAME.png`, `/home/claude/laboura/src/NAME.html` (+ `.js`), and its line in `SCREENS.md`. Then:

1. Make the file: `screens/<start|seeker|business|account>/J17JobDetails.tsx`, default export. One file may draw several names (`useScreenName()`).
2. Add one line in YOUR registry only: `registry/<area>.ts` → `'J17-JobDetails': () => import('../screens/seeker/J17JobDetails'),`
3. `python3 customer/scripts/blue-shots.py --build J17-JobDetails --web /tmp/blue-web-<you> --out /tmp/shots-<you>` and look at the picture (approved left, ours right). Then `--lang ta --size 360x640`.
4. `npx tsc --noEmit`, `npx eslint <your files>`, `npx jest --maxWorkers=1 <your tests>` (a test imports the screen's file, not the registry).

Who owns which file: start = S*, Main, J01–J09, B01–B06, L*; seeker = J10–J44, X*; business = B10–B41; account = J45–J55, H*, R*.

## Design → code
- **Every CSS rule is there by its own name** (`css.ts`): `<article class="job10"><b>` = `<View style={box('.job10')}><Txt style={all('.job10 b')}>`. `box` = size/space/background (View), `txt` = letters only, `all` = both (a Txt that is the element). `box('.card', '.card.deep')`: later wins. Names are type-checked; write the selector without `.app` and without `>`. Not included: `::before`, animations, `@media`, `calc()`, pictures in backgrounds.
- To switch a value off write `'auto'`, `'none'` or `0`, never `undefined` (the web preview keeps the old value).
- `C` colours, `G` gradients (`backgroundImage: G.hero`), `S` shadows (`boxShadow`), `R` corners, `TYPE`: `theme.ts`. Gradients need units: `0%`, not `0`.
- Pictures: `images.work.cook`, `images.dots.scooter`, `images.pics['land-night']`. `workLook('Delivery Boy')` → `{ photo, shape, icon }`.
- The approved pictures show sample people, prices and GST. The app shows the server's answer only; no GST line when it is 0.

## Blocks (`import { … } from '../../ui'`)
| | |
|---|---|
| `Screen` | `<Screen top={<Top …/>} foot={<Foot>…</Foot>} tabs={['js','home']}><Body>…</Body></Screen>`; also `bg`, `behind`, `over`, `scroll={false}`, `fit` (sign-up: closes up until it fits the phone; `useFit()` 0–3) |
| `Body` `Foot` | `<Body gap={14}>`; `<Foot>`, `<Foot clear>` on blue, `<Foot plain>` no line, `<Foot wiz>` under a Panel |
| `Top` | `<Top title="Payments" back="J45-Profile" right={{ n: 'help', label: 'Message us', to: 'H04-Chat' }} />`; Back goes one page back, `back` is for when nothing is behind; `back={null}` none |
| `Hero` `Lift` | `<Hero title="Settings" /><Lift><Card kind="up">…</Card></Lift>` inside Screen |
| `BlueTop` `Skyline` | `<BlueTop>search, chips</BlueTop>` inside Screen |
| `WizTop` `Panel` | `<Screen fit bg={C.page} foot={<Foot wiz>…</Foot>}><WizTop step={1} name="About you" title="Tell us about you" sub="…" shape="me" /><Panel few>…</Panel></Screen>`; `mid` = picture in the middle (S04, S05), `low` = small picture |
| `Btn` `TextBtn` `IconBtn` | `<Btn label="Continue" to="J03-Work" />`; kinds `primary navy ghost white red line soft wait off`, `sm icon busy disabled`; `<TextBtn label="Change number" to="S04-Mobile" />`; `<IconBtn n="bell" label="Notifications" dot glass to="J48-Notifications" />` |
| `Tap` | anything to tap: `<Tap to="J17-JobDetails" params={{ job: id }} label="Open the job">` |
| `Txt` | `<Txt v="h1">Payments</Txt>`; v: `h1 h2 h3 body b sub small pay`; `raw` = a name or server words; `center`, `lines={1}`; `{'Read <b>this</b>'}`; "Laboura" becomes the lettering by itself |
| `Card` | `<Card kind="tint" row onPress={…} on={picked}>`; kinds `plain tint deep up set hot` |
| `Row` `Stack` `Grid` `Line` | `<Row between>`, `<Stack gap={8}>`, `<Grid cols={2} gap={12}>` |
| `Li` `Tile` | `<Li icon="globe" title="Language" sub="English" to="S02-Language" last />`; `<Tile n="check" tone="good" shape="big" />` (box 44, round 42, big 96) |
| `Tag` `Gold` `NotYetVerified` | `<Tag tone="good" icon="check">Paid</Tag>`; `<Gold />` only when the server says verified |
| `Chip` `Chips` `PickOne` `Seg` `TileBtn` | `<Chip on={x} onPress={…}>Cook</Chip>`; `<PickOne options={[{ value, label }]} value onChange cols={3} />`; `<Seg pale …/>`; `<TileBtn icon="chef" title="Cook" on />` in a Grid |
| `Tick` `TickBox` `Radio` `Switch` | `<Tick on={ok} onChange={setOk} title="Show my profile" sub="Needed" miss={tried && !ok} framed />`; starts `false`, always |
| `Field` `Input` `Wrong` | `<Field label="Full name" hint="(as on your ID)" error={bad && 'Type your name'}><Input icon="id" label="Full name" value onChange /></Field>`; `search`, `lines={4}`, `before`, `keyboard="number-pad"`, `max` |
| `Otp` | `<Otp value onChange onFull={check} error={wrong} />`; a PIN: `length={4} secret label="Your PIN"` |
| `Select` `DateField` | `<Select label="Area" options value onChange />` (sheet with search); `<DateField label="Date of birth" value onChange />`, `dateOf(text)` → `'2002-08-14'` or null |
| `Slider` `Stepper` | `<Slider label="Pay" value min max step onChange say="₹15,000" />` with `<Stepper label="Years" value min max onChange show="2 years" />` |
| `Sheet` `Ask` `toast` | `<Sheet open onClose title foot={<Btn …/>}>`; `<Ask open title="Delete?" yes="Delete" red onYes onNo />`; `toast('Saved')` |
| `Note` `Empty` `Loading` `ErrorBox` | `<Note tone="warn" icon="clock">…</Note>`; `<Empty shape="paper" title sub action={<Btn …/>} />`; `<Loading rows={3} />`; `<ErrorBox error={q.error} onRetry={q.refetch} />` or `words={say(load.error)}` |
| `Avatar` `IdCard` `Photo` | `<Avatar name uri hidden verified size={92} />` (`hidden`: only the server's blurred picture, with a lock); `<IdCard name work chip area code verified to="J45-Profile" />`; `<Photo work="Cook" height={180} />` |
| `JobCard` `FactGrid` `Timeline` `Money` | see J10Home; `<Timeline steps={[{ title, sub, state: 'done' }]} />`; `<Money paise={1500000} per="month" />` |
| `MapView` | `<MapView at={{ latitude, longitude }} km={5} onMove={setPin} label="Your shop" />`; `button="Open the map" to=…` |
| `Icon` `Logo` `Wordmark` `Dots` | `<Icon n="bell" size={22} color={C.royal} />`; `<Dots shape="lock" size={136} />` floats, still when the phone asks for it |
| `ConfirmYou` (`../../shared/ConfirmYou`) | PIN or WhatsApp code before a protected action: `<ConfirmYou open onClose purpose="delete_account" title="Delete my account" yes="Delete" red run={(proof) => act.run(proof)} onDone={…} />` |

`useRoom()` = free space at top and bottom when a page draws its own head. Taps are at least 44 with room around them.

## Going places (`nav.ts`)
`go('J17-JobDetails', { job: id })`, `replace(…)` (Back must not return: after paying, a sent form), `reset('J10-Home')` (after sign-in, end of a sign-up), `back('J14-Jobs')`, `useParams()` (text or undefined), `useScreenName()`. In an address only ids and small choices, never a name or number. Android Back works by itself. An unbuilt name shows a plain "not ready" page. Signed out, only Main, S02–S06, L*, H03, H07–H09 and X01–X04 open (`isPublic`).

## Words (`i18n/`)
Write English; `Txt`, `Btn`, `Li`… translate plain words by themselves. Something inside: `t('{n} jobs', { n })`. Other numbers need no new line: `t('Code works for 3:58')` finds "Code works for 4:32"; `t('{fee} comes back.', { fee })` finds the "₹499" line. Names, typed words, server words: `raw`.
No line yet (`NO LINE` from blue-shots; most business pages): add it to YOUR `i18n/extra/<area>.ts`: `'English': ['kn', 'hi', 'te', 'ta', 'ml'],`. Never edit `i18n/lines/` (made by `blue-lang.py`). Dates and money: `day() time() dayTime() clock() leaf() money(paise)` from `i18n/format`.

## Data
- Server data and actions: hooks in `src/blue/data/` (connection agent). `Load` = loading / error / data, `Act` = `run`, `pending`, `error`; `say(error)` gives the words.
- `state/`: `useSession()` `{ status, signIn, signOut }`, `useMe()` `{ me, refresh }`, `useProfile('job_seeker')` `{ id, profile }`, `useRole()` (the open side, change profile), `useConfig().on.payments | interviews | jobsAndPeople | chat | codes…`, `useLanguage()`, `homeOf(me)`, `afterSignIn(me, linked)`.
- Sign-up answers: `const { draft, patch, ready, clear } = useSignUpDraft('job_seeker' | 'business' | 'referral_partner' | 'vacancy')`: one copy for all its pages, saved on the phone. Never a code, a PIN, Aadhaar or a permission tick.
- Alerts: `alertTarget(kind, role, data)` is the page of a message; S10: `allowAlerts()`, `alertsLater()`.

## Preview
`blue-shots.py --help`. Pretend people: `--as js-new | js | js-paid | biz-new | biz | ref-new | ref | none`. `--tap "Apply"`, `--type otp=123456`, `--params "job=job-1"`, `--move`. It prints CHECK (cut text, past the side, small buttons), NO LINE and page errors. Every preview code is 123456. By hand: `EXPO_PUBLIC_API_MODE=mock npx expo start --web`, then `/b/J10-Home?as=js`.

## Scripts (only the lead runs them, when the design changes)
`blue-css.py` (`--prune` before a release), `blue-assets.py`, `blue-lang.py`, `blue-names.py`.
