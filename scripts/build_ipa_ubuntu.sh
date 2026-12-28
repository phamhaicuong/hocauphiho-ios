#!/usr/bin/env bash
# Zero-Queue Ubuntu-Latest Cross-Compiler for HoCauPhiHo-Helper iOS ARM64 (.ipa)
# Uses LLVM clang + ld64.lld + theos/sdks iPhoneOS16.5.sdk -> ~20s build, ZERO macOS queue!
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SDK_PATH="${IOS_SDK_PATH:-/tmp/sdks/iPhoneOS16.5.sdk}"
WORK_DIR="$ROOT_DIR/_build_ubuntu"
APP_BUNDLE="$WORK_DIR/Payload/HoCauPhiHo.app"
OUT_IPA="$ROOT_DIR/HoCauPhiHo-Helper-unsigned.ipa"

echo "=== Zero-Queue Ubuntu iOS ARM64 Build | SDK: $SDK_PATH ==="
clang --version | head -n 2
[ -d "$SDK_PATH" ] || { echo "ERROR: SDK not found at $SDK_PATH"; exit 1; }

rm -rf "$WORK_DIR" "$OUT_IPA"
mkdir -p "$APP_BUNDLE"

clang \
  -target arm64-apple-ios15.0 \
  -arch arm64 \
  -isysroot "$SDK_PATH" \
  -miphoneos-version-min=15.0 \
  -fuse-ld=lld \
  -fobjc-arc \
  -O2 \
  -Wall \
  -Wextra \
  -framework Foundation \
  -framework CoreGraphics \
  -framework QuartzCore \
  -framework UIKit \
  -framework WebKit \
  -o "$APP_BUNDLE/HoCauPhiHo" \
  "$ROOT_DIR/ios_app/Sources/main.m"

echo "=== Verify Mach-O ARM64 Binary ==="
file "$APP_BUNDLE/HoCauPhiHo"
llvm-otool -L "$APP_BUNDLE/HoCauPhiHo"
if llvm-otool -L "$APP_BUNDLE/HoCauPhiHo" | grep -E "^[[:space:]]+(/Library/|.*Substrate|.*ElleKit)"; then
  echo "ERROR: Unexpected jailbreak dylib dependency!"
  exit 1
fi

# Bundle Info.plist, Helper JS, and AppIcons
cp "$ROOT_DIR/ios_app/Info.plist" "$APP_BUNDLE/Info.plist"
cp "$ROOT_DIR/ios_app/Resources/content.js" "$APP_BUNDLE/content.js"
cp "$ROOT_DIR/ios_app/Icons/Icon-60@2x.png" "$APP_BUNDLE/Icon-60@2x.png"
cp "$ROOT_DIR/ios_app/Icons/Icon-60@3x.png" "$APP_BUNDLE/Icon-60@3x.png"
cp "$ROOT_DIR/ios_app/Icons/Icon-76@2x.png" "$APP_BUNDLE/Icon-76@2x.png"
cp "$ROOT_DIR/ios_app/Icons/Icon-1024.png" "$WORK_DIR/iTunesArtwork"
cp "$ROOT_DIR/ios_app/Icons/Icon-1024.png" "$WORK_DIR/iTunesArtwork@2x"

# Verify required bundle files
for f in HoCauPhiHo Info.plist content.js Icon-60@2x.png Icon-60@3x.png Icon-76@2x.png; do
  [ -f "$APP_BUNDLE/$f" ] || { echo "MISSING: $f"; exit 1; }
done

(cd "$WORK_DIR" && zip -r -y -9 "$OUT_IPA" Payload iTunesArtwork iTunesArtwork@2x >/dev/null)

echo "=== IPA BUILT SUCCESSFULLY ON UBUNTU-LATEST ==="
ls -lh "$OUT_IPA"
sha256sum "$OUT_IPA"
unzip -l "$OUT_IPA"
