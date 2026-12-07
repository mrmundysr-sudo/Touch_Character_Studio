extends Node
func write_atomic(path: String, text: String) -> bool:
	var tmp := path + ".tmp"
	var f := FileAccess.open(tmp, FileAccess.WRITE)
	if f == null: return false
	f.store_string(text)
	f.flush()
	f.close()
	# verify what we wrote is complete before replacing
	var check := FileAccess.get_file_as_string(tmp)
	if check != text: return false
	if FileAccess.file_exists(path):
		DirAccess.copy_absolute(path, path + ".bak")
	var d := DirAccess.open(path.get_base_dir())
	if d == null: return false
	if FileAccess.file_exists(path):
		d.remove(path.get_file())
	return d.rename(tmp.get_file(), path.get_file()) == OK

func read_json(path: String):
	for p in [path, path + ".bak", path + ".tmp"]:
		if FileAccess.file_exists(p):
			var j = JSON.parse_string(FileAccess.get_file_as_string(p))
			if j != null: return j
	return null

func read_json_res(p): return null
