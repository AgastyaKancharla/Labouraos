import type { MessageKey } from './en';

/** 3 Dec 2026 words (refund and payout details, my signed documents). Machine-written (5 Dec): a native speaker checks them. */
export const dec3Te: Partial<Record<MessageKey, string>> = {
  "payout.title": "మీ డబ్బును మేము ఎక్కడికి పంపాలి?",
  "payout.menu": "రీఫండ్ మరియు చెల్లింపు వివరాలు",
  "payout.menuBody": "Laboura మీ రీఫండ్‌లు మరియు బహుమతులు పంపే UPI ID లేదా బ్యాంక్ ఖాతాను జోడించండి లేదా మార్చండి.",
  "payout.open": "వివరాలు జోడించండి లేదా మార్చండి",
  "payout.intro": "Laboura మీ రీఫండ్‌లు మరియు బహుమతులు ఇక్కడికి పంపుతుంది. ఇది మీ పేరు మీదే ఉండాలి: డబ్బు పంపే ముందు దీన్ని మీ పేరుతో పోల్చి చూస్తాము.",
  "payout.loading": "తెరుస్తోంది…",
  "payout.failed": "దీన్ని తెరవలేకపోయాము. మీ ఇంటర్నెట్ చూసి మళ్లీ ప్రయత్నించండి.",
  "payout.retry": "మళ్లీ ప్రయత్నించండి",
  "payout.partner": "పార్ట్‌నర్లు తమ చెల్లింపు వివరాలను తమ స్టెప్స్‌లోనే జోడిస్తారు.",
  "payout.ownerOnly": "రీఫండ్ వివరాలను వ్యాపార యజమాని మాత్రమే జోడించగలరు.",
  "payout.pickFirst": "ముందు మీ UPI ID లేదా బ్యాంక్ ఖాతా నమోదు చేయండి.",
  "payout.confirmTitle": "కోడ్‌తో నిర్ధారించండి",
  "payout.codeIntro": "మేము {phone} కి ఒక కోడ్ పంపుతాము. దాన్ని టైప్ చేస్తే మీ వివరాలు సేవ్ అవుతాయి.",
  "payout.codeSent": "కోడ్ {phone} కి పంపాము.",
  "payout.send": "సేవ్ చేయడానికి కోడ్ పంపండి",
  "payout.submit": "వివరాలు సేవ్ చేయండి",
  "payout.savedTitle": "వివరాలు సేవ్ అయ్యాయి",
  "payout.savedBody": "మేము డబ్బును {value} కి పంపుతాము. మీ భద్రత కోసం, కొత్త లేదా మార్చిన వివరాలు కొంత సమయం తర్వాత పని చేయడం మొదలవుతాయి.",
  "payout.mismatch": "ఈ ఖాతాలోని పేరు మా వద్ద ఉన్న పేరుతో సరిపోలడం లేదు. Laboura ఫైనాన్స్ టీమ్ దీన్ని చెక్ చేస్తుంది, మరియు మీ ఏజెంట్ మీకు కాల్ చేస్తారు.",
  "payout.home": "హోమ్‌కు తిరిగి",
  "privacy.signedTitle": "నేను సంతకం చేసిన పత్రాలు",
  "privacy.signedBody": "మీ ఫోన్‌కు పంపిన కోడ్‌తో మీరు అంగీకరించిన అదే టెక్స్ట్. చదవడానికి, ప్రింట్ చేయడానికి లేదా PDF గా సేవ్ చేయడానికి దీన్ని తెరవండి.",
  "privacy.signedOpenOn": "{title} · సంతకం {date}",
};
