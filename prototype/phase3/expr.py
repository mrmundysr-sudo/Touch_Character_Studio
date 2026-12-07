import numpy as np, cv2, mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision
from scipy.interpolate import RBFInterpolator
_lm=None
def landmarker():
    global _lm
    if _lm is None:
        o=vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path='/home/user/touch_character_studio/prototype/models/face_landmarker.task'),output_face_blendshapes=True,num_faces=1)
        _lm=vision.FaceLandmarker.create_from_options(o)
    return _lm
def detect(rgb):
    r=landmarker().detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(rgb)))
    if not r.face_landmarks: return None,None
    h,w=rgb.shape[:2]; pts=np.array([[p.x*w,p.y*h] for p in r.face_landmarks[0]],np.float32)
    bs={c.category_name:c.score for c in r.face_blendshapes[0]}
    return pts,bs
OVAL=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
BA=[70,63,105,66,107]; BB=[336,296,334,293,300]
UL=[159,158,160,386,385,387]; LL=[145,153,144,374,380,373]
CORN=[61,291]; JAW=[17,18,84,314,91,321,181,405,200,175,152,148,377,176,400]
MIN=[14,87,317,178,402,13,82,312,81,311]
CHEEK=[50,101,118,280,330,347]
SPEC={ # (indices, dx_out, dy) in units of eye distance s ; dx_out>0 moves away from face centre line
 'confident':[(CORN,.03,-.05),(BA+BB,0,-.02),(LL,0,-.01)],
 'thinking':[(BA,0,-.11),(BB,-.02,.03),([61],0.0,-.05),([291],0.04,.025),(UL,0,.01)],
 'surprised':[(BA+BB,0,-.17),(UL,0,-.05),(LL,0,.022),(JAW,0,.20),(MIN,0,.15),(CORN,-.045,.06)],
 'victorious':[(CORN,.09,-.11),(BA+BB,0,-.05),(LL,0,-.03),(CHEEK,0,-.03),(JAW,0,.07),(MIN,0,.05)],
 'frustrated':[(BA+BB,0,.045),([107,336],-.05,.03),(UL,0,.035),(CORN,-.02,.075),([17,18],0,-.02)],
}
def warp(rgb,pts,expr):
    h,w=rgb.shape[:2]; s=np.linalg.norm(pts[33]-pts[263]); cx=pts[168,0]
    src=[pts[i] for i in OVAL]; ctrl=list(OVAL)
    for i in range(0,478,6):
        pass
    dst=np.array(src,np.float32).copy(); src=np.array(src,np.float32)
    # extra anchors: far ring around face
    c=pts[OVAL].mean(0); ring=[c+np.array([np.cos(t),np.sin(t)])*s*r for r in (2.1,3.2) for t in np.linspace(0,2*np.pi,16,endpoint=False)]
    ring=np.array(ring,np.float32)
    move_src=[];move_dst=[]
    for idx,dxo,dy in SPEC[expr]:
        for i in idx:
            p=pts[i]; sg=np.sign(p[0]-cx) if abs(p[0]-cx)>1e-3 else 0
            move_src.append(p); move_dst.append(p+np.array([sg*dxo*s,dy*s]))
    move_src=np.array(move_src,np.float32); move_dst=np.array(move_dst,np.float32)
    fix=np.array([pts[i] for i in range(0,478,5) if i not in set(sum([sp[0] for sp in SPEC[expr]],[]))],np.float32)
    S=np.vstack([src,ring,fix,move_src]); D=np.vstack([src,ring,fix,move_dst])
    # backward map: output position -> source position
    rb=RBFInterpolator(D,S-D,kernel='thin_plate_spline',smoothing=2.0)
    gh,gw=h//6,w//6; ys,xs=np.mgrid[0:gh,0:gw]; g=np.stack([xs*6.0,ys*6.0],-1).reshape(-1,2)
    off=rb(g).reshape(gh,gw,2).astype(np.float32)
    off=cv2.resize(off,(w,h),interpolation=cv2.INTER_CUBIC)
    mx,my=np.meshgrid(np.arange(w,dtype=np.float32),np.arange(h,dtype=np.float32))
    out=cv2.remap(rgb,mx+off[...,0],my+off[...,1],cv2.INTER_CUBIC,borderMode=cv2.BORDER_REFLECT)
    return out, (D, S, move_dst)
def fill_mouth(img,pts,expr,s):
    """paint the opened mouth (dark interior + upper teeth) from the warped landmarks"""
    amt={'surprised':1.0,'victorious':0.6}.get(expr)
    if amt is None: return img
    # warped inner-lip polygon = original inner points moved by the same spec displacements
    return img
