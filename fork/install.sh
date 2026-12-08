#!/usr/bin/env bash
# Installs the newest fork build into /Applications as "OpenChamber Inbox.app".
#
#   fork/install.sh            quit OpenChamber Inbox, keep the installed copy as
#                              "OpenChamber Inbox (previous).app", copy the newest build
#                              from packages/electron/dist, open it, print how to roll back
#   fork/install.sh --dry-run  print what it would do and change nothing
#
# Run it from Terminal after fork/update.sh. It refuses while the official OpenChamber
# runs, never force-quits anything, and touches only the two app bundles named above:
# not the official app, not any data folder. See fork/README.md.
set -euo pipefail

FORK_ID=dev.openchamber.desktop.inbox
OFFICIAL_ID=dev.openchamber.desktop
APPS=/Applications
TARGET="$APPS/OpenChamber Inbox.app"
PREVIOUS="$APPS/OpenChamber Inbox (previous).app"
STAGING="$APPS/.OpenChamber Inbox.installing.app"
QUIT_TIMEOUT_SECONDS=60

DRY_RUN=0
case "${1:-}" in
  "") ;;
  --dry-run) DRY_RUN=1 ;;
  -h|--help) sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) echo "Unknown option: $1 (use --dry-run or nothing)" >&2; exit 2 ;;
esac

ROOT=$(cd "$(dirname "$0")/.." && pwd)

say() { printf '==> %s\n' "$*"; }
fail() { printf '\nStopped: %s\n' "$*" >&2; exit 1; }
run() {
  if [ "$DRY_RUN" = 1 ]; then printf '    would run: %s\n' "$*"; else "$@"; fi
}
bundle_id() { /usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$1/Contents/Info.plist" 2>/dev/null || true; }
is_running() { [ -n "$(lsappinfo find "bundleid=$1" 2>/dev/null)" ]; }

[ "$(uname -s)" = Darwin ] || fail "this installs a macOS app; run it on the Mac."

# 1. The newest fork build.
APP=""
while IFS= read -r candidate; do
  [ "$(bundle_id "$candidate")" = "$FORK_ID" ] || continue
  if [ -z "$APP" ] || [ "$candidate/Contents/Info.plist" -nt "$APP/Contents/Info.plist" ]; then APP=$candidate; fi
done < <(find "$ROOT/packages/electron/dist" -maxdepth 2 -name 'OpenChamber Inbox.app' -type d 2>/dev/null)
[ -n "$APP" ] || fail "no fork build ('OpenChamber Inbox.app' with bundle id $FORK_ID) under packages/electron/dist. Run fork/update.sh --build first."
say "New build: $APP"
say "Built: $(stat -f '%Sm' "$APP/Contents/Info.plist")"

# 2. What is installed now must be the fork, or nothing.
for path in "$TARGET" "$PREVIOUS"; do
  if [ -e "$path" ] && [ "$(bundle_id "$path")" != "$FORK_ID" ]; then
    fail "'$path' is not OpenChamber Inbox (bundle id '$(bundle_id "$path")'). Move it away by hand first."
  fi
done
[ ! -e "$STAGING" ] || fail "'$STAGING' is left from an interrupted install. Delete it by hand, then run this again."

# 3. The official app shares the data folders: never install while it runs.
if is_running "$OFFICIAL_ID"; then
  fail "the official OpenChamber is running. Quit it, then run this again."
fi

# 4. Quit the fork gracefully and wait for it to exit.
if is_running "$FORK_ID"; then
  say "Asking OpenChamber Inbox to quit"
  if [ "$DRY_RUN" = 1 ]; then
    printf '    would run: osascript -e '\''tell application id "%s" to quit'\''\n' "$FORK_ID"
    printf '    would wait up to %s s for it to exit\n' "$QUIT_TIMEOUT_SECONDS"
  else
    osascript -e "tell application id \"$FORK_ID\" to quit" >/dev/null 2>&1 || true
    waited=0
    while is_running "$FORK_ID"; do
      if [ "$waited" -ge "$QUIT_TIMEOUT_SECONDS" ]; then
        fail "OpenChamber Inbox did not quit within $QUIT_TIMEOUT_SECONDS s. It may be showing a dialog: answer it or quit the app yourself, then run this again. Nothing was changed."
      fi
      sleep 1
      waited=$((waited + 1))
    done
    say "OpenChamber Inbox quit after $waited s"
  fi
else
  say "OpenChamber Inbox is not running"
fi

# 5. Copy first, swap after: a failed copy leaves the installed app as it was.
say "Copying the build to $STAGING"
run ditto "$APP" "$STAGING" || { rm -rf "$STAGING"; fail "the copy failed. The installed app was not changed."; }

if [ -e "$TARGET" ]; then
  if [ -e "$PREVIOUS" ]; then
    say "Removing the older '$(basename "$PREVIOUS")'"
    run rm -rf "$PREVIOUS" || { rm -rf "$STAGING"; fail "could not remove '$PREVIOUS'. The installed app was not changed."; }
  fi
  say "Keeping the installed app as '$(basename "$PREVIOUS")'"
  run mv "$TARGET" "$PREVIOUS" || { rm -rf "$STAGING"; fail "could not rename the installed app. It was not changed."; }
fi
say "Installing '$(basename "$TARGET")'"
if ! run mv "$STAGING" "$TARGET"; then
  [ -e "$TARGET" ] || [ ! -e "$PREVIOUS" ] || mv "$PREVIOUS" "$TARGET"
  rm -rf "$STAGING"
  fail "could not move the new app into place. The previous app is back as '$TARGET'."
fi

say "Opening OpenChamber Inbox"
run open "$TARGET"

cat <<EOF

$([ "$DRY_RUN" = 1 ] && echo "Dry run: nothing was changed." || echo "Installed: $TARGET")

To roll back to the previous fork:
  1. Quit OpenChamber Inbox.
  2. rm -rf "$TARGET"
  3. mv "$PREVIOUS" "$TARGET"
  4. open "$TARGET"
The official OpenChamber and the shared data folders were not touched.
Then run the smoke test in fork/README.md.
EOF
