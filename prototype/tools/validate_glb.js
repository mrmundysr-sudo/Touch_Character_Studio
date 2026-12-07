// Khronos glTF-Validator wrapper.  Usage: node validate_glb.js a.glb [b.glb ...]   (npm i gltf-validator)
const v = require('gltf-validator'), fs = require('fs');
(async () => {
  let bad = 0;
  for (const f of process.argv.slice(2)) {
    const r = await v.validateBytes(new Uint8Array(fs.readFileSync(f)), { maxIssues: 100 });
    const i = r.issues;
    console.log(`${f}: errors=${i.numErrors} warnings=${i.numWarnings} infos=${i.numInfos} tris=${r.info.totalTriangleCount} verts=${r.info.totalVertexCount} materials=${r.info.materialCount} textures=${r.info.maxTextures ?? ''}`);
    i.messages.filter(m => m.severity < 2).slice(0, 10).forEach(m => console.log('  ', m.severity === 0 ? 'ERROR' : 'WARN', m.code, m.message, m.pointer));
    if (i.numErrors) bad++;
  }
  process.exit(bad ? 1 : 0);
})();
