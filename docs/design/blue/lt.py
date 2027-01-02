from ptest import *
with sync_playwright() as p:
    b=p.chromium.launch(); g=page(b,360,740,1,True); g.goto('http://p.local/#S02-Language'); g.wait_for_timeout(400)
    t=lambda s:(g.locator('#stage').locator(s).last if s.startswith('.host') else g.locator('#stage').locator(s).first).click(timeout=3000)
    def ck(w): g.wait_for_timeout(350); x=g.inner_text('#phone'); print('ok' if w in x else 'FAIL',w,g.evaluate('here'))
    t('button[lang=kn]'); ck('ನಿಮ್ಮ ಭಾಷೆ ಆರಿಸಿ'); t('.foot a'); ck('Laboura ಗೆ ಸ್ವಾಗತ'); t('.ask44 label'); t('.foot .btn'); ck('ಕೋಡ್ ಟೈಪ್ ಮಾಡಿ'); t('.foot .btn'); ck('ನನಗೆ ಕೆಲಸ ಬೇಕು')
    g.evaluate("location.hash='J10-Home'"); ck('ನಮಸ್ಕಾರ'); g.evaluate("location.hash='J10z-HomeBefore'"); g.wait_for_timeout(300); t('.grid4 a >> nth=5'); ck('ಹೆಲ್ಪರ್ ಕೆಲಸಗಳು'); t('.jobx-top >> nth=1'); ck('ತರಕಾರಿ ಹೆಚ್ಚಿ'); t('.host .foot .btn'); ck('ಅಡುಗೆ ಸಹಾಯಕ'); t('.host .foot .btn'); g.wait_for_timeout(400); t('.host .tks44 button >> nth=0') if 0 else [g.locator('#stage .tks44 button').nth(i).click() for i in(0,1)]; t('.host .sheet .btn'); g.wait_for_timeout(300); t('.sheet a.btn'); ck('ಪಾವತಿ ಪರಿಶೀಲಿಸುತ್ತಿದ್ದೇವೆ')
    g.evaluate("location.hash='J30-ApplicationSent'"); ck('ಅಡುಗೆ ಸಹಾಯಕ'); g.evaluate("location.hash='J31-Applications'"); ck('ಅಡುಗೆ ಸಹಾಯಕ'); t('.chip >> nth=3'); ck('ಇನ್ನೂ ಫಲಿತಾಂಶ ಇಲ್ಲ')
    g.evaluate("location.hash='J49-Settings'"); ck('ಕನ್ನಡ'); t('a:has-text("ಭಾಷೆ")'); ck('ಮುಂದುವರಿಸಿ'); t('button[lang=hi]'); ck('अपनी भाषा चुनें'); t('.foot a'); ck('सेटिंग्स')
    g.evaluate("location.hash='J46-EditProfile'"); ck('यह पेज अभी सिर्फ़ अंग्रेज़ी में है'); g.evaluate("location.hash='S02-Language'"); g.wait_for_timeout(200); t('button[lang=en]'); ck('Choose your language'); print(g.evaluate("[...missed].filter(x=>/J1[347]|J20/.test(x))"))
