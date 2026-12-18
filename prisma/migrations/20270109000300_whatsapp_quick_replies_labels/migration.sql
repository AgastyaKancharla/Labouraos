-- WhatsApp quick replies and chat labels (owner, 18 Dec 2026). Additive only: one new table and one defaulted column.

-- Chat labels: Paid, Vacancy, Future (the fixed set is in the code, WHATSAPP_LABELS). Kept when a chat closes or reopens.
ALTER TABLE "WhatsAppConversation" ADD COLUMN "labels" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Saved answers agents put into the composer with one tap ("/" + shortcut). The agent checks and sends; nothing sends by itself.
CREATE TABLE "WhatsAppQuickReply" (
  "id" TEXT NOT NULL,
  "shortcut" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdByStaffId" TEXT,
  "updatedByStaffId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppQuickReply_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WhatsAppQuickReply_shortcut_key" ON "WhatsAppQuickReply"("shortcut");
CREATE INDEX "WhatsAppQuickReply_active_sortOrder_idx" ON "WhatsAppQuickReply"("active", "sortOrder");
ALTER TABLE "WhatsAppQuickReply" ENABLE ROW LEVEL SECURITY;

-- Starter set: Kannada first, then a short English line. Drafts for the owner to approve; the CEO or the Manager
-- edits them on the Quick replies screen. Only the ₹499 of the Master Guide is named; nothing else is promised.
INSERT INTO "WhatsAppQuickReply" ("id", "shortcut", "title", "text", "sortOrder", "active", "updatedAt") VALUES
  (gen_random_uuid()::text, 'video', 'Ask for a short video',
   'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಬಗ್ಗೆ ಅಥವಾ ನಿಮ್ಮ ಕೆಲಸದ ಬಗ್ಗೆ ಒಂದು ಚಿಕ್ಕ ವೀಡಿಯೊ ಇಲ್ಲಿ ಕಳುಹಿಸಿ.' || chr(10) || 'Please send a short video about yourself or your work here.',
   1, true, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'paid', 'Registration fee',
   'ನೋಂದಣಿ ಶುಲ್ಕ ₹499, ಒಂದೇ ಬಾರಿ. ಪಾವತಿ ಮತ್ತು ID ಪರಿಶೀಲನೆ ಮುಗಿದ 30 ದಿನಗಳಲ್ಲಿ ಕೆಲಸದ ಆಫರ್ ಸಿಗದಿದ್ದರೆ, ನಮ್ಮ ನಿಯಮಗಳಂತೆ ₹499 ವಾಪಸ್ ಸಿಗುತ್ತದೆ.' || chr(10) || 'Registration is ₹499, one time. If you get no job offer within 30 days of your payment and ID check, the ₹499 is refunded as per our terms.',
   2, true, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'vacancy', 'Ask what job and area',
   'ನಿಮಗೆ ಯಾವ ಕೆಲಸ ಬೇಕು ಮತ್ತು ಯಾವ ಏರಿಯಾದಲ್ಲಿ ಕೆಲಸ ಮಾಡಲು ಇಷ್ಟ ಎಂದು ತಿಳಿಸಿ. ನಮ್ಮ ತಂಡ ಖಾಲಿ ಹುದ್ದೆಗಳನ್ನು ನೋಡಿ ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತದೆ.' || chr(10) || 'Tell us what job you want and which area you want to work in. Our team will check the vacancies and call you.',
   3, true, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'call', 'We will call you',
   'ಧನ್ಯವಾದಗಳು! ನಮ್ಮ ತಂಡ ಶೀಘ್ರದಲ್ಲೇ ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತದೆ.' || chr(10) || 'Thank you! Our team will call you soon.',
   4, true, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'link', 'Finish the link',
   'ನಾವು ಕಳುಹಿಸಿದ ಲಿಂಕ್ ತೆರೆದು ಉಳಿದ ಹಂತಗಳನ್ನು ಪೂರ್ಣಗೊಳಿಸಿ. ಸಹಾಯ ಬೇಕಾದರೆ ಇಲ್ಲಿ ಮೆಸೇಜ್ ಮಾಡಿ.' || chr(10) || 'Please open the link we sent and finish the steps left. If you need help, message us here.',
   5, true, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'staff', 'Ask a business what staff',
   'ನಿಮಗೆ ಯಾವ ಕೆಲಸಕ್ಕೆ ಎಷ್ಟು ಜನ ಬೇಕು ಮತ್ತು ನಿಮ್ಮ ವ್ಯಾಪಾರ ಯಾವ ಏರಿಯಾದಲ್ಲಿದೆ ಎಂದು ತಿಳಿಸಿ. ನಮ್ಮ ತಂಡ ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತದೆ.' || chr(10) || 'Tell us which staff you need, how many, and the area of your business. Our team will call you.',
   6, true, CURRENT_TIMESTAMP)
ON CONFLICT ("shortcut") DO NOTHING;
