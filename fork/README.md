# OpenChamber Inbox (personal fork)

A personal fork of OpenChamber that shows the Inbox extension as a second view
of the left sidebar, with five fixed keys, moves stopping an agent from Escape to
⌃⌥X, lets an extension's service start a lead with a worktree and a link, and
installs as its own app and as an iPhone app beside the official one,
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
- `packages/web/server/lib/notifications/apns-split.fork.ts`, its test and
  `FORK.md`: pushes to the fork's iPhone app through your own APNs key, beside
  the relay.
- `packages/web/server/lib/notifications/apns-while-visible.fork.ts` and its
  test: the setting that also sends the fork's iPhone app while a desktop window
  is in front, and its route; the toggle is `packages/ui/src/fork/ForkInboxPushSetting.tsx`.
- `packages/web/server/lib/notifications/subagent-ready.fork.ts` and its test:
  the setting that sends the "ready" notice when a turn ends while its
  sub-agents still run (on by default, stored in
  `~/.config/openchamber-inbox/settings.json`), and its route; the row is
  `packages/ui/src/fork/ForkSubagentReadySetting.tsx`.
- `packages/web/server/lib/quota/providers/codex-account.fork.ts`, its test and
  `FORK.md`: Codex usage only for the ChatGPT login OpenCode spends; the Codex
  CLI login is used only when it is provably the same account.
- `fork/`: this file, `update.sh` and `install.sh`; for the iPhone app
  `ios-device.sh` (puts the owner's identity on the iOS project and takes it
  off), `ios-icon.swift` (the amber icon it draws), `ios-install.sh` (build,
  sign and install), `ios.local.env.example`, and `.gitignore`, which keeps
  `ios.local.env` and the originals in `.ios-device/` out of git.

The fork's keys (fixed; Settings cannot change them):

| Key | Where | What it does |
| --- | --- | --- |
| `⌘.` | anywhere | shows and focuses the sidebar Inbox; from the Inbox, back to the message box |
| `←` | an empty message box, with the sidebar on the Inbox | the same as `⌘.`: the keyboard goes to the Inbox, on the open thread's card |
| `⌘⇧.` | anywhere | Next needs me |
| `⌃⌥F` | anywhere | switches the sidebar between Sessions and Inbox |
| `⌃⌥S`, `⌃⌥E` | a thread | snoozes or settles its card |
| `⌃⌥D` | a thread | marks it handled |
| `⌘H` | anywhere | goes home; on home, back to the thread |
| `Esc` | an empty message box | goes home |
| `⌘⇧N` | anywhere | the Inbox's new-thread flow |
| `⌘1`…`⌘9` | while an Inbox shows | opens that numbered thread |
| `⌃⌥X` | anywhere | stops the running agent |

Upstream files edited (these are where a rebase can conflict):

| File | Edit |
| --- | --- |
| `packages/ui/src/components/layout/MainLayout.tsx` | 2 lines: import and mount `ForkSidebarBody` instead of `SessionSidebar` in `LeftSidebar`; 2 more: the automatic draft under home does not close it (`autoDraftUnderHomeFork`); the `ForkGuestPage` import replaces the `PluginPane` import, and one `<ForkGuestPage …/>` line replaces the four-line extension page block in `main`, so home's frame stays mounted |
| `packages/ui/src/components/layout/ContextSurfacePanes.tsx`, `packages/ui/src/apps/MobileWorkspaceDrawer.tsx` | `ForkInboxPanelMark` around `GuestPanelContent` (same lines) and its import on an existing import line, so the Inbox's own panel on the rail and in the phone's workspace drawer counts as an Inbox frame |
| `packages/ui/src/components/layout/PluginPane.tsx` | 1 line, no line added: `reuseDocument` is also on for `surface === 'page'`, so home over the relay reuses its kept document |
| `packages/ui/src/lib/guests/frame-url.ts` | 1 line added: `forgetRelayDocuments()`, which the fork calls when the event stream reconnects |
| `packages/ui/src/components/session/sidebar/sections/workFacts.ts` | a lead's open digest question counts as "needs an answer" |
| `packages/electron/package.json` | `build.productName` "OpenChamber Inbox", `build.appId` `dev.openchamber.desktop.inbox` |
| `packages/electron/auto-update.mjs` | `isAutoUpdateSupported` is always false; the update dialog's download refuses |
| `packages/electron/main.mjs` | the Help menu's "Keyboard shortcuts" item loses its `Cmd+.` / `Ctrl+.` accelerator, so `⌘.` reaches the page (the fork's Inbox key); File > New Worktree loses `Cmd+Shift+N` / `Ctrl+Shift+N`, which opens the Inbox's new-thread flow instead; the macOS app menu's Hide loses `Cmd+H`, which goes home |
| `packages/sdk/src/service-host.ts`, `packages/sdk/src/service-host-schemas.ts` | a service's `sessions.start` also takes `lead`, `worktree`, `branch`, `folder`, `link` and `skills` (at most 20 names), and its answer may carry `linked` |
| `packages/web/server/lib/openchamber-control/contracts.ts`, `service.ts` | every session action (`session.create`, `session.send`, `session.fork`) carries `skills` to the sessions route (same lines, no new ones) |
| `packages/web/server/lib/openchamber-sessions/routes.ts` | the prompt a request sends goes through `sendPromptWithSkillsFork` with the request's `skills`: the first prompt of a created session, and the prompt `send` and `fork` give an existing session (same line count) |
| `packages/ui/src/lib/guests/start-session.ts` | an extension's first message (`startSession`) attaches its `$skill` mentions through `guestMessageSkills` |
| `packages/web/server/lib/guests/service-host-api.ts` | `sessions.start` links `link` to the created session through `session.link`; a failed link answers `linked: false` and keeps the session |
| `packages/ui/src/lib/shortcuts/config.ts` | `abort_run` (stop the running agent) is `ctrl+alt+x` instead of `escape` |
| `packages/ui/src/components/chat/composer/input/createComposerKeyHandler.ts` | 2 lines, none added: `leftToInboxFork(...)` on the `isAnyAutocompleteOpen` line, which returns when it took `←`, and its import on the `composer/text` import line |
| `packages/ui/src/components/chat/composer/input/useComposerSubmission.ts` | 3 lines, none added: `composerSentFork(…)` on the `sendPromise.then` line and after a magic prompt's send, and its import on the `saveAttachmentsHeldForSend` import line |
| `packages/ui/src/components/chat/usePermissionResponse.ts` | 2 lines, none added: `ownerAnsweredFork(…, 'permission')` after `respondToPermission`, and its import |
| `packages/ui/src/sync/session-actions.ts` | 3 lines, none added: `ownerAnsweredFork(…, "question")` after `noteLocalFormReplied` in `replyToForm` and `sendRecoveredFormAnswer`, and its import on the `session-selection` import line |
| `packages/ui/src/components/chat/column/ChatViewport.tsx` | 1 line, none added: the floating composer's tail reserve adds `var(--fork-open-next-reserve, 0px)`, the open-next notice's height while it shows |
| `packages/web/server/lib/quota/providers/codex.ts` | 6 lines, none added: the `codex-account.fork.js` import on the `codex-credential.js` import line; the Codex CLI fallback takes OpenCode's credential and is skipped unless it is the same account (3 lines); OpenCode's own reading names its login; the failure after a refusal is the fork's unavailable text (`packages/web/server/lib/quota/providers/FORK.md`) |
| `packages/ui/src/hooks/useComposerAbortEscape.ts` | stops on one press of the `abort_run` key from anywhere in the window, instead of a double Escape in the composer |
| `packages/ui/src/hooks/useKeyboardShortcuts.ts` | 4 lines: the registry's `abort_run` handler goes, so one press stops once |
| `packages/ui/src/components/chat/composer/ui/ComposerActionButtons.tsx` | 1 line: the Stop tooltip names the key once |
| `packages/ui/src/hooks/useChatTimelineScroll.ts` | 7 lines, none added (the file is over the size limit): the `readPosition` import on the `sessionScrollMemory` import line; `useReadPositionFork` on the `lastSessionKeyRef` line; on entry the focus request read through `withoutPlainOpenFork`, `unseenTargetFork` on the line of the guest `focusEnd()` (dropped), and its target in the remembered position's place (4 lines); the request effect's request read through `withoutPlainOpenFork` |
| `packages/ui/src/components/ui/HelpDialog.tsx` | 1 line: the stop entry uses "Stop generating" (the old string said "double press" in every language) |
| `packages/ui/src/apps/MobileApp.tsx` | 1 line, no line added (the file is over the size limit): the lazy `PluginPane` used only for guest pages loads `ForkPhoneGuestPane` instead |
| `packages/ui/src/apps/MobileSessionsSheet.tsx` | 5 lines: import, `ForkPhoneSidebarSwitch` in the drawer header, `ForkPhoneSessionsOnly` around the header actions, `ForkPhoneSidebarBody` around the list part of the drawer (the file is at its 800-line limit now) |
| `packages/ui/src/apps/deepLinks.ts` | 2 lines: links in the iPhone app's own scheme (`appLinks.ts`) read like `openchamber://` links |
| `packages/ui/src/apps/useNativePushRegistration.ts` | 3 lines: import, the push key and `readPushTopic` read together, `topic` added to the registration |
| `packages/ui/src/lib/api/push.ts` | 1 line: `topic?: string` on `ApnsTokenPayload` |
| `packages/ui/src/components/chat/composer/input/useComposerRows.tsx` | 1 import line, and `ForkPhoneHomeSlot` wrapping the agent button at the end of the phone's model row (same lines) |
| `packages/web/server/runtime.ts` | 2 lines, none added: `createApnsSplitFork` imported on the `registerNotificationRoutes` import line (134), and `apnsRuntime` created through `createApnsSplitFork(createApnsRuntime, {…})` (635) |
| `packages/web/server/lib/notifications/apns-runtime.ts` | 3 lines, none added: the optional dependency `directConfigFork` (79); with it the APNs config comes from it alone (372) and the relay is off (520) |
| `packages/web/server/lib/notifications/routes.ts` | 2 lines: `topic?: JsonValue` on `addOrUpdateApnsToken` (38), and `POST /api/push/apns-token` passes `body.topic` (228); 2 more, none added: the import of `registerWhileDesktopVisibleRouteFork` on the `node:http` import line (6) and its call on the `} = dependencies;` line (105) |
| `packages/web/server/lib/server-frame/bootstrap-runtime.ts` | 1 line, none added: `registerNotificationRoutes` also gets `tunnelAuthController` (on the `uiAuthController,` line), and `routes.ts` declares it on the `getUiNotificationClients` line and passes it to both fork setting routes on the `} = dependencies;` line, which classify tunnel requests as upstream's `isLocalPeer` does |
| `packages/web/server/lib/notifications/push-fanout.ts` | 2 lines, none added: the import on the `push-seal.js` import line (9), and the phone branch's condition `interactiveVisible` also asks `sendsWhileDesktopVisibleFork` (116) |
| `packages/web/server/lib/notifications/push-tags.ts` | 2 lines, none added: the import on the `inputs.js` import line (3), and `settleWhileDesktopVisibleFork(…)` after `persist();` in `clear` (209) |
| `packages/web/server/lib/notifications/runtime.ts` | 2 lines, none added: the import on the `push-fanout.js` import line (13), and `setGetIsWindowFocused` wraps the desktop's focus check with `focusGateFork` (304) |
| `packages/web/test/isolated-data-dir.ts` | 1 line, none added: each web test file gets its own `OPENCHAMBER_INBOX_APNS_CONFIG`, so no test reads the real fork config |
| `packages/mobile/ios/App/Podfile.lock` | `GoogleUtilities` 8.1.4 → 8.1.5 (5 lines), as `pod install` resolves the current plugin podspecs on every `mobile:sync`; a restored 8.1.4 lock fails the Pods manifest check and leaves the tree dirty after a sync. A rebase onto a release that changes the lock conflicts here: take upstream's lock and let the next sync rewrite it |
| `packages/ui/src/components/sections/openchamber/NotificationSettings.tsx` | 2 lines: the `ForkInboxPushSetting` import on the `@/lib/utils` import line (8), and `<ForkInboxPushSetting />` after the background push section (603) |
| `packages/web/server/lib/notifications/runtime.ts`, `routes.ts`, `packages/web/test/isolated-data-dir.ts` (sub-agent setting) | 3 more lines changed, none added: `holdsForSubagentsFork(…)` around `isPausedForSubagents` in the idle check (`runtime.ts` 587), `keepsThroughSubagentRunsFork(pushTags, claim)` after the ready claim (657), and the route's import on the `settings-write-queue.js` import line (`routes.ts` 3); the runtime import (`runtime.ts` 13), the route registration (`routes.ts` 105) and the test settings path sit on lines the iPhone setting already changed (`packages/web/server/lib/notifications/FORK.md`) |

### Compatibility notes

- `PluginPane.tsx` turns on document reuse for `surface === 'page'`, so every
  extension's full-screen page over the relay, not only the Inbox's home,
  shows the document kept for its frame key instead of reading it again. That
  is safe: the key holds the server, extension, entry, version, `revision` and
  grants, the kept document is the extension's own files as read (no grant or
  token inside), at most 16 documents and 32 million characters are kept, and
  `relayDocuments.ts` drops them all whenever the event stream connects again,
  which a server restart (where a folder install's `revision` counts from 0
  again) always causes. What a page loses is only a read: an edit the server
  never noticed shows after the next reconnect.
- The iPhone push setting's focus gate wraps the desktop's focus check where
  upstream's desktop host hands it over, `setGetIsWindowFocused` (notifications
  `runtime.ts` 304, called by `applyDesktopHostOptions`). If upstream passes it
  through `createNotificationTriggerRuntime`'s `getIsWindowFocused` dependency
  instead, the check reaches the runtime unwrapped: with the setting on, a turn
  that ends while the window has the focus sends the fork's iPhone nothing, and
  nothing reports it. `apns-while-visible.fork.test.js` ("lets a focused-window
  notification reach the fork app alone") hands the check over through
  `applyDesktopHostOptions` and fails when the hand-over moves or loses the wrap.

Upstream tests that fail on purpose and are not run by `update.sh`:
eight cases of `packages/web/server/lib/quota/providers/codex.test.js`, which
pin the Codex CLI fallback without an account check and its old message
(the fork's `codex-account.fork.test.js` covers the rule instead),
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
| `composerLeft.ts` | `createComposerKeyHandler` seeing every composer key before CodeMirror's keymap (the composer's `Prec.highest` intercept), with the draft text, `getCurrentInputSnapshot().hasContent` (attachments and inline drafts), `inputMode`, `isBtwActive`, `openAutocomplete` and `isMobile`; the main column carrying `data-chat-column="main"` and pinned ones `"pinned"` |
| `ownerSent.ts` | the composer's successful sends resolving `sendMessage`'s promise in `useComposerSubmission` (failures go to `handleComposerSendFailure`), `replyToForm` and `sendRecoveredFormAnswer` being reached only from the question UI, `usePermissionResponse` being the permission cards' only path, and programmatic senders calling `sendMessage` or `respondToPermission` directly |
| `ForkOpenNextNotice.tsx` | `ComposerSlot` marking the main column's slot `data-composer-slot="floating"` around a `[data-chat-input="true"]` composer; `registerFloatingPanelClearanceReader` and `--chat-floating-panel-clearance` placing it above a floating panel; `ChatViewport`'s tail reserve formula (the hook above); `chat-input-column` and `oc-glass-popover` for width and surface; `prefersReducedMotion`, `everyDelay` |
| `openNext.ts` | the app's `toast` (sonner) with `action`, `onDismiss` and the `oc-toast-timed` ring, `openGuestSession`, `useComposerFocus` and `focusChatInput` for the message box after a switch, `onNextFrame`, `useSessionUIStore.currentSessionId` and `newSessionDraft.open`, `useUIStore` `openGuestPageId`, `isSettingsDialogOpen` and `isCommandPaletteOpen` |
| `sessionTabs.ts` | `useSessionTabsStore` (`scope`, `tabIds`, `sets`, `persist.hasHydrated`/`onFinishHydration`), `GLOBAL_SESSION_TAB_SCOPE`, `sessionTabScopeFor`, `useUIStore` `sessionTabsEnabled` and `sessionTabsPerWorkspace`, `isVSCodeRuntime`; `SessionTabsStrip` entering a folder's scope when tabs are per folder |
| `codex-account.fork.ts` | `codex.ts`'s `fetchQuota` reaching `usageFromCodexCli` only after a `401 rejected_by_access_enforcement`, `readCodexCliLogin` returning the CLI's access token and account id, the stored credential's `access`/`token` and `accountId`, and ChatGPT access tokens carrying `https://api.openai.com/auth` (`chatgpt_account_id`, `chatgpt_user_id`) and `https://api.openai.com/profile` (`email`) claims; `inboxUsage.ts` matching its "Usage unavailable for OpenCode's ChatGPT login: " prefix |
| `useInboxPeekGuard.ts` | `useSidebarPeek` closing on a document `pointerout` with no related target, and `peek.overlayRef` |
| `useInboxFrameFocus.ts` | the extension frame being an `iframe` inside the pane |
| `forkFocus.ts` | `focusChatInput` (the chat's message box), `useUIStore.setSidebarOpen` |
| `readPosition.ts` | the entry effect of `useChatTimelineScroll` (link request, waiting page, remembered position, `showPositionTarget` with a `remembered` target releasing the follow); the list handle's `rows()` returning `TimelineRow`s with `step:<message>[:<slice>]` and `turn:<prompt>` keys on `[data-list-row]`; each built row's own text column being a `.chat-message-column` whose parent is not `aria-hidden` (a nested row's indent-line overlay is `aria-hidden`); `[data-message-id]`, `data-message-slice`, `data-message-row` and `data-message-continues` on message rows; the composer as `[data-chat-input="true"]` in a `form` inside `[data-chat-column]`; `messageLinkOffsetTop`; `readVisitBaseline`, `useSessionUIStore.setCurrentSession` updating the store before `markSessionViewed`; `isSurfaceAttended`, `isChatCoveredByPage`, `openGuestPageId`, `isSettingsDialogOpen`; `data-timeline-reveal` while a list is held hidden |
| `inboxFrameChannel.ts`, `inboxFrames.ts` | `PluginPane` drawing its `iframe` with `sandbox="allow-scripts"` (`homeDocument.test.tsx` fails when that changes); the chat column carrying `data-chat-column`, dialogs `data-slot="dialog-content"` and guest popovers `data-guest-popover-overlay`; `GuestPanelContent` rendering the rail's and the phone workspace drawer's extension panels; the frame's `contentWindow` being the sender of the Inbox's `postMessage`; `zod` in `packages/ui`; for `open-draft`: `openNewSessionDraft`, `closeNewSessionDraft`, `setActiveProject`, `createWorktreeSession` and `closeMainSurfaces`; on the phone, `open-usage` reaching Settings › Usage through `connectMobileSettingsNavigation` |
| `guestSkills.ts` | `collectInlineSkillMentions`, `selectAvailableSkillsForDirectory`, `selectSkillsLoadedForDirectory`, `loadSkills`, `buildSkillMentionInstruction` and the `SkillMentions` shape `sendMessage` takes |
| `prompt-skills.fork.ts` | `client.skill.list()`, `session.prompt` taking `skills: [{ id }]`, `session.synthetic`, and OpenCode's "Skill not found" message (the composer's fallback in `message-queue/skills.ts`) |
| `inboxNames.ts` | `useSessionUIStore` (`availableWorktreesByProject` with `WorktreeMetadata.title` and `.branch`, `updateSessionTitle`), `useGlobalSessionsStore.entityById`, `useSessionDisplayStore.worktreeNameByBranch`, `setGitWorktreeTitle(directory, title, 'user')`, `normalizePath` |
| `home.ts`, `useForkHome.ts` | `setOpenGuestPage`, `isChatCoveredByPage`, `getAdmissionNavigationRevision` changing on the owner's navigation only, `useAutoOpenDraft` opening with `automatic: true`, `openGuestSession` calling `closeMainSurfaces`, `isImagePreviewOpen`, `isCommandPaletteOpen`, `isHelpDialogOpen`, the composer at `[data-chat-input="true"] .cm-content`, and the terminal's `data-terminal-owner` |
| `inboxUsage.ts` | `useQuotaStore` (`results` with `configured`, `lastUpdated`, `dropdownProviderIds`, `selectedModels`, `extensionProviders`, `ensureLoadedForRuntime({ refresh })`), `quotaProviderList`, `selectVisibleModelEntries`, `formatWindowLabel` and the `UsageWindow` shape (`usedPercent`, `remainingPercent`, `windowSeconds`, `resetAt`, `valueLabel`); for `open-usage`: `useUIStore.setSettingsPage('usage')` and `setSettingsDialogOpen` |
| `inboxNumbers.ts` | upstream's `switch_session_tab` being the bare `mod` prefix (`prefixStyle`) handled in the bubble phase of `useKeyboardShortcuts` (`forkShortcuts.test.ts` fails when it moves); no menu accelerator on `mod+1`…`mod+9`; the frames found as `inboxFrames.ts` does |
| `forkShortcuts.ts` (`TAKEN_OVER_SHORTCUTS`) | upstream's `new_chat_worktree` defaulting to `mod+shift+n` and its handler listening on the window in the bubble phase (`forkShortcuts.test.ts` fails when the default moves) |
| `useSessionSearchSwitch.ts` | the window event `openchamber:sidebar-session-search` sent by `mod+k l` |
| `leadQuestionNeedsAnswer.test.ts` | `buildSidebarWorkFacts`, `getLeadDigest` and the lead metadata shape |
| `phoneInbox.ts` | `isGuestActive`, `mayGuestShowOnPhone` for `page` and `panel` (the guest's `entryMobile` and `pageMobile`) |
| `useForkPhoneShell.ts` | one `MobileSessionsSheet` being mounted at all times while connected (the phone's drawer, or the tablet's sidebar even when hidden), which mounts it through `ForkPhoneSidebarBody`; `document.visibilitychange` firing when the app returns to the foreground; `getRuntimeKey` naming the connection |
| `ForkPhoneSidebar.tsx` | `MobileSessionsSheet`'s `surfaceContent` (search, empty state, list) being one block above the footer, the drawer's `close` callback, `GuestIcon` and `guestPackageIconSrc`, `PluginPane` with `INBOX_PANEL_MODE` |
| `appLinks.ts` | `parseDeepLink` being the one reader of incoming app links |
| `apns-while-visible.fork.ts` | see `packages/web/server/lib/notifications/FORK.md` (Ownership): the fanout's phone branch, push-tags' `clear` and pending badge count, the trigger runtime's focus check |
| `ForkInboxPushSetting.tsx` | `SettingsSection`, `SettingsCheckboxRow`, `reportSettingsSaveState`, `runtimeFetch`; `NotificationSettings` being the Notifications page on every runtime |
| `subagent-ready.fork.ts`, `ForkSubagentReadySetting.tsx` | see `packages/web/server/lib/notifications/FORK.md` (the sub-agent section): the idle check around `isPausedForSubagents`, the ready claim, `skipTurnStart` on turn starts; `SettingsCheckboxRow`'s `info` |
| `ForkPhoneGuestPane.tsx` (New list) | `MOBILE_HEADER_BUTTON_CLASS` keeping `relative` (the 44 px hit area is its `::after`) |
| `pushTopic.ts` | `@capacitor/app`'s `App.getInfo().id` being the bundle id; the server's `POST /api/push/apns-token` taking an optional `topic` (ignored by servers that do not know it) |
| `ForkPhoneHomeButton.tsx` | `useComposerRows` building `mobileModelAgentRow` as the phone composer's bottom row with the agent button as its last item, the `home` icon |
| `ForkGuestPage.tsx` | `MainLayout` rendering extension pages in `main` only through it, with `guestPage` and `useGuestPages()`; `PluginPane` with `mode`, `surface="page"`, `item` and `onDismiss`; `guestPaneVisibility` hiding a pane with `opacity-0 pointer-events-none` and `inert`; Chromium blurring a focused frame when an ancestor turns inert |
| `relayDocuments.ts`, `homeDocument.test.tsx` | `useGuestFrameUrl` keying kept relay documents by `[runtimeKey, guestId, entry, instanceKey, enabled]` with `PluginPane`'s frame key (version, `revision`, grants) as `instanceKey`; the server raising `revision` when a folder install's page or script changes; `event-stream-ready` carrying a new `connectionId` per event-stream connection |
| `ForkPhoneGuestPane.tsx` | `MobileApp`'s lazy `PluginPane` being used only for the guest page, with `mode` and `surface="page"`; the surface's content box having a fixed height; `MobileFullscreenSurface` drawing its bar as a `header` directly inside the `section[role="dialog"]`, with the title in its `div.flex-1` and nothing after it when there is no `trailing`; `MOBILE_HEADER_BUTTON_CLASS`; the root class `oc-keyboard-open` while the native keyboard is up; `entityById` and `time.archived` on sessions; the `arrow-go-back`, `add` and `settings-3` icons |

## Updating the fork

```sh
cd ~/Developer/openchamber-fork
fork/update.sh --check   # is there a newer release, and would the rebase conflict?
fork/update.sh           # rebase, install, checks, fork tests, build
```

`update.sh` refuses to run with uncommitted changes. On a new release it keeps
the current fork as branch `inbox-backup-<old tag>`, rebases the fork commits
onto the new tag, installs with the frozen lockfile and packages at least three
days old, runs `bun run check:changed -- --base <new tag>` and the fork tests
(`packages/ui/src/fork`, then in `packages/web` every `*.fork.test.*` with the
whole notifications suite, whose upstream tests cover the fork's hooks there),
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
- [ ] With the sidebar on the Inbox and the message box empty, `←` puts the
      keyboard on the open thread's card in the Inbox (`j`/`k` move there);
      with any text it moves the caret, and with the sidebar on Sessions or
      closed it does nothing.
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
- [ ] Home after a thread shows at once, as you left it (view, cursor,
      scroll), and takes the keys; back in the thread, typing goes to the
      message box and nothing reaches the hidden Inbox. Pausing the Inbox while
      in a thread and enabling it again loads home fresh on the next ⌘H.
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
- [ ] Read a thread to its end, open another, let the first get a new reply,
      and open it again from the sidebar, the Inbox (`⌘⇧.`, `⌘1`) and on the
      phone from a push: it opens at the reply's start under "New since you
      last read", the jump-to-latest arrow showing. Half-read a long answer
      and come back: it opens where you stopped, two lines of what you read
      above. A thread with nothing new opens as before.
- [ ] Scroll up in a thread, then open that same thread from the Inbox (`→`,
      `Enter`, a click on its card, `⌘1`): nothing moves, also after the
      keyboard comes back to the message box. Opening another thread from the
      Inbox lands where opening it from the sidebar does.
- [ ] With the Inbox's "open the next thread" setting on (Inbox 5.10), reply
      in a thread that needs you: a notice "Opening <title> in 2 s" right
      above the message box (above a question or permission card when one
      shows), its seconds and line counting down, and the next thread opens
      with the message box focused. A key, typing, a click elsewhere, opening
      another thread, Stay or Esc cancels it; so does a key pressed inside the
      Inbox. Hovering it or Tab to Stay holds the countdown. On home it shows
      as a toast instead.
- [ ] With session tabs on, closing a thread's tab takes its chip off the
      Inbox's folder card unless it needs you (Inbox 5.13 with tab support);
      with tabs per folder, a folder whose tabs this window never showed keeps
      its chips.
- [ ] A finished thread opened from the Inbox stays in Needs you as "To handle";
      ⌃⌥D in its chat marks it handled (toast), as do `x` and the card menu.
- [ ] With pushes to OC Inbox set up, Settings › Notifications shows "OC Inbox
      on iPhone". With its box ticked and this window in front, a finished turn
      reaches OC Inbox on the iPhone and not the official app; opening that
      session on the Mac takes the banner off the phone. Unticked, the phone
      gets nothing while the window is in front.
- [ ] Settings › Notifications shows "OpenChamber Inbox" with "Notify when a
      turn ends while its sub-agents still run", ticked. An agent that starts
      sub-agents and ends its turn with a message brings one banner (desktop
      in the background, and the phone); the sub-agents' results, even minutes
      apart, bring no new alert and leave it, and the notice after the last one
      replaces it. Unticked, the only banner comes after the last sub-agent.
- [ ] With OpenCode and the Codex app signed in to different ChatGPT accounts,
      Settings › Usage › Codex shows the numbers of OpenCode's login with its
      email on the account line, or "Usage unavailable for OpenCode's ChatGPT
      login" with the reason; never the Codex app's account. The Inbox's
      Limits shows the same.
- [ ] On the phone's Inbox home, the bar shows New list (list icon with a
      plus) before New thread once the Inbox says it handles it; a tap creates
      a list.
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
`/Applications/OpenChamber Inbox.app`. The fork's own data stays behind and
the official app ignores it:

- in the app's local storage: `fork-sidebar-view`, `fork-home` (home's two
  settings and whether home hid the sidebar), `fork-read-position` (where each
  thread was read to, on this device), and on the phone and in hosted mobile
  web `fork-phone-sidebar-view`;
- `~/.config/openchamber/apns-tokens.fork.json`: the fork iPhone app's push
  registrations;
- `~/.config/openchamber-inbox/`: `apns.json` and the `.p8` key if you set up
  pushes, and `settings.json` (the sub-agent notice setting).

Delete those files and folder by hand to remove every trace; the local storage
keys go with `~/Library/Application Support/OpenChamber`, which the official
app uses too, so leave them unless you clear it for both.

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

## Building the iPhone app

The fork's iPhone app is the upstream Capacitor app (`packages/mobile`) with the
fork's phone screens: it opens on the Inbox home, the sessions drawer has an
Inbox view, and a Home button sits in the thread's composer. It installs beside
the official OpenChamber app and shares nothing with it: its own bundle ids,
App Group, link scheme (`openchamber-inbox://`) and keychain items. Signing and
installing happen on your account: only `fork/ios-install.sh` signs and talks
to Apple, when you run it, and Xcode does when you press Run.

You need a Mac with Xcode, CocoaPods and bun, an iPhone with a cable, and a
paid Apple Developer Program membership: the app and its widget and share
extensions share an App Group, which free personal teams cannot use, and a free
team's builds stop working after seven days.

### First build

1. **Sign in to Xcode**: Xcode > Settings > Accounts > + > Apple ID.
2. **Fill in the identity**: `cp fork/ios.local.env.example fork/ios.local.env`,
   then set `TEAM_ID` (shown next to your team in Xcode > Settings > Accounts)
   and `BUNDLE_PREFIX` (a reverse-DNS prefix you own, such as `com.yourname`).
   Add `PUSH=1` for notifications: the app then keeps its push entitlement and
   tells the Mac its bundle id when it registers.
   The file is git-ignored.
3. **Apply it**: `fork/ios-device.sh apply`. It rewrites the iOS project's bundle
   ids (`<BUNDLE_PREFIX>.OpenChamberInbox` and `.OpenChamberWidget`,
   `.OpenChamberShare`, `.OpenChamberNotificationService` after it), the team,
   the App Group (`group.<BUNDLE_PREFIX>.OpenChamberInbox`), the link scheme,
   the name under the icon ("OC Inbox": the home screen cuts "OpenChamber
   Inbox" short), the icon (an amber mark), and takes the push entitlement out
   unless `PUSH=1`. The notification service keeps reading links in the
   `openchamber://` form the Mac seals them in, so a tap on a pull request or
   workflow notification opens it. The originals wait in `fork/.ios-device/`;
   `fork/ios-device.sh undo` puts them back and `status` says which is on.
   Never commit these changes.
4. **Get the phone ready**: plug it in, trust the Mac on the phone, and turn on
   Settings > Privacy & Security > Developer Mode (the phone restarts).
5. **Build and install**: `fork/ios-install.sh`. It runs `bun run mobile:sync`,
   builds the Release configuration, lets Xcode's signing create the App IDs, the
   App Group and the profiles on your team and register the phone, installs the
   app with `devicectl`, and ends with the bundle id it installed. With several
   phones paired, add `--device <udid>`; `--no-sync` skips the web build. The
   build log is in `$TMPDIR/openchamber-inbox-ios`. If the phone says "Untrusted
   Developer", trust your certificate in Settings > General > VPN & Device
   Management.
6. **Connect to the Mac**: through Tailscale, or with a pairing code; see
   "Reaching the Mac from the phone" below.

After the first time, a new build is only step 5.

**With Xcode instead of the script**: `bun run mobile:sync`, then
`open packages/mobile/ios/App/App.xcworkspace`. Each of the four targets shows
"Automatically manage signing" with your team under Signing & Capabilities;
pick the iPhone as the run destination and press Run (⌘R).

`fork/ios-install.sh --simulator <udid>` builds the same app without signing and
installs it on a simulator, to try the script without the phone.

### Reaching the Mac from the phone

The Mac shows two different QR codes, and only one is for the app.

- **Settings > External tunnel** shows a *connect link*
  (`https://<host>/connect?t=<token>`). It is for a browser. Scanned with the
  Camera app it opens Safari, which trades the token once for a session cookie
  and shows OpenChamber; the same code scanned again says "Connection link is
  invalid or expired". It never works in the app: the app takes it as a server
  address and asks for a password, and every password fails. While
  OpenChamber's own tunnel runs, a request that comes through its address gets
  in only with that browser cookie: no password, and no device token either.
- **Settings > Remote instances > Connect to this server > Add a device** shows
  a *pairing code* for the app. Scan it with **Scan QR code** inside OC Inbox,
  or paste its link into **Connect by address**. The app receives a device token
  and never asks for a password. Do not scan it with the Camera app: that hands
  `openchamber://` codes to the official OpenChamber app.

"Add a device" asks where the phone will be used. **Anywhere** connects through
OpenChamber's Private Relay (end-to-end encrypted, run by OpenChamber), at home
and away, with no Tailscale involved. **Home network only** uses the Mac's
address on the Wi-Fi and needs Settings > General > "Let other devices on your
local network open this app", which in turn needs a Desktop UI password. **This
computer only** is for apps on the Mac itself. None of them puts a Tailscale
address in the code.

### Through Tailscale

Through Tailscale the app connects by address, with the Desktop UI password once:

1. On the Mac, in OC Inbox's desktop app: Settings > External tunnel, keep
   OpenChamber's tunnel **off**. While it runs, the app cannot get in through it.
2. Settings > General > **Desktop UI password**: set one and restart when asked.
   Without it every device in your tailnet gets in with no password, because
   OpenChamber sees requests from `tailscale serve` as coming from the Mac.
3. Find the port of the app's server:
   `grep desktopLocalPort ~/.config/openchamber/settings.json` (57123 when the
   key is missing).
4. In Terminal: `tailscale serve --bg <port>`. It serves
   `https://<machine>.<tailnet>.ts.net` inside your tailnet and comes back after
   a restart; `tailscale serve status` shows it and
   `tailscale serve --https=443 off` removes it. With the Mac App Store or
   standalone Tailscale, the command is
   `/Applications/Tailscale.app/Contents/MacOS/Tailscale` unless you installed
   the CLI.
5. On the phone, in OC Inbox: **Connect by address**, enter
   `https://<machine>.<tailnet>.ts.net`, **Connect**. It asks for the Desktop UI
   password once, keeps the device token it is given in the keychain, and does
   not ask again until you remove the device under Remote instances.

The Mac's server has to be running for the phone to reach it; with Settings >
General > "Keep working after you quit" on, it runs while the app is closed.
The app allows plain `http://` only to local-network addresses and inside its
web view, as upstream ships it; the Tailscale address is `https` and needs none
of that.

### After a fork update

`fork/update.sh` takes the identity off before it rebases and puts it back at
the end. Then run `fork/ios-install.sh` again. If the update stops halfway, run
`fork/ios-device.sh apply` yourself once it is fixed. `fork/update.sh --check`
leaves the identity on.

While the identity is on, `git status` lists the files it changed as modified
(`fork/ios-device.sh status` says how many), all under
`packages/mobile/ios/App`: the project file, `Info.plist`, the four entitlements
files, the app icon and nine Swift files. That is expected; never stage them.

### What does not work, and why

- **Push notifications are off until you set them up.** The official relay
  delivers only to the official app, so the fork's server sends the fork's app
  directly through your own APNs key while the official app keeps the relay.
  You need: an APNs key (a `.p8` from your developer account); `PUSH=1` in
  `fork/ios.local.env` before `fork/ios-device.sh apply`, so the app keeps its
  push entitlement; and `~/.config/openchamber-inbox/apns.json` with `keyId`,
  `teamId`, `bundleId` (`<BUNDLE_PREFIX>.OpenChamberInbox`) and `p8Path`. No
  environment variable is needed: `OPENCHAMBER_PUSH_RELAY_DISABLED` would cut
  the official app off the relay. The fork's phone gets pushes only while the
  fork's desktop app runs, and no phone gets one while a window of the desktop
  app has the focus, unless Settings › Notifications › "Send to OC Inbox while
  this window is in front" is on (shown once the config works); the official
  app keeps that rule either way. Setup, what a push sends to Apple, and the code:
  `packages/web/server/lib/notifications/FORK.md`. Without it the app works
  without notifications.
- **`openchamber://` links from outside the app**, such as a pairing QR code
  scanned with the Camera app or a link tapped in Safari, open the official
  app. Scan the code from inside the fork's app, or paste the link there.
- **The official app's widgets, Control Center control and shortcuts** open the
  official app; the fork's own ones use `openchamber-inbox://` and open it.
