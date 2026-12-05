# Safety list for the test site (TEST_SAFE_RECIPIENTS), 5 Dec 2026

Owner decision (5 Dec): before the test site switches to real WhatsApp (Meta Cloud API) and real
TeleCMI calls, real messages and calls go only to the owner's numbers. The test database's made-up
numbers may belong to strangers.

## Setting

`TEST_SAFE_RECIPIENTS` — comma-separated, each `+91` and 10 digits or just 10 digits. Set the same
value on the test web service and the test worker. Unset or blank = exactly the old behaviour.

## What was built

| Area | Result |
| --- | --- |
| WhatsApp templates (MessagingService, jobs, event messages) | Pass — checked in one gate around the real Meta sender; held = not sent, recorded as sent, kept on Test messages against its record |
| WhatsApp inbox replies and the off-shift auto reply | Pass — same gate; kept against the conversation's record |
| SMS (real sender) | Pass — gate around RealSmsProvider |
| Codes on WhatsApp (WhatsApp first) | Pass — held code not sent; returned for the screen (`heldBySafetyList`); never stored on Test messages |
| Codes from the real OTP vendor | Pass — held number gets a pretend code; resend, check and use go to the same pretend sender |
| Click-to-call (TeleCMI / other real vendor) | Pass — only the customer leg is checked; the agent's phone is never checked; held call answers "initiated" so the agent can record the outcome |
| 3-way phone interview | Pass — placed only when both people are listed (TeleCMI has none) |
| Start-up refusal | Pass — refused unless `LABOURA_SETUP=test` (live or unset), and when an entry is not a mobile number; web and worker |
| `/health` | Pass — `safetyList: "Safety list on: N numbers"` only while on (count only) |
| CEO › Test messages | Pass — open while the list is on (even with real vendors); held rows marked "held: not on the safety list"; banner with the count |

## Notes / needs owner decision

- Held codes show on screen like test mode (staff screens unless `OTP_TEST_MODE=off`; customer app only
  with `CUSTOMER_OTP_TEST_MODE=on`). With real vendors in production the normal test-mode code is
  off, so this is the only way to finish code steps for made-up numbers on the test site.
- A held WhatsApp gets no "delivered", so its SMS backup goes after 1 working hour, exactly as with the
  pretend WhatsApp (to the SMS sender in use; a real SMS sender is gated too).
- Pretend-sender (mock) messages are still kept on Test messages only in full test mode (every vendor
  pretend), as before; with real vendors only held messages are kept.
