#!/bin/bash
# Starts a new simulator with the app that the build_e2e lane of fastlane built and the image the tests add. It has to be a new one since
# the tests rely on where the image they add is among the images a simulator comes with.
set -e

# simctl itself crashes or fails every now and then on the machine of the CI
retry() {
  for attempt in 1 2 3; do
    "$@" && return
    sleep 20
  done
  return 1
}

cd "$(dirname "$0")"
xcrun simctl delete mapeak-e2e 2> /dev/null || true
DEVICE=$(xcrun simctl create mapeak-e2e "iPhone 17")
# A link with the app's scheme is otherwise held behind an "Open in Mapeak?" prompt, and even once it is answered the
# simulator only hands the link to the app about a minute later
PREFERENCES="$HOME/Library/Developer/CoreSimulator/Devices/$DEVICE/data/Library/Preferences"
mkdir -p "$PREFERENCES"
defaults write "$PREFERENCES/com.apple.launchservices.schemeapproval" "com.apple.CoreSimulator.CoreSimulatorBridge-->mapeak" -string "com.mapeak"
xcrun simctl boot "$DEVICE"
retry xcrun simctl bootstatus "$DEVICE"
retry xcrun simctl addmedia "$DEVICE" mobile/flows/image-with-exif.jpg
retry xcrun simctl install "$DEVICE" ../ios/.e2e-build/Build/Products/Release-iphonesimulator/App.app
