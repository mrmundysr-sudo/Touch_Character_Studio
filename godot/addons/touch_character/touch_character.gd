class_name TouchCharacter
extends RefCounted
## An installed Touch Character: 2D frames (every game) and, when present, the 3D model.
##   var c := TouchCharacter.load_dir("user://touch_characters/my-id")
##   sprite.texture = c.get_texture("thinking")        # 2D, works in any 2D game
##   var model := c.instantiate_model()                 # Node3D with pose switching (or null)

var id := ""
var display_name := ""
var dir := ""
var info := {}
var _tex := {}

static func load_dir(p_dir: String) -> TouchCharacter:
	var c := TouchCharacter.new()
	c.dir = p_dir; c.id = p_dir.get_file()
	for fname in ["touchchar.json", "manifest.json"]:
		var path := "%s/%s" % [p_dir, fname]
		if FileAccess.file_exists(path):
			var j = JSON.parse_string(FileAccess.get_file_as_string(path))
			if j is Dictionary: c.info = j; c.display_name = str(j.get("name", c.id)); break
	if not FileAccess.file_exists(p_dir + "/confident.png"): return null
	return c

## 480x800 RGBA frame for the expression (unknown names fall back to "confident").
func get_texture(expression: String) -> Texture2D:
	if not (expression in TouchCharacterPackage.EXPRESSIONS): expression = "confident"
	if _tex.has(expression): return _tex[expression]
	var im := Image.load_from_file("%s/%s.png" % [dir, expression])
	if im == null: return null
	var t := ImageTexture.create_from_image(im)
	_tex[expression] = t
	return t

func has_model() -> bool:
	return FileAccess.file_exists(dir + "/character.glb")

## Returns a TouchCharacterModel (Node3D) or null when the package has no model or it fails to load.
func instantiate_model() -> TouchCharacterModel:
	if not has_model(): return null
	var m := TouchCharacterModel.new()
	if not m.load_glb_file(dir + "/character.glb", info): m.free(); return null
	return m
