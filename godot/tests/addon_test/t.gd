extends SceneTree
var fails := 0
func ok(c: bool, m: String) -> void:
	print(("ok   " if c else "FAIL ") + m)
	if not c: fails += 1

func make_zip(path: String, files: Dictionary) -> void:
	var z := ZIPPacker.new(); z.open(path)
	for k in files: z.start_file(k); z.write_file(files[k]); z.close_file()
	z.close()

func _initialize() -> void:
	var pkg := OS.get_environment("PKG")
	var root := "user://tc_test_root"
	var r := TouchCharacterPackage.inspect(pkg)
	ok(r["ok"] and r["has_model"] and not r["legacy_v1"], "valid Studio package inspects OK, with model (%s)" % r["error"])
	ok(r["info"].get("format", "") == "touch-character-package" and int(r["info"]["version"]["major"]) == 1, "touchchar.json format/version read")
	var ins := TouchCharacterPackage.install(pkg, root)
	ok(ins["ok"], "install ok -> %s" % ins["dir"])
	var ins2 := TouchCharacterPackage.install(pkg, root)
	ok(ins2["ok"] and ins2["id"] != ins["id"], "installing again gives a unique id (%s vs %s)" % [ins["id"], ins2["id"]])
	ok(TouchCharacterPackage.list_installed(root).size() == 2, "list_installed sees 2")
	var c := TouchCharacter.load_dir(ins["dir"])
	ok(c != null and c.display_name == "Studio Test", "TouchCharacter loads, name=%s" % (c.display_name if c else "-"))
	for e in TouchCharacterPackage.EXPRESSIONS:
		var t := c.get_texture(e)
		ok(t != null and t.get_width() == 480 and t.get_height() == 800, "2D texture %s 480x800" % e)
	ok(c.get_texture("nonsense") == c.get_texture("confident"), "unknown expression falls back to confident")
	# 3D model
	var m := c.instantiate_model()
	ok(m != null, "GLB loads through GLTFDocument")
	if m:
		root_node(m)
		ok(m.poses.size() == 5, "5 poses found: %s" % [m.pose_names()])
		for e in TouchCharacterPackage.EXPRESSIONS:
			m.set_pose(e, false)
			var vis := 0
			for k in m.poses: if (m.poses[k] as Node3D).visible: vis += 1
			ok(vis == 1 and (m.poses[e] as Node3D).visible, "pose %s: exactly that pose visible" % e)
		var bb := m.visible_aabb()
		ok(bb.size.y > 0.8 and bb.size.y < 1.3 and bb.size.z < 0.5, "character is about 1 unit tall, relief shallow: size=%s" % bb.size)
		var n_alpha := 0; var n_mask := 0; var unshaded := true
		for mi in m._meshes(m.poses["confident"]):
			for i in mi.mesh.get_surface_count():
				var mat: BaseMaterial3D = mi.mesh.surface_get_material(i)
				print('   surface transparency=', mat.transparency, ' alpha_scissor=', mat.alpha_scissor_threshold)
				if mat.transparency == BaseMaterial3D.TRANSPARENCY_ALPHA or mat.transparency == BaseMaterial3D.TRANSPARENCY_ALPHA_DEPTH_PRE_PASS: n_alpha += 1
				else: n_mask += 1
				if mat.shading_mode != BaseMaterial3D.SHADING_MODE_UNSHADED: unshaded = false
		ok(n_alpha >= 1 and n_mask >= 1 and unshaded, "front layer BLEND (%d), behind layer MASK-like (%d), unshaded" % [n_alpha, n_mask])
		m.set_pose("victorious", true)
		ok(m.current == "victorious", "animated pose switch updates current")
		m.free()
	# bad packages
	var good_png := Image.create(480, 800, false, Image.FORMAT_RGBA8).save_png_to_buffer()
	var base := {}
	for e in TouchCharacterPackage.EXPRESSIONS: base[e + ".png"] = good_png
	var info := {"format": "touch-character-package", "version": {"major": 1, "minor": 0}, "id": "x", "name": "X", "model": {}, "features": {"required": []}}
	var tmp := "user://bad_%s.touchcharacter"
	var cases := {
		"newer_major": func(): var i := info.duplicate(true); i["version"]["major"] = 2; var f := base.duplicate(); f["touchchar.json"] = JSON.stringify(i).to_utf8_buffer(); return f,
		"required_feature": func(): var i := info.duplicate(true); i["features"]["required"] = ["rig"]; var f := base.duplicate(); f["touchchar.json"] = JSON.stringify(i).to_utf8_buffer(); return f,
		"missing_frame": func(): var f := base.duplicate(); f.erase("surprised.png"); f["touchchar.json"] = JSON.stringify(info).to_utf8_buffer(); return f,
		"corrupt_png": func(): var f := base.duplicate(); f["thinking.png"] = PackedByteArray([1, 2, 3, 4]); f["touchchar.json"] = JSON.stringify(info).to_utf8_buffer(); return f,
		"glb_checksum": func(): var i := info.duplicate(true); i["model"] = {"file": "character.glb", "sha256": "00"}; var f := base.duplicate(); f["touchchar.json"] = JSON.stringify(i).to_utf8_buffer(); f["character.glb"] = PackedByteArray([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]); return f,
		"no_manifest": func(): return base.duplicate(),
	}
	for k in cases:
		make_zip(tmp % k, cases[k].call())
		var rr := TouchCharacterPackage.inspect(tmp % k)
		ok(not rr["ok"], "rejects %s -> %s" % [k, rr["error"]])
	var notzip := FileAccess.open("user://notzip.touchcharacter", FileAccess.WRITE); notzip.store_string("hello"); notzip.close()
	ok(not TouchCharacterPackage.inspect("user://notzip.touchcharacter")["ok"], "rejects a non-ZIP file")
	# Touch Chess v1-only package -> accepted as 2D-only
	var f1 := base.duplicate(); f1["manifest.json"] = JSON.stringify({"version": 1, "id": "old", "name": "Old", "expressions": {"confident": "confident.png"}}).to_utf8_buffer()
	make_zip("user://v1.touchcharacter", f1)
	var r1 := TouchCharacterPackage.inspect("user://v1.touchcharacter")
	ok(r1["ok"] and r1["legacy_v1"] and not r1["has_model"], "Touch Chess v1-only package accepted as 2D-only")
	print("RESULT: %s" % ("PASS" if fails == 0 else "%d FAILED" % fails))
	quit(0 if fails == 0 else 1)

func root_node(m: Node) -> void:
	root.add_child(m)
