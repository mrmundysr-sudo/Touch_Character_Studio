"""Relief mesh builder v2 (RGBA texture, alpha-trimmed, depth-normalized, stretch-culled).

Design rules (see docs/PHASE1B_REPORT.md):
  * The artwork is never re-composited: the texture is the original RGBA (colour bled under transparent
    pixels so bilinear filtering cannot pull in halos), upscaled but not restyled.
  * Silhouette = texture alpha (smooth, as drawn), NOT mesh edges -> no jagged geometry edges.
  * Depth is normalised against fixed references (background = 0, head = 1) so all five expressions share
    one depth scale; every expression uses the same world frame (tile pixel -> world), so nothing is rescaled.
  * Separate small components (impact/expression marks) are pinned to head depth so they float with the head.
  * Triangles on near-vertical depth cliffs are removed instead of being smeared across the cliff.
"""
import os, time
import numpy as np, cv2
from scipy import ndimage as ndi
import touch_proto as tp

PAPER = np.array([232, 220, 196], np.float32)


def color_bleed(rgb, alpha, thr=0.5):
    """Replace RGB under (mostly) transparent pixels by the nearest opaque colour."""
    solid = alpha >= thr
    if solid.all() or not solid.any():
        return rgb
    idx = ndi.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    out = rgb[idx[0], idx[1]]
    out[solid] = rgb[solid]
    return out


def upscale_rgba(rgba, s):
    """Upscale an RGBA uint8 tile by integer/float factor s; colour is bled first, alpha upscaled separately."""
    a = rgba[..., 3].astype(np.float32) / 255.0
    rgb = color_bleed(rgba[..., :3], a)
    h, w = a.shape
    H, W = int(round(h * s)), int(round(w * s))
    if s != 1:
        rgb = cv2.resize(rgb, (W, H), interpolation=cv2.INTER_LANCZOS4)
        a = cv2.resize(a, (W, H), interpolation=cv2.INTER_CUBIC)
    a = np.clip(a, 0, 1)
    out = np.dstack([np.clip(rgb, 0, 255).astype(np.uint8), (a * 255 + 0.5).astype(np.uint8)])
    return out


def estimate_z(rgba, depth_fn=None):
    """Return z in ~[0,1.6] (0 = background, 1 = head) at tile resolution, plus alpha."""
    a = rgba[..., 3].astype(np.float32) / 255.0
    rgb = (rgba[..., :3] * a[..., None] + PAPER * (1 - a[..., None])).astype(np.uint8)
    d = (depth_fn or tp.depth)(rgb)
    h, w = a.shape
    solid = a > 0.5
    ys, xs = np.nonzero(solid)
    bg = a < 0.05
    d_bg = np.median(d[bg]) if bg.mean() > 0.02 else np.percentile(d, 5)
    y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
    head = solid.copy(); head[: y0] = False; head[y0 + int(0.40 * (y1 - y0)):] = False
    cx0, cx1 = x0 + 0.2 * (x1 - x0), x1 - 0.2 * (x1 - x0)
    head[:, : int(cx0)] = False; head[:, int(cx1):] = False
    d_head = np.median(d[head]) if head.sum() > 50 else np.percentile(d[solid], 80)
    z = (d - d_bg) / max(d_head - d_bg, 1e-6)
    z = np.clip(z, 0.0, 1.6)
    # normalised smoothing inside the artwork (no bleeding from background depth)
    wgt = (a > 0.3).astype(np.float32)
    sig = max(h, w) / 220.0
    num = cv2.GaussianBlur(z * wgt, (0, 0), sig); den = cv2.GaussianBlur(wgt, (0, 0), sig)
    zs = np.where(den > 1e-3, num / np.maximum(den, 1e-3), z)
    # edge-preserving pass on top (keeps hand/torso steps, removes noise)
    zs = cv2.bilateralFilter(zs.astype(np.float32), 9, 0.08, 7)
    # pin small detached components (impact / expression marks) to head depth
    lab, n = ndi.label(solid)
    if n > 1:
        sizes = ndi.sum(solid, lab, range(1, n + 1)); main = 1 + int(np.argmax(sizes))
        # dilate the main body so thin connected strokes (hair, glasses arms) are not "detached"
        near_main = ndi.binary_dilation(lab == main, iterations=max(2, int(0.01 * max(h, w))))
        for i in range(1, n + 1):
            if i == main or sizes[i - 1] < 12: continue
            comp = lab == i
            if (comp & near_main).any(): continue
            if sizes[i - 1] > 0.12 * sizes[main - 1]: continue
            m = ndi.binary_dilation(comp, iterations=2)
            zs[m] = 1.05
    # outside the artwork: nearest-artwork depth, so edge vertices never drop to the background plane
    idx = ndi.distance_transform_edt(~(a > 0.3), return_distances=False, return_indices=True)
    zs = zs[idx[0], idx[1]]
    return zs.astype(np.float32), a


def build_relief(rgba_up, z, alpha, src_size, cell_px=3.0, relief=0.115, max_slope=3.2, pad_cells=2,
                 morph_fn=None):
    """Mesh in tile-pixel grid.  rgba_up is only used for its UV mapping (UV = tile fraction).

    z, alpha: tile resolution.  Returns V (N,3), UV (N,2), Tri (M,3), info.
    World frame: x = (px - w/2)/h, y = -(py - h/2)/h, z = relief*zval   (tile height = 1.0 world unit)
    """
    h, w = alpha.shape
    covered = ndi.binary_dilation(alpha > 0.02, iterations=int(pad_cells * cell_px) + 1)
    xs = np.arange(0, w + cell_px, cell_px).clip(0, w - 1); ys = np.arange(0, h + cell_px, cell_px).clip(0, h - 1)
    xs = np.unique(xs); ys = np.unique(ys)
    gx, gy = np.meshgrid(xs, ys); R, C = gx.shape
    gi = gy.astype(int); gj = gx.astype(int)
    inside = covered[gi, gj]
    q = inside[:-1, :-1] | inside[1:, :-1] | inside[:-1, 1:] | inside[1:, 1:]
    used = np.zeros_like(inside)
    qi, qj = np.nonzero(q)
    for di, dj in ((0, 0), (1, 0), (0, 1), (1, 1)): used[qi + di, qj + dj] = True
    remap = -np.ones((R, C), np.int64); idx = np.nonzero(used); remap[idx] = np.arange(len(idx[0]))
    px, py = gx[idx], gy[idx]
    zv = cv2.remap(z, px.astype(np.float32)[None], py.astype(np.float32)[None], cv2.INTER_LINEAR)[0]
    V = np.stack([(px - w / 2) / h, -(py - h / 2) / h, zv * relief], 1).astype(np.float32)
    UV = np.stack([px / (w - 1), py / (h - 1)], 1).astype(np.float32)
    v00 = remap[qi, qj]; v10 = remap[qi + 1, qj]; v01 = remap[qi, qj + 1]; v11 = remap[qi + 1, qj + 1]
    # diagonal along the smaller depth difference
    Z = np.zeros((R, C), np.float32); Z[idx] = zv
    d1 = np.abs(Z[qi, qj] - Z[qi + 1, qj + 1]); d2 = np.abs(Z[qi + 1, qj] - Z[qi, qj + 1])
    flip = d2 < d1
    T1 = np.where(flip[:, None], np.stack([v00, v10, v01], 1), np.stack([v00, v10, v11], 1))
    T2 = np.where(flip[:, None], np.stack([v01, v10, v11], 1), np.stack([v00, v11, v01], 1))
    Tr = np.vstack([T1, T2]).astype(np.int64)
    n0 = len(Tr)
    # cull steep triangles (texture would be smeared across the cliff)
    P = V[Tr]
    zr = P[..., 2].max(1) - P[..., 2].min(1)
    ds = cell_px / h
    keep = zr / ds <= max_slope  # slope = world dz per world cell width
    # also drop triangles that contain no artwork at all (alpha ~ 0 everywhere) to save fill-rate
    tri_a = alpha[np.clip(py[Tr].mean(1).astype(int), 0, h - 1), np.clip(px[Tr].mean(1).astype(int), 0, w - 1)]
    covered_tri = ndi.maximum_filter(alpha, size=int(cell_px * 3) | 1)[np.clip(py[Tr].mean(1).astype(int), 0, h - 1), np.clip(px[Tr].mean(1).astype(int), 0, w - 1)] > 0.02
    keep &= covered_tri
    Tr = Tr[keep]
    # make normals face +z
    nz = np.cross(V[Tr[:, 1]] - V[Tr[:, 0]], V[Tr[:, 2]] - V[Tr[:, 0]])[:, 2]
    if np.median(nz) < 0: Tr = Tr[:, [0, 2, 1]]
    # compact unused vertices
    used_v = np.unique(Tr); newid = -np.ones(len(V), np.int64); newid[used_v] = np.arange(len(used_v))
    V, UV, Tr = V[used_v], UV[used_v], newid[Tr]
    info = dict(verts=int(len(V)), tris=int(len(Tr)), culled_steep=int(n0 - keep.sum()))
    return V, UV, Tr.astype(np.uint32), info


# ----------------------------------------------------------------------------------------------
# Layered build: foreground relief + inpainted background layer behind depth cliffs
# ----------------------------------------------------------------------------------------------
def cliff_masks(z, alpha, relief, cell_px, max_slope, band_world=0.035, min_step=0.012):
    """Returns (cliff, near_band, zmin): pixels on depth cliffs, near-side band to inpaint, local far depth."""
    h, w = z.shape
    c = max(1, int(round(cell_px)))
    zc = z * relief
    dx = np.abs(zc - np.roll(zc, c, 1)); dy = np.abs(zc - np.roll(zc, c, 0))
    dx[:, :c] = 0; dy[:c, :] = 0
    slope = np.maximum(dx, dy) / (c / h)
    inner = ndi.binary_erosion(alpha > 0.3, iterations=2)  # cliffs only inside solid artwork (not extrapolated fringe)
    cl = (slope > max_slope) & inner
    cl = ndi.binary_dilation(cl, iterations=1) | cl
    cl |= np.roll(cl, c, 1) | np.roll(cl, c, 0)
    cl &= inner
    B = max(3, int(round(band_world * h)))
    opaque = alpha > 0.5
    zfar_src = np.where(opaque, zc, 1e3).astype(np.float32)
    zmin = cv2.erode(zfar_src, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * B + 1, 2 * B + 1)))
    zmin = np.where(zmin > 1e2, zc, zmin)
    near = ((zc - zmin) > min_step) & (alpha > 0.05)
    near_cl = ndi.binary_dilation(cl, iterations=B)
    near &= near_cl
    # the far side must be opaque artwork (cliffs against empty space reveal nothing, which is correct)
    return cl, near, zmin / relief


def build_layers(up_rgba, z, alpha, cell_px=3.0, relief=0.115, max_slope=3.2, band_world=0.035):
    """Returns dict with fg=(V,UV,Tri), bg=(V,UV,Tri,rgba) or None, and info."""
    h, w = alpha.shape
    V, UV, Tr, info = build_relief(up_rgba, z, alpha, (h, w), cell_px, relief, max_slope)
    cl, near, zfar = cliff_masks(z, alpha, relief, cell_px, max_slope, band_world)
    info["band_px_frac"] = round(float(near.mean()), 4)
    if near.sum() < 50:
        return dict(fg=(V, UV, Tr), bg=None, info=info)
    H, W = up_rgba.shape[:2]
    m_up = cv2.resize(near.astype(np.uint8), (W, H), interpolation=cv2.INTER_NEAREST)
    m_up = cv2.dilate(m_up, np.ones((5, 5), np.uint8))
    rgb = np.ascontiguousarray(up_rgba[..., :3])
    inp = cv2.inpaint(rgb, m_up, 7, cv2.INPAINT_TELEA)
    # soft alpha: only the band (slightly grown), feathered; elsewhere the fg layer is the content
    grow = cv2.dilate(m_up, np.ones((9, 9), np.uint8)).astype(np.float32)
    a_bg = cv2.GaussianBlur(grow, (0, 0), 2.0) * (up_rgba[..., 3].astype(np.float32) / 255.0)
    bg_rgba = np.dstack([inp, (np.clip(a_bg, 0, 1) * 255 + 0.5).astype(np.uint8)])
    # background depth: strictly the far-side level inside the band (a plane *behind* the near object),
    # never above the foreground, so the two layers cannot fight or stretch into each other
    zb = np.where(near, zfar, z)
    zb = cv2.GaussianBlur(zb.astype(np.float32), (0, 0), max(1.0, 0.004 * h))
    zb = np.minimum(z, zb)
    zb = np.where(ndi.binary_dilation(near, iterations=6), zb, z)
    band_alpha = (cv2.resize(a_bg, (w, h), interpolation=cv2.INTER_AREA))
    Vb, UVb, Trb, infob = build_relief(bg_rgba, zb, band_alpha, (h, w), cell_px, relief, 1e9)
    Vb[:, 2] -= 0.004  # sits just behind the foreground layer: no z-fighting
    info["bg_tris"] = infob["tris"]
    return dict(fg=(V, UV, Tr), bg=(Vb, UVb, Trb, bg_rgba), info=info)


def harmonize_depth(zs, alphas):
    """Make torso:head depth ratio identical across the expressions of one character.

    Per-panel monocular depth drifts with pose (hands, tilt).  Head depth is already pinned to 1.0 by
    estimate_z; here the lower body is rescaled so its depth relative to the head matches the median
    over all panels (smooth ramp between 40% and 70% of the figure height; bounded to +-25%).
    """
    info = []
    for z, a in zip(zs, alphas):
        s = a > 0.5; ys, xs = np.nonzero(s); top, bot = ys.min(), ys.max(); H = bot - top
        torso = s.copy(); torso[: top + int(0.7 * H)] = False
        info.append((top, H, float(np.median(z[torso])) if torso.sum() > 50 else 1.0))
    target = float(np.median([i[2] for i in info]))
    out = []
    for z, (top, H, r) in zip(zs, info):
        f = float(np.clip(target / max(r, 1e-3), 0.75, 1.25))
        y = np.arange(z.shape[0], dtype=np.float32)
        t = np.clip((y - (top + 0.4 * H)) / (0.3 * H), 0, 1); w = t * t * (3 - 2 * t)
        out.append((z * (1 + (f - 1) * w)[:, None]).astype(np.float32))
    return out, target
