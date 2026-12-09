export const INBOX_FRAME_CHANNEL = 'openchamber-inbox-fork';

const SIDEBAR_PANE = '[data-fork-inbox-pane]';
const HOME = '[data-fork-home]';
const INBOX_SCOPES = `${SIDEBAR_PANE}, ${HOME}, [data-fork-phone-home], [data-fork-inbox-panel]`;
const REFUSED_SCOPES = '[data-chat-column], [data-slot="dialog-content"], [data-guest-popover-overlay]';
const EXTENSION_FRAME_SANDBOX = 'allow-scripts';

const isInboxFrameElement = (frame: HTMLIFrameElement): boolean => (
  frame.closest(INBOX_SCOPES) !== null
  && frame.closest(REFUSED_SCOPES) === null
  && frame.getAttribute('sandbox') === EXTENSION_FRAME_SANDBOX
);

const framesIn = (scope: string): HTMLIFrameElement[] => (
  Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe')).filter((frame) => frame.closest(scope) !== null && isInboxFrameElement(frame))
);

export const inboxFrameOf = (source: MessageEventSource | null): HTMLIFrameElement | null => (
  source === null ? null : framesIn(INBOX_SCOPES).find((frame) => frame.contentWindow === source) ?? null
);

export const isSidebarPaneFrame = (frame: HTMLIFrameElement): boolean => frame.closest(SIDEBAR_PANE) !== null;

export const sidebarPaneFrame = (): HTMLIFrameElement | null => framesIn(SIDEBAR_PANE)[0] ?? null;

export const homeFrame = (): HTMLIFrameElement | null => framesIn(HOME)[0] ?? null;

export const inboxFrames = (): HTMLIFrameElement[] => framesIn(INBOX_SCOPES);
