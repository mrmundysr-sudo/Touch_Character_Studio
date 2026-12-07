extends SceneTree
func _initialize():
	var path := OS.get_environment("PKG")
	var id: String = root.get_node("Characters").import_package(path)
	print("IMPORT id=", id)
	var C = root.get_node("Characters")
	var ok := id != ""
	if ok:
		print("name=", C.display_name(id))
		for e in C.EXPR:
			var t: Texture2D = C.get_texture(id, e)
			var im := t.get_image()
			print(e, " ", im.get_width(), "x", im.get_height(), " fmt=", im.get_format(), " alpha=", im.detect_alpha())
	quit(0 if ok else 1)
