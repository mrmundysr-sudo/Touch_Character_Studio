import sys,json,numpy as np,cv2; sys.path.insert(0,'.')
from PIL import Image
import npr2, expr as E
from npr import matte
INNER=[78,191,80,81,82,13,312,311,310,415,308,324,318,402,317,14,87,178,88,95]
EXPR=['confident','thinking','surprised','victorious','frustrated']
def crop(rgb,a):
    ys,xs=np.where(a>0.5); y0,y1,x0,x1=ys.min(),ys.max(),xs.min(),xs.max(); cw=int((x1-x0)*1.1); cx=(x0+x1)//2; top=max(0,y0-int(.05*cw)); ch=int(cw*1.25)
    b=(max(0,cx-cw//2),top,min(rgb.shape[1],cx+cw//2),min(rgb.shape[0],top+ch)); sub=rgb[b[1]:b[3],b[0]:b[2]]; sa=a[b[1]:b[3],b[0]:b[2]]
    k=900/sub.shape[0]; return cv2.resize(sub,None,fx=k,fy=k,interpolation=cv2.INTER_AREA), cv2.resize(sa,(int(sub.shape[1]*k),900))
def do(name, outdir='out'):
    rgb=np.asarray(Image.open(f'/home/user/touch_character_studio/examples/test_portraits/{name}.jpg').convert('RGB')); a=matte(rgb); sub,sa=crop(rgb,a)
    pts,bs0=E.detect(sub)
    if pts is None: print(name,'NO FACE'); return None
    s=np.linalg.norm(pts[33]-pts[263]); res={}; frames=[]
    for ex in EXPR:
        w,_=E.warp(sub,pts,ex)
        p2,bs=E.detect(w)
        if ex in ('surprised','victorious') and p2 is not None:
            poly=np.round(p2[INNER]).astype(np.int32); m=np.zeros(w.shape[:2],np.uint8); cv2.fillPoly(m,[poly],255); m=cv2.GaussianBlur(m,(0,0),1.2)/255.0
            top=p2[13,1]; bot=p2[14,1]; yy=np.arange(w.shape[0])[:,None]
            inside=np.clip((yy-top)/max(1,(bot-top)),0,1)
            col_d=np.array([48,28,26],np.float32); col_t=np.array([230,222,205],np.float32)
            teeth=(inside<0.35)[...,None]*(ex=='victorious' or True)
            fillc=np.where(teeth,col_t,col_d).astype(np.float32); fillc=cv2.GaussianBlur(fillc,(0,0),1.5)
            w=(w*(1-m[...,None])+fillc*m[...,None]).astype(np.uint8)
        res[ex]={k:round(bs.get(k,0),2) for k in ('jawOpen','mouthSmileLeft','mouthSmileRight','mouthFrownLeft','browDownLeft','browInnerUp','eyeWideLeft','eyeSquintLeft','eyeBlinkLeft','mouthPucker')} if bs else None
        st=npr2.stylize(w,sa,face_h=sub.shape[0]*0.33)
        bg=np.array([232,217,187],np.float32); comp=(st*sa[...,None]+bg*(1-sa[...,None])).astype(np.uint8); frames.append(comp)
        Image.fromarray(w).save(f'{outdir}/warp_{name}_{ex}.png')
    strip=np.hstack(frames); Image.fromarray(strip).save(f'{outdir}/strip_{name}.png'); json.dump(res,open(f'{outdir}/bs_{name}.json','w'),indent=1)
    return strip,res
if __name__=='__main__':
    for n in sys.argv[1:]:
        r=do(n)
        if r: print(n,{e:(v['jawOpen'],v['mouthSmileLeft'],v['browDownLeft'],v['browInnerUp'],v['eyeWideLeft']) if v else None for e,v in r[1].items()})
