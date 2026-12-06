import os, sys, time, resource, json, numpy as np, torch
from PIL import Image
sys.path.insert(0, os.environ.get("TRIPOSR_DIR","TripoSR"))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)),"shim"))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tsr.system import TSR
import touch_proto as tp
inp, out, res = sys.argv[1], sys.argv[2], int(sys.argv[3])
import os; os.environ.setdefault("TOUCH_MODELS",os.path.join(os.path.dirname(os.path.abspath(__file__)),"models"))
tp.MODELS=os.environ["TOUCH_MODELS"]
T={}
rgb=np.array(Image.open(inp).convert("RGB"))
a=tp.matte(rgb)
# square crop around subject, subject ~85% of frame, grey background (TripoSR convention)
ys,xs=np.nonzero(a>0.5); y0,y1,x0,x1=ys.min(),ys.max(),xs.min(),xs.max()
s=int(max(y1-y0,x1-x0)/0.85); cy,cx=(y0+y1)//2,(x0+x1)//2
pad=np.pad(rgb,((s,s),(s,s),(0,0)),mode="edge"); ap=np.pad(a,((s,s),(s,s)))
c=lambda m:m[cy+s-s//2:cy+s+s//2, cx+s-s//2:cx+s+s//2]
img=c(pad).astype(np.float32)/255; al=c(ap)[...,None]
comp=img*al+0.5*(1-al)
im=Image.fromarray((comp*255).astype(np.uint8)).resize((512,512)); im.save(out+"_input.png")
t=time.time()
from omegaconf import OmegaConf
cfg=OmegaConf.load(os.environ.get("TSR_DIR","tsr_dir")+"/config.yaml"); OmegaConf.resolve(cfg); model=TSR(cfg)
ck=torch.load(os.environ.get("TSR_DIR","tsr_dir")+"/model.ckpt",map_location="cpu")
def rn(k):
    k=k.replace("image_tokenizer.model.encoder.layer.","image_tokenizer.model.layers.")
    for a,b in [("attention.attention.query","attention.q_proj"),("attention.attention.key","attention.k_proj"),("attention.attention.value","attention.v_proj"),("attention.output.dense","attention.o_proj"),("intermediate.dense","mlp.fc1"),("output.dense","mlp.fc2")]:
        k=k.replace(a,b)
    return k
r=model.load_state_dict({rn(k):v for k,v in ck.items()},strict=False)
print("missing",[k for k in r.missing_keys][:6],"unexpected",[k for k in r.unexpected_keys][:6])
model.renderer.set_chunk_size(131072); model.to("cpu")
T["load_s"]=round(time.time()-t,1)
t=time.time()
with torch.no_grad():
    codes=model([im],device="cpu")
T["encode_s"]=round(time.time()-t,1)
t=time.time()
meshes=model.extract_mesh(codes,True,resolution=res)
T["extract_mesh_s"]=round(time.time()-t,1)
m=meshes[0]; m.export(out+".glb"); m.export(out+".obj")
T["res"]=res; T["verts"]=len(m.vertices); T["faces"]=len(m.faces); T["peak_rss_MB"]=round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024)
print(json.dumps(T)); json.dump(T,open(out+"_report.json","w"))
