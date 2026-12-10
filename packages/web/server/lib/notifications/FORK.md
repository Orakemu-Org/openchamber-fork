# Fork: push to the fork's iPhone app through your own APNs key

Upstream sends every iPhone push through its relay, which delivers only to the
official app's bundle id, or, with `OPENCHAMBER_PUSH_RELAY_DISABLED=true`,
sends every device directly with one APNs key and one topic. The fork keeps the
relay for the official app and sends the fork's app directly with your own key,
on the same server at the same time.

## Ownership

`apns-split.fork.ts` wraps upstream's `createApnsRuntime` into two runtimes:

- **upstream**: created exactly as upstream creates it, with
  `apns-tokens.json`, the relay, and the `OPENCHAMBER_APNS_*` and
  `OPENCHAMBER_PUSH_RELAY_*` variables working as upstream documents them
  (`APNS.md`).
- **fork**: a second `createApnsRuntime` with its own token file,
  `apns-tokens.fork.json` in the same data folder (mode 600), always direct, its
  key read from the fork config file below and from nothing else.

Both runtimes share the relay key store, so a push from either carries the same
`serverId` and a tap on either phone opens this Mac's server.

The registration route passes the request's `topic` through. A registration
whose `topic` equals the config's `bundleId` goes to the fork runtime, and the
UI session's devices and that device token are removed from upstream's file.
Every other registration, with or without a `topic`, goes to upstream unchanged.
Sending, clearing and every removal (logout, a revoked client, a dead token) go
to both runtimes.

`apns-while-visible.fork.ts` owns the setting "Send to OC Inbox while this window
is in front" (`whileDesktopVisible` in the config file below): the focus check
it wraps, the push to the fork's app while a desktop window is visible, the
clearing of those pushes, and the route the Settings toggle reads and writes.
The toggle itself is `packages/ui/src/fork/ForkInboxPushSetting.tsx`.

Hooks in upstream files:

| File | Edit |
| --- | --- |
| `packages/web/server/runtime.ts` | `createApnsSplitFork` imported on the `registerNotificationRoutes` import line, and `apnsRuntime` created by `createApnsSplitFork(createApnsRuntime, {…})` (2 lines changed, none added) |
| `apns-runtime.ts` | optional dependency `directConfigFork`: when given, the relay is off and the APNs config comes from it alone (3 lines changed, none added) |
| `routes.ts` | `POST /api/push/apns-token` passes `body.topic` to `addOrUpdateApnsToken` (2 lines changed); `registerWhileDesktopVisibleRouteFork(app, dependencies.tunnelAuthController)` on the `} = dependencies;` line and its import on the `node:http` import line (2 lines changed, none added); the optional dependency `tunnelAuthController` on the `getUiNotificationClients` line of the dependency type (1 line changed, none added) |
| `packages/web/server/lib/server-frame/bootstrap-runtime.ts` | `registerNotificationRoutes` also gets `tunnelAuthController`, on its `uiAuthController,` line (1 line changed, none added), so the fork's routes classify tunnel requests as upstream's local diagnostics do |
| `push-fanout.ts` | the phone branch's condition `interactiveVisible` becomes `interactiveVisible && !sendsWhileDesktopVisibleFork(…)`, so with the setting on the send runs as when no window is visible and the split routes it to the fork's runtime alone; its import on the `push-seal.js` import line (2 lines changed, none added) |
| `push-tags.ts` | `settleWhileDesktopVisibleFork(…)` after `persist();` in `clear`; its import on the `inputs.js` import line (2 lines changed, none added) |
| `runtime.ts` (notifications) | `setGetIsWindowFocused` stores the desktop's focus check wrapped by `focusGateFork`; its import on the `push-fanout.js` import line (2 lines changed, none added) |
| `packages/web/test/isolated-data-dir.ts` | every web test file gets `OPENCHAMBER_INBOX_APNS_CONFIG` inside its own temporary data folder, so no test reads the real config (1 line changed) |

The fork code depends on: `createApnsRuntime` taking its token file from
`APNS_TOKENS_FILE_PATH` and its server id from `relayKeyStore`; its return
shape (`addOrUpdateApnsToken`, `removeApnsToken`,
`removeApnsTokenFromAllSessions`, `removeApnsDevicesOfSessions`,
`sendApnsToAllUiSessions`, `clearApnsNotifications`, `resolveApnsConfig`); a dead
token answer removing the token through the runtime's own
`removeApnsTokenFromAllSessions`; and `sessionKeyFor` naming a UI session in the
token files. The setting also depends on: the fanout evaluating the phone branch's
condition after `recordDelivery`, then building the payload (which adds the tag
to the pending badge count through `countBadge`) and calling
`sendApnsToAllUiSessions` in the same tick, before any other send; push-tags exposing `open`,
`countBadge('')` returning the count without adding, `clearPendingBadge`, and
`clear` recording `tag@cutoff` in `recentlyCleared` before `persist()`; every
visible report (`updateUiVisibility(…, true)` in `runtime.ts`) emptying the
pending count; the trigger runtime asking the focus check only when the
notification mode is not "always", then re-checking visibility before each
destination (`showInOpenClients`, web push `requireNoSse`, extension channels);
and the desktop host handing its focus check over through
`setGetIsWindowFocused` (`applyDesktopHostOptions`), where `focusGateFork`
wraps it. A check passed through the runtime's `getIsWindowFocused`
dependency instead would skip the wrap: with the setting on, the fork's
iPhone would get nothing while the window has the focus.
`apns-while-visible.fork.test.js` hands the check over as the desktop host
does and fails when that path changes.

## Setup

1. Create an APNs key: developer.apple.com > Certificates, Identifiers &
   Profiles > Keys > +, tick Apple Push Notifications service. Download the
   `.p8` (Apple offers it once) and note its key id.
2. Put the key somewhere only you can read, for example
   `~/.config/openchamber-inbox/AuthKey_<KEY_ID>.p8` with `chmod 600`.
3. Write `~/.config/openchamber-inbox/apns.json` (the variable
   `OPENCHAMBER_INBOX_APNS_CONFIG` names another path):

   ```json
   {
     "keyId": "<KEY_ID>",
     "teamId": "<TEAM_ID>",
     "bundleId": "<BUNDLE_PREFIX>.OpenChamberInbox",
     "p8Path": "~/.config/openchamber-inbox/AuthKey_<KEY_ID>.p8"
   }
   ```

   `bundleId` is the fork app's bundle id, the value the app sends as `topic`.
   `p8Path` may start with `~/`. `"whileDesktopVisible": true` is the setting
   below; the Settings toggle writes it.
4. Build the phone app with the push entitlement (`PUSH=1` in
   `fork/ios.local.env`, see `fork/README.md`) and open it once while the fork's
   desktop app runs, so it registers.

The server reads the file on every registration, send and clear, so an edit
needs no restart. While it is missing, unreadable, not JSON, lacks a field, or
names a key file that cannot be read, the fork runtime is off: registrations go
to upstream as before, devices already in `apns-tokens.fork.json` get nothing,
and the log says once `[APNs fork] fork app pushes are off: <reason>`. The line
names the config path and the missing fields, never the key, team id or key id.

Each device goes to the APNs host of the environment it registered with:
sandbox for an Xcode build, production otherwise. The fork runtime ignores
`OPENCHAMBER_APNS_ENVIRONMENT` and every other `OPENCHAMBER_APNS_*` variable.

## What leaves the Mac in a direct push

The request goes to Apple only, signed with a token built from your key id,
team id and `.p8`. It carries the device token, the topic (your bundle id), the
notification's generic title ("Agent response is ready" and the like), the
badge, the tag (`ready-ses_…`, also the collapse id and thread id), and the ids
the phone needs: `sessionId`, `messageId`, `nid`, `serverId`, and `clear`. The
session name, the message text and a link the tap follows are sealed in `enc`
with the key the phone gave at registration, and the body is empty. An app
build that registers without a push key gets the session name as the body in
clear, as upstream does. A clear is a background push with the tags and badge
only.

## When phones get nothing

- While a desktop or browser window of this server has the focus, no phone gets
  a push. Upstream calls this "visible", and two checks make it:
  - In the desktop app with the notification mode "only while away" (the
    default), the trigger drops the notification before any push while one of
    the app's windows has the focus (`isAnyWindowFocused` in
    `packages/electron/main.mjs`, `BrowserWindow.isFocused()`).
  - The fanout skips every phone while a desktop or browser client reported
    itself visible in the last 30 s (`isAnyInteractiveClientVisible` in
    `push-runtime.ts`). The page reports `document.visibilityState === 'visible'
    && document.hasFocus()` on focus, blur and visibility changes and every 20 s
    (`usePushVisibilityBeacon.ts`). The desktop windows are created with
    `backgroundThrottling: false`, under which Electron keeps the visibility
    state `visible` even when the window is minimized, covered or hidden, so in
    the desktop app this report is the window's focus alone.

  A window that is open behind another app's window, on another Space or
  minimized does not stop pushes. One that keeps the focus while nobody looks,
  the owner having walked away from the Mac, does. A focus that moved into an
  extension frame (the Inbox home) and then left the app is reported late: the
  page saw its blur when the frame took the focus, so only the missing 20 s
  renewal ends it, up to 30 s later.
- The setting "Send to OC Inbox while this window is in front" lifts both checks
  for the fork's app and for nothing else. With it on, the focus check lets a
  notification through when the focused window is also a visible client; the
  desktop banner, the web pushes and the extension channels each check
  visibility again and stay quiet, and the fanout sends the fork's app alone.
  Read on the desktop, such a banner is cleared on the phone right away, as a
  banner sent while the window was in the background is.
- The fork's phone gets pushes only while the fork's desktop app (or its
  background server) is the one running. The official app's server reads the
  same data folder but knows nothing of `apns-tokens.fork.json` or `topic`: it
  sends the official phone as usual, ignores the fork's device, and stores a
  registration the fork's phone makes meanwhile in `apns-tokens.json`, from
  where the relay cannot deliver to it. The fork's server moves the device back
  on the phone's next registration.

## Invariants

- A registration without `topic`, or with any topic but the config's
  `bundleId`, takes upstream's path with upstream's arguments.
- No token of the fork runtime is ever sent to the relay, and no token of
  upstream's runtime is sent with the fork's key.
- A dead token answer in one runtime changes only that runtime's file.
- A missing or broken fork config never throws into a registration, send or
  clear.
- With the setting off, or the config unusable, the fanout, push-tags and the
  focus check behave as upstream's.
- With the setting on, the fanout gives the official app the same sends, clears
  and badge numbers as with it off. A push while a desktop window is visible
  goes to the fork's runtime only: the fanout's condition announces it to the
  split (`expectVisibleTimeSendFork`), which takes the announcement at the start
  of the send that follows in the same tick, and drops it at the next microtask
  if no send came. It is recorded in push-tags as not native, and the pending
  badge count it adds is emptied again. Its clear goes to the fork's runtime
  only (`forkOnlyFork`).
- Lifting the focus check lets the trigger claim the notification's tag where
  upstream dropped it. Two traces reach the official app, neither visible on
  it: its later pushes list that tag among the cleared ones (for a banner it
  never had), and a second "ready" or error for the same session within 5 s
  is dropped by upstream's cooldown, which the first one now started.
- The route answers two booleans, `configured` and `whileDesktopVisible`, and
  only to a loopback request that came through no relay, tunnel or proxy, the
  test upstream's local diagnostics use (`isLocalPeer` in `core-routes.ts`):
  a peer of `127.0.0.1`, `::1` or `::ffff:127.0.0.1`, no relay connection
  header or provenance, no forwarding header, and the tunnel auth's
  `classifyRequestScope` answering `local`. The last one catches a tunnel
  daemon that reaches the server over loopback with the tunnel's host. It
  writes only `whileDesktopVisible`, keeps the other keys, and keeps the file's
  permissions (600 as set up).

## Decisions

### Why a second runtime and not a per-device switch inside upstream's

Upstream's runtime decides relay or direct once for all devices, and its token
file, dead-token cleanup and config come in one piece. A second instance with
its own file keeps every upstream path byte for byte and needs three changed
lines in `apns-runtime.ts`; a per-device switch would rewrite its send, clear
and cleanup paths and conflict on every upstream change to them.

### Why the fork runtime ignores the environment variables

The variables are global. `OPENCHAMBER_APNS_ENVIRONMENT=production` would send
an Xcode build's sandbox token to the production host, and
`OPENCHAMBER_APNS_BUNDLE_ID` would change the fork's topic. The config file is
the fork runtime's only source, so variables set for upstream's direct mode
cannot reach the fork's phone and the fork cannot change upstream's behaviour.

### Why `runtime.ts` passes the factory in and does not alias the import

Importing `createApnsSplitFork as createApnsRuntime` would be one line, but
upstream's `main` adds an import right above upstream's `createApnsRuntime`
import, and git counts the neighbouring edits as a conflict. The
`registerNotificationRoutes` import line and the `apnsRuntime` creation sit in
parts of the file `main` has not touched, and passing `createApnsRuntime` in
keeps upstream's import in use.

### Why the setting lifts the focus check too, and not only the fanout's skip

In the desktop app's default mode the focus check drops a notification before
the fanout runs, so a setting in the fanout alone would change nothing for the
owner. The check is lifted only when the server also counts a desktop or browser
client as visible: in the desktop app both checks read the same window focus,
and the fanout then skips the official app as upstream does. A focused window
that reports no visibility (an in-app browser popup) keeps the check, because
there the fanout would send the official app a push that upstream drops.

### Why a visible-time push is recorded as not native

Recording it as native would make push-tags clear the tag with the fork's
newer id, send that clear through the relay to the official app, and stop
piggybacking the tag on later pushes. Keeping upstream's record exactly and
tracking the phone-only deliveries in the fork (tag to newest id, per
push-tags instance) leaves every official send and clear as it was. The fork
then clears its own deliveries when push-tags clears their tags, up to the
cutoff push-tags recorded, so a newer banner survives a partial clear. The
record is in memory: after a server restart such a banner goes with the next
push, whose `clear` list carries the tag.

### Why the fanout hook is its condition and not the skipped branch

Replacing the skipped branch would repeat upstream's payload builder in the
fork's line, which then goes stale whenever upstream changes the builder, and
upstream `main` rewrote the line next to it. Changing only the condition lets
upstream's own send line build the payload; the split learns from the
announcement that this one send is for the fork's app alone. The announcement
lives one tick, so a fanout without an APNs runtime cannot leave it for a later
push.

### Why the setting is read synchronously on each push

The fanout records the delivery and the badge in the same tick as it decides
to send, so the decision cannot wait for a file read. The file is a few hundred
bytes and is read only while a desktop window is focused or visible, and an
edit takes effect on the next push without a restart.

### Why a route of the fork's for the toggle, open to this Mac only

The setting lives in the fork's config file (next decision), which no upstream
route writes. The route answers two booleans and never the key id, team id or
key path. It refuses anything but a direct loopback request, the rule upstream
applies to its local diagnostics: the setting is about this Mac's window, and a
phone or a computer reaching the server through the relay, a tunnel or
`tailscale serve` has no reason to read the fork's config.

### Why the config file and not OpenChamber's settings

Settings belong to upstream (`apnsConfig` there already feeds upstream's direct
mode) and the official app writes the same `settings.json`. A file of the
fork's own, outside `~/.config/openchamber`, cannot be touched by the official
app and holds a path to the key, not the key.

# Fork: a "ready" notice when a turn ends while sub-agents still run

Upstream holds the "ready" notification back when a session goes idle while it
still has working child sessions or non-shell background jobs
(`isPausedForSubagents` in `runtime.ts`): OpenCode runs the parent again with
each sub-agent's result, so upstream treats the idle as a pause and announces
the idle after the last result.
An agent that hands work to sub-agents and ends its turn with a message for the
owner therefore sent nothing until every sub-agent was done.

## Ownership

`subagent-ready.fork.ts` owns the setting "Notify when a turn ends while its
sub-agents still run" (`notifyWhileSubagentsRun`, on by default), the two
checks the trigger runtime asks at an idle and at the ready claim, and the
route the Settings row reads and writes
(`/api/notifications/fork/while-subagents-run`). The row is
`packages/ui/src/fork/ForkSubagentReadySetting.tsx`, shown by
`ForkInboxPushSetting.tsx` above the iPhone section.

With the setting on, an idle that upstream holds back goes on to upstream's
own ready path: same text, payload, tag (`ready-<sessionId>`), cooldown (5 s
per session), presence rules and deliveries (desktop banner, open windows, web
push, both iPhone apps, extension channels). With it off, the idle is held back
as upstream does.

Hooks in upstream files:

| File | Edit |
| --- | --- |
| `runtime.ts` (notifications) | the import of `holdsForSubagentsFork` and `keepsThroughSubagentRunsFork` on the `push-fanout.js` import line (13); the idle check reads `holdsForSubagentsFork(pushTags, sessionId, await isPausedForSubagents(…))` (587); `keepsThroughSubagentRunsFork(pushTags, claim)` after the ready claim, on its line (657). 3 lines changed, none added |
| `routes.ts` | `registerSubagentReadyRouteFork(app)` on the `} = dependencies;` line (105), beside the iPhone setting's, and its import on the `settings-write-queue.js` import line (3): upstream `main` inserts an import right above the `node:http` line, where a second fork import would join that line's conflict. 2 lines changed, none added |
| `packages/web/test/isolated-data-dir.ts` | every web test file gets `OPENCHAMBER_INBOX_SETTINGS` in its own temporary data folder, written with the setting off (same line as the APNs config path) |

The fork code depends on: the idle check calling `isPausedForSubagents` only
for `session.idle` and returning before the turn-end conversion; the ready
path reaching `claimPushTag` once per announced idle, after the cooldown and
the presence check; a turn start (`session.status` busy with `turnStartedAt`)
skipping an open claim whose `skipTurnStart` is set and resetting the flag;
`skipTurnStart` being saved with the open tags; push-tags exposing `open` and
`persist`.

## Where the setting is stored

`~/.config/openchamber-inbox/settings.json`, `{ "notifyWhileSubagentsRun": false }`
to turn it off; `OPENCHAMBER_INBOX_SETTINGS` names another path. A missing or
unreadable file, or any value but `false`, means on. The server reads the file
at each idle with running sub-agents, so an edit needs no restart. The route
writes only its key, keeps the others, creates the folder (700) and the file
(600) when missing.

## Invariants

- With the setting off, every idle, claim and turn start behaves as upstream's.
- With it on, a held-back idle is announced only through upstream's ready path:
  no fork payload, tag or text.
- One banner per session: every notice for the session uses the tag
  `ready-<sessionId>`, so a later one replaces the earlier one on every device,
  and upstream's 5 s cooldown drops an idle that follows the last notice
  closer than that.
- One alert per run of sub-agents: once an idle with sub-agents running is
  announced, later such idles of the session announce nothing for as long as
  that notice is the session's open `ready-<sessionId>` tag, however far apart
  they come. An idle with no sub-agents running ends it (its notice is
  upstream's), and so does anything that clears the tag through upstream's
  paths: the owner viewing the session or sending it a message. The state is in
  memory, so after a server restart the next such idle announces once more.
- A ready banner sent or still shown while sub-agents run survives the turn
  start their next result causes (`skipTurnStart`, one turn start per idle with
  sub-agents running). The notice of the idle after the last sub-agent is an
  upstream claim again, and upstream's clearing applies to it. A view or a
  message from the owner clears either, as upstream.
- The setting does not depend on the APNs config: the route answers with or
  without `apns.json`, and the row shows in either case.
- The route answers and writes only for a loopback request that came through no
  relay, tunnel or proxy, the rule of the iPhone setting's route (the same
  check, tunnel classification included).

## Decisions

### Why the banner sent during sub-agent runs survives their results

Upstream clears a session's ready banner when its next turn starts. Each
sub-agent's result starts a turn of the parent, so the banner would vanish
seconds after it came, and when the parent then went idle again within 5 s of
the notice the cooldown dropped the replacement: the owner was left with
nothing to see. Marking the claim `skipTurnStart`, the flag upstream gives a
shared page's answer for the turn it wakes, keeps one banner up until a later
notice replaces it or the owner looks. Dropping the cooldown for these idles
was rejected: the owner would get a new alert for every sub-agent result.

### Why later idles while sub-agents run are held and not left to the cooldown

Sub-agents report seconds or minutes apart, so most of the parent's idles come
after upstream's 5 s cooldown has run out, and each made a new alerting push
and banner. The fork remembers the claim it announced and holds back every
later idle with sub-agents running while that claim is still the session's
open tag. Tying it to the open tag lets upstream's own clearing (a view, a
message from the owner) end it without a fork hook in those paths.

### Why its own settings file and not the APNs config

The setting changes desktop banners and the official app's pushes too, so it
must work and show without any iPhone setup; `apns.json` is read as unusable
while it lacks its key fields, and its route answers `configured: false` then.
OpenChamber's `settings.json` belongs to upstream and the official app writes
it. A second file in the fork's folder keeps the setting with the fork's other
data.

### Why web tests start with the setting off

The setting is on by default, so upstream's trigger tests that pin the
hold-back ("stays silent while the job list shows a subagent") would fail on
behaviour the fork changed on purpose. The test setup writes the setting off in
each test file's own data folder, so upstream's tests check upstream's
behaviour, and `subagent-ready.fork.test.js` checks the default, on and off
with its own files.

# Fork: worker outcomes stay with their parent

Worker completions and failures are quiet on the fork's desktop, browser,
extension notification channels and iPhone. The server checks the triggering
session's lineage, including OpenCode subagents and OpenChamber operator or
workflow children. The parent still announces its own ready and error events.
The existing "Notify when a turn ends while its sub-agents still run" switch
continues to govern the parent's ready notice during background work.

The existing subtask switch defaults to on. On the fork server it still
governs worker completion alerts to the official phone. The official phone
keeps its existing error behavior, presence rules and pairing route. If a
lineage read fails, the fork preserves the existing fallback: a ready event
with subtask notifications off stays quiet, and other outcomes may announce.

### Why the APNs split keeps the official route

The same server delivers to both phone apps. Worker outcomes the official
route already allows go there alone. They count toward that phone's badge.
Neither phone needs a new build.

### Why a worker ask still links to the worker

Questions, permissions and waiting pages keep their existing delivery and
tap target. The parent chat cannot surface every worker ask: its question
and permission display is directory-scoped, and it does not display a
worker's waiting page. An ask already issued by the parent uses its own
notification.
