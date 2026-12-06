#!/bin/sh
# Rebuilds the apps/ tools from the versions pinned below.
# Needs node, npm and git. Each folder gets UPSTREAM-LICENSE.txt and UPSTREAM-SOURCE.txt.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
WORK=${WORK:-$(mktemp -d)}
cd "$WORK"
npm init -y >/dev/null
npm i -s --ignore-scripts vscode-web@1.91.1

# Photos: gallery and editor are ours (apps/foto/), no outside tool

# Music: uses no outside tool (apps/musica is InkDOS Hub's)

# Video: the player and editor (apps/video/cortar/) are ours; only ffmpeg.wasm comes from outside
mkdir -p vdeps && (cd vdeps && npm init -y >/dev/null && npm i -s --ignore-scripts @ffmpeg/core@0.12.5)
mkdir -p "$ROOT/apps/video/cortar/ffmpeg-core"
cp vdeps/node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.js vdeps/node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.wasm "$ROOT/apps/video/cortar/ffmpeg-core/"

# Code: VS Code for the web, unmodified (without .map files)
rm -rf "$ROOT/apps/codigo/vscode"; mkdir -p "$ROOT/apps/codigo/vscode"
D=node_modules/vscode-web/dist
cp -r $D/out $D/node_modules $D/extensions $D/code-192.png $D/favicon.ico "$ROOT/apps/codigo/vscode/"
find "$ROOT/apps/codigo/vscode" -name "*.map" -delete
echo "OK"
