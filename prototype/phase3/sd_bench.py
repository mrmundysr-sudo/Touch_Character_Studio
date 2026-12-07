import sys, time, resource, numpy as np, torch
from PIL import Image
sys.path.insert(0,'.')
import npr
from diffusers import StableDiffusionImg2ImgPipeline, DPMSolverMultistepScheduler
torch.set_num_threads(4)
t=time.time()
pipe=StableDiffusionImg2ImgPipeline.from_pretrained('sd15',torch_dtype=torch.float32,variant='fp16',safety_checker=None,feature_extractor=None,requires_safety_checker=False)
pipe.scheduler=DPMSolverMultistepScheduler.from_config(pipe.scheduler.config)
print('load_s',round(time.time()-t,1),'rss_mb',resource.getrusage(resource.RUSAGE_SELF).ru_maxrss//1024,flush=True)
PROMPT=("hand-drawn pencil and ink portrait illustration, detailed crosshatching, graphite shading, sepia and charcoal tones, "
        "traditional illustrated realism, clean ink outlines, warm paper background, upper body, front view, looking at viewer")
NEG="photo, photograph, 3d render, color, saturated, blurry, deformed face, extra fingers, text, watermark"
strength=float(sys.argv[1]); steps=int(sys.argv[2])
for name in sys.argv[3:]:
    rgb=np.asarray(Image.open(f'/home/user/touch_character_studio/examples/test_portraits/{name}.jpg').convert('RGB'))
    a=npr.matte(rgb)[...,None]; paper=np.array([236,222,196],np.float32)
    comp=(rgb*a+paper*(1-a)).astype(np.uint8)
    ys,xs=np.where(a[...,0]>0.5); y0,y1,x0,x1=ys.min(),ys.max(),xs.min(),xs.max()
    # crop head+shoulders: top of subject down to 1.25*width, centered
    cw=int((x1-x0)*1.1); cx=(x0+x1)//2; top=max(0,y0-int(0.05*cw)); ch=int(cw*1.25)
    box=(max(0,cx-cw//2),top,min(rgb.shape[1],cx+cw//2),min(rgb.shape[0],top+ch))
    im=Image.fromarray(comp).crop(box).resize((512,640),Image.LANCZOS)
    im.save(f'out/sd_in_{name}.png')
    t=time.time(); g=torch.Generator().manual_seed(7)
    out=pipe(PROMPT,negative_prompt=NEG,image=im,strength=strength,num_inference_steps=steps,guidance_scale=6.5,generator=g).images[0]
    print(name,'s',round(time.time()-t,1),'peak_rss_mb',resource.getrusage(resource.RUSAGE_SELF).ru_maxrss//1024,flush=True)
    out.save(f'out/sd_{name}_s{strength}.png')
