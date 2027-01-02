from ptest import *
import collections
with sync_playwright() as p:
    b=p.chromium.launch(); g=page(b,390,760); g.goto('http://p.local/#J01-AboutYou'); g.wait_for_timeout(500)
    L=g.evaluate("LIST.flatMap(s=>s[1].map(x=>x[0]))"); U=collections.OrderedDict()
    for n in L:
        g.evaluate("n=>{location.hash=n}",n); g.wait_for_timeout(50)
        for t in g.evaluate('''()=>{const o=[],w=document.createTreeWalker(stage,NodeFilter.SHOW_TEXT);while(w.nextNode()){const t=w.currentNode.data.replace(/\\s+/g,' ').trim();if(/[A-Za-z]{2}/.test(t))o.push(t)}stage.querySelectorAll('[placeholder]').forEach(e=>o.push(e.placeholder));return o}'''): U.setdefault(t,[]).append(n)
json.dump(U,open('/tmp/strings.json','w'),ensure_ascii=False)
G=collections.Counter()
for t,ns in U.items(): G[ns[0][0]]+=1
print(len(U),sum(map(len,U)),G)
seek=[t for t,ns in U.items() if any(re.match(r'(Main|S|J)',n) for n in ns)]; print('seeker',len(seek),sum(map(len,seek)))
