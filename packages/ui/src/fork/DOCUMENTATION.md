# Fork: Inbox in the left sidebar

This folder holds everything a personal fork adds on top of an OpenChamber
release: the owner's Inbox extension as a second view of the left sidebar,
fixed keys for it, and the hooks its version 4 needs (skills on its first
messages, the new-thread flow). Upstream files carry only the hooks listed below, so a
rebase onto a new release touches as few upstream lines as possible.

## Ownership

- `sidebarView.ts`: the chosen view (`sessions` or `inbox`), persisted in
  `localStorage` under `fork-sidebar-view`, and the focus request counter for
  the focus key. A stored value that is not one of the two views reads as
  `sessions`.
- `inboxGuest.ts`: whether the Inbox can show (`available`, `pending` while the
  extension catalog loads, `unavailable`).
- `ForkSidebarBody.tsx`: the left sidebar's body. It replaces `SessionSidebar`
  as the child of `LeftSidebar` in `MainLayout.tsx`.
- `SidebarViewToggle.tsx`: the switch button, portalled into the sidebar top
  bar's list-controls slot.
- `forkShortcuts.ts`, `useForkShortcuts.ts`: the fork's keys and their window
  listener. `⌘.` (`mod+.`) focuses the Inbox, `⌘⇧.` (`mod+shift+.`) runs Next
  needs me, `⌃⌥F` switches between Sessions and Inbox, `⌃⌥S` and `⌃⌥E` snooze and
  settle the open session's card, `⌘H` goes home, and `⌘⇧D` sends
  `mark-handled { sessionId }` to a mounted Inbox frame (the visible one, else
  home's, else the sidebar pane's), with a toast when none is mounted.
  The renderer and Electron ignore saved bindings that would take this chord,
  including the renderer's held-modifier sequence form, without rewriting settings.
- `inboxNumbers.ts`: `⌘1`…`⌘9` while an Inbox shows (Inbox 4.5). In the capture
  listener of `useForkShortcuts.ts`, the modifier pressed alone pushes
  `numbers { held: true }` to the visible Inbox frame (home's frame when home
  shows, else the sidebar pane on the Inbox view), its release, a blur or any
  other key `numbers { held: false }`; `mod+digit` pushes `open-number { n }`
  and stops the event before upstream's `switch_session_tab`. With no Inbox
  visible nothing is taken.
- `inboxUsage.ts`: usage limits for the Inbox (4.5). `get-usage` answers the
  providers ticked in Settings › Usage with their selected models, grouped as
  `useUsageProviderGroups` does (in plain code: that hook needs React),
  ticked-but-unconfigured ones as `Not connected`, errors clipped to 160
  characters with e-mail-like text removed, and never `accountLabel`. It asks
  the quota store to refresh when the data is missing, older than 3 minutes or
  `refresh: true` is passed, at most every 15 s, waiting up to 8 s.
  Contract for Codex (`id: 'codex'`): the entry always carries
  `login: 'opencode'`, which says its numbers (or its unavailable state) are
  for the ChatGPT login OpenCode itself spends; the server never returns the
  Codex app's numbers for another account
  (`packages/web/server/lib/quota/providers/FORK.md`). When that login's usage
  cannot be read, `rows` is empty, `error` is the full sentence ("Usage
  unavailable for OpenCode's ChatGPT login: …") as before, and
  `unavailable: { reason }` carries the plain reason after the colon (at most
  160 characters, e-mail-like text removed), so the Inbox can label it. Other
  providers carry neither field.
  `open-usage` opens Settings on its Usage page.
- `forkFocus.ts`: opening the sidebar, switching the view, and giving the
  keyboard back to the chat's message box.
- `inboxFrameChannel.ts`: the private channel with the Inbox frame. Version 1
  is the two fire-and-forget messages `return-focus` and `switch-view`. Version
  2 has requests with ids and answers: `hello` (the version, the actions, a
  kept event, `homeKey` for the Home button and `handledKey` for the Mark handled
  tooltip; the phone advertises neither key),
  `return-focus`, `switch-view`, `list-skills` (a project's skills,
  and the `$name` mentions in a text), `open-draft` (the app's own draft for a
  project, in its folder or a new worktree), `new-thread`, and (Inbox 4.4)
  `worktree-names`, `rename` and `rename-task`, and (Inbox 4.5) `get-usage`
  and `open-usage`; and the events the fork pushes: `new-thread`, and (4.5)
  `numbers`, `open-number` and `mark-handled`.
- `inboxFrames.ts`: which frames are the Inbox's (see Invariants);
  `ForkInboxPanelMark.tsx`: the container that marks its panel on the rail.
- `inboxNames.ts`: names for the Inbox (4.4). `worktree-names` lists every
  worktree the app knows (`availableWorktreesByProject`) once, by normalized
  folder, with its branch and task title, plus the "name worktrees by branch"
  setting, so the Inbox names a worktree card as its native row
  (`useWorktreeWork`). `rename` renames a session with the session store's
  `updateSessionTitle` (what the sidebar's Rename and the header's
  `rename_current_session` call); `rename-task` renames a worktree's task with
  `setGitWorktreeTitle(directory, title, 'user')` (what the worktree row's
  "Rename" calls). A session or worktree the app does not hold is refused with
  `NOT_FOUND`; a failed write answers `FAILED`.
- `home.ts`, `useForkHome.ts`: home, the Inbox's full-screen page as the app's
  start screen. Going home opens the Inbox page, hides the left sidebar (the
  persisted `hiddenByHome` flag says the fork hid it) and focuses the page
  frame, again after it loads. While home's frame is not there yet it waits
  for it, only when the Inbox has a page entry, and stops waiting when home
  closes or after 10 s. The phone's home frame is never focused this way. Its two settings, "open home at launch" and
  "Escape goes home" (both on), are stored here in `localStorage` under
  `fork-home` and read and written by the Inbox over the channel
  (`home-settings`).
- `ForkGuestPage.tsx`: the desktop's full-screen extension page in `main`. Any
  page shows as upstream's did; the Inbox page (home) keeps its frame mounted
  after its first opening, hidden while home is closed.
- `relayDocuments.ts`: drops the extension documents kept for relay frames
  whenever the event stream connects again (`forgetRelayDocuments`).
- `guestSkills.ts`: which `$name` mentions in an extension's first message are
  skills, with the composer's own functions.
- `TAKEN_OVER_SHORTCUTS` in `forkShortcuts.ts`: upstream chords the fork takes
  over. `mod+shift+n` (upstream's `new_chat_worktree`) opens the Inbox with its
  new-thread flow. `mod+1`…`mod+9` (upstream's `switch_session_tab`) are taken
  only while an Inbox shows (`inboxNumbers.ts`).
- `useInboxFrameFocus.ts`, `useInboxPeekGuard.ts`: frame focus for the focus
  key, and hover peek over a frame.
- `composerLeft.ts`: `←` from an empty composer moves the keyboard to the
  sidebar Inbox, the path `⌘.` takes (`focusSidebarInbox` in `forkFocus.ts`).
  `keysOwned.ts`: whether a popup, the selection toolbar or a suspended
  shortcut registry owns the keys (`keysOwnedElsewhere`), shared by the fork's
  keys, `←` and Escape-goes-home.
- `inboxFocused.ts`: the `inbox-focused` event for the two paths that hand
  the keyboard to the sidebar Inbox (`⌘.`, `←`).
- `ForkOpenNextNotice.tsx`: the open-next notice above the composer, portalled
  into the main column's composer slot while a countdown runs.
- `frameEvents.ts`, `ownerSent.ts`, `openNext.ts`: the next thread after the
  owner replies (Inbox 5.10): which frames asked for which events, the
  `message-sent` event, and the `open-next` countdown and toast. The contract
  is in "The next thread after a reply" below.
- `sessionTabs.ts`: which sessions have an open tab in this window, for the
  Inbox (`session-tabs`, `tabs-changed`); the contract is in "Open tabs"
  below.
- `useSessionSearchSwitch.ts`: `mod+k l` (open session list) while the Inbox
  shows.
- `ForkInboxPushSetting.tsx`: the "OC Inbox on iPhone" section of Settings ›
  Notifications, one box: "Send to OC Inbox while this window is in front". It
  reads and writes the server's fork route
  (`/api/push/fork/while-desktop-visible`) and renders nothing until the route
  says the fork's push is configured. The route answers only this Mac, so the
  section shows in the desktop app and in a browser on the Mac, never on a
  phone, another computer or over the relay; VS Code never asks. What the
  setting does on the server: `packages/web/server/lib/notifications/FORK.md`.
- `ForkSubagentReadySetting.tsx`: the "OpenChamber Inbox" section of Settings ›
  Notifications, one box: "Notify when a turn ends while its sub-agents still
  run" (on by default). `ForkInboxPushSetting` renders it above the iPhone
  section, and it shows whether or not pushes to OC Inbox are set up, because
  it also changes desktop banners. It reads and writes
  `/api/notifications/fork/while-subagents-run`, which answers this Mac only,
  like the iPhone setting's route. The server side, and why the banner survives
  the sub-agents' results: the sub-agent section of
  `packages/web/server/lib/notifications/FORK.md`.
- `page-events` (Inbox 5.9 and later, phone only): the page names the bar
  events it handles beyond `new-thread` and `open-settings`, `{ events: string[] }`
  (at most 10 names of 1 to 40 characters) → `{ done: true }`. The names are
  kept with the page status in `phoneHomeStatus.ts` and cleared with it when
  the page closes.

Upstream hooks:

- `components/chat/composer/input/createComposerKeyHandler.ts`: on the
  `isAnyAutocompleteOpen` line, `leftToInboxFork(e, { text, hasContent, mode,
  popupOpen, mobile })` returns from the handler when it took the key; its
  import on the `composer/text` import line.
- `components/chat/composer/input/useComposerSubmission.ts`: `composerSentFork`
  after a send succeeded, on the `sendPromise.then` line and on the line after
  a magic slash prompt's send; its import on the `saveAttachmentsHeldForSend`
  import line.
- `components/chat/usePermissionResponse.ts`: `ownerAnsweredFork(…, 'permission')`
  after `respondToPermission` on the same line; its import on the
  `permissionSummary` import line.
- `sync/session-actions.ts`: `ownerAnsweredFork(…, "question")` after
  `noteLocalFormReplied` in `replyToForm` and in `sendRecoveredFormAnswer`
  (same lines); its import on the `session-selection` import line.
- `components/chat/column/ChatViewport.tsx`: the floating composer's
  `--chat-tail-reserve` also adds `var(--fork-open-next-reserve, 0px)` (same
  line), which the open-next notice sets on the chat column while it shows.
- `components/layout/MainLayout.tsx`: the `ForkSidebarBody` import replaces the
  `SessionSidebar` import, and `<ForkSidebarBody …/>` replaces
  `<SessionSidebar …/>` inside `LeftSidebar`.
- `components/session/sidebar/sections/workFacts.ts`: a lead's open digest
  question counts as `needsAnswer` (cached per record with the other record
  facts). Its test is `leadQuestionNeedsAnswer.test.ts` here, so upstream tests
  stay untouched.
- `components/layout/MainLayout.tsx`: a newly opened draft closes full-screen
  pages unless `autoDraftUnderHomeFork()` says it is the automatic draft under
  home (one changed line, one import).
- `components/layout/MainLayout.tsx`: the extension page block in `main` is
  `<ForkGuestPage page={guestPage} pages={guestPages} />`, and its import
  replaces the `PluginPane` import (one line for the four-line block).
- `components/layout/ContextSurfacePanes.tsx` and `apps/MobileWorkspaceDrawer.tsx`:
  `ForkInboxPanelMark` around `GuestPanelContent` (same lines), and its import on
  an existing import line, so the Inbox's rail and drawer panels count as Inbox
  frames.
- `components/layout/PluginPane.tsx`: `reuseDocument` is also on for
  `surface === 'page'` (same line), so a page frame over the relay takes the
  document `frame-url.ts` kept for the same key.
- `lib/guests/frame-url.ts`: `forgetRelayDocuments()` empties the kept
  documents (one line added).
- `lib/guests/start-session.ts`: `sendGuestFirstMessage` passes
  `guestMessageSkills(text, directory)` as `skills`, so `$name` mentions in an
  extension's first message attach as the composer attaches them.
- `components/sections/openchamber/NotificationSettings.tsx`: the
  `ForkInboxPushSetting` import on the `@/lib/utils` import line, and
  `<ForkInboxPushSetting />` after the background push section.
- The service route (`packages/sdk`, `packages/web/server/lib/openchamber-control`,
  `openchamber-sessions/routes.ts`): `sessions.start` takes `skills` (names);
  every session action of the control route (`create`, `send`, `fork`) carries
  them, and the prompt it sends goes through `sendPromptWithSkillsFork` in
  `openchamber-sessions/prompt-skills.fork.ts`.
- Stopping a run (`abort_run`): `lib/shortcuts/config.ts` binds it to
  `ctrl+alt+x` instead of `escape`; `hooks/useComposerAbortEscape.ts` stops on
  one press of that key from anywhere in the window (pinned columns and Mini
  Chat included) instead of a double Escape in the composer;
  `hooks/useKeyboardShortcuts.ts` drops the registry handler that a press would
  otherwise also reach; `ComposerActionButtons.tsx` names one key in the Stop
  tooltip; `HelpDialog.tsx` describes it with the existing "Stop generating"
  string, since the old text said "double press" in every language.

- The phone (the mobile shell, `apps/MobileApp.tsx`, in the iOS and Android app
  and in hosted mobile web):
  - `phoneInbox.ts`: whether the Inbox can show on the phone (on, approved, and
    opted into the phone for both its page and its panel) and the drawer's
    chosen view, persisted under `fork-phone-sidebar-view`, `inbox` by default.
  - `useForkPhoneShell.ts`, mounted by the drawer body (one drawer is mounted at
    all times while connected): home at launch through `useForkHome`, home again
    when the app comes back to the foreground with nothing open, and the frame
    channel for phone frames.
  - `ForkPhoneSidebar.tsx`: the Inbox/Sessions switch in the drawer header and
    the drawer body that holds the Inbox panel beside the native list.
  - `ForkPhoneHomeButton.tsx`: `ForkPhoneHomeSlot`, which wraps the agent
    button at the end of the composer's bottom row (`useComposerRows.tsx`) and
    puts Home after it, the rightmost target under the send button.
  - `ForkPhoneGuestPane.tsx`: the guest page's pane in `MobileApp`. For the
    Inbox page it adds the bar that goes back to the thread home was opened
    from, its button at the right where Home sits in the thread, and fills the
    host's bar: the status under "Inbox", then New thread and settings, which
    it forwards to the frame as the `new-thread` and `open-settings` events.
  - `phoneHomeStatus.ts`: the status the Inbox page reports (`page-status`),
    cleared when the page closes.
  - New list in the bar (`PhoneHomeBarButtons` in `ForkPhoneGuestPane.tsx`):
    the Inbox's list icon with a plus, named "New list", before New thread. It
    shows once the page listed `new-list` in `page-events`, and a tap pushes
    the `new-list` event to the page frame.
  - `appLinks.ts`: the iPhone app's own link scheme, `openchamber-inbox`, which
    `parseDeepLink` reads like `openchamber://`. `fork/ios-device.sh` reads the
    scheme from this file.

The fork's Electron edits (app name, bundle id, updates off), its update
routine, the smoke test, how to install and roll back, and how to build the
iPhone app are in `fork/README.md` at the repository root.

## Invariants

- `SessionSidebar` stays mounted in both views. It owns `NewWorktreeDialog`,
  `UpdateDialog`, `ProjectEditDialog` and about ten shortcut registrations. In
  the Inbox view it gets `isVisible={false}`, sits behind the Inbox pane
  (negative `z-index`, so nothing lies over the frame) in an absolutely placed
  wrapper with `opacity: 0`, `pointer-events: none` and `inert`, and gets no
  list-controls slot, so its controls render inside its
  own hidden header instead of above the Inbox. In the sessions view the
  wrapper is `display: contents`, so its layout is exactly upstream's.
- The Inbox view keeps the sidebar footer: it renders upstream's
  `SidebarFooter` (Settings gear and instance menu) under the pane, because
  the session list's own footer is hidden with the list. Its update button is
  off; the fork is updated by `fork/update.sh`, not by the app.
- `mod+k l` sends `openchamber:sidebar-session-search`, which the session list
  only listens for while it is visible. While the Inbox shows, the fork catches
  the event, switches to Sessions, and sends it again once the list's listener
  is back, so the search field still gets focus.
- The Inbox pane mounts `PluginPane` with `item={null}`, so it never takes an
  item parked for the rail panel. The rail panel of the same extension runs in
  its own frame next to it.
- The view falls back to sessions when the Inbox extension is missing, paused,
  unapproved or has no panel entry, or on mobile. The stored choice is kept, so
  enabling the extension again brings the Inbox back.
- The keys match through the host's `eventMatchesShortcut`: the Control-Option
  ones by physical key with exactly Control and Option held, so the character
  macOS Option produces does not matter; `mod+.` and `mod+shift+.` with Command
  in the desktop app on macOS and Control elsewhere, as every host `mod` binding,
  and Shift exactly as written. The host compares characters and Shift turns
  "." into ">", so the fork hands it the Period key by its code. The desktop
  app's Help menu no longer claims `Cmd+.` (`packages/electron/main.mjs`), or the
  key would never reach the page; for the same reason the macOS app menu's Hide
  item has no key, so `mod+h` (Command-H) goes home and never hides the app. They do nothing while the
  shortcut registry is suspended (Settings recorder, menus that suspend it, the
  selection toolbar), while a portalled menu, dialog or listbox or a modal
  dialog is shown, during IME composition, on key repeat, or when the event was
  already handled. A dialog role inside the app root that is not modal does not
  count: the chat's pending-question card is one, and it shows exactly when
  Next needs me is wanted.
  `forkShortcuts.test.ts` fails when an upstream default binding takes one of
  the combinations, alone or as a sequence leader, when anything but
  `abort_run` binds `ctrl+alt+x`, and when anything binds Escape.
- Escape never stops a run. It still closes menus, dialogs and popovers and
  hands the keyboard back from the Inbox; stopping is `ctrl+alt+x` or the Stop
  button.
- No app key, these included, fires while an extension frame has focus: keys go
  to the frame's document. The Inbox handles `⌘.`, `⌘⇧.` (as its own `n`) and `⌃⌥F` itself and posts
  `{ channel: 'openchamber-inbox-fork', v: 1, action }` to the parent, with
  `return-focus` for `⌘.` and for `Esc` with nothing left to close, and
  `switch-view` for `⌃⌥F`. The fork accepts the message only while the Inbox
  extension is available, only from an Inbox frame, and only in exactly that
  shape (`inboxFrameMessageSchema`, a strict object). Any other message is
  ignored. The official app ignores it too, and the frame still calls
  `window.parent.focus()`, so there the window gets the keyboard back.
- An Inbox frame (`inboxFrames.ts`) is an extension frame (`sandbox` exactly
  `allow-scripts`, as `PluginPane` draws it) inside a container the fork marks:
  the sidebar pane and the phone drawer's pane (`data-fork-inbox-pane`), home
  (`data-fork-home` on the desktop, `data-fork-phone-home` on the phone), and
  the Inbox's own panel on the right rail and in the phone's workspace drawer
  (`data-fork-inbox-panel`, set by `ForkInboxPanelMark` for the Inbox's mode
  only). A frame inside the chat column (`data-chat-column`), a dialog
  (`data-slot="dialog-content"`) or a guest popover is refused even inside a
  mark. A message counts only when its `event.source` is the `contentWindow` of
  such a frame. Home's focus, the number keys and `mark-handled` find their
  frame with the same check, so a frame's `title` never decides anything.
- Giving the keyboard back to the chat always runs `window.focus()` and then
  `focusChatInput()`. `⌃⌥F` from the chat or from the frame does it whenever the
  result is Sessions.
- Version 2 requests pass the same frame check as version 1 and must match one
  member of `inboxFrameRequestSchema` exactly (a strict discriminated union).
  Answers `{ channel, v: 2, replyTo, ok, result | error }` go only to the
  sender's own window (`event.source`), never broadcast. Pushed events are
  `{ channel, v: 2, event, payload }`. An older Inbox never sends `v: 2`, and an
  older fork never answers `hello`, so each side falls back by itself.
- A skill mention attaches exactly when the composer would attach it: the name
  is in `selectAvailableSkillsForDirectory` for the session's folder (policy
  filtering included). A name OpenCode cannot resolve becomes the composer's
  hidden instruction sentence, also on "Skill not found". Text without `$` (or
  its full-width forms) sends exactly as before.
- Home opens at launch (setting on) once the Inbox is available. On the
  desktop it also waits for the last-session restore to settle: a session is
  open, or none was remembered, or the loaded session list no longer has it,
  because `MainLayout` closes every page when a session is selected and the
  restore would close home afterwards. The phone does not wait: nothing in
  `MobileApp` closes the page on a selection, so the restored thread opens
  under home. It also opens when no session is left open (the current session
  goes away in an update that opens no draft of the owner's; the automatic
  draft comes later; with home already open it stays), and on `mod+h`
  from anywhere, the Inbox frames included (off macOS, Ctrl+H in a focused
  terminal stays the terminal's Backspace). On home the same key goes back
  (`toggleHome`, 4.4) to the thread recorded when the owner went home (the key,
  the channel's `go-home`, Escape): the session is made current again if it is
  not, and the page closes. Home the app opened by itself (launch, no session
  left) records none, and a thread archived meanwhile counts as none: then the
  key changes nothing. It
  closes as every full-screen page does: a session or a draft the owner opens,
  or another page. When it closes, the sidebar comes back if `hiddenByHome` is
  set; opening the sidebar by hand while on home clears the flag. With "open
  home at launch" off, a flag left from the last run brings the sidebar back at
  start.
- On the desktop, home's frame stays mounted once home has opened. While home
  is closed its pane is laid out under the chat with `opacity: 0`,
  `pointer-events: none` and `inert` (`guestPaneVisibility`), and a frame that
  still has the focus when home closes is blurred, so keys never reach a hidden
  Inbox. Coming back shows the same document with the Inbox's state (view,
  cursor, scroll) as it was left. The frame goes away when the Inbox leaves
  the guest pages (paused, unapproved, removed, another server), and reloads in
  place when its version or `revision` changes, as every extension frame does.
- Over the relay a page frame reuses the document read for the same frame key
  (server, guest, entry, version, `revision`, grants), so going home again
  reads nothing. Kept documents are dropped each time the event stream connects
  with a new connection id, which a restart of the server always causes.
- Escape goes home only with its setting on, when at keydown (a window capture
  listener, before any handler) home and every other full-screen page,
  Settings, the image preview, the palette, Help and any popup that owns the
  keys are closed, and the key came from no terminal, no code editor and no
  field holding text (the empty composer counts). It then acts in the bubble
  phase only if no handler called `preventDefault`. Repeats, IME composition
  and modified Escapes never count. On home Escape changes nothing: keys there
  go to the page frame, which keeps its Escape.
- `←` (no modifier, no repeat) moves the keyboard to the sidebar Inbox only
  on the desktop, from the main column's composer, when the composer is empty
  (no text, not even a space, no attachment, no inline comment or reference
  chip, normal mode: not shell and not `/btw`), no autocomplete is open, no IME
  composition runs, the sidebar is open on the Inbox view with its frame laid
  out, and `keysOwnedElsewhere()` is false. Then it runs `⌘.`'s path
  (`focusSidebarInbox`) and the Inbox puts its cursor on the open thread's
  card as it does for `⌘.`; the key does not reach the editor. Otherwise the
  composer's own handling goes on unchanged. A hidden or peeking sidebar, or
  the Sessions view, never opens for it: `⌘.` does that.
- `mod+shift+n` is taken in a window capture listener before upstream's
  bubble-phase handler sees it, only while the Inbox is available and no
  portalled or modal popup owns the keys. It opens the sidebar on the Inbox,
  focuses the frame and sends `new-thread`. The event is kept for 5 s and
  handed to the next `hello` from the sidebar pane's frame (home's and the
  rail's never take it), because switching the sidebar from Sessions mounts a
  new frame that cannot hear the push.

- On the phone the frame channel answers for the drawer's and home's Inbox
  frames and offers no action only a keyboard sends (`return-focus`,
  `switch-view`, `new-thread`); it refuses them with `NOT_SUPPORTED` and says
  `homeKey: null`. Pushed events go to the desktop sidebar only. `page-status`
  is offered on the phone only.
- The phone's Inbox bar shows New thread and settings only after the page
  reported its status in this opening, so an Inbox that does not draw its
  header into the bar (the official app's, or an older version) keeps its own
  buttons and never gets dead ones.
- New list shows in the phone's Inbox bar only while the page of this opening
  listed `new-list` in `page-events`, so an Inbox that cannot create a list from
  the bar never gets a button that does nothing. The bar's buttons draw 40 px
  as every phone header button and take taps over 44 px (an `::after` 2 px
  around each); with three of them the bar fits 375 px, the status text
  truncating.
- `open-draft` closes full-screen pages after the draft opens, so a blank
  thread started from home shows at once on the phone; the desktop's
  `MainLayout` already did the same on a new draft.
- The phone drawer's native list stays mounted, inert and transparent under the
  Inbox view, like the desktop's. The drawer closes when a thread or a draft
  opens and when home opens. The Inbox panel frame is created on the first open
  of the Inbox view, not at app start.
- Opening the drawer from a thread is the upstream leading-edge swipe
  (`useEdgeSwipe` on the chat); the fork adds no gesture.
- Home at launch runs once per connection (`getRuntimeKey`) and page load: a
  remount of the component that holds it, such as the drawer when a tablet
  changes layout, does not open home again; connecting to another server does.

## Decisions

### Why the iPhone push setting is a section of its own with English text

It is a fork setting about the fork's own app, so it sits apart from upstream's
delivery and event rows, outside the condition that hides those while desktop
notifications are off: phone pushes do not depend on them. Its text is English
like the rest of the fork's UI, and it has no Settings search entry, because
translations and search entries live in upstream's locale dictionaries and
registry, and adding to them would edit some twenty upstream files. The
explanation stays visible under the box, since the label alone does not say
that pushes already reach the phone while the window is in the background, or
that the official app is not affected.

### Why New list waits for `page-events` and does not come with `page-status`

`page-status` already passes a strict schema in forks that predate New list, so
a new field there would make those forks refuse the status and drop the whole
bar. A separate phone action listed in `hello` lets the Inbox ask only a fork
that offers it, and lets the fork show the button only to an Inbox that said it
handles the event; neither side needs the other's version.

### Why New list draws its icon in the fork

The Inbox's icon is its own stroke drawing (three lines and a plus), and
Remixicon's nearest glyph is a different one; taking that would add a name to
the generated upstream sprite. The fork draws the Inbox's paths in an inline
`svg` at the stroke width of the bar's Remixicon glyphs, so the bar shows the
icon the owner knows from the Inbox's own header.

### Why the sub-agent setting is a section of its own

It changes desktop banners, web push and the official app's pushes, so it
cannot sit under "OC Inbox on iPhone", which also stays hidden until the
iPhone push is set up. A section of the fork's own beside it keeps the
iPhone section and its documentation as they were.

### Why the phone's way back from home is a bar under the frame and not a floating button

A floating button over the page covered the rows of the Inbox's own bottom
sheets, which are drawn inside the frame where the app cannot see them. A bar
below the frame takes 52 px only while there is a thread to go back to, and
nothing in the frame can sit under it. It names the thread, so it reads as
where it goes.

### Why kept relay documents go on every reconnect and not only when the revision changes

The frame key holds the extension's `version` and `revision`. A folder install
such as the Inbox keeps one version, and the server counts `revision` in
memory from 0 on every start, so a phone that stays open while the Mac's
server restarts with new files sees the same key for a different `main.js`.
The server offers no start id, and the event stream reconnects after every
restart, so the fork drops the kept documents on a new connection. The price is
one read after a network blip or a return to the foreground; a document kept
for the whole page life was rejected because it could run old extension code
until the app restarts. The drop covers block and background frames too, which
had the same gap.

### Why the desktop keeps home's frame mounted and the phone does not

Coming back to home rebuilt the frame: a new grant, the document, the
handshake and the Inbox's first requests, and the Inbox lost its cursor and
view. On the desktop the page sits in `main` beside the chat, so keeping it is
a hidden pane in the same place, the way the sidebar keeps the session list.
On the phone the page lives inside `MobileFullscreenSurface`, which mounts its
content only while open. Keeping it there needs a fork copy of that surface
(header, safe areas, focus trap, Escape) kept mounted in `#mobile-surface-root`,
where a surface's place in the stack is its mount order: a surface opened
before home would then cover it, and raising home's `z-index` would cover the
Settings page home opens. It would also keep a second Inbox document alive in
the phone's web view next to the drawer's panel. The phone gets the kept relay
document instead, which removes the reads from every return.

### Why the phone's hooks sit in the drawer and the guest pane, not in `MobileShell`

`MobileApp.tsx` is over the repository's size limit, and the check refuses any
growth there. The drawer is mounted for as long as the shell is, and the guest
page already loads its pane lazily through one line, so pointing that line at a
fork wrapper and mounting the shell hook in the drawer body leave the file's
length as it was.

### Why the phone's home header is the host's bar filled by the fork, not one drawn by the Inbox

The other way was to hide the host's bar and let the Inbox draw the only header,
close button included. Then a frame that fails to load, or an older Inbox, would
leave the page with no way to close it, and the Inbox would have to repeat the
host's close behaviour and safe-area handling. Filling the host's bar keeps the
close button and the top safe area exactly as upstream ships them; the frame
only reports its status and receives two taps. Both ways add no upstream line:
the fork places its parts into the bar with portals.

### Why the phone has its own sidebar view store

The desktop's `fork-sidebar-view` starts on Sessions and is switched by keys;
the phone starts on the Inbox and has no keys. One shared value would make one
device's choice the other's default in hosted web, where both share the
browser's storage.

### Why `←` is decided inside the composer's key handler and not in a window listener

Whether the composer is empty depends on its draft text, attachments,
inline drafts, mode and open autocomplete, all of which live in the
composer's hooks; a window listener would have to guess them from the DOM, and
CodeMirror's own `←` handling runs before the event reaches the window. One
call on an existing line of `createComposerKeyHandler.ts` hands the fork those
values, and the rules stay in `composerLeft.ts`.

### Why a window listener and not entries in the shortcut schema

The schema (`lib/shortcuts/config.ts`) and its Settings labels live in upstream
files and every locale catalog. Fixed keys in a fork-owned listener keep the
fork to two upstream hook lines; the price is that the keys cannot be changed in
Settings and do not show in Help.

### Why the hidden session list stays laid out and not `display: none`

With the list in a `display: none` wrapper, switching back from the Inbox
twice showed an empty session list (header and footer drawn, no rows) that
stayed empty until a reload; it did not reproduce on demand. The rows are
virtualized against their scroll element's size, and `display: none` gives that
element a 0×0 box while hidden. Kept laid out at `opacity: 0` (the same way
`guestPaneVisibility` hides inactive extension panes), the scroll element never
measures zero. `visibility: hidden` was rejected because a descendant with an
explicit `visible` class would show through.

### Why the focus key focuses the frame again after it loads

The focus key can mount the pane and focus the frame before its document has
loaded. The frame element then stays `document.activeElement`, but the loaded
document does not get the keyboard: keys went to the host instead. Focusing it
again on its `load` event (only while it is still the active element) hands the
keyboard to the loaded document.

### Why returning the keyboard focuses the message box and not only the window

With only `window.parent.focus()` from the frame, the host window gets focus
but `document.activeElement` stays the frame's `iframe`. The composer's input
redirect (`createComposerInputRedirect`) counts an `iframe` as an editable
element, so it leaves typed keys alone and they went nowhere until the owner
clicked the chat. Focusing the message box with `focusChatInput()` moves the
active element out of the frame, so typing reaches the chat at once.

### Why a private message from the frame and not a host API

The extension SDK has no call for "give the keyboard to the chat" or "switch
the sidebar view", and adding one means editing `packages/sdk` and the host
bridge, both upstream. A message the fork alone understands keeps the change in
fork files. The sender must be the `contentWindow` of an Inbox frame and the
message must have the exact shape. The rail's frame carries no guest id (its
URL holds an opaque grant), and its `title` is the guest's name, which any page
the agent draws in the chat or a shared page from someone else can copy while
its scripts run. Recognising frames by title would hand such a page the
channel's actions: worktree paths and branches, skills, usage, renames, new
worktrees, home's settings, and home's keyboard focus. So the fork recognises
an Inbox frame by where it sits: inside a container only the fork's code draws
around the Inbox's own frames. The rail's container is upstream's, so the fork
wraps the panel there in `ForkInboxPanelMark` (one line, plus its import, in
`ContextSurfacePanes.tsx` and `MobileWorkspaceDrawer.tsx`). The Inbox's hover
cards are SDK popovers that load the panel entry, portalled to the page body
outside every mark: they get no channel, and they need none (they only show a
card).

### Why stopping a run moved to Control-Option-X and not Escape

Upstream stops the running agent on a double Escape in the composer. Escape is
also the key that closes every menu and popover and hands the keyboard back from
the Inbox, so a second press meant for one of those stopped the agent. A chord
that nothing else uses removes the accident; `mod+.` was kept for the Inbox, and
the Stop button still stops with a click. One press stops: the chord is hard to
hit by mistake, so the confirming second press is no longer needed.

### Why the peek guard reports the exit itself

Hover peek (`useSidebarPeek`) closes when React sees the pointer leave the
sidebar, or on a document `pointerout` with no related target. A pointer over a
cross-origin frame is invisible to the host page, so after it leaves the frame
React never sees it leave the sidebar and the peek stayed open. While the Inbox
view peeks, the guard watches pointer moves in the host and, the first time one
lands outside the sidebar, dispatches the document `pointerout` the peek hook
already understands. It also stops a no-related-target `pointerout` from the
frame itself, which some pointer paths produce when entering a frame, so
entering the Inbox does not close the peek. Changing `useSidebarPeek` instead
would grow the upstream diff.

### Why the page finds the skill names and the server only maps them

The composer decides which `$name` tokens are skills from the UI's skill store,
after the project's skill policies. The server cannot import that code, so for
the service route the Inbox asks the page (`list-skills` with the text) and
sends the names it got; the server maps names to OpenCode ids with
`client.skill.list()` and keeps the composer's fallback sentence. Repeating
the policy filter on the server was rejected: two copies of one rule drift.

### Why the chord is taken in a capture listener and the schema keeps its default

Changing `new_chat_worktree`'s default in `lib/shortcuts/config.ts` would edit
an upstream file and every locale's Settings label. A capture listener on the
window runs before upstream's handler and stops the event there, and
`forkShortcuts.test.ts` fails when upstream moves the default, so the takeover
cannot silently stop working. The desktop File menu's accelerator for the same
chord is removed in `main.mjs`, since a menu accelerator never reaches the
page.

### Why the automatic draft is told apart by the navigation revision

With no session open, upstream opens a draft by itself (`useAutoOpenDraft`),
and any newly opened draft closes full-screen pages, so home closed right after
it opened. The draft state does not record who opened it, but
`getAdmissionNavigationRevision()` changes on every navigation the owner makes
and never for the automatic draft. Home remembers the revision when it opens;
the same revision means the draft is the automatic one. Suppressing the
automatic draft while home shows was rejected: the chat would stay empty after
leaving home without a session.

### Why the home toggle lives in the fork and not in the Inbox

The key reaches the app's listener when the host page has the keyboard and the
Inbox frame when it does; the frame already sends `go-home`. With the rule in
`toggleHome` both paths share it, and only the fork knows whether home opened
by the owner's hand or by itself (launch, no session left), which decides
whether there is a thread to go back to. The Inbox remembering the last current
session and calling `openSession` was rejected: at launch it would return to
the restored session, which the owner never chose.

### Why ⌘1…⌘9 are taken only while an Inbox shows

Upstream switches session tabs with the same chords. With an Inbox on screen the
owner is looking at its tiles, so the numbers mean them; with none visible the
tabs keep the keys. The fork pushes the modifier state to the frame because a
frame never sees keys while the host page has the keyboard, so it could not show
its badges otherwise. The push goes straight to the visible frame
(`postMessage`), not through the kept-event store, which only reaches the
sidebar pane.

### Why ⌃⌥D is a channel event and not a manifest action

The other card keys (`⌃⌥S`, `⌃⌥E`) run manifest actions in a hidden frame.
Adding one would not force re-approval (`guestGrantScope` ignores
`contributes.actions`), but the Inbox keeps its manifest unchanged across 4.x,
so the fork hands the key to a mounted Inbox frame instead. When none is
mounted it says so with a toast.

### Why the Inbox asks for worktree names and not the SDK

The SDK's worktree record has a name and a branch but no task title, which is
what the native worktree row shows. A channel action keeps the change in
fork-owned code; the Inbox reads the names again now and then instead of a
pushed event, which would need a store subscription in the fork for little gain.

### Why home is `mod+h`, taken in the capture phase

Home is the key used most, so it got the short chord: `mod+h` replaced
`ctrl+alt+h` (Inbox 4.3). On macOS Command-H belonged to the app menu's Hide, a
native key equivalent that fires before the page sees the key; the Hide item
keeps its place without a key (`accelerator: ''`, which Electron keeps instead
of the role's default `Command+H`). Hide Others keeps Command-Option-H. The
Windows and Linux menus bind no Ctrl+H. A terminal there reads Ctrl+H as
Backspace, so a focused terminal keeps it; on macOS a terminal never encodes
Command keys.

The other fork keys listen in the bubble phase and skip handled events. In the
message box CodeMirror cancels its own bindings of the H key (macOS `Ctrl-H`,
delete backward), so home would not open from the chat. The capture listener
that takes over `mod+shift+n` takes the home key as well, before the editor
sees it.

## Background activity

On desktop and phone, `hello` lists `background-activity` when Inbox can subscribe
through the fork channel. Send it once per frame. The first event and each
update have the same name and carry
`[[sessionId, backgroundCount, unclassifiedCount, scriptWaitCount], …]`, at most 2,000 entries.
An empty list clears the counts.

The counts come from the live index behind the composer's background-command
strip. The shell list can recover active commands without saying which ones
the turn is waiting for. Inbox adds those counts only for live idle sessions.
The separate `shells` permission still governs command details, output, and
stop controls.

Script wait counts use the same live list as the chat's wait strip, filtered to
`source: "script"` and `status: "waiting"`. Inbox receives counts only, without
the script, its arguments, or its target. A stopped watch or a watch handing
off its result no longer counts.

## The next thread after a reply

The Inbox (5.10, its setting off by default) can open the next thread that
needs the owner after they reply. It chooses the thread; the fork tells it
when the owner answered and runs the countdown, because a frame sees no key
pressed in the app and the host's toast has no button with a callback.
Desktop only.

### Contract for the extension

All messages use the channel's version 2 envelope. `hello` on the desktop
lists `frame-events`, `open-next` and `cancel-next`; an Inbox asks for them
only when they are listed, and an older fork never lists them.

- **`frame-events { events: string[] }`** (at most 10 names of 1 to 40
  characters) → `{ events: string[] }`: the names this fork will push to the
  asking frame from now on. Of the names asked for, it keeps those it knows
  (`message-sent`, `tabs-changed`, `inbox-focused`) and drops the rest. Each request replaces
  the frame's earlier list (`[]` stops them). The list belongs to the frame
  element, so a frame the host rebuilds (new version, revision or grants)
  starts with none: send it on every load, after `hello`. Nothing is pushed to
  a frame that did not ask, so an older Inbox sees nothing new.
- **Event `message-sent { sessionId, kind }`**, `kind` `message`, `question`
  or `permission`, posted to every desktop Inbox frame that asked (sidebar,
  home, rail panel) right after the owner's answer reached the server:
  - `message`: a send from the composer of an existing thread succeeded:
    Enter, the Send button, steering a running turn, a voice send, a magic
    slash prompt (`useComposerSubmission.ts:682` and `:574`). `sessionId` is
    the thread's.
  - `question`: the owner answered a question in the app: the question dock,
    the question card, the web search consent (all through `replyToForm`,
    `sync/session-actions.ts:2224`) or a recovered question's answer
    (`sendRecoveredFormAnswer`, `:2313`), or submitted an answer to a page
    that holds the turn (`answerRenderedPage`). A page asked with `answerLater`,
    a decline, and a report that a page couldn't be drawn don't start a countdown.
  - `permission`: the owner chose allow once, allow always or deny on a
    permission card (`usePermissionResponse.ts:43`).

  For a question or permission a sub-agent asked, `sessionId` is the
  sub-agent's session: map it to its thread with `parentId` from the workspace
  records.
- **Never `message-sent`** for anything the owner did not just do in this
  window. Every such path calls `sendMessage` or `respondToPermission` itself
  and passes none of the call sites above:
  - the first message of a new thread (a draft has no `currentSessionId`),
    `/btw` side questions, a message queued while the agent works and Send now
    on it (`queuedOnly`), and the queue's own replay
    (`hooks/useQueuedMessageAutoSend.ts:109`);
  - extension and lead first messages (`lib/guests/start-session.ts:154`),
    sessions a service starts and scheduled tasks (the server, never the UI's
    composer), plan, todo and workflow sends (`components/views/PlanView.tsx:688`,
    `components/session/project-context/useProjectTodoSend.ts:155`,
    `lib/workflows/newWorkflow.ts:60`);
  - permissions accepted automatically (the server's
    `lib/permission-auto-accept/`, VS Code's
    `sync/vscode-permission-auto-accept.ts:134`) and answers from the desktop
    tray menu (`hooks/useTraySync.ts:671`), where the owner is not in the app;
  - retries: OpenCode retries on its own (a session status), and a composer
    send that failed goes back into the composer and emits nothing; sending
    it again is a new send;
  - a dismissed question (`cancelForm`), which answers nothing.
- **Event `inbox-focused { by, sessionId }`**, `by` `shortcut` (`⌘.`) or
  `composer-arrow` (`←` from an empty composer), `sessionId` the thread open
  when the key was pressed or `null`. Posted to the sidebar pane's frame only,
  right before the fork focuses it on those two paths (`focusSidebarInbox`,
  then `useInboxFrameFocus`), once per key press. Nothing else sends it: not
  `⌘⇧N`'s focus, not a popover closing and refocusing the frame, not a click,
  not home's focus. When the press mounts a new frame (the sidebar was on
  Sessions), that frame cannot have asked yet: it gets the event when its
  `frame-events` asks for it, if that comes within 5 s, no other focus
  request came in between and the frame still has the focus. The Inbox puts
  its cursor on the open thread's card on this event instead of guessing from
  the last click.
- **`open-next { sessionId, title, left, delayMs }`**: `sessionId` 1 to 256
  characters, `title` 1 to 200 after trimming, `left` an integer 0 to 10 000,
  `delayMs` a number. Clients that know about `countdown-key` also pass
  `fromSessionId` (a session ID or null); a stale request after navigation is
  cancelled before it can replace or restart a countdown. The answer comes when the countdown settles:
  `{ outcome: 'opened' }` or `{ outcome: 'cancelled', reason }`, `reason`
  one of `stay`, `key`, `input`, `click`, `navigation`, `replaced`, `inbox`,
  `dialog`, `unavailable`. The fork:
  - waits `delayMs` clamped to 500 to 5 000 ms (Inbox requests 5 000 ms),
    showing the title, seconds and remaining needs above the composer
    (`ForkOpenNextNotice.tsx`). Stay shows Esc; Go to next shows the fixed
    Next needs me shortcut (`⌘⇧.` on macOS, Ctrl+Shift+. elsewhere) and opens
    the preview immediately. The notice has the composer's width and sits above everything docked
    there: the queued-message strip and the composer's other top rows are
    inside the composer card, and a floating panel (a permission or question
    card, `/btw`, the prompt history search, web search consent) is raised
    above the card, so the notice rides above that panel by the panel's
    published clearance, as upstream's status row does. Its height is added
    to the transcript's tail reserve, as a floating panel's is, so the last
    line moves up and is never covered;
  - uses the same controls and countdown in a toast when no composer of
    the main column shows: home or
    another page is open, the composer is the draft or the expanded one, or
    the thread is read-only;
  - cancels on ordinary keys pressed in the app window (`key`), input anywhere in
    it, such as dictation or a paste from the menu (`input`), a press outside
    the notice (`click`), a thread or draft opening, home, another page,
    Settings or the palette opening or closing (`navigation`), Stay, Escape
    or the toast's close (`stay`), `cancel-next` (`inbox`), and a newer
    `open-next` (`replaced`: one countdown at a time, the newer one runs).
    Escape is taken in a window capture listener and goes no further, so it
    neither goes home nor reaches the composer; it never stopped an agent
    (that is `⌃⌥X`). Modifier presses alone don't cancel, so the Next needs me
    chord can be assembled. From the composer, Tab goes through Stay and Go
    to next and back; Shift+Tab reverses that order. The notice doesn't take
    focus when it appears;
  - holds the countdown, text and line, while the pointer rests on the notice
    or either button has focus, and resumes from where it stopped. With
    reduced motion the line is left out and the text still counts;
  - answers `dialog` at once, and at the end, while a modal or portalled
    popup owns the keys, and `unavailable` when this window holds no such
    session;
  - then opens the thread (home and other pages close) and puts the keyboard
    in its message box.
- **`cancel-next`** → `{ cancelled: boolean }` (whether the countdown was
  stopped). Keys and clicks inside an Inbox frame never reach the app window,
  so the Inbox forwards ordinary input and pointer presses. Clients that know about
  `countdown-key` add `{ sessionId }`, so input in any Inbox frame can cancel
  the countdown for the thread that frame is on.
- **`countdown-key { key: 'next' | 'stay', sessionId: string | null }`** →
  `{ handled: boolean }`. Inbox frames forward the Next needs me chord and
  Escape here when this action is advertised. The fork uses its active
  preview. If the thread already changed before the frame's message arrived,
  it answers `handled: true` so the same key cannot open another thread.
- On the phone none of these are offered: its `hello` lists none of them and
  requests answer `NOT_SUPPORTED`. The phone would need `message-sent` from
  its composer to the drawer's and home's frames (the drawer's frame exists
  only after the drawer first showed the Inbox, home's only while home is
  open), a toast placed above the composer and the keyboard, cancellation by a
  tap or a scroll since there are no keys, and an open that closes the drawer.

### Decisions

#### Why `message-sent` is raised at the owner's call sites and not in `sendMessage`

`sendMessage` and `respondToPermission` are also how queued replays,
extensions, workflows and the VS Code auto-accept send, and they carry no
author. The UI call sites the owner's gestures go through are few and carry
what tells a reply apart (an existing thread, not `/btw`, not queued), so the
event is raised there, each on an existing line.

#### Why the countdown is the fork's and not the Inbox's toast

The host's toast takes no action button and reports nothing back, and the
frame never sees a key pressed in the chat. The fork's toast, listeners and
answer let the Inbox keep only the choice of the thread and its setting. The
fallback toast shares the composer's notice contents and clock. It is
scheduled after effect setup so React's development effect replay doesn't
publish and dismiss a duplicate toast.

#### Why the notice rides above the floating panel and reserves its height

Upstream docks two kinds of things on the composer: rows inside the card
(the queued messages, the goal, the review hints) and one floating panel
above it, which publishes its height so the status row and the scroll button
ride above it and the transcript's tail reserve grows by it. The notice reads
the same clearance, so it always sits above whatever is docked, and adds its
own height to the tail reserve through `--fork-open-next-reserve` on the chat
column (one term in `ChatViewport.tsx`), the way a floating panel pushes the
transcript up. Overlaying the transcript, as the status row does with its
fade band, was rejected: the notice holds a title and a button the owner must
read, and it would cover the last line of the answer just replied to.

#### Why the fork portals the notice into the composer slot

The composer slot belongs to `ComposerSlot`, and the notice is absolutely
placed, so it changes nothing in the slot's layout. A fork host mounted with
the sidebar body (always mounted on the desktop) portals it into the main
column's slot (`[data-chat-column="main"] [data-composer-slot="floating"]`)
for as long as the countdown runs, which needs no line in `ComposerSlot.tsx`,
a file upstream changes often.

#### Why a modal at the start or the end cancels and does not open quietly

Opening a thread under a dialog would change what sits behind the thing the
owner is doing, and taking the focus from it would lose their place. A dialog
that opens during the countdown already cancelled it through the key or click
that opened it; one that was there first, or opened by itself, means the
owner is busy, so the fork answers `dialog` and does nothing.

## Open tabs

Closing a tab only removes the session from this window's tab list
(`useSessionTabsStore`), so the Inbox kept showing a closed session on its
folder card. The fork tells the Inbox which sessions have a tab here. Desktop
only; it adds no upstream line.

### Contract for the extension

- **`session-tabs { sessionIds: string[] }`** (at most 2 000 ids of 1 to 256
  characters) → `{ open: string[], closed: string[] }`. An id in neither list
  is unknown, and the Inbox must treat it as it did before (show the session):
  - **open**: the session is in this window's tab list for its folder (with
    one strip for every folder, in that list);
  - **closed**: that list exists and does not hold it. With one strip for
    every folder this covers sessions never opened here, and a sub-agent's
    session, which never gets a tab;
  - **unknown**: tabs are off in Settings, or in VS Code; the tab list has not
    loaded yet; with tabs per folder, this window has never shown the tab
    strip of the session's folder (or dropped that folder's list, it keeps 40)
    or does not hold the session, so its folder is unknown.

  `hello` lists `session-tabs` on the desktop only; on the phone, which has no
  tab strip, every session is unknown.
- **Event `tabs-changed {}`**, to frames that asked for it with
  `frame-events`: a tab opened, closed or moved, the strip switched between
  one list and lists per folder, tabs were turned on or off, or the list
  finished loading. Several changes in one tick make one event. Ask
  `session-tabs` again then, and when the workspace records change (a folder's
  list can become known when the owner opens a thread there).

### Decisions

#### Why a channel action and not a `tabOpen` field on the session records

The Inbox reads the workspace through the SDK it ships (`@openchamber/sdk`
2.9.0 from npm), whose snapshot schema is a set of `zod` objects that drop
unknown keys. A new record field would reach the Inbox only after a change to
upstream's SDK schema and protocol and an Inbox built against the fork's SDK.
The channel needs neither, and no upstream line.

#### Why unknown is a state of its own

Tabs are per window and, with tabs per folder, per folder. A folder whose
strip this window never showed has no list, and reading that as "closed"
would hide every session there from an Inbox in a fresh window or on another
device. Leaving such ids out of both lists keeps the Inbox's old behaviour
where the fork cannot judge.

## Where a thread opens

`readPosition.ts` opens a thread where the owner stopped reading, on the
desktop and the phone alike, and records how far they read.

- A message is seen once its bottom was on screen, above the composer
  floating over the transcript, while its thread showed and the app was in
  front: the window focused and visible, and no full-screen page, home or
  Settings over the chat. An answer still being written is never seen. Looks
  run 400 ms after scrolling stops and every 500 ms while the content grows,
  never in the first 700 ms after a thread shows, while its opening position
  settles. A look still waiting when the owner switches threads runs at the
  switch, before the transcript changes; one waiting when the column goes runs
  then. A look counts only rows of its own thread (`sessionID` on the
  messages), so a column that already shows another thread records nothing.
- The record per thread holds the newest message seen (`seen`) and the
  furthest point read in a message after it (`reached`): the bottom edge of
  the screen, as a distance below the top of the row it fell in. Both only
  move forward; a reached point goes once its message is seen. It lives in
  the device's local storage under `fork-read-position`, the 500 threads read
  last, keyed by session id. A parsed copy stays in memory, written through
  and parsed again only when the stored text differs from what this page last
  read or wrote (another window, a cleared storage).
- On entry `useChatTimelineScroll` asks `unseenTargetFork` first. After
  `seen`, the first message that starts a row of its own opens 56 px below
  the top fade, under a "New since you last read" divider. Folded work has no
  row, so a turn that finished meanwhile opens at its answer. A message the
  owner started (`reached`) opens with that point 48 px below the fade, two
  lines of what they read above it, and the divider goes to the next message;
  when that row is gone (a text cut into rows once it finished), it opens at
  the message's top.
- With no record on this device, OpenCode's viewed watermark from before the
  visit stands in, taken when the thread is selected. A thread never viewed
  anywhere opens at its last prompt, without a divider. With nothing new,
  upstream decides: a remembered position, else the end.
- An extension's plain open (a focus request without a message, what the
  Inbox sends for `→`, `Enter`, a click on a card or `⌘1`…`⌘9`), which
  upstream sends to the end, counts as no request at all
  (`withoutPlainOpenFork`): both places the column reads focus requests (the
  entry and the request effect) settle it and go on as for a sidebar open. So
  opening another thread from the Inbox follows the rules above exactly as the
  sidebar does (first unseen message, the reached point, else upstream's
  remembered position, else the end), and opening the thread that is already
  open moves nothing, unread messages or not. A message link into the unread
  part, which is what a push tap sends (the turn's reply), gives way to the
  unseen target and is settled too. A link to a message already read keeps
  upstream's handling, and so does a waiting page.
- The Inbox hands the keyboard back after an open (`return-focus`:
  `window.focus()`, then the composer); on the desktop nothing scrolls the
  transcript on a composer focus, so the position stays.
- The opening position is upstream's remembered-position restore, so the
  follow is released and the jump-to-latest button shows: output streaming in
  below does not move the reader.
- The divider is a pseudo-element in the text column of a row, drawn by one
  style element per transcript, scoped to that list (`data-fork-read-scope`)
  and replaced, never added to, on every entry. Above a prompt it is the
  `::after` of the row before, because a prompt's row sticks to the top while
  its turn scrolls; two prompts in a row get none. The rule names the column
  whose parent is not `aria-hidden` (`:not([aria-hidden="true"]) >
  .chat-message-column`): a row nested under a tool group also holds an
  `aria-hidden` overlay with a column of its own for the indent lines
  (`nestedRow` in `engine/native/rows/rowView.ts`), and a rule on any column
  drew the divider twice there, once in flow and once over it, offset. The
  divider goes when a look finds its row above the top of the transcript
  (the owner read past it), when the thread changes or the column goes, and
  is chosen again on every entry.

Upstream hooks, all in `hooks/useChatTimelineScroll.ts` (over the size limit,
so same-line edits): the import on the `sessionScrollMemory` import line;
`useReadPositionFork(...)` on the `lastSessionKeyRef` line; on entry the
focus request read through `withoutPlainOpenFork(...)`, and
`unseenTargetFork(...)` on the line of upstream's guest `focusEnd()`, which
no request reaches any more, the target taking the remembered position's
place and a link request yielding to it; the request effect reads its request
through `withoutPlainOpenFork(...)` too.

### Decisions

#### Why an extension's plain open counts as no request and does not go to the end

Upstream sends a guest's open without a message to the end, both when it
opens a thread and when it lands on the thread already open, because the
request is all the column knows. For the Inbox that is the common way to open
a thread, so it threw away the reading position and, on the open thread,
jumped to the bottom on every `→`. A sidebar open has no request and gets
upstream's remembered position and the fork's unseen target, which is what
the owner wants from the Inbox too. Telling the Inbox's requests apart from
other extensions' is not possible (a request carries no guest), so every
extension's plain open now behaves as a sidebar open; a guest that wants the
end can link the last message.

#### Why the read record lives on the device and not on the server

The phone reaches the Mac through the relay, and a record on the server
would need a route, a store and its own sync, all in upstream files. Local
storage per client needs none, survives a restart, and the cost is that a
thread read on the phone still shows its divider on the desktop. OpenCode's
`time.viewed` already crosses devices, so a thread opened first on a device
uses it; it is too coarse to win over a record here, because opening a thread
marks it viewed whether or not the owner read anything.

#### Why the viewed watermark is taken when a thread is selected

Upstream keeps the watermark from before a visit (`readVisitBaseline`) until
the visit ends, but the chat's session key settles a frame or two after the
selection and its holder ends the visit then, before the transcript mounts.
Read at entry, it already said viewed. The fork reads it in the selection
store's update, before the selection's own `markSessionViewed`.
