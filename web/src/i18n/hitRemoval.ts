/* 5 Dec 2026 (Team Lead plan M-1): a call agent or field agent asks the Team Lead to remove a
   wrong hit (POST /requests kind hit_removal); it lands in the Team Lead's Requests with the reason. */
export const hitRemovalEn = {
  "hit.ask.button": "Ask to remove a hit",
  "hit.ask.title": "Ask your Team Lead to remove a hit",
  "hit.ask.note": "Only when the hit was recorded wrongly (for example he was in hospital, or the phone system missed his answer). Your Team Lead decides; the reason is kept in the audit log.",
  "hit.ask.which": "Which hit",
  "hit.ask.reason": "Why it is wrong (required)",
  "hit.ask.send": "Send to my Team Lead",
  "hit.ask.done": "Sent to your Team Lead",
  "hit.ask.none": "No hit that counts now.",
  "hit.reason.no_pickup": "No pickup",
  "hit.reason.offer_declined": "Declined an offer",
  "hit.reason.offer_no_reply": "No reply to an offer",
  "hit.reason.interview_no_show": "Did not turn up to the interview",
};
