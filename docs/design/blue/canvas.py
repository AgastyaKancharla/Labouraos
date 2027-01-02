import re,json,os,sys
R='/home/claude/laboura/'; only=set(sys.argv[1:])
H=json.load(open(R+'heights.json')); t=open(R+'SCREENS.md').read()
PG=[('seeker','Job seeker',['START','FIND','PAY','AFTER','PROFILE']),('business','Business',['BIZ','HIRE','BIZPRO']),('partner','Referral partner',['REF']),('help','Help and special cases',['HELP','CASES'])]
sec={}
for b in re.split(r'^## ',t,flags=re.M)[1:]:
    k,rest=b.split(' | ',1); sec[k]=(rest.split('\n')[0],re.findall(r'^([A-Z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)?) \| ([^|\n]+?) \|',b,re.M))
boards={};order=[];notes={}
for pid,_,ss in PG:
    y=0
    for s in ss:
        title,rows=sec[s]; rows=[r for r in rows if os.path.exists(R+f'project/{r[0]}.dc.html') and r[0] in H and (not only or r[0] in only)]
        if not rows: continue
        x=0;mh=0;k=0
        notes['t-'+s.lower()]={'x':0,'y':y-240,'text':title,'kind':'title1','maxW':max(1300,min(9,len(rows))*470-80),'page':pid}
        for n,tt in rows:
            if k and k%9==0: y+=mh+130; x=0; mh=0
            k+=1
            c='' if n=='Main' else n.split('-')[0]+' '
            boards[n+'.dc.html']={'x':x,'y':y,'w':390,'h':H[n],'title':c+tt,'page':pid,'is_interactive':True,'radius':28}; order.append(n+'.dc.html'); x+=470; mh=max(mh,H[n])
        y+=mh+440
notes['sample']={'x':0,'y':-560,'w':420,'text':'Names, jobs and amounts of people on these screens are samples. Press Play on "App opens" to tap through the app.','page':'seeker','size':'m','fill':'blue'}
notes['shared']={'x':0,'y':-560,'w':420,'text':'Settings, notifications and help are shared with the job seeker side, so their back button goes there in this design.','page':'business','size':'m','fill':'blue'}
json.dump({'v':3,'createdOnFiles':{'v':1,'at':'2026-12-30T18:50:00Z'},'title':'Laboura app design','launch':{'view':'focused','file':'Main.dc.html'},'pages':[{'id':a,'name':b} for a,b,_ in PG],'boards':boards,'order':order,'notes':notes,'designSystems':[]},open(R+'project/canvas.json','w'),indent=1,ensure_ascii=False)
print(len(boards),'screens')
