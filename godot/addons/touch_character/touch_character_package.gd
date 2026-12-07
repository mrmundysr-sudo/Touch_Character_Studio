class_name TouchCharacterPackage
extends RefCounted
## Reads, validates and installs Touch Character packages (.touchcharacter, ZIP).
## Spec: docs/TOUCH_PACKAGE_FORMAT.md in the Touch Character Studio repository.
## Nothing here executes package content: only known file names are read, sizes are bounded, no scripts.

const FORMAT := "touch-character-package"
const SUPPORTED_MAJOR := 1
const EXPRESSIONS := ["confident", "thinking", "surprised", "victorious", "frustrated"]
const MAX_PNG := 12 * 1024 * 1024
const MAX_GLB := 96 * 1024 * 1024
const MAX_JSON := 256 * 1024
const DEFAULT_ROOT := "user://touch_characters"

## Validates a package without installing it. Returns {ok, error, info, has_model, legacy_v1}.
## Packages that only have the Touch Chess v1 manifest (no touchchar.json) are accepted as 2D-only.
static func inspect(path: String) -> Dictionary:
	var z := ZIPReader.new()
	if z.open(path) != OK: return _fail("Not a readable ZIP file.")
	var files := z.get_files()
	var res := {"ok": false, "error": "", "info": {}, "has_model": false, "legacy_v1": false}
	var info := {}
	if "touchchar.json" in files:
		var b := z.read_file("touchchar.json")
		if b.size() > MAX_JSON: z.close(); return _fail("touchchar.json too large.")
		var j = JSON.parse_string(b.get_string_from_utf8())
		if not (j is Dictionary) or j.get("format", "") != FORMAT: z.close(); return _fail("touchchar.json is not a Touch Character manifest.")
		var major: int = int(j.get("version", {}).get("major", 0))
		if major != SUPPORTED_MAJOR: z.close(); return _fail("Package format v%d is not supported (this reader supports v%d)." % [major, SUPPORTED_MAJOR])
		var req: Array = j.get("features", {}).get("required", [])
		if not req.is_empty(): z.close(); return _fail("Package requires unsupported features: %s" % ", ".join(req))
		info = j
	elif "manifest.json" in files:
		var b := z.read_file("manifest.json")
		var m = JSON.parse_string(b.get_string_from_utf8()) if b.size() <= MAX_JSON else null
		if not (m is Dictionary) or not m.has("expressions"): z.close(); return _fail("manifest.json is not a character manifest.")
		info = {"format": FORMAT, "version": {"major": 1, "minor": 0}, "id": str(m.get("id", "")), "name": str(m.get("name", "Character")), "model": {}}
		res["legacy_v1"] = true
	else:
		z.close(); return _fail("No manifest found.")
	for e in EXPRESSIONS:
		var f: String = e + ".png"
		if not (f in files): z.close(); return _fail("Missing frame %s." % f)
		var png := z.read_file(f)
		if png.size() > MAX_PNG: z.close(); return _fail("Frame %s is too large." % f)
		var im := Image.new()
		if im.load_png_from_buffer(png) != OK: z.close(); return _fail("Frame %s is not a valid PNG." % f)
	var has_model: bool = "character.glb" in files and info.get("model", {}).has("file")
	if has_model:
		var g := z.read_file("character.glb")
		if g.size() > MAX_GLB or g.size() < 20: has_model = false
		else:
			var want: String = str(info["model"].get("sha256", ""))
			if want != "" and _sha256(g) != want: z.close(); return _fail("character.glb does not match its checksum.")
	z.close()
	res["ok"] = true; res["info"] = info; res["has_model"] = has_model
	return res

## Copies a validated package into root/<id>/ (id is made safe and unique). Returns {ok, error, id, dir}.
static func install(path: String, root: String = DEFAULT_ROOT) -> Dictionary:
	var r := inspect(path)
	if not r["ok"]: return {"ok": false, "error": r["error"], "id": "", "dir": ""}
	var raw_id: String = str(r["info"].get("id", "")).to_lower()
	var id := _safe_id(raw_id)
	if id == "": id = "c%d" % Time.get_unix_time_from_system()
	var dir := "%s/%s" % [root, id]
	var n := 2
	while DirAccess.dir_exists_absolute(dir):
		dir = "%s/%s-%d" % [root, id, n]; n += 1
	DirAccess.make_dir_recursive_absolute(dir)
	var z := ZIPReader.new()
	if z.open(path) != OK: return {"ok": false, "error": "Cannot reopen package.", "id": "", "dir": ""}
	var wanted := ["manifest.json", "touchchar.json", "character.glb"]
	for e in EXPRESSIONS: wanted.append(e + ".png")
	for f in z.get_files():
		if not (f in wanted): continue
		var fa := FileAccess.open("%s/%s" % [dir, f], FileAccess.WRITE)
		if fa == null: z.close(); return {"ok": false, "error": "Cannot write to %s." % dir, "id": "", "dir": ""}
		fa.store_buffer(z.read_file(f)); fa.close()
	z.close()
	return {"ok": true, "error": "", "id": dir.get_file(), "dir": dir}

## Lists installed character ids under root.
static func list_installed(root: String = DEFAULT_ROOT) -> PackedStringArray:
	var out := PackedStringArray()
	var d := DirAccess.open(root)
	if d == null: return out
	for s in d.get_directories():
		if FileAccess.file_exists("%s/%s/confident.png" % [root, s]): out.append(s)
	return out

static func _fail(msg: String) -> Dictionary:
	return {"ok": false, "error": msg, "info": {}, "has_model": false, "legacy_v1": false}

static func _safe_id(s: String) -> String:
	var out := ""
	for c in s:
		if (c >= "a" and c <= "z") or (c >= "0" and c <= "9") or c == "-" or c == "_": out += c
	return out.substr(0, 48)

static func _sha256(b: PackedByteArray) -> String:
	var h := HashingContext.new(); h.start(HashingContext.HASH_SHA256); h.update(b)
	return h.finish().hex_encode()
