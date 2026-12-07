extends SceneTree
# Renders each pose of the package's 3D model (and a 30-degree side view) to PNG files. Needs a display (xvfb) + GL.
func _initialize() -> void:
	var pkg := OS.get_environment("PKG"); var out := OS.get_environment("OUT")
	var ins := TouchCharacterPackage.install(pkg, "user://render_root")
	var c := TouchCharacter.load_dir(ins["dir"]); var m := c.instantiate_model()
	var vp := SubViewport.new(); vp.size = Vector2i(480, 800); vp.transparent_bg = false; vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	root.add_child(vp)
	var env := WorldEnvironment.new(); var e := Environment.new(); e.background_mode = Environment.BG_COLOR; e.background_color = Color("#e8d9bb"); env.environment = e; vp.add_child(env)
	var cam := Camera3D.new(); cam.projection = Camera3D.PROJECTION_PERSPECTIVE; cam.fov = 20; cam.near = 0.5; cam.far = 12; vp.add_child(cam)
	cam.position = Vector3(0, 0, 5.2); cam.look_at(Vector3(0, 0, 0))
	vp.add_child(m)
	var seq := [["confident", 0.0], ["thinking", 0.0], ["surprised", 0.0], ["victorious", 0.0], ["frustrated", 0.0], ["confident", 30.0], ["confident", -30.0]]
	var i := 0
	for s in seq:
		m.set_pose(s[0], false); m.rotation_degrees.y = s[1]
		await process_frame; await process_frame; await process_frame
		var img := vp.get_texture().get_image()
		img.save_png("%s/pose_%d_%s_%d.png" % [out, i, s[0], int(s[1])]); i += 1
	quit(0)
