#!/usr/bin/env bash
# usage: run.sh <package.touchcharacter> [godot-binary]   (headless; needs no GPU)
set -euo pipefail
PKG=$(realpath "$1"); GODOT=${2:-godot}; HERE=$(cd "$(dirname "$0")" && pwd)
W=$(mktemp -d); cp -r "$HERE"/. "$W"/; mkdir -p "$W/addons"; cp -r "$HERE/../../addons/touch_character" "$W/addons/"
PKG="$PKG" HOME="$W/home" timeout 100 "$GODOT" --headless --path "$W" --import >/dev/null 2>&1 || true
PKG="$PKG" HOME="$W/home" timeout 100 "$GODOT" --headless --path "$W" -s t.gd
