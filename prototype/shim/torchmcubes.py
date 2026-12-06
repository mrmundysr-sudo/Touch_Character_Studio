# CPU shim: PyMCubes standing in for torchmcubes (TripoSR calls marching_cubes(vol, thresh))
import torch, mcubes
def marching_cubes(vol, thresh):
    v, f = mcubes.marching_cubes(vol.detach().cpu().numpy().astype("float32"), float(thresh))
    return torch.from_numpy(v.astype("float32")), torch.from_numpy(f.astype("int64"))
