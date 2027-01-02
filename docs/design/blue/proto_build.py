import re,json,glob,os,shutil
R='/home/claude/laboura/'; P=R+'proto/'
spec=open(R+'SCREENS.md').read()
secs=[]; 
names={'START':'Start and sign-up','FIND':'Finding a job','PAY':'Applying: pay and ID','AFTER':'After applying','PROFILE':'My profile','BIZ':'Business: sign-up and jobs','HIRE':'Business: people and interview','BIZPRO':'Business: staff and profile','REF':'Referral partner','HELP':'Help','CASES':'Special cases'}
for b in re.split(r'^## ',spec,flags=re.M)[1:]:
    k=b.split(' | ')[0]; secs.append([names[k],[[a,t] for a,t in re.findall(r'^([A-Z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)?) \| ([^|\n]+?) \|',b,re.M) if os.path.exists(R+f'project/{a}.dc.html')]])
order=['Start and sign-up','Finding a job','Applying: pay and ID','After applying','My profile','Business: sign-up and jobs','Business: people and interview','Business: staff and profile','Referral partner','Help','Special cases']
secs.sort(key=lambda s:order.index(s[0]))
allf=sorted(os.path.basename(f)[:-8] for f in glob.glob(R+'project/*.dc.html')); listed={a for _,l in secs for a,_ in l}
print(len(allf),'screens; not listed:',set(allf)-listed)
T={};L=[]
for n in allf:
    s=open(R+f'project/{n}.dc.html').read()
    body=s[s.index('</helmet>')+9:s.index('</x-dc>')].strip()
    body=body.replace('<span class="lb">Laboura</span>','Laboura') # the player puts the lettering back after it has translated the page
    body=body.replace('<div class="mid10" data-mid="1">\n','').replace('\n</div><!--mid-->','')
    body=re.sub(r' hint-[a-z-]+="[^"]*"','',body); T[n]=body
    js=re.search(r'<script type="text/x-dc"[^>]*>\n(.*?)\n</script>',s,re.S)[1]
    if 'return {};' not in js or 'state' in js: L.append(f"LOGIC['{n}'] = (() => {{\n{js}\nreturn Component;\n}})();")
open(P+'screens.js','w').write('// The screens, taken from the Laboura app design. One entry for each screen.\nconst LIST = '+json.dumps(secs,ensure_ascii=False,indent=1)+';\nconst SCREENS = {\n'+',\n'.join(json.dumps(k)+': '+json.dumps(v,ensure_ascii=False) for k,v in T.items())+'\n};\n')
open(P+'logic.js','w').write('''// What each working screen does when it is tapped.
const LOGIC = {};
class DCLogic {
  constructor(props) { this.props = props || {}; this.state = {}; }
  setState(o) { this.state = Object.assign({}, this.state, typeof o === 'function' ? o(this.state) : o); redraw(); }
}
'''+'\n'.join(L)+'\n')
shutil.rmtree(P+'assets',ignore_errors=True); shutil.copytree(R+'project/assets',P+'assets')
used=''.join(T.values())+'\n'.join(L)
for f in glob.glob(P+'assets/work/*')+[P+'assets/wordmark.png']:
    b=os.path.basename(f)
    if b not in used and b.split('.')[0] not in used: os.remove(f)
