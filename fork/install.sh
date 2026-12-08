#!/usr/bin/env bash
# Installs the newest fork build into /Applications as "OpenChamber Inbox.app".
#
#   fork/install.sh                  quit OpenChamber Inbox, put the newest build from
#                                    packages/electron/dist in place, delete the app it
#                                    replaced, open the new one
#   fork/install.sh --keep-previous  keep the replaced app as "OpenChamber Inbox (previous).app"
#                                    (replacing an older one) instead of deleting it
#   fork/install.sh --dry-run        print what it would do and change nothing (combines with
#                                    --keep-previous)
#
# Run it from Terminal after fork/update.sh. It refuses while the official OpenChamber
# runs, never force-quits anything, and touches only the fork's app bundles in
# /Applications: not the official app, not any data folder. See fork/README.md.
set -euo pipefail

FORK_ID=dev.openchamber.desktop.inbox
OFFICIAL_ID=dev.openchamber.desktop
APPS=/Applications
TARGET="$APPS/OpenChamber Inbox.app"
PREVIOUS="$APPS/OpenChamber Inbox (previous).app"
STAGING="$APPS/.OpenChamber Inbox.installing.app"
REPLACED="$APPS/.OpenChamber Inbox.replaced.app"
QUIT_TIMEOUT_SECONDS=60

DRY_RUN=0
KEEP_PREVIOUS=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --keep-previous) KEEP_PREVIOUS=1 ;;
    -h|--help) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg (use --dry-run, --keep-previous, or nothing)" >&2; exit 2 ;;
  esac
done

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

# 2. What sits there now must be the fork, or nothing; a leftover from an interrupted install stops it.
for path in "$TARGET" "$PREVIOUS"; do
  if [ -e "$path" ] && [ "$(bundle_id "$path")" != "$FORK_ID" ]; then
    fail "'$path' is not OpenChamber Inbox (bundle id '$(bundle_id "$path")'). Move it away by hand first."
  fi
done
for leftover in "$STAGING" "$REPLACED"; do
  [ ! -e "$leftover" ] || fail "'$leftover' is left from an interrupted install. Check that '$TARGET' opens, delete the leftover by hand, then run this again."
done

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

# 5. Copy first, swap after: a failed copy or rename leaves the installed app where it was.
say "Copying the build to $STAGING"
run ditto "$APP" "$STAGING" || { rm -rf "$STAGING"; fail "the copy failed. The installed app was not changed."; }

if [ -e "$TARGET" ]; then
  say "Moving the installed app aside"
  run mv "$TARGET" "$REPLACED" || { rm -rf "$STAGING"; fail "could not move the installed app aside. It was not changed."; }
fi
say "Installing '$(basename "$TARGET")'"
if ! run mv "$STAGING" "$TARGET"; then
  [ -e "$TARGET" ] || [ ! -e "$REPLACED" ] || mv "$REPLACED" "$TARGET"
  rm -rf "$STAGING"
  fail "could not move the new app into place. The installed app is back as '$TARGET'."
fi

# 6. The new app is in place: the replaced one goes, or becomes "(previous)" when asked.
if [ "$DRY_RUN" = 1 ] || [ -e "$REPLACED" ]; then
  if [ "$KEEP_PREVIOUS" = 1 ]; then
    if [ -e "$PREVIOUS" ]; then
      say "Removing the older '$(basename "$PREVIOUS")'"
      run rm -rf "$PREVIOUS"
    fi
    say "Keeping the replaced app as '$(basename "$PREVIOUS")'"
    run mv "$REPLACED" "$PREVIOUS"
  else
    say "Deleting the replaced app"
    run rm -rf "$REPLACED"
    [ ! -e "$PREVIOUS" ] || say "Leaving the existing '$(basename "$PREVIOUS")' alone (--keep-previous would replace it)"
  fi
fi

say "Opening OpenChamber Inbox"
run open "$TARGET"

printf '\n%s\n' "$([ "$DRY_RUN" = 1 ] && echo "Dry run: nothing was changed." || echo "Installed: $TARGET")"
if [ "$KEEP_PREVIOUS" = 1 ]; then
  cat <<EOF

To roll back to the previous fork:
  1. Quit OpenChamber Inbox.
  2. rm -rf "$TARGET"
  3. mv "$PREVIOUS" "$TARGET"
  4. open "$TARGET"
EOF
else
  cat <<EOF

To roll back: quit OpenChamber Inbox and open the official OpenChamber (same data), or
rebuild an older fork from its inbox-backup-<tag> branch (fork/README.md, "Installing and rolling back").
EOF
fi
cat <<EOF
The official OpenChamber and the shared data folders were not touched.
Then run the smoke test in fork/README.md.
EOF
