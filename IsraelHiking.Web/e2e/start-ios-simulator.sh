#!/bin/bash
# Starts a new simulator with the app that the build_e2e lane of fastlane built and the image the tests add, and prints its udid for the
# tests. It has to be a new one since the tests rely on where the image they add is among the images a simulator comes with.
set -e

cd "$(dirname "$0")"
xcrun simctl delete mapeak-e2e 2> /dev/null || true
DEVICE=$(xcrun simctl create mapeak-e2e "iPhone 17")
LAUNCHD="$HOME/Library/Developer/CoreSimulator/Devices/$DEVICE/data/var/db/com.apple.xpc.launchd"
mkdir -p "$LAUNCHD"
python3 - mobile/ios-simulator-disabled-jobs.txt "$LAUNCHD/disabled.plist" <<'PY'
import plistlib, sys
labels = [l.strip() for l in open(sys.argv[1]) if l.strip()]
with open(sys.argv[2], "wb") as f:
    plistlib.dump({l: True for l in labels}, f)
PY
sudo -n launchctl unload -w /System/Library/LaunchDaemons/com.apple.diagnosticd.plist > /dev/null 2>&1 || true
stop_disabled_jobs() {
  while read -r label; do
    [[ -n $label ]] && xcrun simctl spawn "$DEVICE" launchctl bootout "system/$label" > /dev/null 2>&1 || true
  done < mobile/ios-simulator-disabled-jobs.txt
  xcrun simctl spawn "$DEVICE" killall diagnosticd > /dev/null 2>&1 || true
}
xcrun simctl boot "$DEVICE"
xcrun simctl bootstatus "$DEVICE"
stop_disabled_jobs
# A link with the app's scheme is otherwise held behind an "Open in Mapeak?" prompt, and even once it is answered the
# simulator only hands the link to the app about a minute later
xcrun simctl spawn "$DEVICE" defaults write com.apple.launchservices.schemeapproval \
  "com.apple.CoreSimulator.CoreSimulatorBridge-->mapeak" -string "com.mapeak"
xcrun simctl addmedia "$DEVICE" mobile/image-with-exif.jpg
xcrun simctl install "$DEVICE" ../ios/.e2e-build/Build/Products/Release-iphonesimulator/App.app
stop_disabled_jobs
CORES=$(sysctl -n hw.logicalcpu)
CALM=0
for _ in $(seq 90); do
  USAGE=$(ps -A -o %cpu= | awk -v c="$CORES" '{s += $1} END {printf "%d", s / c}')
  if (( USAGE < 70 )); then CALM=$((CALM + 1)); else CALM=0; fi
  (( CALM >= 3 )) && break
  sleep 2
done
echo "$DEVICE"
