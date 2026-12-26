import type { Line } from './line';

/** The partner screens, alerts, help, delete and privacy as the approved design draws them: English, Hindi, Kannada. */
export const DESIGN_PARTNER_LINES: readonly Line[] = [
  // The Partner ID card
  ['PARTNER ID', 'पार्टनर ID', 'ಪಾರ್ಟ್ನರ್ ID'],
  ['Photo added', 'फोटो है', 'ಫೋಟೋ ಇದೆ'],
  ['{amount} per joining', 'हर जॉइनिंग पर {amount}', 'ಪ್ರತಿ ಸೇರ್ಪಡೆಗೆ {amount}'],
  ['{n} referred', '{n} रेफर किए', '{n} ರೆಫರ್'],
  ['{amount} waiting', '{amount} बाकी', '{amount} ಬಾಕಿ'],
  ['{amount} paid', '{amount} मिला', '{amount} ಸಿಕ್ಕಿದೆ'],
  ['Checks done', 'जांच हो गई', 'ಪರಿಶೀಲನೆ ಆಗಿದೆ'],
  ['{n} of {total} checks', '{total} में से {n} जांच', '{total} ರಲ್ಲಿ {n} ಪರಿಶೀಲನೆ'],
  ['Edit ›', 'बदलें ›', 'ಬದಲಿಸಿ ›'],

  // Home
  ['Hello, {name} · tap your card to change details', 'नमस्ते, {name} · जानकारी बदलने के लिए कार्ड दबाएं', 'ನಮಸ್ಕಾರ, {name} · ವಿವರ ಬದಲಿಸಲು ಕಾರ್ಡ್ ಒತ್ತಿ'],
  ['Tap your card to change details', 'जानकारी बदलने के लिए कार्ड दबाएं', 'ವಿವರ ಬದಲಿಸಲು ಕಾರ್ಡ್ ಒತ್ತಿ'],
  ['{n} of {total} checks done. {amount} reaches you after Laboura approves it.', '{total} में से {n} जांच हो गई। Laboura की मंज़ूरी के बाद {amount} आपको मिलेंगे।', '{total} ರಲ್ಲಿ {n} ಪರಿಶೀಲನೆ ಆಗಿದೆ. Laboura ಅನುಮೋದಿಸಿದ ನಂತರ {amount} ನಿಮಗೆ ಬರುತ್ತದೆ.'],
  ['{n} of {total} checks done. Your rewards can be paid to you.', '{total} में से {n} जांच हो गई। आपका इनाम आपको भेजा जा सकता है।', '{total} ರಲ್ಲಿ {n} ಪರಿಶೀಲನೆ ಆಗಿದೆ. ನಿಮ್ಮ ಬಹುಮಾನವನ್ನು ನಿಮಗೆ ಕಳುಹಿಸಬಹುದು.'],
  ['{amount} is waiting for you. {n} of {total} checks done. Tap to finish them ›', 'आपके {amount} बाकी हैं। {total} में से {n} जांच हो गई। पूरी करने के लिए दबाएं ›', 'ನಿಮ್ಮ {amount} ಬಾಕಿ ಇದೆ. {total} ರಲ್ಲಿ {n} ಪರಿಶೀಲನೆ ಆಗಿದೆ. ಮುಗಿಸಲು ಒತ್ತಿ ›'],
  ['Before you can be paid: {n} of {total} checks done ›', 'पैसा मिलने से पहले: {total} में से {n} जांच हो गई ›', 'ನಿಮಗೆ ಹಣ ಬರುವ ಮೊದಲು: {total} ರಲ್ಲಿ {n} ಪರಿಶೀಲನೆ ಆಗಿದೆ ›'],
  ['Earned so far', 'अब तक मिला', 'ಇಲ್ಲಿಯವರೆಗೆ ಸಿಕ್ಕಿದ್ದು'],
  ['Waiting for you', 'आपका बाकी', 'ನಿಮಗೆ ಬಾಕಿ'],
  ['Refer someone now', 'अभी किसी को रेफर करें', 'ಈಗಲೇ ಯಾರನ್ನಾದರೂ ರೆಫರ್ ಮಾಡಿ'],
  ['referred', 'रेफर किए', 'ರೆಫರ್ ಆದವರು'],
  ['still looking', 'काम ढूंढ रहे हैं', 'ಕೆಲಸ ಬೇಕು'],
  ['joined a job', 'काम शुरू किया', 'ಕೆಲಸಕ್ಕೆ ಸೇರಿದರು'],
  ['{amount} coming', '{amount} आने वाले', '{amount} ಬರಲಿದೆ'],
  ['No job yet', 'अभी काम नहीं', 'ಇನ್ನೂ ಕೆಲಸ ಇಲ್ಲ'],
  ['Registered {day}', '{day} को रजिस्टर हुए', '{day} ರಂದು ನೋಂದಣಿ'],
  ['It is paid after your checks are done and Laboura approves it.', 'आपकी जांच पूरी होने और Laboura की मंज़ूरी के बाद यह पैसा मिलता है।', 'ನಿಮ್ಮ ಪರಿಶೀಲನೆ ಮುಗಿದು Laboura ಅನುಮೋದಿಸಿದ ನಂತರ ಈ ಹಣ ಬರುತ್ತದೆ.'],
  ['Never take money from anyone', 'किसी से भी पैसा न लें', 'ಯಾರಿಂದಲೂ ಹಣ ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ'],
  ['Laboura never asks you to collect money. If someone does, tell us in Help.', 'Laboura आपसे कभी पैसा जमा करने को नहीं कहता। कोई कहे, तो "मदद" में हमें बताएं।', 'ಹಣ ಸಂಗ್ರಹಿಸಲು Laboura ನಿಮಗೆ ಎಂದೂ ಹೇಳುವುದಿಲ್ಲ. ಯಾರಾದರೂ ಹೇಳಿದರೆ "ಸಹಾಯ"ದಲ್ಲಿ ನಮಗೆ ತಿಳಿಸಿ.'],

  // Sign-up
  ['Nothing is paid today for referring a business.', 'बिज़नेस को रेफर करने पर अभी कुछ नहीं मिलता।', 'ಬಿಸಿನೆಸ್ ರೆಫರ್ ಮಾಡಿದರೆ ಈಗ ಏನೂ ಸಿಗುವುದಿಲ್ಲ.'],
  ['Fake sign-ups are never paid.', 'नकली रजिस्ट्रेशन पर कभी पैसा नहीं मिलता।', 'ನಕಲಿ ನೋಂದಣಿಗೆ ಎಂದೂ ಹಣ ಸಿಗುವುದಿಲ್ಲ.'],
  ['Your partner code is ready', 'आपका पार्टनर कोड तैयार है', 'ನಿಮ್ಮ ಪಾರ್ಟ್ನರ್ ಕೋಡ್ ಸಿದ್ಧವಾಗಿದೆ'],
  ['Share it now. People can register with it straight away.', 'इसे अभी शेयर करें। लोग इससे तुरंत रजिस्टर कर सकते हैं।', 'ಈಗಲೇ ಹಂಚಿಕೊಳ್ಳಿ. ಜನ ಇದರಿಂದ ತಕ್ಷಣ ನೋಂದಣಿ ಮಾಡಬಹುದು.'],
  ['After your checks, when Laboura approves it', 'आपकी जांच के बाद, जब Laboura मंज़ूर करे', 'ನಿಮ್ಮ ಪರಿಶೀಲನೆಯ ನಂತರ, Laboura ಅನುಮೋದಿಸಿದಾಗ'],
  ['You must be 18 or older.', 'आपकी उम्र 18 साल या ज़्यादा होनी चाहिए।', 'ನಿಮಗೆ 18 ವರ್ಷ ಅಥವಾ ಹೆಚ್ಚು ಆಗಿರಬೇಕು.'],

  // Payouts
  ['Looking for a job', 'काम ढूंढ रहे हैं', 'ಕೆಲಸ ಹುಡುಕುತ್ತಿದ್ದಾರೆ'],
  ["{name}'s {amount}", '{name} के {amount}', '{name} ಅವರ {amount}'],
  ['Laboura confirmed the joining', 'Laboura ने जॉइनिंग पक्की की', 'ಸೇರಿದ್ದನ್ನು Laboura ಖಚಿತಪಡಿಸಿದೆ'],
  ['Approved by Laboura', 'Laboura ने मंज़ूर किया', 'Laboura ಅನುಮೋದಿಸಿದೆ'],
  ["Laboura's finance team checks each reward", 'Laboura की फाइनेंस टीम हर इनाम की जांच करती है', 'Laboura ಹಣಕಾಸು ತಂಡ ಪ್ರತಿ ಬಹುಮಾನವನ್ನು ಪರಿಶೀಲಿಸುತ್ತದೆ'],
  ['Then paid to {where}', 'फिर {where} पर भेजा जाता है', 'ನಂತರ {where} ಗೆ ಕಳುಹಿಸಲಾಗುತ್ತದೆ'],
  ['Then paid to you', 'फिर आपको भेजा जाता है', 'ನಂತರ ನಿಮಗೆ ಕಳುಹಿಸಲಾಗುತ್ತದೆ'],
  ['The payment reference shows here', 'पेमेंट का रेफरेंस यहां दिखता है', 'ಪಾವತಿಯ ರೆಫರೆನ್ಸ್ ಇಲ್ಲಿ ಕಾಣುತ್ತದೆ'],
  ['Coming', 'आने वाला', 'ಬರಲಿದೆ'],
  ['Add', 'जोड़ें', 'ಸೇರಿಸಿ'],
  ['{due} waiting for Laboura to approve · {approved} approved, not paid yet', '{due} Laboura की मंज़ूरी के इंतज़ार में · {approved} मंज़ूर, अभी भेजा नहीं', '{due} Laboura ಅನುಮೋದನೆಗೆ ಕಾಯುತ್ತಿದೆ · {approved} ಅನುಮೋದನೆ ಆಗಿದೆ, ಇನ್ನೂ ಪಾವತಿಯಾಗಿಲ್ಲ'],
  ['Tax', 'टैक्स', 'ತೆರಿಗೆ'],
  ['If your total for the year crosses the income-tax limit, Laboura deducts TDS and asks for your PAN. You get the certificate from Laboura.', 'अगर साल भर की आपकी कुल कमाई इनकम टैक्स की सीमा से ऊपर जाती है, तो Laboura TDS काटता है और आपका PAN मांगता है। सर्टिफिकेट आपको Laboura से मिलता है।', 'ವರ್ಷದ ನಿಮ್ಮ ಒಟ್ಟು ಗಳಿಕೆ ಆದಾಯ ತೆರಿಗೆ ಮಿತಿ ದಾಟಿದರೆ, Laboura TDS ಕಡಿತ ಮಾಡಿ ನಿಮ್ಮ PAN ಕೇಳುತ್ತದೆ. ಪ್ರಮಾಣಪತ್ರ Laboura ದಿಂದ ಸಿಗುತ್ತದೆ.'],
  ['To change it we send a code to your WhatsApp. New details are used 48 hours after you change them. This protects your money.', 'इसे बदलने के लिए हम आपके WhatsApp पर कोड भेजते हैं। नई जानकारी बदलने के 48 घंटे बाद इस्तेमाल होती है। इससे आपका पैसा सुरक्षित रहता है।', 'ಇದನ್ನು ಬದಲಿಸಲು ನಿಮ್ಮ WhatsApp ಗೆ ಕೋಡ್ ಕಳುಹಿಸುತ್ತೇವೆ. ಹೊಸ ವಿವರ ಬದಲಿಸಿದ 48 ಗಂಟೆಗಳ ನಂತರ ಬಳಕೆಯಾಗುತ್ತದೆ. ಇದು ನಿಮ್ಮ ಹಣವನ್ನು ಕಾಪಾಡುತ್ತದೆ.'],

  // Before you can be paid, and Me
  ['All set', 'सब तैयार है', 'ಎಲ್ಲವೂ ಸಿದ್ಧ'],
  ['{amount} is waiting. It reaches you after Laboura approves it.', '{amount} बाकी हैं। Laboura की मंज़ूरी के बाद आपको मिलेंगे।', '{amount} ಬಾಕಿ ಇದೆ. Laboura ಅನುಮೋದಿಸಿದ ನಂತರ ನಿಮಗೆ ಬರುತ್ತದೆ.'],
  ['{amount} is waiting for you', 'आपके {amount} बाकी हैं', 'ನಿಮ್ಮ {amount} ಬಾಕಿ ಇದೆ'],
  ['Name', 'नाम', 'ಹೆಸರು'],
  ['Referral partner · code {code}', 'रेफरल पार्टनर · कोड {code}', 'ರೆಫರಲ್ ಪಾರ್ಟ್ನರ್ · ಕೋಡ್ {code}'],
  ['Finish your checks to be paid', 'पैसा पाने के लिए जांच पूरी करें', 'ಹಣ ಪಡೆಯಲು ಪರಿಶೀಲನೆ ಮುಗಿಸಿ'],
  ['Get paid', 'पैसा पाएं', 'ಹಣ ಪಡೆಯಿರಿ'],
  ['To do', 'बाकी है', 'ಬಾಕಿ ಇದೆ'],
  ['More pages', 'और पेज', 'ಇನ್ನಷ್ಟು ಪುಟಗಳು'],
  ['Share your code or QR', 'अपना कोड या QR शेयर करें', 'ನಿಮ್ಮ ಕೋಡ್ ಅಥವಾ QR ಹಂಚಿಕೊಳ್ಳಿ'],

  // Sign-in
  ['Tap one. You can add another later from Me or Account.', 'एक दबाएं। बाद में "मैं" या "अकाउंट" से दूसरा भी जोड़ सकते हैं।', 'ಒಂದನ್ನು ಒತ್ತಿ. ನಂತರ "ನಾನು" ಅಥವಾ "ಖಾತೆ"ಯಿಂದ ಇನ್ನೊಂದನ್ನು ಸೇರಿಸಬಹುದು.'],

  // Alerts
  ['Nothing here.', 'यहां कुछ नहीं है।', 'ಇಲ್ಲಿ ಏನೂ ಇಲ್ಲ.'],

  // Help
  ['Mon–Sat, 9 AM–7 PM', 'सोम–शनि, 9 AM–7 PM', 'ಸೋಮ–ಶನಿ, 9 AM–7 PM'],
  ['Open now', 'अभी खुला है', 'ಈಗ ತೆರೆದಿದೆ'],
  ['Closed now', 'अभी बंद है', 'ಈಗ ಮುಚ್ಚಿದೆ'],
  ['Common questions', 'आम सवाल', 'ಸಾಮಾನ್ಯ ಪ್ರಶ್ನೆಗಳು'],
  ['Can I change my details?', 'क्या मैं अपनी जानकारी बदल सकता/सकती हूं?', 'ನನ್ನ ವಿವರ ಬದಲಿಸಬಹುದೇ?'],
  ['Yes. Open Me or Account and tap Edit my details. A detail that was checked from your ID or signed in an agreement is fixed. Ask us for a call to change it.', 'हां। "मैं" या "अकाउंट" खोलें और "मेरी जानकारी बदलें" दबाएं। जो जानकारी आपकी ID से जांची गई है या एग्रीमेंट में है, वह यहां नहीं बदलती। उसे बदलने के लिए हमसे कॉल मांगें।', 'ಹೌದು. "ನಾನು" ಅಥವಾ "ಖಾತೆ" ತೆರೆದು "ನನ್ನ ವಿವರ ಬದಲಿಸಿ" ಒತ್ತಿ. ನಿಮ್ಮ ID ಯಿಂದ ಪರಿಶೀಲಿಸಿದ ಅಥವಾ ಒಪ್ಪಂದದಲ್ಲಿರುವ ವಿವರ ಇಲ್ಲಿ ಬದಲಾಗುವುದಿಲ್ಲ. ಅದನ್ನು ಬದಲಿಸಲು ನಮಗೆ ಕರೆ ಮಾಡಲು ಹೇಳಿ.'],
  ['Do others see my phone number?', 'क्या दूसरों को मेरा फोन नंबर दिखता है?', 'ನನ್ನ ಫೋನ್ ನಂಬರ್ ಬೇರೆಯವರಿಗೆ ಕಾಣುತ್ತದೆಯೇ?'],
  ['No. This app does not show your number to a business, a job seeker or a partner.', 'नहीं। यह ऐप आपका नंबर किसी बिज़नेस, नौकरी ढूंढने वाले या पार्टनर को नहीं दिखाता।', 'ಇಲ್ಲ. ಈ ಆ್ಯಪ್ ನಿಮ್ಮ ನಂಬರ್ ಅನ್ನು ಯಾವ ಬಿಸಿನೆಸ್, ಕೆಲಸ ಹುಡುಕುವವರು ಅಥವಾ ಪಾರ್ಟ್ನರ್‌ಗೂ ತೋರಿಸುವುದಿಲ್ಲ.'],
  ['Someone asks me for money. What do I do?', 'कोई मुझसे पैसे मांगता है। मैं क्या करूं?', 'ಯಾರೋ ನನ್ನಿಂದ ಹಣ ಕೇಳುತ್ತಿದ್ದಾರೆ. ಏನು ಮಾಡಲಿ?'],
  ['Do not pay. Anyone who asks for money outside the app is not from Laboura. Tell us at once.', 'पैसे न दें। जो ऐप के बाहर पैसे मांगे, वह Laboura से नहीं है। हमें तुरंत बताएं।', 'ಹಣ ಕೊಡಬೇಡಿ. ಆ್ಯಪ್ ಹೊರಗೆ ಹಣ ಕೇಳುವವರು Laboura ದವರಲ್ಲ. ತಕ್ಷಣ ನಮಗೆ ತಿಳಿಸಿ.'],
  ['I forgot my PIN', 'मैं अपना PIN भूल गया/गई', 'ನನ್ನ PIN ಮರೆತಿದೆ'],
  ['On the log-in page, type your number and tap Forgot PIN.', 'लॉग इन पेज पर अपना नंबर लिखें और "PIN भूल गए?" दबाएं।', 'ಲಾಗ್ ಇನ್ ಪುಟದಲ್ಲಿ ನಿಮ್ಮ ನಂಬರ್ ಬರೆದು "PIN ಮರೆತಿರಾ?" ಒತ್ತಿ.'],
  ['How do I delete my account?', 'मैं अपना अकाउंट कैसे डिलीट करूं?', 'ನನ್ನ ಖಾತೆಯನ್ನು ಅಳಿಸುವುದು ಹೇಗೆ?'],
  ['Open Me or Account and tap Delete my account. Our team does it by hand after you ask.', '"मैं" या "अकाउंट" खोलें और "मेरा अकाउंट डिलीट करें" दबाएं। आपके कहने के बाद हमारी टीम इसे खुद करती है।', '"ನಾನು" ಅಥವಾ "ಖಾತೆ" ತೆರೆದು "ನನ್ನ ಖಾತೆ ಅಳಿಸಿ" ಒತ್ತಿ. ನೀವು ಕೇಳಿದ ನಂತರ ನಮ್ಮ ತಂಡ ಅದನ್ನು ಮಾಡುತ್ತದೆ.'],
  ['Report a problem', 'समस्या बताएं', 'ಸಮಸ್ಯೆ ತಿಳಿಸಿ'],
  ['Someone asked me for money', 'किसी ने मुझसे पैसे मांगे', 'ಯಾರೋ ನನ್ನಿಂದ ಹಣ ಕೇಳಿದರು'],
  ['Fake job or fake person', 'नकली नौकरी या नकली व्यक्ति', 'ನಕಲಿ ಕೆಲಸ ಅಥವಾ ನಕಲಿ ವ್ಯಕ್ತಿ'],
  ['Payment or refund problem', 'पेमेंट या रिफंड की समस्या', 'ಪಾವತಿ ಅಥವಾ ರೀಫಂಡ್ ಸಮಸ್ಯೆ'],
  ['App not working', 'ऐप नहीं चल रहा', 'ಆ್ಯಪ್ ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ'],
  ['You are reporting: {what}', 'आप बता रहे हैं: {what}', 'ನೀವು ತಿಳಿಸುತ್ತಿರುವುದು: {what}'],

  // Delete my account
  ['Check before you delete', 'डिलीट करने से पहले देखें', 'ಅಳಿಸುವ ಮೊದಲು ನೋಡಿ'],
  ['{amount} is waiting for you. Talk to Laboura about it first.', 'आपके {amount} बाकी हैं। पहले इसके बारे में Laboura से बात करें।', 'ನಿಮ್ಮ {amount} ಬಾಕಿ ಇದೆ. ಮೊದಲು ಇದರ ಬಗ್ಗೆ Laboura ಜೊತೆ ಮಾತನಾಡಿ.'],

  // Privacy
  ['Privacy and terms', 'प्राइवेसी और शर्तें', 'ಗೌಪ್ಯತೆ ಮತ್ತು ನಿಯಮಗಳು'],
  ['This page opens without logging in, and shows in the language you chose.', 'यह पेज बिना लॉग इन के खुलता है, और आपकी चुनी भाषा में दिखता है।', 'ಈ ಪುಟ ಲಾಗ್ ಇನ್ ಇಲ್ಲದೆ ತೆರೆಯುತ್ತದೆ, ಮತ್ತು ನೀವು ಆರಿಸಿದ ಭಾಷೆಯಲ್ಲಿ ಕಾಣುತ್ತದೆ.'],
  ['Read in full', 'पूरा पढ़ें', 'ಪೂರ್ತಿ ಓದಿ'],
  ['Privacy policy', 'प्राइवेसी पॉलिसी', 'ಗೌಪ್ಯತಾ ನೀತಿ'],
  ["On Laboura's website. It opens in your browser.", 'Laboura की वेबसाइट पर। यह आपके ब्राउज़र में खुलता है।', 'Laboura ವೆಬ್‌ಸೈಟ್‌ನಲ್ಲಿ. ಇದು ನಿಮ್ಮ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ತೆರೆಯುತ್ತದೆ.'],
  ['In short', 'संक्षेप में', 'ಸಂಕ್ಷಿಪ್ತವಾಗಿ'],
  ['Choose your alerts', 'अपनी सूचनाएं चुनें', 'ನಿಮ್ಮ ಸೂಚನೆಗಳನ್ನು ಆರಿಸಿ'],
  ['Offers and news are optional', 'ऑफर और खबरें आपकी मर्ज़ी पर हैं', 'ಕೊಡುಗೆ ಮತ್ತು ಸುದ್ದಿ ನಿಮ್ಮ ಇಷ್ಟ'],
  ['Correct my details', 'मेरी जानकारी ठीक करें', 'ನನ್ನ ವಿವರ ಸರಿಪಡಿಸಿ'],
  ['Change what is wrong or old', 'जो गलत या पुराना है, उसे बदलें', 'ತಪ್ಪಾದ ಅಥವಾ ಹಳೆಯದನ್ನು ಬದಲಿಸಿ'],
  ['Ask for a copy of my data', 'मेरी जानकारी की कॉपी मांगें', 'ನನ್ನ ಮಾಹಿತಿಯ ಪ್ರತಿ ಕೇಳಿ'],
  ['Ask our team from Help', '"मदद" से हमारी टीम को कहें', '"ಸಹಾಯ"ದಿಂದ ನಮ್ಮ ತಂಡವನ್ನು ಕೇಳಿ'],
  ['Our team does it by hand after you ask', 'आपके कहने के बाद हमारी टीम इसे खुद करती है', 'ನೀವು ಕೇಳಿದ ನಂತರ ನಮ್ಮ ತಂಡ ಮಾಡುತ್ತದೆ'],
  ['Who we are', 'हम कौन हैं', 'ನಾವು ಯಾರು'],
];
