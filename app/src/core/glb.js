// Minimal, dependency-free binary glTF 2.0 writer for Touch characters (see docs/CHARACTER_FORMAT.md).
// Each pose = one node + one mesh [optional 'behind' primitive (MASK, drawn first), front primitive (BLEND)].
const enc = new TextEncoder();
const align4 = (n) => (n + 3) & ~3;

function normals(V, Tr) {
  const N = new Float32Array(V.length);
  for (let t = 0; t < Tr.length; t += 3) {
    const a = Tr[t] * 3, b = Tr[t + 1] * 3, c = Tr[t + 2] * 3;
    const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) { N[i] += nx; N[i + 1] += ny; N[i + 2] += nz; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) + 1e-9; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}

/**
 * parts: [{name, V, UV, Tri, png:Uint8Array, behind?:{V,UV,Tri,png}, nodeExtras?}]
 * opts: {generator, assetExtras, frontAlphaMode='BLEND'}
 * Returns Uint8Array (GLB).
 */
export function writeGLB(parts, opts = {}) {
  const chunks = [], views = [], accessors = [], nodes = [], meshes = [], materials = [], textures = [], images = [];
  let off = 0;
  const addBytes = (u8, target) => { views.push({ buffer: 0, byteOffset: off, byteLength: u8.byteLength, ...(target ? { target } : {}) }); chunks.push(u8); const pad = align4(u8.byteLength) - u8.byteLength; if (pad) chunks.push(new Uint8Array(pad)); off += align4(u8.byteLength); return views.length - 1; };
  const addAcc = (arr, type, ctype, count, target, minmax) => {
    const u8 = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength); const bv = addBytes(u8, target);
    accessors.push({ bufferView: bv, byteOffset: 0, componentType: ctype, count, type, ...(minmax || {}) }); return accessors.length - 1;
  };
  const addGeom = (V, UV, Tri) => {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < V.length; i += 3) for (let k = 0; k < 3; k++) { if (V[i + k] < mn[k]) mn[k] = V[i + k]; if (V[i + k] > mx[k]) mx[k] = V[i + k]; }
    const nv = V.length / 3, idx = nv < 65536 ? Uint16Array.from(Tri) : Tri;
    return {
      POSITION: addAcc(V, 'VEC3', 5126, nv, 34962, { min: mn, max: mx }), NORMAL: addAcc(normals(V, Tri), 'VEC3', 5126, nv, 34962),
      TEXCOORD_0: addAcc(UV, 'VEC2', 5126, nv, 34962), indices: addAcc(idx, 'SCALAR', nv < 65536 ? 5123 : 5125, Tri.length, 34963),
    };
  };
  const addMat = (name, png, mode) => {
    const bv = addBytes(png); images.push({ bufferView: bv, mimeType: 'image/png' }); textures.push({ source: images.length - 1, sampler: 0 });
    materials.push({ name, doubleSided: true, alphaMode: mode, ...(mode === 'MASK' ? { alphaCutoff: 0.5 } : {}), extensions: { KHR_materials_unlit: {} },
      pbrMetallicRoughness: { baseColorTexture: { index: textures.length - 1 }, metallicFactor: 0, roughnessFactor: 1 } });
    return materials.length - 1;
  };
  parts.forEach((p, k) => {
    const prims = [];
    if (p.behind) { const g = addGeom(p.behind.V, p.behind.UV, p.behind.Tri); const m = addMat(p.name + '_behind', p.behind.png, 'MASK');
      prims.push({ attributes: { POSITION: g.POSITION, NORMAL: g.NORMAL, TEXCOORD_0: g.TEXCOORD_0 }, indices: g.indices, material: m }); }
    const g = addGeom(p.V, p.UV, p.Tri); const m = addMat(p.name, p.png, opts.frontAlphaMode || 'BLEND');
    const prim = { attributes: { POSITION: g.POSITION, NORMAL: g.NORMAL, TEXCOORD_0: g.TEXCOORD_0 }, indices: g.indices, material: m };
    const mesh = { name: p.name, primitives: prims };
    if (p.morphs) {   // morph targets: POSITION deltas
      const names = Object.keys(p.morphs); prim.targets = names.map(nm => {
        const d = p.morphs[nm], mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < d.length; i += 3) for (let k = 0; k < 3; k++) { if (d[i + k] < mn[k]) mn[k] = d[i + k]; if (d[i + k] > mx[k]) mx[k] = d[i + k]; }
        return { POSITION: addAcc(d, 'VEC3', 5126, d.length / 3, 34962, { min: mn, max: mx }) }; });
      mesh.weights = names.map(() => 0); mesh.extras = { targetNames: names };
    }
    prims.push(prim); meshes.push(mesh);
    nodes.push({ name: p.name, mesh: k, ...(p.nodeExtras ? { extras: p.nodeExtras } : {}) });
  });
  const bin = new Uint8Array(off); let o = 0; for (const c of chunks) { bin.set(c, o); o += c.byteLength; }
  const json = {
    asset: { version: '2.0', generator: opts.generator || 'Touch Character Studio', ...(opts.assetExtras ? { extras: opts.assetExtras } : {}) },
    extensionsUsed: ['KHR_materials_unlit'], scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, materials, textures, images,
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }], bufferViews: views, accessors, buffers: [{ byteLength: bin.byteLength }],
  };
  let js = enc.encode(JSON.stringify(json)); const jl = align4(js.length);
  const out = new Uint8Array(12 + 8 + jl + 8 + bin.byteLength), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true); out.set(js, 20); out.fill(0x20, 20 + js.length, 20 + jl);
  dv.setUint32(20 + jl, bin.byteLength, true); dv.setUint32(24 + jl, 0x004e4942, true); out.set(bin, 28 + jl);
  return out;
}
