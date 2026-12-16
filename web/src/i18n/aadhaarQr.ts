/* The ID step on the job seeker's and the referral partner's link (P01d,
   P-PartnerIDCheck) — Master Guide, "Aadhaar verification" (14 Nov): Aadhaar by
   its Secure QR (camera or e-Aadhaar PDF, read on the phone) or another
   government ID. */

export const aadhaarQrEn = {
  'pub.id.scanQr': 'Aadhaar: scan the QR code',
  'pub.id.openPdf': 'Aadhaar: open e-Aadhaar PDF',
  'pub.id.otherId': 'Another ID',
  'pub.id.otherIdLong': 'Another ID (PAN, driving licence, voter ID)',
  'pub.id.scanQrBig': 'Scan Aadhaar QR',
  'pub.id.otherWays': 'Other ways',
  'pub.id.whatWeKeep': 'What we keep',
  'pub.id.otherIdText': 'PAN card, driving licence or voter ID. You can always use one of these instead of Aadhaar. You take a photo of the card with your camera and type its number; a Laboura Team Lead checks it.',
  'pub.id.next': 'Next: photo of the card',
  'pub.id.cardTitle': 'Take a photo of the card',
  'pub.id.cardTips': 'The whole card inside the frame, good light, no shine, the number readable. A Team Lead compares it with your selfie.',
  'pub.id.cardCameraLabel': 'Camera for your ID card',
  'pub.id.cardPreviewAlt': 'Photo of your ID card',
  'pub.id.cardTake': 'Take photo of the card',
  'pub.id.cardSaving': 'Sending the photo…',
  'pub.id.cardNoGallery': "Uses your camera — photos from the gallery or files aren't accepted.",
  'pub.id.changeNumber': 'Change the ID or number',
  'pub.id.pendingTitle': 'Sent to a Team Lead.',
  'pub.id.pendingBody': 'A Laboura Team Lead will compare the photo of your card with your selfie. Open this link again later to pay — nothing is charged before the check.',
  // 22 Nov (owner testing): a clear next step after the photo of another ID is sent.
  'pub.id.nextTitle': 'What happens next',
  'pub.id.nextBody':
    "A Laboura Team Lead checks your card against your selfie. When it is approved, open this same link again to pay ₹499 (your Laboura agent can also send you the payment link). Nothing is charged before the check. You can close this page.",
  // 29 Nov (owner testing): already paid (rev 211 order) — nothing about paying after the check.
  'pub.id.nextBodyPaid':
    'A Laboura Team Lead checks your card against your selfie. When it is approved, your 30 days start and we send you a message. You can close this page.',
  'pub.id.nextBodyPartner':
    'A Laboura Team Lead checks your card against your selfie. When it is approved, open this same link again to add your UPI ID for payouts. You can close this page.',
  'pub.id.done': 'Done',
  // 22 Nov: how long the Team Lead's check of the card usually takes.
  'pub.id.checkTime': 'Usually checked within 2 hours during working hours.',
  'pub.id.doneBodyPartner': 'Your ID card is with a Team Lead. You can close this page and open this link again after the check to add your UPI ID.',
  'pub.id.doneTitle': 'All done for now.',
  'pub.id.doneBodyPaid': 'Your ID card is with a Team Lead. When it is approved, your 30 days start and we send you a message. You can close this page.',
  'pub.id.doneBody': 'Your ID card is with a Team Lead. You can close this page and open this link again after the check to pay.',
  'pub.id.pendingOrQr': 'Have your Aadhaar with you? Scan its QR code to continue now.',
  // 4 Dec 2026 (design §3): a genuine Aadhaar whose name is written differently ("partly verified").
  'pub.id.partlyTitle': 'Your Aadhaar is genuine.',
  'pub.id.partlyBody':
    "Our team is checking your name, because it is written differently from the name you gave. We'll tell you when it's done. Your 30 days start then.",
  'pub.id.partlyAnotherId': 'Our team asks you for another ID: take a photo of your PAN card, driving licence or voter ID below.',
  'pub.qr.certMissing': 'This Aadhaar is newer than our check supports. Please use another ID.',
  'pub.id.photoExpired': 'The photo of your ID card expired before a Team Lead could check it. Please take a new photo of the card.',
  'pub.id.dobUnreadable': "The date of birth on this Aadhaar could not be read, so registration stops here. A Laboura Manager can review it — no payment is taken.",
  'pub.id.readTitle': 'Read:',
  'pub.id.read': 'the QR code on your Aadhaar, on your own phone. Only its data is sent — never a picture of the card or your e-Aadhaar PDF.',
  'pub.id.keptTitle': 'Kept:',
  'pub.id.kept':
    "verified or not, how and when, the last 4 digits of your Aadhaar and the QR's time stamp, your name, date of birth, gender, area and pincode, and whether the name matches, your phone is linked to that Aadhaar and you are 18 or older. The photo in the QR only until a Team Lead checks it (30 days at most). For another ID: its type and the last 4 characters of its number, and the photo of the card only until a Team Lead checks it (30 days at most).",
  'pub.id.neverTitle': 'Never kept:',
  'pub.id.never': 'your full Aadhaar number, any picture of your Aadhaar card, the e-Aadhaar PDF or XML, your full address, or the full number of another ID.',
  'pub.qr.cameraLabel': 'Camera for the Aadhaar QR code',
  'pub.qr.starting': 'Opening the camera…',
  'pub.qr.scanning': 'Point the camera at the big QR code on your Aadhaar.',
  'pub.qr.tipLight': 'Good light, and no shine on the card.',
  'pub.qr.tipFill': 'Bring the phone close so the QR code fills the square.',
  'pub.qr.tipSteady': 'Hold still for a second.',
  'pub.qr.zoomIn': 'Zoom in',
  'pub.qr.zoomOut': 'Zoom out',
  'pub.qr.back': 'Back',
  // Why a live camera did not start (17 Nov): busy / still being released, or not on the https link.
  'pub.camera.inUse': 'The camera is busy or still starting. Close other apps that use the camera (video calls, the camera app), then tap Try again.',
  'pub.camera.insecure': 'The camera only works on a secure (https) Laboura address. Open your Laboura link again.',
  'pub.qr.unavailable': "This phone's camera couldn't be opened. Use your e-Aadhaar PDF or another ID.",
  'pub.qr.noUpload': 'The camera only reads the QR code — no photo is taken or sent.',
  'pub.qr.checking': "Checking UIDAI's digital signature…",
  'pub.qr.verified': 'Aadhaar verified by UIDAI',
  'pub.qr.name': 'Name',
  'pub.qr.dob': 'Date of birth',
  'pub.qr.gender': 'Gender',
  'pub.qr.genderM': 'Male',
  'pub.qr.genderF': 'Female',
  'pub.qr.genderT': 'Transgender',
  'pub.qr.continue': 'Continue',
  'pub.qr.nameMismatch':
    "Your Aadhaar is genuine, but the name on it doesn't match the name you registered with. A Laboura Team Lead will check it, or you can use another ID now.",
  'pub.qr.oldCard':
    "This Aadhaar has an older QR code without UIDAI's signature. Download your free e-Aadhaar from UIDAI (myaadhaar.uidai.gov.in) and open it here, or use another ID.",
  'pub.qr.badSignature': "Couldn't read this QR: it failed UIDAI's signature check, so nothing from it was used. Try again with the QR code on your own Aadhaar, or use another ID.",
  'pub.qr.unreadable': "Couldn't read this QR. It isn't an Aadhaar Secure QR code. Try again with the big QR code on your Aadhaar, or use another ID.",
  'pub.pdf.file': 'Your e-Aadhaar PDF',
  'pub.pdf.password': 'PDF password',
  'pub.pdf.passwordHint': 'The first 4 letters of your name in capitals and your year of birth — for example KAVY1998.',
  'pub.pdf.open': 'Open and read the QR code',
  'pub.pdf.reading': 'Reading the QR code…',
  'pub.pdf.passwordNeeded': 'This PDF needs its password.',
  'pub.pdf.passwordWrong': 'Wrong password. Use the first 4 letters of your name in capitals and your year of birth.',
  'pub.pdf.noQr': 'No Aadhaar QR code was found in this PDF. Is it your e-Aadhaar from UIDAI?',
  'pub.pdf.notPdf': "This file couldn't be opened as a PDF.",
  'pub.pdf.stays': "The PDF stays on your phone: only the QR code's data is sent.",
};

