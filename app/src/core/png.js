// Lossless PNG encoder/decoder with no canvas involved (canvases premultiply alpha, which destroys the colour
// stored under transparent pixels that we deliberately bleed to avoid halos).  Uses CompressionStream/DecompressionStream.
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf, start, end) { let c = 0xffffffff; for (let i = start; i < end; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
async function streamBytes(stream, input) {
  const w = stream.writable.getWriter(); w.write(input); w.close();
  const chunks = []; const r = stream.readable.getReader(); let total = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; chunks.push(value); total += value.length; }
  const out = new Uint8Array(total); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; } return out;
}
function paeth(a, b, c) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }

/** rgba: Uint8Array(w*h*4) -> Uint8Array (PNG file) */
export async function encodePNG(rgba, w, h) {
  const bpp = 4, stride = w * bpp, raw = new Uint8Array((stride + 1) * h);
  const cand = [0, 1, 2, 3, 4].map(() => new Uint8Array(stride));
  for (let y = 0; y < h; y++) {
    const row = rgba.subarray(y * stride, (y + 1) * stride), prev = y ? rgba.subarray((y - 1) * stride, y * stride) : null;
    let best = 0, bestScore = Infinity;
    for (let f = 0; f < 5; f++) {
      const o = cand[f]; let score = 0;
      for (let i = 0; i < stride; i++) {
        const x = row[i], a = i >= bpp ? row[i - bpp] : 0, b = prev ? prev[i] : 0, c = prev && i >= bpp ? prev[i - bpp] : 0;
        let v; switch (f) { case 0: v = x; break; case 1: v = x - a; break; case 2: v = x - b; break; case 3: v = x - ((a + b) >> 1); break; default: v = x - paeth(a, b, c); }
        v &= 255; o[i] = v; score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) { bestScore = score; best = f; }
    }
    raw[y * (stride + 1)] = best; raw.set(cand[best], y * (stride + 1) + 1);
  }
  const z = await streamBytes(new CompressionStream('deflate'), raw);
  const out = new Uint8Array(8 + 25 + 12 + z.length + 12), dv = new DataView(out.buffer); let o = 0;
  out.set([137, 80, 78, 71, 13, 10, 26, 10], 0); o = 8;
  const chunk = (type, data) => { dv.setUint32(o, data.length); o += 4; for (let i = 0; i < 4; i++) out[o + i] = type.charCodeAt(i); out.set(data, o + 4); dv.setUint32(o + 4 + data.length, crc32(out, o, o + 4 + data.length)); o += 8 + data.length; };
  const ihdr = new Uint8Array(13), hv = new DataView(ihdr.buffer); hv.setUint32(0, w); hv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 6;
  chunk('IHDR', ihdr); chunk('IDAT', z); chunk('IEND', new Uint8Array(0));
  return out.subarray(0, o);
}

/** Decode non-interlaced 8-bit PNG (gray, gray+alpha, RGB, RGBA, palette) exactly, un-premultiplied. null if unsupported. */
export async function decodePNG(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 33 || dv.getUint32(0) !== 0x89504e47) return null;
  let o = 8, w = 0, h = 0, depth = 0, ct = 0, inter = 0, plte = null, trns = null; const idat = [];
  while (o + 8 <= bytes.length) {
    const len = dv.getUint32(o), type = String.fromCharCode(...bytes.subarray(o + 4, o + 8)), d = bytes.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') { w = dv.getUint32(o + 8); h = dv.getUint32(o + 12); depth = d[8]; ct = d[9]; inter = d[12]; }
    else if (type === 'PLTE') plte = d; else if (type === 'tRNS') trns = d; else if (type === 'IDAT') idat.push(d); else if (type === 'IEND') break;
    o += 12 + len;
  }
  if (depth !== 8 || inter !== 0 || ![0, 2, 3, 4, 6].includes(ct) || ct === 3 && !plte) return null;
  const tot = idat.reduce((s, c) => s + c.length, 0), comp = new Uint8Array(tot); let p = 0; for (const c of idat) { comp.set(c, p); p += c.length; }
  const raw = await streamBytes(new DecompressionStream('deflate'), comp);
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct], stride = w * ch, px = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), dst = px.subarray(y * stride, (y + 1) * stride), up = y ? px.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? dst[i - ch] : 0, b = up ? up[i] : 0, c = up && i >= ch ? up[i - ch] : 0;
      dst[i] = (src[i] + (f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : paeth(a, b, c))) & 255;
    }
  }
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    let r, g, b, a = 255;
    if (ct === 6) { r = px[i * 4]; g = px[i * 4 + 1]; b = px[i * 4 + 2]; a = px[i * 4 + 3]; }
    else if (ct === 2) { r = px[i * 3]; g = px[i * 3 + 1]; b = px[i * 3 + 2]; }
    else if (ct === 0) { r = g = b = px[i]; }
    else if (ct === 4) { r = g = b = px[i * 2]; a = px[i * 2 + 1]; }
    else { const k = px[i]; r = plte[k * 3]; g = plte[k * 3 + 1]; b = plte[k * 3 + 2]; a = trns && k < trns.length ? trns[k] : 255; }
    out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = a;
  }
  return { data: out, w, h };
}
