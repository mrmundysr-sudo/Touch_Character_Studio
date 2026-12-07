import numpy as np, cv2
from npr import matte
def flow(sm, sigma):
    gx=cv2.Sobel(sm,cv2.CV_32F,1,0,ksize=3); gy=cv2.Sobel(sm,cv2.CV_32F,0,1,ksize=3)
    jxx=cv2.GaussianBlur(gx*gx,(0,0),sigma); jyy=cv2.GaussianBlur(gy*gy,(0,0),sigma); jxy=cv2.GaussianBlur(gx*gy,(0,0),sigma)
    th=0.5*np.arctan2(2*jxy,jxx-jyy)+np.pi/2      # tangent (along edges)
    coh=np.sqrt((jxx-jyy)**2+4*jxy**2)/(jxx+jyy+1e-6)
    return th,coh
def lic(noise, th, length, step=1.0):
    h,w=noise.shape; yy,xx=np.mgrid[0:h,0:w].astype(np.float32); acc=noise.copy(); n=1
    dx=np.cos(th).astype(np.float32)*step; dy=np.sin(th).astype(np.float32)*step
    for sgn in (1,-1):
        x=xx.copy(); y=yy.copy()
        for i in range(length):
            x+=sgn*dx; y+=sgn*dy; acc+=cv2.remap(noise,x,y,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT); n+=1
    return acc/n
def stylize(rgb, a, face_h=None, seed=5, mode='touch'):
    h,w=rgb.shape[:2]; rng=np.random.RandomState(seed); sc=(face_h/260.0) if face_h else h/1000.0
    L=cv2.cvtColor(rgb,cv2.COLOR_RGB2LAB)[...,0]
    sm=cv2.bilateralFilter(L,9,35,6); sm=cv2.bilateralFilter(sm,9,25,6); sm=sm.astype(np.float32)/255
    eq=cv2.createCLAHE(2.2,(6,6)).apply((sm*255).astype(np.uint8)).astype(np.float32)/255
    tone=np.clip(0.5*eq+0.5*sm,0,1); d=1-tone
    # ink: thresholded DoG with slightly varying width
    g1=cv2.GaussianBlur(sm,(0,0),0.9*sc+0.4); g2=cv2.GaussianBlur(sm,(0,0),1.7*sc+0.7); dog=g2-g1
    ink=np.clip((dog-0.004)*45,0,1); ink=cv2.GaussianBlur(ink,(0,0),0.45)
    # flow-aligned pencil strokes
    th,coh=flow(cv2.GaussianBlur(sm,(0,0),1.5*sc+0.5),5*sc+2)
    noise=rng.rand(h,w).astype(np.float32)
    L1=max(4,int(9*sc)); st=lic(noise,th,L1); st=(st-st.mean())/(st.std()+1e-6)
    th2=th+np.deg2rad(55); st2=lic(rng.rand(h,w).astype(np.float32),th2,L1); st2=(st2-st2.mean())/(st2.std()+1e-6)
    s1=np.clip((st*0.9-(1.4-3.2*(d-0.25)))*1.2,0,1)*np.clip((d-0.22)*5,0,1)
    s2=np.clip((st2*0.9-(1.6-3.0*(d-0.5)))*1.2,0,1)*np.clip((d-0.5)*5,0,1)
    pencil=np.clip(s1*0.55+s2*0.6,0,1); pencil=cv2.GaussianBlur(pencil,(0,0),0.4)
    stops=np.array([[40,30,25],[98,76,60],[160,128,102],[212,190,160],[238,226,204]],np.float32)/255; pos=np.array([0,.3,.55,.8,1],np.float32)
    t=np.clip(1-0.5*d,0,1)
    base=np.stack([np.interp(t,pos,stops[:,c]) for c in range(3)],-1)
    gray=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY).astype(np.float32)[...,None]/255
    base=np.clip(base+0.18*(rgb.astype(np.float32)/255-gray),0,1)
    out=base*(1-0.5*pencil[...,None])
    inkc=np.array([42,32,28],np.float32)/255; out=out*(1-0.85*ink[...,None])+inkc*0.85*ink[...,None]
    paper=cv2.GaussianBlur(rng.randn(h,w).astype(np.float32),(0,0),1.1); out=np.clip(out*(1+0.035*paper[...,None]),0,1)
    return (out*255).astype(np.uint8)
