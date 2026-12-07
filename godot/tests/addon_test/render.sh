#!/usr/bin/env bash
# usage: render.sh <package> <outdir> [godot]   (xvfb + software OpenGL; screenshots only, not a performance measurement)
set -euo pipefail
PKG=$(realpath "$1"); OUT=$(realpath "$2"); GODOT=${3:-godot}; HERE=$(cd "$(dirname "$0")" && pwd)
W=$(mktemp -d); cp -r "$HERE"/. "$W"/; mkdir -p "$W/addons"; cp -r "$HERE/../../addons/touch_character" "$W/addons/"
PKG="$PKG" OUT="$OUT" HOME="$W/home" timeout 100 "$GODOT" --headless --path "$W" --import >/dev/null 2>&1 || true
PKG="$PKG" OUT="$OUT" HOME="$W/home" LIBGL_ALWAYS_SOFTWARE=1 timeout 150 xvfb-run -a -s "-screen 0 800x900x24" "$GODOT" --rendering-driver opengl3 --rendering-method gl_compatibility --path "$W" -s render.gd
