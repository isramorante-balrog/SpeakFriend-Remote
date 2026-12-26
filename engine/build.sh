#!/usr/bin/env bash
# Builds the RDP engine: Devolutions IronRDP compiled to WebAssembly. The result is committed in engine/ironrdp,
# so this is needed only to move to a newer IronRDP. Needs git, rustup and wasm-bindgen 0.2.129
# (cargo install wasm-bindgen-cli --version 0.2.129 --locked).
set -euo pipefail
REV=10222b64064bcb46bfbb3357a1b23e01885a151a
here=$(cd "$(dirname "$0")" && pwd)
work=${1:-$(mktemp -d)}
if [ ! -d "$work/.git" ]; then
  git init -q "$work"
  git -C "$work" fetch -q --depth 1 https://github.com/Devolutions/IronRDP "$REV"
  git -C "$work" checkout -q FETCH_HEAD
  git -C "$work" apply "$here/ironrdp.patch"
fi
cd "$work"
rustup target add wasm32-unknown-unknown
CARGO_PROFILE_RELEASE_LTO=true CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 CARGO_PROFILE_RELEASE_STRIP=debuginfo \
  cargo build --locked -p ironrdp-web --release --target wasm32-unknown-unknown
wasm-bindgen target/wasm32-unknown-unknown/release/ironrdp_web.wasm --target web --out-dir "$here/ironrdp" --out-name ironrdp --remove-name-section --remove-producers-section
cp LICENSE-MIT LICENSE-APACHE "$here/ironrdp/"
cargo tree --locked -p ironrdp-web --target wasm32-unknown-unknown -e normal --prefix none --format '{p}: {l}' \
  | sed -E 's/ \(.*\):/:/; s/ \(\*\)$//' | sort -u > "$here/ironrdp/CRATES"
echo "$REV" > "$here/ironrdp/REVISION"
ls -l "$here/ironrdp"
