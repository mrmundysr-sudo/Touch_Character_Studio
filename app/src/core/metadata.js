// Versioned character metadata (asset.extras.touch).  Spec: docs/CHARACTER_FORMAT.md
//
// Rules (so old characters keep working and new fields can be added):
//   * `schema`/`version.major` changes only for breaking changes; `version.minor` for additive ones.
//   * Readers MUST ignore unknown fields.  Writers MUST NOT remove fields a reader of the same major relies on.
//   * `features.required` lists capabilities a reader must understand to *animate* the character correctly.
//     Unknown required features => show the base poses, warn the user.  The GLB itself always renders anywhere.
//   * Files without `schema` are legacy (Phase 1 / 1B) and are upgraded in memory by readMetadata(); never rewritten
//     unless the user re-exports.
export const SCHEMA = 'touch-character';
export const SCHEMA_VERSION = { major: 2, minor: 0 };
export const APP_VERSION = '0.2.0';
export const EXPRESSIONS = ['01_Confident_Neutral', '02_Thinking', '03_Surprised', '04_Victorious', '05_Frustrated'];
export const POSE_META = {
  '01_Confident_Neutral': { label: 'Confident', semantic: 'neutral' }, '02_Thinking': { label: 'Thinking', semantic: 'thinking' },
  '03_Surprised': { label: 'Surprised', semantic: 'surprised' }, '04_Victorious': { label: 'Victorious', semantic: 'victorious' },
  '05_Frustrated': { label: 'Frustrated', semantic: 'frustrated' },
};
export const VIEW = { recommended_limit_deg: 35, advanced_limit_deg: 80, quality_target_deg: 60 };

/** Known feature ids.  Everything beyond 'poses' is reserved for future phases (see docs/FUTURE_CAPABILITIES.md). */
export const FEATURES = {
  poses: 'Whole-body pose variants swapped at runtime (implemented)',
  morph_expressions: 'Face morph targets (photo path; brows/eyelids)',
  layered_relief: 'Foreground relief + inpainted behind layer (implemented)',
  parts: 'Separately articulated parts such as arms/hands as extra layers (reserved)',
  rig: 'Skeletal rig: glTF skin + joints (reserved)',
  attachments: 'Named attachment points as empty glTF nodes (reserved)',
  actions: 'Standard reusable actions as glTF animations (reserved)',
};
export const SUPPORTED_FEATURES = ['poses', 'morph_expressions', 'layered_relief'];

export function buildMetadata({ kind, models = {}, pipeline = {}, poses = EXPRESSIONS, extra = {} }) {
  return {
    schema: SCHEMA, version: { ...SCHEMA_VERSION },
    generator: { app: 'Touch Character Studio', app_version: APP_VERSION, pipeline: kind === 'strip' ? 'strip-relief/2' : 'photo-relief/2', models, ...pipeline },
    source: { kind },
    poses: kind === 'strip' ? poses.map(id => ({ id, node: id, ...(POSE_META[id] || {}) })) : [],
    frame: { unit: 'panel_height', up: '+Y', forward: '+Z', note: 'All poses share one frame (1.0 unit = panel height) so swapping poses never shifts the character.' },
    layers: kind === 'strip' ? { per_pose: ['behind (alphaMode MASK, drawn first, optional)', 'front (alphaMode BLEND)'] } : { per_pose: ['front (alphaMode BLEND)'] },
    render: { unlit: true, camera_hint: { near: 0.5, far: 12 }, note: 'Layers are ~0.004 apart: use a tight near/far range.' },
    view: { ...VIEW },
    transition: { style: 'hold_swap_with_squash', ms: 180, note: 'No crossfade (avoids ghosting).' },
    features: { used: kind === 'strip' ? ['poses', 'layered_relief'] : ['morph_expressions', 'layered_relief'], required: [] },
    // reserved for later phases; present so readers can rely on the keys existing in v2.x files
    parts: [], rig: null, attachments: [], actions: [],
    ...extra,
  };
}

/** Read metadata from a parsed glTF JSON. Returns a normalised object plus {legacy, warnings}. Never throws. */
export function readMetadata(gltfJson) {
  const warnings = []; const ex = gltfJson?.asset?.extras?.touch;
  const nodes = gltfJson?.nodes || [];
  const poseNodes = nodes.map(n => n.name).filter(n => /^\d\d_/.test(n || ''));
  let meta;
  if (ex && ex.schema === SCHEMA) {
    meta = JSON.parse(JSON.stringify(ex)); meta.legacy = false;
    if ((meta.version?.major || 0) > SCHEMA_VERSION.major) warnings.push(`Character was made with a newer format (v${meta.version.major}.${meta.version.minor}); showing the basic poses only.`);
    const unknown = (meta.features?.required || []).filter(f => !SUPPORTED_FEATURES.includes(f));
    if (unknown.length) warnings.push(`Needs features this app does not support yet: ${unknown.join(', ')}. Showing the basic poses.`);
  } else {
    // Legacy: Phase 1B (extras.touch without schema) or Phase 1 (no extras; pose nodes or morph targets)
    const kind = poseNodes.length > 1 ? 'strip' : 'photo';
    const lim = ex?.recommended_view_limit_deg ?? 35;
    meta = buildMetadata({ kind, poses: poseNodes.length ? poseNodes : EXPRESSIONS, pipeline: { upgraded_from: ex && ex.kind !== 'pose_variants' ? 'touch-1b' : 'touch-1' } });
    meta.view.recommended_limit_deg = lim; meta.legacy = true;
    if (ex?.transition_hint?.ms) meta.transition.ms = ex.transition_hint.ms;
    if (ex?.camera_hint) meta.render.camera_hint = { near: ex.camera_hint.near, far: ex.camera_hint.far };
    warnings.push('Older character: opened with default settings (nothing is changed unless you export again).');
  }
  meta.warnings = warnings; return meta;
}
