#!/bin/bash
# Starts a new simulator with the app that the build_e2e lane of fastlane built and the image the tests add, and prints its udid for the
# tests. It has to be a new one since the tests rely on where the image they add is among the images a simulator comes with.
set -e

cd "$(dirname "$0")"
xcrun simctl delete mapeak-e2e 2> /dev/null || true
# WebDriverAgent is built for the version of the simulator, which the selected Xcode can not build for when it is older
# than the newest runtime on the machine, as on the runners of GitHub. The phone is the newest plain iPhone of the runtime.
ls -d /Applications/Xcode*.app >&2
SDK=$(xcrun --sdk iphonesimulator --show-sdk-version)
read -r RUNTIME PHONE < <(xcrun simctl list runtimes -j | jq -r --arg sdk "$SDK" '
  def version: split(".") | map(tonumber);
  [.runtimes[] | select(.isAvailable and (.identifier | test("SimRuntime\\.iOS-[0-9-]+$")) and (.version | version) <= ($sdk | version))]
  | sort_by(.version | version) | last
  | "\(.identifier) \([.supportedDeviceTypes[] | select(.name | test("^iPhone [0-9]+$"))][0].identifier)"')
echo "Xcode SDK $SDK, $RUNTIME, $PHONE" >&2
DEVICE=$(xcrun simctl create mapeak-e2e "$PHONE" "$RUNTIME")
xcrun simctl boot "$DEVICE"
xcrun simctl bootstatus "$DEVICE"
# A link with the app's scheme is otherwise held behind an "Open in Mapeak?" prompt, and even once it is answered the
# simulator only hands the link to the app about a minute later
xcrun simctl spawn "$DEVICE" defaults write com.apple.launchservices.schemeapproval \
  "com.apple.CoreSimulator.CoreSimulatorBridge-->mapeak" -string "com.mapeak"
xcrun simctl addmedia "$DEVICE" mobile/image-with-exif.jpg
xcrun simctl install "$DEVICE" ../ios/.e2e-build/Build/Products/Release-iphonesimulator/App.app
echo "$DEVICE"
