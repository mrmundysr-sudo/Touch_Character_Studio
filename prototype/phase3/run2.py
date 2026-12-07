import sys,numpy as np; sys.path.insert(0,'.')
from PIL import Image
import npr2
from npr import matte
names=sys.argv[1:]; ims=[]
for n in names:
    rgb=np.asarray(Image.open(f'/home/user/touch_character_studio/examples/test_portraits/{n}.jpg').convert('RGB')); a=matte(rgb)
    ys,xs=np.where(a>0.5); y0,y1,x0,x1=ys.min(),ys.max(),xs.min(),xs.max(); cw=int((x1-x0)*1.1); cx=(x0+x1)//2; top=max(0,y0-int(.05*cw)); ch=int(cw*1.25)
    box=(max(0,cx-cw//2),top,min(rgb.shape[1],cx+cw//2),min(rgb.shape[0],top+ch)); sub=rgb[box[1]:box[3],box[0]:box[2]]; sa=a[box[1]:box[3],box[0]:box[2]]
    k=900/sub.shape[0]; import cv2; sub=cv2.resize(sub,None,fx=k,fy=k,interpolation=cv2.INTER_AREA); sa=cv2.resize(sa,(sub.shape[1],sub.shape[0]))
    s=npr2.stylize(sub,sa,face_h=sub.shape[0]*0.33)
    bg=np.array([232,217,187],np.float32); comp=(s*sa[...,None]+bg*(1-sa[...,None])).astype(np.uint8)
    Image.fromarray(comp).save(f'out/npr2_{n}.png'); ims.append(Image.fromarray(sub).resize((int(sub.shape[1]*720/sub.shape[0]),720))); ims.append(Image.fromarray(comp).resize((int(sub.shape[1]*720/sub.shape[0]),720)))
W=sum(i.width for i in ims); s=Image.new('RGB',(W,720)); x=0
for i in ims: s.paste(i,(x,0)); x+=i.width
s.save('npr2.jpg',quality=88); print(s.size)
