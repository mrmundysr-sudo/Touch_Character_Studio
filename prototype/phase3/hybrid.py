"""Decision C prototype: template hybrid. User's face (pencil-styled) fitted into a Touch Chess template pose.
usage: python hybrid.py <portrait.jpg> <character> <expr> <out.png>"""
import sys, numpy as np, cv2
from PIL import Image
sys.path.insert(0, '.')
import expr as E, npr2
OVAL=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
A5=[33,263,1,61,291]   # eye corners, nose tip, mouth corners
def load(p): return np.asarray(Image.open(p).convert('RGB'))
def tmpl(c,e):
    im=Image.open(f'/home/user/touch_chess/assets/characters/{c}/{e}.webp').convert('RGBA'); bg=Image.new('RGBA',im.size,(236,226,205,255)); bg.alpha_composite(im); return np.asarray(bg.convert('RGB')),np.asarray(im)[...,3]
def run(portrait,ch,ex,out):
    T,Ta=tmpl(ch,ex); s=3; Tb=cv2.resize(T,None,fx=s,fy=s,interpolation=cv2.INTER_CUBIC)
    tp,_=E.detect(Tb)
    if tp is None: print('template face not detected'); return False
    U=load(portrait); up,_=E.detect(U)
    if up is None: print('user face not detected'); return False
    fh=np.ptp(tp[OVAL][:,1]); ufh=np.ptp(up[OVAL][:,1])
    St=npr2.stylize(U,None,face_h=ufh*(fh/ufh)*0 + ufh*0.45*(fh/ufh)*1.0+ufh*0.0 + fh*0.0 + ufh*0.55)  # strokes at user's native scale
    M,_=cv2.estimateAffinePartial2D(up[A5].astype(np.float32),tp[A5].astype(np.float32))
    Wf=cv2.warpAffine(St,M,(Tb.shape[1],Tb.shape[0]),flags=cv2.INTER_AREA,borderMode=cv2.BORDER_REPLICATE)
    mask=np.zeros(Tb.shape[:2],np.uint8); cv2.fillConvexPoly(mask,np.round(tp[OVAL]).astype(np.int32),255)
    mask=cv2.erode(mask,np.ones((9,9),np.uint8)); mask=cv2.GaussianBlur(mask,(0,0),7)
    # tone-match user's face to template skin (mean/std in LAB over the mask)
    lab=lambda x: cv2.cvtColor(x,cv2.COLOR_RGB2LAB).astype(np.float32)
    m=mask>128; a,b=lab(Wf),lab(Tb)
    for c in range(3): a[...,c]=(a[...,c]-a[...,c][m].mean())/(a[...,c][m].std()+1e-6)*b[...,c][m].std()+b[...,c][m].mean()
    Wf=cv2.cvtColor(np.clip(a,0,255).astype(np.uint8),cv2.COLOR_LAB2RGB)
    al=(mask/255.0)[...,None]; comp=(Wf*al+Tb*(1-al)).astype(np.uint8)
    Image.fromarray(np.hstack([cv2.resize(U,(int(U.shape[1]*Tb.shape[0]/U.shape[0]),Tb.shape[0])),Tb,comp])).resize((None or 1500,int(Tb.shape[0]*1500/(Tb.shape[1]+Tb.shape[0]*U.shape[1]/U.shape[0]+Tb.shape[1])))).save(out)
    return True
if __name__=='__main__': print(run(*sys.argv[1:]))
