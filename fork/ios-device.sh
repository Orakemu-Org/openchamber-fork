#!/bin/zsh
# Gives the iPhone app the owner's identity, so it installs beside the official
# app and shares nothing with it, and takes the identity back off.
#
#   fork/ios-device.sh apply    write the identity from fork/ios.local.env into the iOS project
#   fork/ios-device.sh undo     put every file it changed back as it was
#   fork/ios-device.sh status   say whether the identity is on
#
# It edits files only. It never signs, never builds for a device and never
# contacts Apple; that happens in Xcode (fork/README.md, "Building the iPhone app").
# The changed files are the owner's and are never committed: the originals wait in
# fork/.ios-device/ (git-ignored) until `undo`, which fork/update.sh runs before it
# rebases and follows with `apply` once the update is through.
#
# FORK_IOS_DIR and FORK_IOS_STATE point it at another copy of the iOS project and
# another state folder (used to try it on a throwaway copy).

set -euo pipefail

ROOT=${0:A:h:h}
IOS=${FORK_IOS_DIR:-$ROOT/packages/mobile/ios/App}
STATE=${FORK_IOS_STATE:-$ROOT/fork/.ios-device}
ENV_FILE=${FORK_IOS_ENV:-$ROOT/fork/ios.local.env}
SCHEME_SOURCE=$ROOT/packages/ui/src/fork/appLinks.ts
ICON=App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png
APP_NAME_DEFAULT="OC Inbox"

fail() { printf 'Stopped: %s\n' "$*" >&2; exit 1; }

read_env() {
  [ -f "$ENV_FILE" ] || fail "no $ENV_FILE. Copy fork/ios.local.env.example to fork/ios.local.env and fill it in."
  TEAM_ID="" BUNDLE_PREFIX="" APP_NAME="" APP_GROUP="" PUSH=""
  local line key value
  while IFS= read -r line || [ -n "$line" ]; do
    [[ "$line" == \#* || -z "${line//[[:space:]]/}" ]] && continue
    [[ "$line" == *=* ]] || fail "$ENV_FILE: '$line' is not KEY=value."
    key=${line%%=*}; value=${line#*=}
    value=${value#\"}; value=${value%\"}
    case $key in
      TEAM_ID) TEAM_ID=$value ;;
      BUNDLE_PREFIX) BUNDLE_PREFIX=$value ;;
      APP_NAME) APP_NAME=$value ;;
      APP_GROUP) APP_GROUP=$value ;;
      PUSH) PUSH=$value ;;
      *) fail "$ENV_FILE: unknown key $key (TEAM_ID, BUNDLE_PREFIX, APP_NAME, APP_GROUP, PUSH)." ;;
    esac
  done < "$ENV_FILE"

  [[ "$TEAM_ID" =~ '^[A-Z0-9]{10}$' ]] || fail "TEAM_ID is still a placeholder or not a 10-character Apple team id (Xcode > Settings > Accounts)."
  [[ "${BUNDLE_PREFIX:l}" == *example* || "${BUNDLE_PREFIX:l}" == *yourname* ]] && fail "BUNDLE_PREFIX is still the placeholder."
  [[ "$BUNDLE_PREFIX" =~ '^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$' ]] || fail "BUNDLE_PREFIX must look like com.yourdomain (letters, digits, hyphens, dots)."
  [[ "${BUNDLE_PREFIX:l}" == com.openchamber* ]] && fail "BUNDLE_PREFIX must be yours: com.openchamber belongs to the official app."
  PUSH=${PUSH:-0}
  [[ "$PUSH" == 0 || "$PUSH" == 1 ]] || fail "PUSH must be 1 (push on) or 0 (push off, the default)."
  APP_NAME=${APP_NAME:-$APP_NAME_DEFAULT}
  [[ "$APP_NAME" == *[\"\\\<\>\&]* ]] && fail "APP_NAME may not contain quotes, backslashes, < > or &."
  APP_ID=$BUNDLE_PREFIX.OpenChamberInbox
  APP_GROUP=${APP_GROUP:-group.$APP_ID}
  [[ "$APP_GROUP" =~ '^group\.[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$' ]] || fail "APP_GROUP must look like group.com.yourdomain.OpenChamberInbox."
  [[ "${APP_GROUP:l}" == group.com.openchamber.* ]] && fail "APP_GROUP must be yours: group.com.openchamber.* belongs to the official app."
  SCHEME=$(sed -n "s/^export const FORK_APP_SCHEME = '\([a-z][a-z0-9.+-]*\)';$/\1/p" "$SCHEME_SOURCE")
  [ -n "$SCHEME" ] || fail "cannot read FORK_APP_SCHEME from $SCHEME_SOURCE."
}

# Every file of the app and its extensions that names the official identity, the
# project file and the icon. The web bundle in App/public and generated files stay out.
identity_files() {
  (cd "$IOS" && {
    print -l App.xcodeproj/project.pbxproj "$ICON"
    grep -rlE 'com\.openchamber\.app|openchamber://|<string>openchamber</string>' \
      --include='*.swift' --include='*.plist' --include='*.entitlements' \
      App OpenChamber* 2>/dev/null | grep -v '^App/public/' || true
  } | sort -u)
}

in_git() { git -C "$IOS" rev-parse --is-inside-work-tree >/dev/null 2>&1; }

apply_identity() {
  [ -f "$STATE/applied" ] && fail "the identity is already on ($(sed -n 1p "$STATE/applied")). Run 'fork/ios-device.sh undo' first."
  read_env
  local files=("${(@f)$(identity_files)}")
  if in_git && ! git -C "$IOS" diff --quiet -- "${files[@]}"; then
    fail "some of these files have uncommitted changes, so undo could not restore them exactly: $(git -C "$IOS" diff --name-only -- "${files[@]}" | tr '\n' ' ')"
  fi
  rm -rf "$STATE"; mkdir -p "$STATE/backup"
  local f
  for f in "${files[@]}"; do
    mkdir -p "$STATE/backup/${f:h}"
    cp -p "$IOS/$f" "$STATE/backup/$f"
  done

  python3 -I - "$IOS" "$APP_ID" "$APP_GROUP" "$SCHEME" "$TEAM_ID" "$APP_NAME" "$PUSH" "${files[@]}" <<'PY'
import re, sys
ios, app_id, group, scheme, team, name, push, *files = sys.argv[1:]
for rel in files:
    if rel.endswith('.png'):
        continue
    path = f'{ios}/{rel}'
    text = open(path, encoding='utf-8').read()
    text = text.replace('group.com.openchamber.app', group)
    text = text.replace('com.openchamber.app', app_id)
    # The server seals a notification's link as openchamber://, which the app reads as its own; the
    # notification service keeps checking for that prefix, or a tap would drop the link.
    if not rel.endswith('/NotificationService.swift'):
        text = text.replace('openchamber://', f'{scheme}://')
    if rel.endswith('project.pbxproj'):
        text = re.sub(r'DEVELOPMENT_TEAM = [A-Z0-9]+;', f'DEVELOPMENT_TEAM = {team};', text)
        text = re.sub(r'INFOPLIST_KEY_CFBundleDisplayName = [^;]+;', f'INFOPLIST_KEY_CFBundleDisplayName = "{name}";', text)
    if rel == 'App/Info.plist':
        text = re.sub(r'(<key>CFBundleURLSchemes</key>\s*<array>\s*)<string>openchamber</string>', rf'\g<1><string>{scheme}</string>', text)
        text = re.sub(r'(<key>CFBundleDisplayName</key>\s*)<string>[^<]*</string>', rf'\g<1><string>{name}</string>', text)
    if rel == 'App/App.entitlements' and push != '1':
        # Push is off unless PUSH=1: it needs the owner's own APNs key (fork/README.md).
        text = re.sub(r'\s*<!--(?:(?!-->).)*?APNs(?:(?!-->).)*-->\s*<key>aps-environment</key>\s*<string>[^<]*</string>', '', text, flags=re.S)
        text = re.sub(r'\s*<key>aps-environment</key>\s*<string>[^<]*</string>', '', text)
    open(path, 'w', encoding='utf-8').write(text)
PY

  swift "$ROOT/fork/ios-icon.swift" "$STATE/backup/$ICON" "$IOS/$ICON"

  local left
  local -a texts=("${files[@]:#*.png}") entitlements=("${(M)files[@]:#*.entitlements}")
  local -a linked=("${texts[@]:#*/NotificationService.swift}")
  [ "$PUSH" = 1 ] && entitlements=("${entitlements[@]:#App/App.entitlements}")
  left=$(cd "$IOS" && { grep -l 'com\.openchamber\.app' "${texts[@]}"; grep -l 'openchamber://' "${linked[@]}"; grep -l 'aps-environment' "${entitlements[@]}"; } || true)
  {
    print "$APP_ID"
    print -l "${files[@]}"
  } > "$STATE/applied"
  [ -z "$left" ] || print "Note: still naming the official identity or push in: $left" >&2
  print "Identity on: $APP_ID (\"$APP_NAME\"), App Group $APP_GROUP, links $SCHEME://, push $([ "$PUSH" = 1 ] && print on || print off), team $TEAM_ID."
  print "Changed ${#files[@]} files; 'fork/ios-device.sh undo' puts them back. Do not commit them."
}

undo_identity() {
  [ -f "$STATE/applied" ] || { print "The identity is not on; nothing to undo."; return 0; }
  local files=("${(@f)$(sed 1d "$STATE/applied")}") f
  for f in "${files[@]}"; do
    [ -f "$STATE/backup/$f" ] || fail "the backup of $f is missing in $STATE/backup."
    cp -p "$STATE/backup/$f" "$IOS/$f"
  done
  rm -rf "$STATE"
  if in_git && ! git -C "$IOS" diff --quiet -- "${files[@]}"; then
    print "Note: these files still differ from the last commit: $(git -C "$IOS" diff --name-only -- "${files[@]}" | tr '\n' ' ')" >&2
  fi
  print "Identity off: ${#files[@]} files are back as they were."
}

case ${1:-} in
  apply) apply_identity ;;
  undo) undo_identity ;;
  status)
    if [ -f "$STATE/applied" ]; then print "On: $(sed -n 1p "$STATE/applied") ($(( $(wc -l < "$STATE/applied") - 1 )) files changed)."; else print "Off: the project has the official identity."; fi ;;
  *) print "Usage: fork/ios-device.sh apply | undo | status" >&2; exit 2 ;;
esac
