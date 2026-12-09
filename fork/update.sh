#!/usr/bin/env bash
# Moves the fork's commits onto the newest OpenChamber release and builds the app.
#
#   fork/update.sh           rebase, install, check, test, build; prints the .app path
#   fork/update.sh --check   only report whether a newer release exists and whether
#                            the rebase would conflict (trial in a throwaway worktree)
#   fork/update.sh --build   no rebase: install, check, test and build the current branch
#                            (after resolving a conflicted rebase by hand)
#
# It never installs, launches or pushes anything, and never deletes anything
# outside this repository. Needs git and bun. See fork/README.md.
set -euo pipefail

BRANCH=inbox
REMOTE=upstream
MIN_RELEASE_AGE_SECONDS=259200

MODE=update
case "${1:-}" in
  "") ;;
  --check) MODE=check ;;
  --build) MODE=build ;;
  -h|--help) sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) echo "Unknown option: $1 (use --check, --build or nothing)" >&2; exit 2 ;;
esac

ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"

say() { printf '\n==> %s\n' "$*"; }
fail() { printf '\nStopped: %s\n' "$*" >&2; exit 1; }
seconds_since() { echo $(( $(date +%s) - $1 )); }

command -v bun >/dev/null || fail "bun is not on PATH."
# The iPhone identity (fork/ios-device.sh) is uncommitted on purpose: take it off for
# the update and put it back at the end. --check works in a throwaway worktree, so it
# leaves the identity on and only looks past the files the identity changed.
IOS_IDENTITY=0
PENDING=$(git status --porcelain)
if [ -f fork/.ios-device/applied ] && [ "$MODE" = check ]; then
  IDENTITY_FILES=$(sed 1d fork/.ios-device/applied | sed 's#^#packages/mobile/ios/App/#')
  PENDING=$(printf '%s\n' "$PENDING" | while read -r state path; do
    [ -z "$path" ] || printf '%s\n' "$IDENTITY_FILES" | grep -qxF -- "$path" || echo "$state $path"
  done)
elif [ -f fork/.ios-device/applied ]; then
  say "Taking the iPhone app's identity off for the update"
  fork/ios-device.sh undo
  IOS_IDENTITY=1
  trap '[ $? -eq 0 ] || echo "The iPhone identity is off; after fixing the stop, run: fork/ios-device.sh apply" >&2' EXIT
  PENDING=$(git status --porcelain)
fi
[ -z "$PENDING" ] || fail "the working tree has uncommitted changes. Commit or remove them first."
git rev-parse --verify --quiet "refs/heads/$BRANCH" >/dev/null || fail "there is no local branch '$BRANCH'."

# The fork must not run with the environment the official app injects into its shells.
for name in $(env | cut -d= -f1 | grep -E '^(OPENCHAMBER_|OPENCODE)' || true); do unset "$name"; done

latest_release() {
  git tag -l 'v*' | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sed 's/^v//' \
    | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1 | sed 's/^/v/'
}

say "Fetching release tags from $REMOTE"
git fetch --quiet --tags "$REMOTE"

NEW=$(latest_release)
[ -n "$NEW" ] || fail "no release tags (vX.Y.Z) found."
OLD=$(git describe --tags --abbrev=0 --match 'v[0-9]*' --exclude '*-*' "$BRANCH")
FORK_COMMITS=$(git rev-list --count "$OLD..$BRANCH")
echo "Fork branch '$BRANCH': $FORK_COMMITS commits on top of $OLD. Latest release: $NEW."

if [ "$OLD" = "$NEW" ] && [ "$MODE" != build ]; then
  echo "The fork is already based on the latest release. Nothing to do."
  echo "To rebuild the app anyway: fork/update.sh --build"
  exit 0
fi

if [ "$MODE" = check ]; then
  TRIAL="$(git rev-parse --git-dir)/fork-update-trial"
  git worktree remove --force "$TRIAL" >/dev/null 2>&1 || true
  git worktree add --quiet --detach "$TRIAL" "$BRANCH"
  say "Trial rebase of $FORK_COMMITS commits from $OLD onto $NEW (in a temporary worktree)"
  if git -C "$TRIAL" rebase --quiet --onto "$NEW" "$OLD" >/dev/null 2>&1; then
    RESULT="applies cleanly"
  else
    RESULT="conflicts in: $(git -C "$TRIAL" diff --name-only --diff-filter=U | tr '\n' ' ')"
    git -C "$TRIAL" rebase --abort >/dev/null 2>&1 || true
  fi
  git worktree remove --force "$TRIAL"
  echo "A newer release exists ($NEW). The rebase $RESULT"
  echo "Run fork/update.sh without --check to update."
  exit 0
fi

[ "$(git rev-parse --abbrev-ref HEAD)" = "$BRANCH" ] || fail "check out '$BRANCH' first (git switch $BRANCH)."

if [ "$MODE" = build ]; then
  NEW=$OLD
  BACKUP="(none: --build does not rebase)"
else
BACKUP="$BRANCH-backup-$OLD"
if git rev-parse --verify --quiet "refs/heads/$BACKUP" >/dev/null; then
  BACKUP="$BACKUP-$(date +%Y%m%d-%H%M%S)"
fi
git branch "$BACKUP" "$BRANCH"
echo "Backup of the current fork: branch $BACKUP"

say "Rebasing $FORK_COMMITS commits from $OLD onto $NEW"
t=$(date +%s)
if ! git rebase --onto "$NEW" "$OLD" "$BRANCH"; then
  cat >&2 <<EOF

Stopped: the rebase onto $NEW has conflicts (listed by git above).
  - Resolve each file, then: git add <file> && git rebase --continue
  - Or give up:            git rebase --abort   (the branch returns to where it was)
The pre-update fork is kept as branch $BACKUP. After finishing the rebase by hand,
run fork/update.sh --build for the install, checks, tests and build.
EOF
  exit 1
fi
echo "Rebase took $(seconds_since "$t") s."
fi

say "Installing dependencies (frozen lockfile, packages at least 3 days old)"
t=$(date +%s)
bun install --frozen-lockfile --minimum-release-age="$MIN_RELEASE_AGE_SECONDS"
echo "Install took $(seconds_since "$t") s."

say "Repository checks on the fork's changes (check:changed against $NEW)"
t=$(date +%s)
bun run check:changed -- --base "$NEW"
echo "Checks took $(seconds_since "$t") s."

say "Fork tests"
t=$(date +%s)
(cd packages/ui && bun test src/fork)
(cd packages/web && find server -name '*.fork.test.*' -not -path '*/node_modules/*' -print0 \
  | xargs -0 bunx vitest run server/lib/notifications/)
echo "Tests took $(seconds_since "$t") s."

say "Building the unsigned macOS app (Canary icons, no notarization)"
t=$(date +%s)
ARCH=$(uname -m)
[ "$ARCH" = x86_64 ] && ARCH=x64
CSC_IDENTITY_AUTO_DISCOVERY=false OPENCHAMBER_DESKTOP_CHANNEL=canary \
  bun run electron:build -- --mac dir "--$ARCH" -c.mac.notarize=false
echo "Build took $(seconds_since "$t") s."

APP=$(find "$ROOT/packages/electron/dist" -maxdepth 2 -name 'OpenChamber Inbox.app' -type d | head -n 1)
[ -n "$APP" ] || fail "the build finished but no 'OpenChamber Inbox.app' was found under packages/electron/dist."

if [ "$IOS_IDENTITY" = 1 ]; then
  say "Putting the iPhone app's identity back"
  fork/ios-device.sh apply
fi

cat <<EOF

Done. The fork is now on $NEW (previous fork: branch $BACKUP).
New app: $APP

Install it from Terminal (fork/README.md, "Installing and rolling back"):
  fork/install.sh --dry-run   # what it would do
  fork/install.sh             # quits OpenChamber Inbox, installs, deletes the replaced app, opens
Then run the smoke test in fork/README.md.
EOF
