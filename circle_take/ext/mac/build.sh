#!/bin/zsh
# Optional offline build on macOS. Run from a private working copy.
set -eu
xcode-select -p >/dev/null 2>&1 || { print 'Apple Command Line Tools required'; exit 1; }
src=${0:a:h}
out=$src/../bin
mkdir -p "$out"
id=$(shasum -a 256 "$src/lineup.m" | cut -c1-12)
sdks=("" /Library/Developer/CommandLineTools/SDKs/MacOSX*.sdk(NOn) /Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX*.sdk(NOn))
tmp=$(mktemp -d "$out/.native-XXXXXX")
trap 'rm -f "$tmp/build.log" "$tmp/lineup-mac"; rmdir "$tmp"' EXIT
for sdk in "${sdks[@]}"; do
  root=()
  [[ -z "$sdk" ]] || root=(-isysroot "$sdk")
  if xcrun clang -O2 -fobjc-arc -mmacosx-version-min=12.0 $root -DSRC_ID="\"$id\"" \
    -framework Foundation -framework AVFoundation -framework CoreMedia -framework CoreVideo \
    -framework CoreImage -framework CoreGraphics -framework ImageIO -framework CoreText \
    -framework Vision "$src/lineup.m" -o "$tmp/lineup-mac" 2>"$tmp/build.log"; then
    mv "$tmp/lineup-mac" "$out/lineup-mac"
    print "Built local helper $id"
    exit 0
  fi
done
cat "$tmp/build.log" >&2
exit 1
