import sys, time, json, resource, numpy as np, onnxruntime as ort
from PIL import Image
name, model, outdir = sys.argv[1], sys.argv[2], sys.argv[3]
imgs = sys.argv[4:]
so = ort.SessionOptions(); so.enable_cpu_mem_arena = False; so.enable_mem_pattern = False; so.intra_op_num_threads = 4
t0 = time.time(); sess = ort.InferenceSession(model, so, providers=['CPUExecutionProvider']); load = time.time() - t0
inp = sess.get_inputs()[0]; fp16 = 'float16' in inp.type
res = {'model': name, 'file_mb': round(__import__('os').path.getsize(model)/1048576,1), 'load_s': round(load,2), 'runs': {}}
IM = np.array([0.485,0.456,0.406],np.float32); IS = np.array([0.229,0.224,0.225],np.float32)
for p in imgs:
    im = Image.open(p).convert('RGB'); W,H = im.size
    if name == 'u2net_human_seg':
        x = np.asarray(im.resize((320,320), Image.BILINEAR),np.float32)/255; x = (x-IM)/IS
    elif name.startswith('modnet'):
        s = 512/min(W,H); w = max(32, int(W*s)//32*32); h = max(32, int(H*s)//32*32)
        x = np.asarray(im.resize((w,h), Image.BILINEAR),np.float32)/255; x = (x-0.5)/0.5
    else:
        x = np.asarray(im.resize((1024,1024), Image.BILINEAR),np.float32)/255; x = (x-IM)/IS
    x = x.transpose(2,0,1)[None].astype(np.float16 if fp16 else np.float32)
    t = time.time(); out = sess.run(None, {inp.name: x})[0]; dt = time.time()-t
    o = np.squeeze(out).astype(np.float32)
    if name == 'u2net_human_seg': o = (o-o.min())/(o.max()-o.min()+1e-8)
    elif name.startswith('birefnet'): o = 1/(1+np.exp(-o))
    a = Image.fromarray((np.clip(o,0,1)*255).astype(np.uint8)).resize((W,H), Image.BILINEAR)
    key = p.split('/')[-1].split('.')[0]; a.save(f'{outdir}/{name}_{key}.png'); res['runs'][key] = round(dt,2)
res['peak_rss_mb'] = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024)
print(json.dumps(res))
