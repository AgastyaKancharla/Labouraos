# The full legal texts: legal/*.md -> pages in the app. The same words go to the document for the lawyer.
import re,html
R='/home/claude/laboura/'
esc=lambda s:re.sub(r'\*\*(.+?)\*\*',r'<b>\1</b>',html.escape(s,quote=False))
def body(md):
    out=[]; secs=re.split(r'(?m)^## ',md)[1:]
    for k,s in enumerate(secs):
        head,rest=s.split('\n',1); m=re.match(r'(Schedule \d+|[AB]?\d+)\.\s+(.*)',head); num,title=m[1],m[2]; h=[]
        L=rest.split('\n'); i=0
        while i<len(L):
            l=L[i].strip()
            if not l: i+=1; continue
            if l.startswith('|'):
                T=[]
                while i<len(L) and L[i].strip().startswith('|'): T.append([c.strip() for c in L[i].strip().strip('|').split('|')]); i+=1
                hd,rows=T[0],T[2:]
                h.append('<div class="tb47">'+''.join('<div><strong>'+(esc(r[0]).replace('<b>','').replace('</b>','') if hd[0]!='Covered' else '<b class="ok47">Covered</b>'+esc(r[0]))+'</strong>'+''.join((f'<small>{esc(hd[c])}</small>' if hd[0]!='Covered' else '<b class="no47">Not covered</b>')+f'<span>{esc(r[c])}</span>' for c in range(1,len(r)))+'</div>' for r in rows)+'</div>'); continue
            if l.startswith('- '):
                it=[]
                while i<len(L) and L[i].strip().startswith('- '): it.append(L[i].strip()[2:]); i+=1
                h.append('<ul>'+''.join(f'<li>{esc(x)}</li>' for x in it)+'</ul>'); continue
            m=re.match(r'([AB]?\d+\.\d+|S\d+)\.?\s+(.*)',l); h.append(f'<p><i>{m[1]}</i><span>{esc(m[2])}</span></p>' if m else f'<p><span>{esc(l)}</span></p>'); i+=1
        out.append(f'<details class="sec47"{" open" if k==0 else ""}><summary><i>{num.replace("Schedule ","S")}</i><b>{html.escape(title)}</b>[[i:chev:18]]</summary><div>{"".join(h)}</div></details>')
    return '\n'.join(out),len(secs)
def page(name,title,back,icon,short,files):
    b,n=body('\n\n'.join(open(R+'legal/'+f).read() for f in files))
    open(R+f'src/{name}.html','w').write(f'''<!--{{"title":"{title}, full text"}}-->
<header class="top"><sc-if value="{{{{ link }}}}" hint-placeholder-val="{{{{ true }}}}"><a class="ib" href="[[to:{back}]]" aria-label="Back">[[i:back:24]]</a></sc-if><sc-if value="{{{{ fn }}}}" hint-placeholder-val="{{{{ false }}}}"><button class="ib" onClick="{{{{ onBack }}}}" aria-label="Back">[[i:back:24]]</button></sc-if><h2>{title}</h2><a class="ib" href="[[to:H04-Chat]]" aria-label="Message us">[[i:help:22]]</a></header>
<div class="body law47">
<div class="cov47"><span>[[i:{icon}:26]]</span><div><b>Laboura Private Limited</b><small>CIN U78100KA2026PTC232414</small></div><em>Draft 2.0, 2 Jan 2027</em></div>
<p class="say47">[[i:info:17]]<span>A lawyer still has to check these words. Other languages come after that.</span></p>
<section class="in47"><h3>In short</h3><ul>{"".join(f"<li>{esc(x)}</li>" for x in short)}</ul></section>
<h3 class="all47">All {n} parts. Tap one to open it.</h3>
{b}
</div>
''')
    open(R+f'src/{name}.js','w').write('class Component extends DCLogic {\n  renderVals() { const fn = !!this.props.onBack; return { fn, link: !fn, onBack: this.props.onBack }; }\n}\n')
page('L01-DataNotice','Data notice','H07-Terms','shield',['We take only what the service needs, and every use has its own permission.','Your number is never shown to the other side.','We never keep your full Aadhaar number and never sell your data.','You can see, correct, delete or take back at any time.'],['notice.md'])
page('L02-JobTerms','Job seeker terms','H07-Terms','user',['Joining and looking at jobs is free.','₹499 one time at your first Apply. Nothing more when you get the job.','No suitable offer in 30 days: the full ₹499 comes back.','Laboura does not promise a job. The business decides.'],['terms.md'])
page('L03-BusinessAgreement','Business agreement','H07-Terms','doc',["₹499 for one person, or 15% of one month's pay for one hire with 60 days replacement.",'Every fee is paid in full in advance. Nothing more after you select.','You are the employer, not Laboura.','Hire people you met here only through Laboura, for 12 months.',"Use people's details only to hire. Do not share them."],['business.md'])
