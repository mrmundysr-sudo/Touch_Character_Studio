import sys,time,resource,numpy as np,torch,cv2; sys.path.insert(0,'.')
from PIL import Image
import expr as E
from diffusers import StableDiffusionImg2ImgPipeline, DPMSolverMultistepScheduler
torch.set_num_threads(4)
pipe=StableDiffusionImg2ImgPipeline.from_pretrained('sd15',torch_dtype=torch.float32,variant='fp16',safety_checker=None,feature_extractor=None,requires_safety_checker=False)
pipe.scheduler=DPMSolverMultistepScheduler.from_config(pipe.scheduler.config)
name='p4_hair'; base=np.asarray(Image.open(f'out/npr2_{name}.png').convert('RGB'))
import run3
rgb=np.asarray(Image.open(f'/home/user/touch_character_studio/examples/test_portraits/{name}.jpg').convert('RGB'))
sub,sa=run3.crop(rgb,run3.matte(rgb)); pts,_=E.detect(sub)
x0,y0=pts[:,0].min(),pts[:,1].min(); x1,y1=pts[:,0].max(),pts[:,1].max(); c=((x0+x1)/2,(y0+y1)/2); half=int(max(x1-x0,y1-y0)*0.78)
box=(int(c[0]-half),int(c[1]-half),int(c[0]+half),int(c[1]+half)); crop=Image.fromarray(base).crop(box).resize((512,512),Image.LANCZOS)
EX={'surprised':'astonished surprised expression, wide open eyes, raised eyebrows, mouth open in an O shape',
    'frustrated':'frustrated angry expression, furrowed brows, eyes narrowed, mouth turned down, scowl',
    'thinking':'thoughtful pensive expression, one eyebrow raised, looking up and to the side, lips pursed'}
NEG='photo, color, saturated, deformed, ugly, blurry, text, watermark, extra eyes'
strength=float(sys.argv[1])
for ex in sys.argv[2:]:
    t=time.time(); g=torch.Generator().manual_seed(11)
    p=f"hand-drawn pencil and ink portrait face, sepia graphite crosshatching, {EX[ex]}"
    o=pipe(p,negative_prompt=NEG,image=crop,strength=strength,num_inference_steps=24,guidance_scale=7,generator=g).images[0]
    print(ex,'s',round(time.time()-t,1),'rss',resource.getrusage(resource.RUSAGE_SELF).ru_maxrss//1024,flush=True)
    o.save(f'out/sdface_{name}_{ex}_{strength}.png')
crop.save(f'out/sdface_{name}_base.png')
