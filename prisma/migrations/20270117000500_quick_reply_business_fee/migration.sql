-- Owner, 22 Dec 2026: saved answers that explain the process ("we create your ID, we add vacancies, then the consent and
-- payment links") to a business and to a job seeker, and the business fee (first person Rs 499, then 15%) with the
-- conditions of the signed business agreement (clauses 7.0 to 7.1). Friendly words, no pushing. Additive; the CEO and the
-- Manager can edit them on the Quick replies screen.
INSERT INTO "WhatsAppQuickReply" ("id", "shortcut", "title", "text", "sortOrder", "active", "updatedAt") VALUES
  (gen_random_uuid()::text, 'bizprocess', 'Business process',
   'Finding the right person takes time, and you have a business to run. So here''s what we do for you:' || chr(10) ||
   '' || chr(10) ||
   '• We create your Laboura ID and add your vacancy' || chr(10) ||
   '• We send a link with the agreement, so you can read everything first' || chr(10) ||
   '• After you accept and make the first payment, we send suitable profiles and arrange the interviews' || chr(10) ||
   '' || chr(10) ||
   'You meet them, and you decide who to hire. Would you like me to create your ID?',
   7, true, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'jobprocess', 'Job seeker process',
   'Here''s how we help you find a job:' || chr(10) ||
   '' || chr(10) ||
   '• We create your Laboura ID' || chr(10) ||
   '• We send a consent link, so you can read everything first' || chr(10) ||
   '• Then we send the payment link. After the payment, we look for jobs that suit you and arrange interviews' || chr(10) ||
   '' || chr(10) ||
   'Take your time to read it, and ask me anything. Would you like me to create your ID?',
   8, true, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'fees', 'Business fees',
   'We keep the start small, so you can see how we work:' || chr(10) ||
   '' || chr(10) ||
   'Your first person is ₹499, paid after you accept the agreement and before we send profiles. If no one is selected within 15 days, you get it back, unless you turned down 2 suitable people. Once the person is given, there is no replacement or refund.' || chr(10) ||
   '' || chr(10) ||
   'From the second person, it''s 15% of the first month''s salary, paid only when you select someone. For a ₹20,000 salary, that''s ₹3,000. This comes with a 60-day guarantee and up to 2 free replacements.' || chr(10) ||
   '' || chr(10) ||
   'If you''d like the guarantee for your first person too, you can choose 15%, and your ₹499 is reduced from it.' || chr(10) ||
   '' || chr(10) ||
   'Any questions? I''m happy to explain.',
   9, true, CURRENT_TIMESTAMP)
ON CONFLICT ("shortcut") DO NOTHING;
