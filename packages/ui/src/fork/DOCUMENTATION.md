# Fork: Inbox in the left sidebar

This folder holds everything a personal fork adds on top of an OpenChamber
release: the owner's Inbox extension as a second view of the left sidebar, and
five fixed keys for it. Upstream files carry only the hooks listed below, so a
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
- `forkShortcuts.ts`, `useForkShortcuts.ts`: the five keys and their window
  listener.
- `useInboxFrameFocus.ts`, `useInboxPeekGuard.ts`: frame focus for the focus
  key, and hover peek over a frame.
- `useSessionSearchSwitch.ts`: `mod+k l` (open session list) while the Inbox
  shows.

Upstream hooks:

- `components/layout/MainLayout.tsx`: the `ForkSidebarBody` import replaces the
  `SessionSidebar` import, and `<ForkSidebarBody …/>` replaces
  `<SessionSidebar …/>` inside `LeftSidebar`.
- `components/session/sidebar/sections/workFacts.ts`: a lead's open digest
  question counts as `needsAnswer` (cached per record with the other record
  facts). Its test is `leadQuestionNeedsAnswer.test.ts` here, so upstream tests
  stay untouched.

The fork's Electron edits (app name, bundle id, updates off), its update
routine, the smoke test and how to install and roll back are in
`fork/README.md` at the repository root.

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
- The keys match `event.code` with exactly Control and Option held, so the
  character macOS Option produces does not matter. They do nothing while the
  shortcut registry is suspended (Settings recorder, menus that suspend it, the
  selection toolbar), while a portalled menu, dialog or listbox or a modal
  dialog is shown, during IME composition, on key repeat, or when the event was
  already handled. A dialog role inside the app root that is not modal does not
  count: the chat's pending-question card is one, and it shows exactly when
  Next needs me is wanted.
  `forkShortcuts.test.ts` fails when an upstream default binding takes one of
  the combinations, alone or as a sequence leader.
- No app key, these included, fires while an extension frame has focus: keys go
  to the frame's document. The frame gives focus back with
  `window.parent.focus()`, which a sandboxed frame may call.

## Decisions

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
