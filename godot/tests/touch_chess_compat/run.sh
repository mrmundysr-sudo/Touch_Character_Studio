#!/usr/bin/env bash
# Verifies that Touch Chess's REAL Characters.import_package accepts a Studio package.
# usage: run.sh <path/to/Touch_Chess/scripts/core/characters.gd> <package.touchcharacter> [godot-binary]
# Touch Chess code is copied into a throw-away dir and is never modified. Store/Settings are minimal stand-ins
# (write_atomic/read_json are copied verbatim from Touch Chess's store.gd).
set -euo pipefail
CH=$(realpath "$1"); PKG=$(realpath "$2"); GODOT=${3:-godot}; HERE=$(cd "$(dirname "$0")" && pwd)
W=$(mktemp -d); cp -r "$HERE"/. "$W"/; cp "$CH" "$W/core/characters.gd"
PKG="$PKG" HOME="$W/home" timeout 120 "$GODOT" --headless --path "$W" -s t.gd
