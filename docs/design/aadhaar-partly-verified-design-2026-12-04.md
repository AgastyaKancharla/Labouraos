# Aadhaar "partly verified": what staff see and how the Team Lead decides (4 Dec 2026)

Owner request (Agastya, 4 Dec, 11:19): when an Aadhaar is genuine but something differs, don't show it as verified. Say it is partly verified, say exactly why, so the call agent can explain it to the job seeker. The Team Lead gets the details side by side. Claude decides the rules, after research.

## 1. Why this happens and what the research says

- The Secure QR is signed by UIDAI. When the signature is good, the card is genuine. The open question is only whether **the person** is the card's owner, and whether the registered details are his.
- UIDAI's offline-verification rules: check the signature, then check that the person presenting it is the Aadhaar holder "through manual or automated photo match or through local OTP" (UIDAI OVSE FAQ). UIDAI also says the QR photo is **low resolution, for visual inspection only**. So the photo is the main check, and it can be unclear.
- The common name differences in India (banks, EPFO, KYC guides):
  - spelling ("Chaudhary" / "Chowdary", "Mohammad" / "Mohammed");
  - initials ("R. Rao" / "Ravi Kumar Rao", "T S Krishnan");
  - word order or missing words (surname first, no father's name);
  - surname change after marriage.
  
  Commercial "name match" services in India treat these as **partial matches** decided by a rule or a person, never as different people.
- A different **date of birth** is also common. Usually the agent made a typing slip, or the Aadhaar shows 1 January because no birth certificate was given. The Aadhaar date is the one UIDAI signed, so it wins.

## 2. Three outcomes of an Aadhaar scan

| Outcome | When | Status shown |
| --- | --- | --- |
| **Verified** | The signature is good, he is 18+, and the name matches: at least 2 words of 3+ letters in common, the rule of 3 Dec | "Aadhaar verified" |
| **Partly verified, waiting for the Team Lead** | The signature is good and he is 18+, but the name does not match (fewer than 2 common words) | "Aadhaar partly verified · waiting for Team Lead", with the reason |
| **Not verified** | Bad or missing signature, an unreadable or old unsigned QR, or under 18 | As today |

Partly verified works exactly like today's "waiting for Team Lead". He is not Active, gets no offers, and his 30 days do not start until the Team Lead approves.

## 3. What the call agent, field agent and job seeker see

- **Call agent and field agent**, on the person's page and the registration progress (only staff who can already see this person):
  - "**Aadhaar partly verified · waiting for Team Lead**"
  - "The Aadhaar is genuine (checked with UIDAI) and he is 18 or over. But the name on it, **‹Aadhaar name›**, is different from the name registered, **‹registered name›**. A Team Lead will compare the photo and details today."
  - What to tell him: "Your Aadhaar is fine. Our team is checking that the name is yours, because it is written differently. We'll call you once it's done. If your name is spelt differently, we'll use the name on your Aadhaar."
  - The likely cause, as a hint: "Looks like a spelling difference" / "Initials used instead of full name" / "Different surname" / "Names are very different".
- **Job seeker**, on his link and in the customer app: "Your Aadhaar is genuine. Our team is checking your name, because it is written differently from the name you gave. We'll tell you when it's done. Your 30 days start then." The Aadhaar name is not shown on a public page.

## 4. What the Team Lead sees: side by side

| | Given at registration (by agent ‹code›) | On the Aadhaar (signed by UIDAI) | Match |
| --- | --- | --- | --- |
| Photo | Live selfie | QR photo | Team Lead decides |
| Name | Registered name | Aadhaar name | ✓ / spelling / initials / surname / ✗ |
| Date of birth | Typed date | Aadhaar date | ✓ / ✗ (which part differs) |
| Gender | Typed | Aadhaar | ✓ / ✗ |
| Area / pincode | Typed | Aadhaar area and pincode | ✓ / near / ✗ |
| Phone | Last 4 | Linked to Aadhaar: yes / no | – |

Above the table, one line from the server: "2 of 4 details match · name looks like initials", for example.

## 5. Decision rules (Claude's call, 4 Dec)

The photo comes first, then the date of birth, then the name.

| # | Photo | Date of birth | Name | Team Lead action |
| --- | --- | --- | --- | --- |
| A | Same person | Same | Spelling, initials, order or missing words | **Approve.** The registered name changes to the Aadhaar name in the same tap. |
| B | Same person | Same | Very different (nickname, married surname) | **Call him first**, then approve with a reason ("uses husband's surname"). Name changes to the Aadhaar name. |
| C | Same person | Different | Any | Approve only after a call confirms it is him. The date of birth changes to the Aadhaar date (UIDAI-signed) and the name to the Aadhaar name. A reason is required. |
| D | **Not the same person** | Any | Any | **Reject · not the same person.** He is told to use his own Aadhaar or another ID of his own. The Team Lead also chooses between "Mistake / not sure" (the normal ID-not-verified refund rule applies) and "Someone else's ID on purpose" (the existing "fake" flag, no refund, the Manager is told). |
| E | Can't tell (the QR photo is too small or unclear) | Any | Any | **Ask for another ID** (PAN, driving licence or voter ID card photo, checked as today), or a video call. It stays waiting. |
| F | Not clearly the same, **and** the date of birth **and** the name both differ | | | Never approve. Use D or E. |

Rules behind the table:
- Approve is possible only when the Team Lead ticks "**Same person in both photos**".
- When approving with a date of birth or a very different name (B and C), the Team Lead ticks "**I spoke to him**" and writes the reason.
- Every decision is audited. On approval, the registered name and date of birth are corrected to the Aadhaar values, and the before and after are audited.
- Nothing here changes who can decide, the 18+ rule, the refund rules or the 30-day rule. Those stay as written in AGENTS.md §6.

## 6. The Team Lead's list

By default, the Verify screen shows only what needs him: partly verified Aadhaars, other IDs, and warnings such as a possible duplicate or the same ID ending. Automatic passes go in a closed section, "Verified automatically · no action needed (N)".
