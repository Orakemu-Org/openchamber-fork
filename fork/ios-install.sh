#!/bin/zsh
# Builds the iPhone app with the owner's identity and installs it on the paired
# iPhone, or on a simulator to try the script.
#
#   fork/ios-install.sh                     sync the web build, build, sign, install on the paired iPhone
#   fork/ios-install.sh --device <udid>     the same on that device, when several are paired
#   fork/ios-install.sh --no-sync           skip `bun run mobile:sync` (the web build is already in place)
#   fork/ios-install.sh --simulator <udid>  build without signing and install on that simulator
#
# The identity must be on first (fork/ios-device.sh apply); the team and bundle ids
# come from the project as that left them. On the iPhone path this is the one script
# in the repository that signs and talks to Apple: xcodebuild may create the App IDs,
# the App Group and the profiles on the owner's account, and register the phone.
# FORK_IOS_BUILD_DIR moves the build folder (default under $TMPDIR);
# FORK_IOS_DEVICE_LIST reads the device list from a file instead of devicectl;
# FORK_IOS_SIM_SET names a simulator device set other than the default one.

set -euo pipefail

SCRIPT=${0:A}
ROOT=${SCRIPT:h:h}
IOS=$ROOT/packages/mobile/ios/App
ENV_FILE=$ROOT/fork/ios.local.env
BUILD_DIR=${FORK_IOS_BUILD_DIR:-${TMPDIR:-/tmp}/openchamber-inbox-ios}
LOG=$BUILD_DIR/xcodebuild.log

fail() { printf 'Stopped: %s\n' "$*" >&2; exit 1; }

usage() { sed -n '2,16p' "$SCRIPT" | sed 's/^# \{0,1\}//'; }

DEVICE="" SIMULATOR="" SYNC=1
while [ $# -gt 0 ]; do
  case $1 in
    --device) [ $# -ge 2 ] || fail "--device needs a device id."; DEVICE=$2; shift 2 ;;
    --simulator) [ $# -ge 2 ] || fail "--simulator needs a simulator id."; SIMULATOR=$2; shift 2 ;;
    --no-sync) SYNC=0; shift ;;
    -h|--help) usage; exit 0 ;;
    *) fail "unknown option $1 (see --help)." ;;
  esac
done
[ -n "$DEVICE" ] && [ -n "$SIMULATOR" ] && fail "--device and --simulator do not go together."

# The team id never reaches the terminal: error lines pass through this.
mask_team() {
  local team
  team=$(sed -n 's/^TEAM_ID=//p' "$ENV_FILE" 2>/dev/null | tr -d '"' | head -1)
  if [ -n "$team" ]; then sed "s/$team/<team>/g"; else cat; fi
}

"$ROOT/fork/ios-device.sh" status 2>/dev/null | grep -q '^On:' \
  || fail "the iPhone identity is off. Run fork/ios-device.sh apply first."

paired_iphones() {
  local list
  if [ -n "${FORK_IOS_DEVICE_LIST:-}" ]; then list=$(cat "$FORK_IOS_DEVICE_LIST"); else list=$(xcrun devicectl list devices 2>/dev/null || true); fi
  print -r -- "$list" | awk '/physical/ && /iPhone/ && /[[:space:]](available|connected)([[:space:]]|$)/ {
    for (i = 1; i <= NF; i++) if ($i ~ /^[0-9A-Fa-f]{8}-([0-9A-Fa-f]{16}|[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12})$/) { print $i; break }
  }'
}

if [ -z "$SIMULATOR" ] && [ -z "$DEVICE" ]; then
  typeset -a found
  found=("${(@f)$(paired_iphones)}")
  found=(${found:#})
  [ ${#found} -gt 0 ] || fail "no paired iPhone is available (xcrun devicectl list devices). Plug it in, unlock it and trust this Mac."
  [ ${#found} -eq 1 ] || fail "${#found} paired iPhones are available; pick one with --device <udid>: ${found[*]}"
  DEVICE=${found[1]}
fi

mkdir -p "$BUILD_DIR"

if [ "$SYNC" = 1 ]; then
  print "Syncing the web build (bun run mobile:sync)..."
  (cd "$ROOT" && bun run mobile:sync) > "$BUILD_DIR/mobile-sync.log" 2>&1 \
    || { tail -n 20 "$BUILD_DIR/mobile-sync.log" | mask_team >&2; fail "mobile:sync failed; the full log is $BUILD_DIR/mobile-sync.log."; }
fi

if [ -n "$SIMULATOR" ]; then
  # ML Kit (the QR scanner's pod) has no slice for Apple-silicon simulators: build without it
  # and put it back afterwards, as packages/mobile/scripts/ios-sim-build.mjs does.
  cp "$IOS/Podfile" "$BUILD_DIR/Podfile.original"
  restore_podfile() {
    cp "$BUILD_DIR/Podfile.original" "$IOS/Podfile"
    (cd "$IOS" && pod install) >> "$BUILD_DIR/pod-install.log" 2>&1 || print "pod install did not finish after restoring the Podfile; run it in $IOS." >&2
  }
  trap restore_podfile EXIT
  grep -v 'CapacitorMlkitBarcodeScanning' "$BUILD_DIR/Podfile.original" > "$IOS/Podfile"
  (cd "$IOS" && pod install) > "$BUILD_DIR/pod-install.log" 2>&1 || fail "pod install failed; the log is $BUILD_DIR/pod-install.log."
fi

typeset -a build
build=(xcodebuild -workspace "$IOS/App.xcworkspace" -scheme App -configuration Release -derivedDataPath "$BUILD_DIR/derived-data")
if [ -n "$SIMULATOR" ]; then
  build+=(-sdk iphonesimulator -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build)
  PRODUCTS=$BUILD_DIR/derived-data/Build/Products/Release-iphonesimulator
else
  build+=(-destination "id=$DEVICE" -allowProvisioningUpdates -allowProvisioningDeviceRegistration CODE_SIGN_STYLE=Automatic build)
  PRODUCTS=$BUILD_DIR/derived-data/Build/Products/Release-iphoneos
fi

print "Building (Release); the full log is $LOG"
set +e
"${build[@]}" > "$LOG" 2>&1
build_exit=$?
set -e
grep -E 'error:|\*\* BUILD (SUCCEEDED|FAILED) \*\*' "$LOG" | mask_team || true
[ $build_exit -eq 0 ] || fail "the build failed (exit $build_exit)."

APP=$PRODUCTS/App.app
[ -d "$APP" ] || fail "the build finished but $APP is missing."
BUNDLE_ID=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")

if [ -n "$SIMULATOR" ]; then
  typeset -a device_set
  [ -z "${FORK_IOS_SIM_SET:-}" ] || device_set=(--set "$FORK_IOS_SIM_SET")
  xcrun simctl "${device_set[@]}" install "$SIMULATOR" "$APP" || fail "simctl could not install the app."
  print "Installed $BUNDLE_ID on simulator $SIMULATOR."
else
  xcrun devicectl device install app --device "$DEVICE" "$APP" > "$BUILD_DIR/install.log" 2>&1 \
    || { tail -n 20 "$BUILD_DIR/install.log" | mask_team >&2; fail "devicectl could not install the app."; }
  print "Installed $BUNDLE_ID on $DEVICE."
fi
