#!/bin/sh
# Fetch the release binaries of Biome, Deno and Chrome's headless shell into .bin/, pinned by version and
# SHA-256 per platform. The checksum is verified before the file is made
# executable. Re-running is cheap: a binary whose stamp matches is kept.
#
#   scripts/tools.sh fetch   download and verify what is missing or outdated
#   scripts/tools.sh pins    print the pins (go-task compares them with the stamp)
#
# Updating a pin: take the version and the "sha256:" digest of each asset from
# the GitHub release (gh api repos/OWNER/REPO/releases/tags/TAG --jq
# '.assets[] | .name + " " + .digest'), cross-check with the project's own
# checksum file where there is one (Deno: *.zip.sha256sum), read the release
# notes, then run `go-task tools`.
# Chrome headless shell (browser tests): version from Chrome for Testing
# (https://googlechromelabs.github.io/chrome-for-testing/, channel Stable,
# downloads "chrome-headless-shell"); Google publishes no SHA-256, so compute it
# from the download and cross-check the MD5 in the storage's x-goog-hash header.
set -eu

BIOME_VERSION=2.6.10
BIOME_SHA256_linux_x64=9a81ccc455f1705939cd3220f8b5bc77cd726e2ab81cb7e9e60ecf1b1421bfc6
BIOME_SHA256_darwin_arm64=2021b7210f3c6325b815ad53b2dbc6a51cad3938780968b938e992039abe24a4

DENO_VERSION=2.9.8
DENO_SHA256_linux_x64=e890975bc2549807bbcc0b584ffafda72cc7c93349dd99c80483dd784f6c4609
DENO_SHA256_darwin_arm64=9f0bf660393da2eaff044cdc7444cb08c73f235849b61d224d825a194ce7c98e

CHS_VERSION=159.0.8154.59
CHS_SHA256_linux_x64=175781202ddace36fc99c5f7ea3d610bb43a6e0bebe318ac61fd4480b0d3f693
CHS_SHA256_darwin_arm64=ecc6d4de24a3b0319fd1c6b7c284d05c6798ce4649c4b74a7d657fd6ad1b4c3b

cd "$(dirname "$0")/.."
BIN=.bin

pins() {
  echo "biome $BIOME_VERSION"
  echo "deno $DENO_VERSION"
  echo "chs $CHS_VERSION"
}

platform() {
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64) echo linux_x64 ;;
    Darwin-arm64) echo darwin_arm64 ;;
    *) echo "tools.sh: unsupported platform $(uname -s)-$(uname -m)" >&2; exit 1 ;;
  esac
}

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

# download URL FILE SHA256: fetch into FILE.part, verify, then rename.
download() {
  curl -fsSL --retry 2 -o "$2.part" "$1"
  got=$(sha256 "$2.part")
  if [ "$got" != "$3" ]; then
    rm -f "$2.part"
    echo "tools.sh: checksum mismatch for $1" >&2
    echo "  expected $3" >&2
    echo "  got      $got" >&2
    exit 1
  fi
  mv "$2.part" "$2"
}

fetch() {
  p=$(platform)
  mkdir -p "$BIN/dl"

  if [ "$(cat "$BIN/biome.stamp" 2>/dev/null)" != "$BIOME_VERSION $p" ] || [ ! -x "$BIN/biome" ]; then
    case $p in linux_x64) asset=biome-linux-x64 ;; darwin_arm64) asset=biome-darwin-arm64 ;; esac
    eval "want=\$BIOME_SHA256_$p"
    download "https://github.com/biomejs/biome/releases/download/%40biomejs%2Fbiome%40$BIOME_VERSION/$asset" "$BIN/dl/$asset" "$want"
    cp "$BIN/dl/$asset" "$BIN/biome"
    chmod +x "$BIN/biome"
    echo "$BIOME_VERSION $p" > "$BIN/biome.stamp"
    echo "biome $BIOME_VERSION ($p) verified"
  fi

  if [ "$(cat "$BIN/deno.stamp" 2>/dev/null)" != "$DENO_VERSION $p" ] || [ ! -x "$BIN/deno" ]; then
    case $p in linux_x64) asset=deno-x86_64-unknown-linux-gnu.zip ;; darwin_arm64) asset=deno-aarch64-apple-darwin.zip ;; esac
    eval "want=\$DENO_SHA256_$p"
    download "https://github.com/denoland/deno/releases/download/v$DENO_VERSION/$asset" "$BIN/dl/$asset" "$want"
    rm -rf "$BIN/dl/deno-unzip"
    unzip -q -o "$BIN/dl/$asset" -d "$BIN/dl/deno-unzip"
    mv "$BIN/dl/deno-unzip/deno" "$BIN/deno"
    rm -rf "$BIN/dl/deno-unzip"
    chmod +x "$BIN/deno"
    echo "$DENO_VERSION $p" > "$BIN/deno.stamp"
    echo "deno $DENO_VERSION ($p) verified"
  fi

  if [ "$(cat "$BIN/chs.stamp" 2>/dev/null)" != "$CHS_VERSION $p" ] || [ ! -x "$BIN/chs/chrome-headless-shell" ]; then
    case $p in linux_x64) cft=linux64 ;; darwin_arm64) cft=mac-arm64 ;; esac
    asset=chrome-headless-shell-$cft.zip
    eval "want=\$CHS_SHA256_$p"
    download "https://storage.googleapis.com/chrome-for-testing-public/$CHS_VERSION/$cft/$asset" "$BIN/dl/$asset" "$want"
    rm -rf "$BIN/dl/chs-unzip" "$BIN/chs"
    unzip -q -o "$BIN/dl/$asset" -d "$BIN/dl/chs-unzip"
    mv "$BIN/dl/chs-unzip/chrome-headless-shell-$cft" "$BIN/chs"
    rm -rf "$BIN/dl/chs-unzip" "$BIN/dl/$asset"
    echo "$CHS_VERSION $p" > "$BIN/chs.stamp"
    echo "chrome-headless-shell $CHS_VERSION ($p) verified"
  fi
}

case "${1-}" in
  fetch) fetch ;;
  pins) pins ;;
  *) echo "usage: scripts/tools.sh fetch|pins" >&2; exit 2 ;;
esac
