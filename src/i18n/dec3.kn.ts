import type { MessageKey } from './en';

/** 3 Dec 2026 words (refund and payout details, my signed documents). Machine-written (5 Dec): a native speaker checks them. */
export const dec3Kn: Partial<Record<MessageKey, string>> = {
  "payout.title": "ನಿಮ್ಮ ಹಣವನ್ನು ನಾವು ಎಲ್ಲಿಗೆ ಕಳುಹಿಸಬೇಕು?",
  "payout.menu": "ರೀಫಂಡ್ ಮತ್ತು ಪಾವತಿ ವಿವರಗಳು",
  "payout.menuBody": "Laboura ನಿಮ್ಮ ರೀಫಂಡ್ ಮತ್ತು ಬಹುಮಾನಗಳನ್ನು ಕಳುಹಿಸುವ UPI ID ಅಥವಾ ಬ್ಯಾಂಕ್ ಖಾತೆಯನ್ನು ಸೇರಿಸಿ ಅಥವಾ ಬದಲಿಸಿ.",
  "payout.open": "ವಿವರಗಳನ್ನು ಸೇರಿಸಿ ಅಥವಾ ಬದಲಿಸಿ",
  "payout.intro": "Laboura ನಿಮ್ಮ ರೀಫಂಡ್ ಮತ್ತು ಬಹುಮಾನಗಳನ್ನು ಇಲ್ಲಿಗೆ ಕಳುಹಿಸುತ್ತದೆ. ಇದು ನಿಮ್ಮ ಹೆಸರಿನಲ್ಲೇ ಇರಬೇಕು: ಯಾವುದೇ ಹಣ ಕಳುಹಿಸುವ ಮೊದಲು ಇದನ್ನು ನಿಮ್ಮ ಹೆಸರಿನೊಂದಿಗೆ ಹೋಲಿಸಲಾಗುತ್ತದೆ.",
  "payout.loading": "ತೆರೆಯುತ್ತಿದೆ…",
  "payout.failed": "ಇದನ್ನು ತೆರೆಯಲು ಆಗಲಿಲ್ಲ. ನಿಮ್ಮ ಇಂಟರ್ನೆಟ್ ನೋಡಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
  "payout.retry": "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ",
  "payout.partner": "ಪಾರ್ಟ್ನರ್‌ಗಳು ತಮ್ಮ ಪಾವತಿ ವಿವರಗಳನ್ನು ತಮ್ಮ ಹಂತಗಳಲ್ಲೇ ಸೇರಿಸುತ್ತಾರೆ.",
  "payout.ownerOnly": "ರೀಫಂಡ್ ವಿವರಗಳನ್ನು ಬಿಸಿನೆಸ್ ಮಾಲೀಕರು ಮಾತ್ರ ಸೇರಿಸಬಹುದು.",
  "payout.pickFirst": "ಮೊದಲು ನಿಮ್ಮ UPI ID ಅಥವಾ ಬ್ಯಾಂಕ್ ಖಾತೆ ನಮೂದಿಸಿ.",
  "payout.confirmTitle": "ಕೋಡ್‌ನಿಂದ ಖಚಿತಪಡಿಸಿ",
  "payout.codeIntro": "ನಾವು {phone} ಗೆ ಒಂದು ಕೋಡ್ ಕಳುಹಿಸುತ್ತೇವೆ. ಅದನ್ನು ಟೈಪ್ ಮಾಡಿದರೆ ನಿಮ್ಮ ವಿವರಗಳು ಉಳಿಯುತ್ತವೆ.",
  "payout.codeSent": "ಕೋಡ್ {phone} ಗೆ ಕಳುಹಿಸಲಾಗಿದೆ.",
  "payout.send": "ಉಳಿಸಲು ಕೋಡ್ ಕಳುಹಿಸಿ",
  "payout.submit": "ವಿವರಗಳನ್ನು ಉಳಿಸಿ",
  "payout.savedTitle": "ವಿವರಗಳು ಉಳಿದಿವೆ",
  "payout.savedBody": "ನಾವು ಹಣವನ್ನು {value} ಗೆ ಕಳುಹಿಸುತ್ತೇವೆ. ನಿಮ್ಮ ಸುರಕ್ಷತೆಗಾಗಿ, ಹೊಸ ಅಥವಾ ಬದಲಿಸಿದ ವಿವರಗಳು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಕೆಲಸ ಮಾಡುತ್ತವೆ.",
  "payout.mismatch": "ಈ ಖಾತೆಯ ಹೆಸರು ನಮ್ಮಲ್ಲಿರುವ ಹೆಸರಿನೊಂದಿಗೆ ಹೊಂದುತ್ತಿಲ್ಲ. Laboura ನ ಫೈನಾನ್ಸ್ ತಂಡ ಇದನ್ನು ಪರಿಶೀಲಿಸುತ್ತದೆ, ಮತ್ತು ನಿಮ್ಮ ಏಜೆಂಟ್ ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತಾರೆ.",
  "payout.home": "ಹೋಮ್‌ಗೆ ಹಿಂತಿರುಗಿ",
  "privacy.signedTitle": "ನಾನು ಸಹಿ ಮಾಡಿದ ದಾಖಲೆಗಳು",
  "privacy.signedBody": "ನಿಮ್ಮ ಫೋನ್‌ಗೆ ಕಳುಹಿಸಿದ ಕೋಡ್‌ನಿಂದ ನೀವು ಒಪ್ಪಿದ ಅದೇ ಪಠ್ಯ. ಓದಲು, ಪ್ರಿಂಟ್ ಮಾಡಲು ಅಥವಾ PDF ಆಗಿ ಉಳಿಸಲು ಇದನ್ನು ತೆರೆಯಿರಿ.",
  "privacy.signedOpenOn": "{title} · ಸಹಿ {date}",
};
