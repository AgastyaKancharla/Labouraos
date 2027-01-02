# How to build Laboura screens

You build phone screens (390 px wide) for Laboura, an Indian jobs app for workers and small shops. Look: Blue Theme, royal blue, light blue, white. Professional, trusted, premium. Never dull, never busy.

## Work this way
1. Read `SCREENS.md` (your screens: what each shows, and where each button goes), `project/assets/laboura.css` (all classes), and these finished screens as the standard to match: `src/S03-Welcome.html`, `src/J10-Home.html`, `src/J14-Jobs.html`, `src/J17-JobDetails.html`, `src/J20-Pay499.html`. Look at `shots/J10-Home.png`, `shots/J20-Pay499.png`, `shots/J14-Jobs.png`.
2. Write one file per screen: `src/<NAME>.html`. First line `<!--{"title":"Screen title"}-->`, then only the inside of the phone. No html/head/body, no script, no {{ }}, no onclick. Height is worked out for you (at least 844).
3. Run `python3 build.py --shots NAME1 NAME2 ...` with ONLY your own names. Fix every ERROR and CHECK line. Read the contact sheets it prints (shots/_sheet-*.png) and look at every screen with a designer's eye. Improve anything weak: big empty areas, crowded parts, plain screens, uneven spacing, text that wraps badly. Two or three rounds.
4. Touch only your own `src/` files. Never edit laboura.css, build.py, SCREENS.md or others' files. Need a one-off style? Put it inline. Do not publish anything. Do not start other agents.

## Building blocks
- `[[top:Title|back:J14-Jobs|right:help>H04-Chat>Message us]]` white top bar (back and right are optional; right = icon>target>label)
- `[[tabs:js|home]]` bottom tabs: js (home, jobs, apps, profile), biz (home, jobs, people, profile), ref (home, people, earn, profile). Only on main tab screens and their direct lists.
- `[[i:name]]` or `[[i:name:28]]` line icon. Names: back chev down close menu plus minus check home bag doc user users bell search filter pin phone mail share clock cal rupee shield lock camera id qr chat help flag warn info gear logout trash edit download globe star heart wifi-off refresh gift link eye send image finger bank upi book swap sad walk driver cleaning cook helper delivery sales shop grid food bed sun moon factory scissors tool google
- `[[img:name]]` work photo path, used as `<img src="[[img:cook]]" alt="Cook at work">`. Names: beautician carpenter cleaner clinic-receptionist cook counter-billing courier data-entry delivery-rider driver electrician forklift-operator front-desk hair-stylist hotel-cook housekeeping-staff kitchen-helper laundry-ironing loader machine-operator mason nursing-assistant packing-staff picker-packer quality-checker receptionist room-attendant sales-staff security-guard security-supervisor site-helper spa-therapist stock-helper telecaller waiter ward-attendant watchman
- `[[to:J10-Home]]` link target: `<a href="[[to:J10-Home]]">`. EVERY button that SCREENS.md sends somewhere is an `<a class="btn" href=...>` to that exact name. A control with no page (Save QR, Download, + and −) is `<button>`.
- Other pictures: `assets/logo.png`, `assets/skyline-day.svg` (class skyline, needs alt=""), `assets/skyline-night.svg`.
- Sections: `.body` (padded middle, grows), `.foot` (buttons at the bottom), `.safe` (44 px space at the top when there is no top bar), `.bluetop` with `.blue`, `.card` (+ `.tint` light blue, `.deep` dark blue), `.list` > `.li` rows, `.job` cards, `.note` (+ good warn bad), `.tl` steps in a line (`<div class="done"><i>[[i:check:16]]</i><div><b>..</b><span class="small">..</span></div></div>`, `now`, or plain), `.sheet` inside `.scrim` for pop-ups over a page, `.step` progress (`<i class="on"></i>`), `.otp`, `.field` + `.inp`, `.chips` + `.chip`, `.tag`, `.stat` in `.grid2`/`.grid3`, `.big-ic`, `.av`, `.count`, `.sw`, `.tick`, `.radio`, `.note`, `.banner`.
- Pop-up screens (sheets): draw a simplified version of the page behind, then `<div class="scrim"><div class="sheet">...</div></div>`.
- Movement: add `a-pop` to a success tick, `a-up` (with d1 to d4) to what follows, `a-drift` for floating letters. Nothing else.
- Real tags: inputs are `<input class="inp" id=.. value or placeholder>` with a `<label for>`; radio and tick rows are `<button>` or `<label>`. Icon-only links and buttons need aria-label.

## Design rules
- One main button per screen, in `.foot`, the same words as SCREENS.md. A second choice is `.btn ghost` or `.text-btn`.
- Success screens (paid, sent, selected, hired, ready) feel happy: a blue or light-blue top area, big tick or photo, a few small coloured dots or streamers in inline SVG. Problem screens feel calm and helpful, never scary.
- Use photos of work wherever a job or a kind of work shows. NEVER use a work photo as a person's own face: people are initials in `.av` ("SP").
- Empty and error screens: a `.big-ic` or a photo, one line why, one button that helps. Fill the phone well: centre short content in the middle of `.body` with `justify-content:center`.
- Text never under 13 px. Tap areas at least 44 px. No emoji. No fake phone status bar, no fake keyboard. No gradients outside the blue areas in the css.
- Every screen looks different enough to be recognised at a glance, but clearly one family.

## Words
Very simple English that a person with little schooling reads at a glance. Short. Sentence case. No jargon ("OTP" is "code", "vacancy" is "job"). Never promise a job. Never write "guarantee". Never invent reviews, ratings or user counts. No Laboura phone number anywhere.

## Facts to use, the same on every screen
- Job seeker: Sanketh Prasad, initials SP, Delivery work, 1 year, lives in Jayanagar, up to 10 km, wants at least ₹15,000 a month, day shift, speaks Kannada, Hindi, English. Mobile +91 98••• ••210. Laboura ID JS-01234.
- Job: Delivery Boy, Jayanagar, ₹15,000 – ₹20,000 / month, full time, 6 days a week, 9 AM – 7 PM, 0–1 year, 3 people needed, lunch and petrol. Photo delivery-rider.
- Business: Fresh Basket Store, 4th Block, Jayanagar, Bengaluru 560011, grocery shop, owner Prakash Rao (initials PR), Business ID BZ-0456.
- Other applicants (first name only until paid): Ramesh 24, Imran 28, Lakshmi 31, Suresh 22.
- Partner: Manju Nath, auto driver, Jayanagar, code MANJU150, initials MN.
- Today is Thu, 31 Dec 2026. Interview Sat, 2 Jan 2027, 11:00 AM. First day Mon, 4 Jan 2027. Paid 31 Dec 2026, 9:42 AM, UPI number 6365 2148 9071, receipt LB-R-00871. The 30 days run to 30 Jan 2027. 60-day replacement runs to 5 Mar 2027.
- Company: Laboura Private Limited, Shop No. 39, 4th Floor, FFK Tower, Tilak Nagar, Jayanagar, Bengaluru 560041. Email hello@laboura.com. Website laboura.com.

## Money rules (exact, never change)
- Job seeker: free to join and look. ₹499 one time at the first Apply. Then apply to as many jobs as they want until selected. Nothing more to pay when they get the job.
- Money back: ₹499 back if no suitable offer comes in 30 days. The 30 days start when payment and ID are both checked. Suitable offer = a fixed interview for their work, in their distance and shift, with at least the pay shown on the payment page. No money back if they: say no to a suitable offer, do not reply in time, miss an interview, find a job themselves, stop looking, take back their job permissions, or join a business we showed them without telling us. Fake or changed ID = ban, no money back.
- 3 hits: a hit = not answering calls and messages for a day, saying no to a suitable offer, not replying in time, missing an interview. Not a hit: not being selected, saying no to pay below what the payment page shows. 3 hits switch off the profile, no money back. A wrong hit can be questioned.
- Business: free to join, post jobs and see people. Pays before contacting anyone. Plan 1: ₹499, one person, no replacement. Plan 2: 15% of the first month's pay, meet as many people as they want, one hire, free replacement for 60 days (up to 2). Plan 2 is ₹499 now and the rest after they select. Example ₹15,000 pay: 15% = ₹2,250. ₹499 now, ₹1,751 after selecting. No GST is charged now.
- Refer: ₹150 when the person joins a job.
- Business name and address show to a job seeker only after the interview is fixed. Phone numbers are never shown; calls go through Laboura.
