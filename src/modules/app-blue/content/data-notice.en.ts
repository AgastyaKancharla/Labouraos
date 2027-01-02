/**
 * DRAFT 2.0 (2 Jan 2027): the data notice of the new Laboura app, word for word from the owner's draft, which a lawyer still has to
 * approve. Shown only while the CEO's switch app_blue_terms is on. The texts in use today (legal/content/*) are other documents and
 * are not touched by this one. {{names}} are filled from Settings (app-legal.ts). A place still open in the draft stays in
 * [square brackets]. Changing a word here needs a new APP_LEGAL_VERSION.
 */
import type { LegalDocumentSource } from '../../legal/legal-document.types';

export const APP_DATA_NOTICE_EN: LegalDocumentSource = {
  title: 'Data notice',
  summary: [
    'We take only what the service needs, and every use has its own permission.',
    'Your number is never shown to the other side.',
    'We never keep your full Aadhaar number and never sell your data.',
    'You can see, correct, delete or take back at any time.',
  ],
  body: `## A1. Who we are

A1.1 **{{company.name}}** ("Laboura", "we", "us"), CIN {{company.cin}}, {{company.office}}, decides why and how your personal data is used. Under the Digital Personal Data Protection Act, 2023 we are the **Data Fiduciary** and you are the **Data Principal**.

A1.2 **Person to contact about your data:** {{grievanceName}}, Grievance Officer, {{contactEmail}}, {{grievancePhone}}.

A1.3 This notice stands on its own. You do not need to read the service terms to understand it. You can ask for it in English or in any language listed in the Eighth Schedule to the Constitution of India.

## A2. What we take from a job seeker, and why

A2.1 We take only what each purpose needs. Every purpose below has its own permission.

| Purpose | Exact data | What you get |
| --- | --- | --- |
| **1. Run my account** | Name, date of birth, gender, mobile number, language, work, years of experience, languages spoken, area, distance, least pay, shift, hours, first day. Photo only if you add one. | An account, job matches, interview times and updates by call, SMS and WhatsApp |
| **2. Show my profile to businesses** | First name, age, work, experience, languages, distance, pay you want, first day, Verified mark, and your photo blurred. After the business pays: full name and clear photo. | Businesses can call you for interview |
| **3. Check my selfie and ID** | A selfie. From your ID: name, date of birth, kind of ID, last 4 digits, and pass or fail. | The Verified mark, and the start of your {{guaranteeDays}} days |
| **4. Payment** | Amount, date, UPI reference, refund status | Receipt, and money back when it is due |
| **5. Record my calls** (your choice) | Recording, date, time and length of calls made through Laboura | Proof if there is a problem |
| **6. Offers and news** (your choice) | Mobile number | Messages about new things |

A2.2 **We do not ask for** your religion, caste, health, marital status, bank password, UPI PIN or any OTP of another company.

A2.3 **We never keep** your full Aadhaar number or a picture of your Aadhaar card. You do not have to use Aadhaar. PAN, driving licence or voter ID is also accepted. The card photo is deleted after the check, and within 30 days at most.

## A3. What we take from a business, and why

A3.1 This part is for the owner, manager or any other person who uses Laboura for a business.

| Purpose | Exact data | What you get |
| --- | --- | --- |
| **1. Run the business account** | Your name, role and mobile number. Business name, kind, size, address, map pin and photo. Registration numbers only if you give them. | Vacancies, people who applied, interview times and updates |
| **2. Show the business to job seekers** | Before booking: kind of business, area, pay and work. After booking: business name, photo, address and who to ask for. | Job seekers know where to come |
| **3. Payment and invoices** | Amount, date, UPI reference, billing name and address | Invoice, and money back when it is due |
| **4. Record calls** (your choice) | Recording, date, time and length of calls made through Laboura | Proof if there is a problem |
| **5. Offers and news** (your choice) | Mobile number | Messages about new things |

## A4. How you give permission

A4.1 You give permission by **ticking each box yourself**. No box is ticked beforehand. Silence, scrolling or using the app is not permission.

A4.2 We ask at the right time: account use at the start, showing your profile when it is ready, ID check before you pay, and call recording before your first call.

A4.3 Permission 5 (calls) and permission 6 (offers) are fully your choice. If you say no, you can still use Laboura.

A4.4 We store what you agreed to, the exact words shown, the language, the version, the date and the time, so that it can be proved later.

## A5. How you take permission back

A5.1 Open **Profile, Settings, My permissions** and switch it off. It is as easy as switching it on. You can also write to {{contactEmail}} or call us.

A5.2 We stop that use without delay and tell the companies that work for us to stop too. What we did lawfully before you switched it off stays valid.

A5.3 **What happens after:** without permission 1 we must close your account. Without permission 2 businesses stop seeing you. Without permission 3 you cannot be Verified. What this does to your {{fee}} is written in the service terms, clause B6. Calls and offers can be switched off with no effect on anything else.

## A6. Who sees your data

A6.1 **Businesses or job seekers** see only what A2 and A3 say. **Your mobile number is never shown to the other side.** Calls go through a Laboura number.

A6.2 **Companies that work for us**, under a written contract and only on our instructions:

| Work they do | Company | Data they handle |
| --- | --- | --- |
| Servers and database | Amazon Web Services, Supabase | All app data |
| Phone calls | TeleCMI | Numbers, call records, recordings you allowed |
| WhatsApp messages | Meta | Mobile number, message text |
| SMS | [company to be added] | Mobile number, message text |
| App alerts | Google, Apple, Expo | Alert address of your phone |
| Maps | Google | Place searched, never your name or number |
| Payments and refunds | AU Small Finance Bank, [payment gateway to be added] | Amount, UPI reference |
| Help with writing replies | Anthropic | Your question and first name, never your ID or number |

A6.3 **Police, courts and government** get data only when the law requires it and the request is lawful and in writing. We keep a record of each request.

A6.4 **We never sell your data**, and we never give it to anyone for their own advertising.

## A7. Computer matching

A7.1 The match percentage is worked out from five things only: work, distance, pay, shift and first day. Each is worth 20 points.

A7.2 We do not use gender, religion, caste, photo or language to lower a match. A person at the business always makes the hiring decision.

A7.3 Some chat replies are written by a computer assistant. You can ask for a person at any time.

## A8. Where data is kept

A8.1 Our main servers are in India. Some companies in A6.2, such as WhatsApp and app alerts, may handle data outside India. We follow any limit that the Government of India sets on this.

## A9. How long we keep it

| Data | How long | After that |
| --- | --- | --- |
| Profile | While you use Laboura, and 23 months after you last used it | Deleted, or your name and number removed for good |
| ID card photo | Until the check is done, 30 days at most | Deleted |
| ID result and last 4 digits | As long as the profile | Deleted with it |
| Call recordings | 1 year, or until a complaint is closed | Deleted |
| Messages | 1 year | Deleted |
| Access and security records | 1 year | Deleted |
| Payments, invoices, refunds | 8 years, as company and tax law needs | Deleted |
| Record of your permissions | As long as the account, and 3 years after | Deleted |

A9.1 We tell you at least 48 hours before we delete an account because it was not used.

## A10. How we protect it

A10.1 Data is encrypted when it travels and when it is stored. Staff see only what their work needs, sign in with a second check, and every access is recorded and reviewed. We keep backups. Companies that work for us must follow the same rules by contract.

A10.2 **If there is a data leak** that affects you, we tell you without delay in plain words: what happened, when, what it may mean, what we are doing and what you can do. We also inform the Data Protection Board of India, with full details within 72 hours.

## A11. Your rights

A11.1 You can, free of cost:

- see a summary of your data, how it is used, and who got it
- correct, complete or update it
- have it deleted, except what the law makes us keep
- take back any permission
- choose a person who can use these rights if you die or cannot act
- complain

A11.2 Use **My permissions** in the app, or write to {{contactEmail}} from your registered number or with your Laboura ID. We answer within 30 days.

A11.3 **Complaint about data:** first write to the Grievance Officer. If you are not satisfied, you can complain to the **Data Protection Board of India**. Nothing in any Laboura document takes this right away.

A11.4 Please give true details, do not use another person's identity, and do not make false complaints. The law asks this of every person.

## A12. Under 18

A12.1 Laboura is only for people who are 18 or older. If we learn that a person is under 18, we stop the account, delete the data that the law lets us delete, and return any money paid.

## A13. Changes to this notice

A13.1 If we want to use your data for a new purpose, we ask for a new permission first. For other changes we tell you in the app before they start, and we keep old versions for you to read.
`,
};
