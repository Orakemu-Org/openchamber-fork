# OpenChamber Inbox (personal fork)

A personal fork of OpenChamber that shows the Inbox extension as a second view
of the left sidebar, with five fixed keys, moves stopping an agent from Escape to
⌃⌥X, lets an extension's service start a lead with a worktree and a link, and
installs as its own app,
"OpenChamber Inbox". The branch `inbox` holds the fork's commits on top of an
OpenChamber release tag; `upstream` is the official repository. Nothing here is
ever pushed.

How the sidebar part works and why: `packages/ui/src/fork/DOCUMENTATION.md`.

## What the fork changes

New files only (no upstream conflicts possible):

- `packages/ui/src/fork/`: the sidebar view, the keys, their tests and notes.
- `packages/web/server/lib/guests/service-host-start.fork.test.js`: the test of the
  `sessions.start` patch below.
- `packages/web/server/lib/openchamber-sessions/prompt-skills.fork.ts` and its
  test: `$skill` names on a programmatic first message become skill attachments,
  as the composer's are.
- `fork/`: this file, `update.sh` and `install.sh`.

Upstream files edited (these are where a rebase can conflict):

| File | Edit |
| --- | --- |
| `packages/ui/src/components/layout/MainLayout.tsx` | 2 lines: import and mount `ForkSidebarBody` instead of `SessionSidebar` in `LeftSidebar`; 2 more: the automatic draft under home does not close it (`autoDraftUnderHomeFork`) |
| `packages/ui/src/components/session/sidebar/sections/workFacts.ts` | a lead's open digest question counts as "needs an answer" |
| `packages/electron/package.json` | `build.productName` "OpenChamber Inbox", `build.appId` `dev.openchamber.desktop.inbox` |
| `packages/electron/auto-update.mjs` | `isAutoUpdateSupported` is always false; the update dialog's download refuses |
| `packages/electron/main.mjs` | the Help menu's "Keyboard shortcuts" item loses its `Cmd+.` / `Ctrl+.` accelerator, so `⌘.` reaches the page (the fork's Inbox key); File > New Worktree loses `Cmd+Shift+N` / `Ctrl+Shift+N`, which opens the Inbox's new-thread flow instead; the macOS app menu's Hide loses `Cmd+H`, which goes home |
| `packages/sdk/src/service-host.ts`, `packages/sdk/src/service-host-schemas.ts` | a service's `sessions.start` also takes `lead`, `worktree`, `branch`, `folder`, `link` and `skills` (at most 20 names), and its answer may carry `linked` |
| `packages/web/server/lib/openchamber-control/contracts.ts`, `service.ts` | `session.create` carries `skills` to the sessions route (same lines, no new ones) |
| `packages/web/server/lib/openchamber-sessions/routes.ts` | the first prompt of a created session goes through `sendPromptWithSkillsFork` with the request's `skills` (same line count) |
| `packages/ui/src/lib/guests/start-session.ts` | an extension's first message (`startSession`) attaches its `$skill` mentions through `guestMessageSkills` |
| `packages/web/server/lib/guests/service-host-api.ts` | `sessions.start` links `link` to the created session through `session.link`; a failed link answers `linked: false` and keeps the session |
| `packages/ui/src/lib/shortcuts/config.ts` | `abort_run` (stop the running agent) is `ctrl+alt+x` instead of `escape` |
| `packages/ui/src/hooks/useComposerAbortEscape.ts` | stops on one press of the `abort_run` key from anywhere in the window, instead of a double Escape in the composer |
| `packages/ui/src/hooks/useKeyboardShortcuts.ts` | 4 lines: the registry's `abort_run` handler goes, so one press stops once |
| `packages/ui/src/components/chat/composer/ui/ComposerActionButtons.tsx` | 1 line: the Stop tooltip names the key once |
| `packages/ui/src/components/ui/HelpDialog.tsx` | 1 line: the stop entry uses "Stop generating" (the old string said "double press" in every language) |

Upstream tests that fail on purpose and are not run by `update.sh`:
`packages/electron/scripts/canary-build-config.test.mjs` (expects the official
`appId`), `packages/electron/auto-update.test.mjs` (waits for a background
download that the fork never starts), and two cases of
`packages/ui/src/lib/shortcuts/schema.test.ts` ("keeps internal bindings
authoritative over persisted overrides" and "detects conflicts against
customizable and internal bindings"), which pin `abort_run` to `escape`. The
fork's `forkShortcuts.test.ts` covers the new binding instead, so those upstream
files stay untouched.

### What the fork-owned code depends on upstream

A release that changes one of these can break the fork without a rebase
conflict, so the smoke test below checks each of them:

| Fork file | Relies on |
| --- | --- |
| `ForkSidebarBody.tsx` | `LeftSidebar` passing `isSidebarOpen`, `peek`, `listControlsSlot`; `SessionSidebar` props `isVisible` and `listControlsSlot`; `PluginPane` props `mode` and `item`; `SidebarFooter` props |
| `SidebarViewToggle.tsx` | the top bar's list-controls slot being a flex row (`order-first` places the button) |
| `inboxGuest.ts` | `useGuestsStore` (`status`, `guests`), `isGuestActive`, the guest's `entry` |
| `useForkShortcuts.ts` | `guestSessionActions`, `runGuestSessionAction`, `useGuestActions`, `useSessionMessageRecordsForExport`, `shortcutRegistry.isSuspended()`, `hasActiveSelectionToolbar()`, `useSessionUIStore.currentSessionId`, the toast API |
| `forkShortcuts.ts` | `eventMatchesShortcut` and what it calls `mod` (Command in the desktop app on macOS, Control elsewhere) |
| `forkShortcuts.test.ts` | `SHORTCUT_SCHEMA` and `normalizeCombo` (fails if upstream takes one of the five keys, binds `ctrl+alt+x` to anything but `abort_run`, or binds Escape) |
| the `sessions.start` patch | `control.execute('session.create')` accepting `lead`, `worktree`, `branch`, `folder` and refusing `lead` with `ownWork`; `control.execute('session.link', { sessionId, directory, link })`; `GUEST_ATTACH_URL_MAX`, `GUEST_ATTACH_TITLE_MAX`, `isHttpsUrl` |
| the stop-key patch | `useComposerAbortEscape` being the only Escape-to-stop path (wired in `useKeyboardShortcuts` and `useMiniChatKeyboardShortcuts`); `stopCurrentOperation`; the `chat.chatInput.actions.stopGeneratingAria` string |
| `useInboxPeekGuard.ts` | `useSidebarPeek` closing on a document `pointerout` with no related target, and `peek.overlayRef` |
| `useInboxFrameFocus.ts` | the extension frame being an `iframe` inside the pane |
| `forkFocus.ts` | `focusChatInput` (the chat's message box), `useUIStore.setSidebarOpen` |
| `inboxFrameChannel.ts` | `PluginPane` titling its `iframe` with the guest's name (the rail's Inbox frame); the frame's `contentWindow` being the sender of the Inbox's `postMessage`; `zod` in `packages/ui`; for `open-draft`: `openNewSessionDraft`, `closeNewSessionDraft`, `setActiveProject` and `createWorktreeSession` |
| `guestSkills.ts` | `collectInlineSkillMentions`, `selectAvailableSkillsForDirectory`, `selectSkillsLoadedForDirectory`, `loadSkills`, `buildSkillMentionInstruction` and the `SkillMentions` shape `sendMessage` takes |
| `prompt-skills.fork.ts` | `client.skill.list()`, `session.prompt` taking `skills: [{ id }]`, `session.synthetic`, and OpenCode's "Skill not found" message (the composer's fallback in `message-queue/skills.ts`) |
| `inboxNames.ts` | `useSessionUIStore` (`availableWorktreesByProject` with `WorktreeMetadata.title` and `.branch`, `updateSessionTitle`), `useGlobalSessionsStore.entityById`, `useSessionDisplayStore.worktreeNameByBranch`, `setGitWorktreeTitle(directory, title, 'user')`, `normalizePath` |
| `home.ts`, `useForkHome.ts` | `setOpenGuestPage`, `isChatCoveredByPage`, `getAdmissionNavigationRevision` changing on the owner's navigation only, `useAutoOpenDraft` opening with `automatic: true`, `openGuestSession` calling `closeMainSurfaces`, `isImagePreviewOpen`, `isCommandPaletteOpen`, `isHelpDialogOpen`, the composer at `[data-chat-input="true"] .cm-content`, the terminal's `data-terminal-owner`, and `PluginPane` titling the page frame with the guest's name |
| `inboxUsage.ts` | `useQuotaStore` (`results` with `configured`, `lastUpdated`, `dropdownProviderIds`, `selectedModels`, `extensionProviders`, `ensureLoadedForRuntime({ refresh })`), `quotaProviderList`, `selectVisibleModelEntries`, `formatWindowLabel` and the `UsageWindow` shape (`usedPercent`, `remainingPercent`, `windowSeconds`, `resetAt`, `valueLabel`); for `open-usage`: `useUIStore.setSettingsPage('usage')` and `setSettingsDialogOpen` |
| `inboxNumbers.ts` | upstream's `switch_session_tab` being the bare `mod` prefix (`prefixStyle`) handled in the bubble phase of `useKeyboardShortcuts` (`forkShortcuts.test.ts` fails when it moves); no menu accelerator on `mod+1`…`mod+9`; the home frame being an `iframe` in `main` titled with the guest's name, and the sidebar pane carrying `data-fork-inbox-pane` |
| `forkShortcuts.ts` (`TAKEN_OVER_SHORTCUTS`) | upstream's `new_chat_worktree` defaulting to `mod+shift+n` and its handler listening on the window in the bubble phase (`forkShortcuts.test.ts` fails when the default moves) |
| `useSessionSearchSwitch.ts` | the window event `openchamber:sidebar-session-search` sent by `mod+k l` |
| `leadQuestionNeedsAnswer.test.ts` | `buildSidebarWorkFacts`, `getLeadDigest` and the lead metadata shape |

## Updating the fork

```sh
cd ~/Developer/openchamber-fork
fork/update.sh --check   # is there a newer release, and would the rebase conflict?
fork/update.sh           # rebase, install, checks, fork tests, build
```

`update.sh` refuses to run with uncommitted changes. On a new release it keeps
the current fork as branch `inbox-backup-<old tag>`, rebases the fork commits
onto the new tag, installs with the frozen lockfile and packages at least three
days old, runs `bun run check:changed -- --base <new tag>` and the fork tests,
builds the app and prints its path. It never installs, launches or pushes.

On a rebase conflict it stops and says so. Resolve the files, then
`git add <file> && git rebase --continue`, and finish with
`fork/update.sh --build` (install, checks, tests and build without rebasing).
To give up: `git rebase --abort`; the backup branch stays either way.

Measured once on this Mac, moving the fork commits from 2.8.2 to 2.9.0: no
conflicts, nothing done by hand; rebase 1 s, install 3 s (packages cached),
checks 20 s, fork tests under 1 s, build about 2 minutes (125 s, of which 28 s
downloading Electron the first time). Build in a checkout under your home
folder: electron-builder refuses to package from `/tmp` ("denied access to
system or unsafe path").

## Installing and rolling back

The fork and the official app share OpenChamber's data (`~/.config/openchamber`)
and must never run at the same time: quit one before opening the other.

Install or update, from Terminal after `update.sh` built the app:

```sh
cd ~/Developer/openchamber-fork
fork/install.sh --dry-run   # what it would do; changes nothing
fork/install.sh
```

`install.sh` stops while the official OpenChamber runs. It asks OpenChamber
Inbox to quit and waits up to 60 s for it to exit; if the app does not quit (an
open dialog, say), it stops without changing anything. It never force-quits.
Then it copies the newest `OpenChamber Inbox.app` under
`packages/electron/dist` next to the installed one under a hidden name, moves
the installed app aside, puts the new copy in place, deletes the app it
replaced, opens the new one and prints how to roll back. A failed copy or
rename leaves the installed app where it was, and a hidden copy left by an
interrupted install stops the next run until you delete it. It refuses any
bundle in those places whose bundle id is not `dev.openchamber.desktop.inbox`,
and it touches nothing else: not the official app, not the data folders.

`fork/install.sh --keep-previous` keeps the replaced app as
`OpenChamber Inbox (previous).app` instead, replacing an older one. Without the
flag, an existing `(previous)` copy is left alone.

The app is ad-hoc signed and not notarized; a copy built on this Mac opens
normally, a copied-in one may need right-click > Open once.

By hand, the same steps are: quit both apps; delete
`/Applications/OpenChamber Inbox.app`;
`ditto "<path printed by update.sh>" "/Applications/OpenChamber Inbox.app"`;
open it.

Smoke test after each update (the original spike criteria):

- [ ] The toggle button at the top of the sidebar switches between Sessions and
      Inbox; its tooltip names ⌃⌥F.
- [ ] The Inbox fills the sidebar's height and width.
- [ ] `⌘B` closes and reopens the sidebar; the Inbox is drawn right away, not blank.
- [ ] With the sidebar closed, hovering the left edge peeks it; moving into the
      Inbox keeps it open; moving out to the chat closes it.
- [ ] Clicking into the Inbox and pressing `j`/`k`/`?` acts in the Inbox.
- [ ] `Esc` in the Inbox with nothing open gives the keyboard back: typing
      right away lands in the chat's message box, and `⌘B` works again.
- [ ] From the chat: ⌘. shows and focuses the Inbox (opening the sidebar);
      ⌘. again gives the keyboard back to the message box.
- [ ] With an agent running: `Esc` (once or twice, in the message box or
      elsewhere) does not stop it; ⌃⌥X stops it; so does the Stop button. The
      Stop button's tooltip and Help (`⌘K H`) name ⌃⌥X.
- [ ] ⌃⌥F switches Sessions/Inbox from the chat and from inside the Inbox; when
      it lands on Sessions, typing goes to the message box.
- [ ] With a session open, ⌘⇧., ⌃⌥S and ⌃⌥E answer with the Inbox's toasts;
      after ⌘⇧. the Inbox selects the card of the session it opened. Inside the
      Inbox, ⌘⇧. does what `n` does.
- [ ] `Enter` or `n` in the Inbox opens a session and typing goes to its
      message box.
- [ ] A tile with a linked item shows its icon and identifier at the end of the
      second line; clicking it or pressing `o` opens the link, not the session.
- [ ] Hovering a tile's action button shows its name and key; hovering a tile
      shows the card beside it, in the sidebar and on the right rail.
- [ ] The Inbox panel can be open on the right rail at the same time.
- [ ] In the Inbox view the Settings gear at the bottom opens Settings, and
      `⌘K L` switches to Sessions with the search field focused.
- [ ] "New worktree" from the command palette opens while the Inbox shows.
- [ ] ⌘⇧N from the chat (sidebar on Sessions too) shows the Inbox with the
      new-thread flow open, and no worktree draft opens; inside the Inbox, ⌘⇧N
      and `c` open it as well. `1` then `Enter` opens a draft in a new
      worktree with the message box focused and nothing sent.
- [ ] A first message naming a `$skill` (start-work prompt, or the flow's
      message field) reaches the session with the skill attached.
- [ ] At launch the app opens on home (the Inbox board), the sidebar hidden and
      the board taking the keys; `Enter` on a card opens it and brings the
      sidebar back. ⌘H goes home from the chat; on home Escape changes nothing.
- [ ] ⌘H never hides the app: from the chat, from the sidebar Inbox and on home
      (where it changes nothing), the window stays; OpenChamber Inbox > Hide in
      the menu bar shows no key and still hides it; ⌥⌘H still hides the others.
      The Inbox panel's house button (tooltip "Home · ⌘H") goes home too.
- [ ] ⌘H on home goes back to the thread you were on (composer focused), with
      the board focused and after clicking the page around it; after opening a
      card from home, ⌘H twice returns to that card's thread. Right after
      launch, and once that thread is archived, ⌘H on home changes nothing.
- [ ] In the Inbox, `r` on a card renames its thread: the sidebar row and the
      tab show the new name. `r` on a worktree card renames its task, shown on
      the worktree's sidebar row. A card with two threads offers "Rename “…”"
      for each in its menu.
- [ ] Escape from the empty message box goes home; not with text in it, and
      not with Settings, the palette or another page open. Both home settings
      (the Inbox's Settings, "Home") take effect.
- [ ] Home takes the keyboard on arrival, with no click: after each way in,
      `c` opens the new-thread flow on the board (not in the hidden sidebar) and
      `j`/`k`/`h`/`l` move the board's cursor. The ways in: ⌘H from the message
      box; ⌘H with the sidebar Inbox focused; Esc from the empty message box;
      Esc twice starting in the sidebar Inbox; app launch; archiving the last
      open session; ⌘H again after opening a card from the board. (Inbox 4.1
      does this from the extension; with an older Inbox the hidden sidebar
      frame keeps the keys.)
- [ ] With the sidebar Inbox focused, closing the sidebar (⌘B) hands the keys
      to the message box; the hidden Inbox does nothing with them.
- [ ] Pausing Inbox in Settings → Extensions falls back to Sessions; enabling it
      brings the Inbox back.
- [ ] Home's `v` cycles Board, Grid, Focus and Limits. Limits shows the
      providers ticked in Settings › Usage (none ticked: a note pointing there);
      `r` refreshes, `Enter` opens Settings › Usage. Focus shows slim limit lines
      under its pills.
- [ ] Holding ⌘ shows ⌘1…⌘9 on the Inbox's tiles (sidebar and home) after a
      moment, gone on release. ⌘3 opens the third numbered thread from the chat,
      the sidebar Inbox and home, with the composer focused. With no Inbox shown
      (sidebar on Sessions, not home), ⌘1…⌘9 switch session tabs as upstream.
- [ ] A finished thread opened from the Inbox stays in Needs you as "To handle";
      ⌃⌥D in its chat marks it handled (toast), as do `x` and the card menu.
- [ ] Light and dark themes both look right.

Roll back: the quickest way is the official app (below). To get an older fork
back, build it from the `inbox-backup-<tag>` branch `update.sh` kept, in a
worktree under your home folder (electron-builder refuses `/tmp`):

```sh
cd ~/Developer/openchamber-fork
git worktree add ../openchamber-fork-rollback inbox-backup-<tag>
cd ../openchamber-fork-rollback
bun install --frozen-lockfile
CSC_IDENTITY_AUTO_DISCOVERY=false OPENCHAMBER_DESKTOP_CHANNEL=canary \
  bun run electron:build -- --mac dir --arm64 -c.mac.notarize=false
```

Then quit OpenChamber Inbox, delete `/Applications/OpenChamber Inbox.app` and
`ditto "packages/electron/dist/mac-arm64/OpenChamber Inbox.app" "/Applications/OpenChamber Inbox.app"`.
With `--keep-previous` at install time, rolling back is only: quit it, delete
`/Applications/OpenChamber Inbox.app`, rename `OpenChamber Inbox (previous).app` back.

Back to the official app: quit OpenChamber Inbox and open OpenChamber. Its
data is the same, so sessions and settings are where they were. Things the
two apps share or hand over (see the identity notes below) settle themselves
on the official app's first launch. To remove the fork completely, delete
`/Applications/OpenChamber Inbox.app`; the fork keeps no data of its own beyond
the sidebar view choice in the app's local storage.

### Identity notes: what still collides with the official app

The fork has its own bundle id (`dev.openchamber.desktop.inbox`), app name,
notification helper (`dev.openchamber.desktop.inbox.notifications`) and
background-server LaunchAgent (`dev.openchamber.desktop.inbox.server`), and it
never downloads official updates. It still shares, because the code names them
from the hard-coded app name "OpenChamber" (`entry.mjs` calls
`app.setName('OpenChamber')`) or from the shared data folder:

- **User data folder** `~/Library/Application Support/OpenChamber`: window
  state, local storage, the single-instance lock and the background server's
  control socket. The lock keeps both apps from running at once. The server
  handover works: each app replaces a background server that is not its own
  build when it starts.
- **Logs** in `~/Library/Logs/OpenChamber`.
- **Server port**: both read `desktopLocalPort` from `~/.config/openchamber/settings.json`.
- **`openchamber://` links**: each app makes itself the handler when it starts,
  so links open whichever app ran last.
- **Login items**: if "keep the server running" or "open at login" is on in
  both apps, both register at login and their servers replace each other.
  Turn these on in one app only.
