class_name TouchCharacterModel
extends Node3D
## Runtime loader for a Touch Character GLB (2.5D layered relief). Loads with Godot's GLTFDocument,
## keeps one pose visible at a time and swaps poses with a short squash transition (no crossfade).
## Character height is 1.0 unit; the character stands with its feet near y = -0.5.
## Photo-made characters have one pose with face morphs; they show as a single pose here.

signal pose_changed(expression: String)

const EXPR_BY_PREFIX := {"01": "confident", "02": "thinking", "03": "surprised", "04": "victorious", "05": "frustrated"}

var current := ""
var transition_ms := 180
var poses := {}              # expression -> Node3D
var view_limit_deg := 35.0   # recommended horizontal viewing range (side views beyond this show hidden-side smearing)
var _root: Node3D
var _tween: Tween

func load_glb_file(path: String, info: Dictionary = {}) -> bool:
	return load_glb_bytes(FileAccess.get_file_as_bytes(path), info)

func load_glb_bytes(bytes: PackedByteArray, info: Dictionary = {}) -> bool:
	if bytes.size() < 20: return false
	var doc := GLTFDocument.new()
	var st := GLTFState.new()
	if doc.append_from_buffer(bytes, "", st) != OK: return false
	var scene := doc.generate_scene(st)
	if scene == null: return false
	if _root: _root.queue_free()
	_root = Node3D.new(); _root.name = "Character"; add_child(_root)
	_root.add_child(scene)
	poses.clear()
	for n in scene.get_children():
		var nm := String(n.name)
		if nm.length() > 2 and EXPR_BY_PREFIX.has(nm.substr(0, 2)) and n is Node3D:
			poses[EXPR_BY_PREFIX[nm.substr(0, 2)]] = n
	if poses.is_empty():     # photo characters / unknown layouts: the whole scene is the single pose
		poses["confident"] = scene
	view_limit_deg = float(info.get("model", {}).get("view_limit_deg", 35.0))
	for n in poses.values(): _prepare(n)
	set_pose("confident", false)
	return true

## Materials: GLB already carries unlit + alphaMode MASK (behind layer) / BLEND (front layer).
## Make sure drawing order is stable: behind layer first, then front.
func _prepare(node: Node) -> void:
	if node is MeshInstance3D:
		var mi: MeshInstance3D = node
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		if mi.mesh:
			for i in mi.mesh.get_surface_count():
				var mat := mi.mesh.surface_get_material(i)
				if mat is BaseMaterial3D:
					var b: BaseMaterial3D = mat
					b.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
					b.cull_mode = BaseMaterial3D.CULL_DISABLED
					b.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
					b.render_priority = 1 if b.transparency == BaseMaterial3D.TRANSPARENCY_ALPHA else 0
	for c in node.get_children():
		_prepare(c)

func has_pose(expression: String) -> bool:
	return poses.has(expression)

func pose_names() -> PackedStringArray:
	return PackedStringArray(poses.keys())

## Shows the pose. Unknown expressions fall back to "confident". animate=true plays a 180 ms squash/stretch.
func set_pose(expression: String, animate: bool = true) -> void:
	if not poses.has(expression): expression = "confident"
	if not poses.has(expression) or expression == current and not animate: return
	var prev := current
	if _tween and _tween.is_valid(): _tween.kill()
	for k in poses: (poses[k] as Node3D).visible = (k == expression)
	current = expression
	if animate and prev != "" and prev != expression and is_inside_tree():
		var nd: Node3D = _root
		nd.scale = Vector3(1.04, 0.94, 1.0)
		_tween = create_tween().set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
		_tween.tween_property(nd, "scale", Vector3.ONE, transition_ms / 1000.0)
	else:
		_root.scale = Vector3.ONE
	pose_changed.emit(expression)

## Axis-aligned bounds of the visible pose in this node's local space.
func visible_aabb() -> AABB:
	var out := AABB(); var first := true
	if not poses.has(current): return out
	for mi in _meshes(poses[current]):
		var a: AABB = mi.get_aabb(); a = mi.transform * a
		out = a if first else out.merge(a); first = false
	return out

func _meshes(n: Node) -> Array:
	var r := []
	if n is MeshInstance3D: r.append(n)
	for c in n.get_children(): r.append_array(_meshes(c))
	return r
