import numpy as np, cv2, sys, onnxruntime as ort
from PIL import Image
M='/home/user/touch_character_studio/prototype/models/modnet_fp32.onnx'
_s=None
def matte(rgb):
    global _s
    if _s is None:
        so=ort.SessionOptions(); so.enable_cpu_mem_arena=False; _s=ort.InferenceSession(M,so,providers=['CPUExecutionProvider'])
    h,w=rgb.shape[:2]; sc=512/min(h,w); W=max(32,round(w*sc)//32*32); H=max(32,round(h*sc)//32*32)
    x=cv2.resize(rgb,(W,H),interpolation=cv2.INTER_AREA).astype(np.float32)/255; x=((x-.5)/.5).transpose(2,0,1)[None]
    a=_s.run(None,{_s.get_inputs()[0].name:x})[0].squeeze()
    return np.clip(cv2.resize(a,(w,h),interpolation=cv2.INTER_CUBIC),0,1)
def hatch(shape, angle, period, width):
    h,w=shape; yy,xx=np.mgrid[0:h,0:w].astype(np.float32); t=np.deg2rad(angle)
    d=(xx*np.cos(t)+yy*np.sin(t))/period; f=np.abs(d-np.floor(d)-0.5)*2   # 0..1 triangle
    return np.clip((f-(1-width))/ (width+1e-6),0,1)  # 1 inside line
def stylize(rgb, alpha, style='touch', face_h=None, seed=3):
    h,w=rgb.shape[:2]; rng=np.random.RandomState(seed)
    sc=h/1000.0 if face_h is None else face_h/260.0       # scale hatch/line widths to face size
    lab=cv2.cvtColor(rgb,cv2.COLOR_RGB2LAB); L=lab[...,0].astype(np.float32)/255
    sm=cv2.bilateralFilter((L*255).astype(np.uint8),9,40,7); sm=cv2.bilateralFilter(sm,9,30,7).astype(np.float32)/255
    cl=cv2.createCLAHE(2.0,(8,8)); eq=cl.apply((sm*255).astype(np.uint8)).astype(np.float32)/255
    tone=np.clip(0.55*eq+0.45*sm,0,1)
    # ink lines: XDoG on lightly smoothed luminance
    g1=cv2.GaussianBlur(sm,(0,0),1.0*sc+0.4); g2=cv2.GaussianBlur(sm,(0,0),1.9*sc+0.8)
    dog=g1-0.98*g2; xd=1-np.clip((dog-0.004)*38+0.5,0,1)*0+0; ink=1-np.clip(1-np.tanh(30*(dog-0.0035)),0,1)  # ~1 where dark edge
    ink=np.clip((-dog-0.0035)*60,0,1)
    ink=cv2.GaussianBlur(ink,(0,0),0.5)
    # hatching by darkness
    d=1-tone
    p=max(3.0,5.0*sc)
    h1=hatch((h,w),50,p,0.35)*np.clip((d-0.28)*4,0,1)
    h2=hatch((h,w),-40,p*1.15,0.32)*np.clip((d-0.5)*4,0,1)
    h3=hatch((h,w),8,p*1.4,0.30)*np.clip((d-0.7)*5,0,1)
    hat=np.clip(h1*0.5+h2*0.55+h3*0.6,0,1)
    # sepia gradient map
    stops=np.array([[34,26,22],[92,70,56],[158,124,98],[214,190,160],[240,228,206]],np.float32)/255
    pos=np.array([0,0.3,0.55,0.8,1.0],np.float32)
    t=np.clip(1-0.55*d-0.0,0,1)
    base=np.stack([np.interp(t,pos,stops[:,c]) for c in range(3)],-1)
    # keep a little of the real hue (muted)
    gray=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY).astype(np.float32)[...,None]/255
    chroma=(rgb.astype(np.float32)/255-gray)
    base=np.clip(base+0.22*chroma,0,1)
    paper=np.array([236,222,196],np.float32)/255
    out=base*(1-0.45*hat[...,None])+0*hat[...,None]
    out=out*(1-0.9*ink[...,None])+np.array([40,30,26],np.float32)/255*0.9*ink[...,None]
    # pencil grain
    n=cv2.GaussianBlur(rng.randn(h,w).astype(np.float32),(0,0),0.8); out=np.clip(out*(1+0.05*n[...,None]),0,1)
    return (out*255).astype(np.uint8)
if __name__=='__main__':
    src=sys.argv[1]; dst=sys.argv[2]
    rgb=np.asarray(Image.open(src).convert('RGB')); a=matte(rgb)
    s=stylize(rgb,a); rgba=np.dstack([s,(a*255).astype(np.uint8)]); Image.fromarray(rgba).save(dst)
