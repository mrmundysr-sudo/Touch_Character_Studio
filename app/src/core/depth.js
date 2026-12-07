// Depth Anything V2 Small (Apache-2.0) via ONNX Runtime Web.  depthFn(rgbUint8, h, w) -> Float32 (h*w), larger = nearer.
import * as I from './imgops.js';
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
export function makeDepthFn(ort, session) {
  return async (rgb, h, w) => {
    const S = 518, r = I.resizeU8(rgb, h, w, 3, S, S, 'cubic'), x = new Float32Array(3 * S * S);
    for (let i = 0; i < S * S; i++) for (let c = 0; c < 3; c++) x[c * S * S + i] = (r[i * 3 + c] / 255 - MEAN[c]) / STD[c];
    const feeds = { [session.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, S, S]) };
    const out = await session.run(feeds); const t = out[session.outputNames[0]];
    const d = I.resizeF32(t.data, S, S, h, w, 'cubic'); t.dispose?.(); return d;
  };
}
