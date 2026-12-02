#!/bin/bash
# Installs Lyric Shower on a Mac:  curl -fsSL https://lyric-shower.vercel.app/install-mac | bash
# macOS only checks apps that a browser downloaded (it marks them "from the internet"). Downloaded here, by curl,
# the app is installed like any other and opens without the "Apple could not verify..." warning.
# It also replaces an older copy, so running it again updates Lyric Shower.
set -euo pipefail

v=$(sw_vers -productVersion)
if [ "${v%%.*}" -lt 12 ]; then echo "Lyric Shower needs macOS 12 (Monterey) or later. This Mac has macOS $v."; exit 1; fi

url="${LYRIC_SHOWER_DMG:-https://lyric-shower.vercel.app/download/mac}"
apps=/Applications
[ -w "$apps" ] || { apps="$HOME/Applications"; mkdir -p "$apps"; } # not an admin account: install just for this user
app="$apps/Lyric Shower.app"
tmp=$(mktemp -d)
trap 'hdiutil detach -quiet "$tmp/disk" 2>/dev/null || true; rm -rf "$tmp"' EXIT

echo "Downloading Lyric Shower..."
curl -fL --progress-bar -o "$tmp/Lyric-Shower.dmg" "$url"
hdiutil attach -quiet -nobrowse -readonly -mountpoint "$tmp/disk" "$tmp/Lyric-Shower.dmg"

pkill -x "Lyric Shower" 2>/dev/null && sleep 1 || true # an older copy that's running
rm -rf "$app"
cp -R "$tmp/disk/Lyric Shower.app" "$apps/"
xattr -cr "$app" 2>/dev/null || true # in case anything carried the "from the internet" mark across

echo "Installed in $apps. Opening it: look for its icon in the menu bar, top right."
open "$app"
