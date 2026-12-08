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

Hooks in upstream files:

| File | Edit |
| --- | --- |
| `packages/web/server/runtime.ts` | `createApnsSplitFork` imported on the `registerNotificationRoutes` import line, and `apnsRuntime` created by `createApnsSplitFork(createApnsRuntime, {…})` (2 lines changed, none added) |
| `apns-runtime.ts` | optional dependency `directConfigFork`: when given, the relay is off and the APNs config comes from it alone (3 lines changed, none added) |
| `routes.ts` | `POST /api/push/apns-token` passes `body.topic` to `addOrUpdateApnsToken` (2 lines changed) |

The fork code depends on: `createApnsRuntime` taking its token file from
`APNS_TOKENS_FILE_PATH` and its server id from `relayKeyStore`; its return
shape (`addOrUpdateApnsToken`, `removeApnsToken`,
`removeApnsTokenFromAllSessions`, `removeApnsDevicesOfSessions`,
`sendApnsToAllUiSessions`, `clearApnsNotifications`, `resolveApnsConfig`); a dead
token answer removing the token through the runtime's own
`removeApnsTokenFromAllSessions`; and `sessionKeyFor` naming a UI session in the
token files.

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
   `p8Path` may start with `~/`.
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

- While a desktop or browser window of this server is visible, no phone gets a
  push (upstream's fanout, `push-fanout.ts`).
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

### Why the config file and not OpenChamber's settings

Settings belong to upstream (`apnsConfig` there already feeds upstream's direct
mode) and the official app writes the same `settings.json`. A file of the
fork's own, outside `~/.config/openchamber`, cannot be touched by the official
app and holds a path to the key, not the key.
