import json
L=['en','kn','hi','te','ta','ml']; D={}
for l in L: D[l]=[x.strip() for x in open(f'/home/claude/laboura/lang/{l}.txt',encoding='utf8')]
assert len({len(v) for v in D.values()})==1
heads=[i for i,x in enumerate(D['en']) if x.startswith('# ')]
for l in L: assert [i for i,x in enumerate(D[l]) if x.startswith('# ')]==heads,l
keep=[i for i in range(len(D['en'])) if i not in heads]
rules=D['en'].index('# rules')
out={l:[D[l][i] for i in keep] for l in L}
open('/home/claude/laboura/proto/words.js','w',encoding='utf8').write('// Every line of the job seeker side in six languages. The same place in each list is the same line.\nconst WORDS = '+json.dumps(out,ensure_ascii=False,indent=0)+';\n')
