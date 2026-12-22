-- Owner, 22 Dec 2026: saved answers that explain the process ("we create your ID, we add vacancies, then the consent and
-- payment links") to a business and to a job seeker, and the business fee (first hire Rs 499, then 15%), in the words of the
-- signed business agreement (clauses 7.0 to 7.1). Additive; the CEO and the Manager can edit it on the Quick replies screen.
INSERT INTO "WhatsAppQuickReply" ("id", "shortcut", "title", "text", "sortOrder", "active", "updatedAt") VALUES
  (gen_random_uuid()::text, 'bizprocess', 'Business process',
   'This is how it works:' || chr(10) || chr(10) ||
   '1. We create your Laboura business ID.' || chr(10) ||
   '2. We add your vacancies with the details you gave.' || chr(10) ||
   '3. We send you a link here. Please open it, read the agreement and accept it.' || chr(10) ||
   '4. Then you make the first payment.' || chr(10) ||
   '5. After the payment, we send you profiles of suitable people and arrange the interviews.' || chr(10) || chr(10) ||
   'Shall we create your ID now?',
   7, true, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'jobprocess', 'Job seeker process',
   'This is how it works:' || chr(10) || chr(10) ||
   '1. We create your Laboura ID with the details you gave.' || chr(10) ||
   '2. We send you a consent link here. Please open it, read it and accept.' || chr(10) ||
   '3. Then we send you the payment link.' || chr(10) ||
   '4. After the payment, we look for jobs that suit you and arrange your interviews.' || chr(10) || chr(10) ||
   'Shall we create your ID now?',
   8, true, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'fees', 'Business fees',
   'Laboura fees for your business:' || chr(10) || chr(10) ||
   '1. First person: ₹499. You pay it after signing the agreement, before we send profiles. There is no replacement or refund once the person is given. If no one is selected within 15 days of your payment, you get the ₹499 back, unless you turned down 2 suitable people.' || chr(10) || chr(10) ||
   '2. From the second person: 15% of the first month''s salary, paid when you select the person. Example: salary ₹20,000, fee ₹3,000.' || chr(10) || chr(10) ||
   'The 15% fee has a 60-day guarantee with up to 2 free replacements. You can choose it for your first person too, and the ₹499 you paid is reduced from it.',
   9, true, CURRENT_TIMESTAMP)
ON CONFLICT ("shortcut") DO NOTHING;
