"""Real people as points of light, for the choose page. Reads the work photos, writes src/faces.json"""
import json,math,numpy as np,cv2,onnxruntime as o
from PIL import Image
R='/home/claude/laboura/project/assets/work/'; S=o.InferenceSession('/tmp/isnet.onnx'); inp=S.get_inputs()[0].name
def cut(im):
    a=np.asarray(im.resize((1024,1024),Image.LANCZOS)).astype('float32')/255-.5; m=S.run(None,{inp:a.transpose(2,0,1)[None]})[0][0,0]; m=(m-m.min())/(m.max()-m.min()+1e-6)
    return np.asarray(Image.fromarray((m*255).astype('uint8')).resize(im.size,Image.LANCZOS))/255.
W,H,ST=236,372,3.9   # the box of a person, and the space between the points
P=[];y=ST/2;row=0
while y<H:
    x=ST/2+(ST/2 if row%2 else 0)
    while x<W: P.append((x,y)); x+=ST
    y+=ST*.866; row+=1
def person(n,box,dark,gam=1.0):
    im=Image.open(R+n+'.jpg').convert('RGB'); w,h=im.size; m=cut(im); x0,y0,x1,y1=[box[0]*w,box[1]*h,box[2]*w,box[3]*h]
    k=max(1,900/(y1-y0)); L=cv2.cvtColor(np.asarray(im),cv2.COLOR_RGB2LAB)[...,0]
    L=cv2.createCLAHE(clipLimit=2.6,tileGridSize=(6,6)).apply(L).astype('float32')/255; L=L+.6*(L-cv2.GaussianBlur(L,(0,0),max(2,w/160)))
    sel=m>.6; lo,hi=np.percentile(L[sel],[2,99]); L=np.clip((L-lo)/(hi-lo),0,1)**gam; out=[]
    z=min((x1-x0)/W,(y1-y0)/H); cx=(x0+x1)/2
    for px,py in P:
        X=cx+(px-W/2)*z; Y=y1-(H-py)*z; X0,X1,Y0,Y1=int(X-ST*z*.5),int(X+ST*z*.5)+1,int(Y-ST*z*.5),int(Y+ST*z*.5)+1
        if X0<0 or Y0<0 or X1>w or Y1>h: out.append(0); continue
        a=float(m[Y0:Y1,X0:X1].mean()); v=float(L[Y0:Y1,X0:X1].mean()); v=(.1+.9*v) if dark else (.1+.9*(1-v))
        out.append(0 if a<.45 else max(1,min(35,round(v*35*min(1,a*1.2)))))
    return out
A={'cook':person('hotel-cook',(.38,.03,.84,.97),1,.95),'nurse':person('nursing-assistant',(.16,.06,.96,.95),1,1.0),'guard':person('security-supervisor',(.08,.24,.98,1.0),1,.9)}
B={'owner':person('counter-billing',(.30,.02,.68,.70),0,1.15)}
D='0123456789abcdefghijklmnopqrstuvwxyz'
json.dump({'w':W,'h':H,'st':ST,'n':len(P),**{k:''.join(D[v] for v in q) for k,q in {**A,**B}.items()}},open('/home/claude/laboura/src/faces.json','w'))
if __name__=='__main__':
    from PIL import ImageDraw
    Z=3; I=Image.new('RGB',(8*W*Z,H*Z),'#05103A'); d=ImageDraw.Draw(I)
    for k,(n,q) in enumerate({**A,**B}.items()):
        if n=='owner': d.rectangle((k*W*Z,0,(k+1)*W*Z,H*Z),fill='#F6F8FC')
        for (x,y),v in zip(P,q):
            if v: r=(.35+v/35*1.75)*Z; X,Y=k*W*Z+x*Z,y*Z; d.ellipse((X-r,Y-r,X+r,Y+r),fill='#0A2F96' if n=='owner' else '#EAF2FF')
    I.resize((8*W,H),Image.LANCZOS).save('/tmp/faces.png'); print(len(P))
