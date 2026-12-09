import React from 'react';
import { z } from 'zod';

import { messageLinkOffsetTop, type MessageViewportAnchor } from '@/components/chat/lib/scroll/messageViewportAnchor';
import { settleMessageFocus, type MessageFocusRequest } from '@/lib/router/messageFocus';
import { isSurfaceAttended } from '@/lib/surfaceAttention';
import { afterDelay } from '@/lib/timing/afterDelay';
import { isChatCoveredByPage } from '@/stores/ui/navigationActions';
import { useUIStore } from '@/stores/useUIStore';
import { isWaitingPageRevealPending } from '@/sync/request-reveal';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { readVisitBaseline } from '@/sync/session-unread';

type MessageMark = { readonly messageId: string; readonly created: number };

type ReachedPoint = MessageMark & { readonly slice?: string; readonly index: number; readonly depth: number };

type ReadRecord = { readonly seen?: MessageMark; readonly reached?: ReachedPoint };

type ReadMessage = MessageMark & { readonly done: boolean };

type Divider = { readonly rowKey: string; readonly at: 'before' | 'after' };

type TargetRow = MessageMark & { readonly head: boolean; readonly slice?: string; readonly divider: Divider | null };

type ReadTimeline = {
    readonly sessionIds: ReadonlySet<string>;
    readonly messages: ReadonlyMap<string, ReadMessage>;
    readonly targets: readonly TargetRow[];
    readonly slicesByMessage: ReadonlyMap<string, ReadonlySet<string>>;
};

type OpenTarget = { readonly messageId: string; readonly slice?: string; readonly offset: number; readonly divider: Divider | null };

type ListRows = { readonly rows?: () => readonly unknown[] };

const STORAGE_KEY = 'fork-read-position';
const KEPT_SESSIONS = 500;
export const UNSEEN_CONTEXT_PX = 56;
export const READ_OVERLAP_PX = 48;
const DIVIDER_LABEL = 'New since you last read';
const ENTRY_SETTLE_MS = 700;
const LOOK_AFTER_SCROLL_MS = 400;
const LOOK_WHILE_GROWING_MS = 500;
const VIEWED_AT_OPEN_MS = 60_000;

const markSchema = z.object({ messageId: z.string().min(1), created: z.number().finite() });
const recordSchema = z.object({
    seen: markSchema.optional(),
    reached: markSchema.extend({ slice: z.string().optional(), index: z.number().int().min(0), depth: z.number().finite().min(0) }).optional(),
});
const storedSchema = z.array(z.tuple([z.string().min(1), recordSchema]));

const messageInfoSchema = z.object({
    id: z.string().min(1),
    sessionID: z.string().optional(),
    role: z.string(),
    time: z.object({ created: z.number().finite(), completed: z.number().optional() }),
});
const turnSchema = z.object({
    turnId: z.string(),
    userMessageId: z.string(),
    userMessage: z.object({ info: messageInfoSchema }),
    assistantMessages: z.array(z.object({ info: messageInfoSchema })),
});
const turnEntrySchema = z.object({ turn: turnSchema });
const rowSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('ungrouped'), key: z.string(), entry: z.object({ message: z.object({ info: messageInfoSchema }) }) }),
    z.object({ kind: z.literal('turn-head'), key: z.string(), entry: turnEntrySchema }),
    z.object({ kind: z.literal('turn-message'), key: z.string(), messageId: z.string(), slice: z.object({ index: z.number() }).nullable(), entry: turnEntrySchema }),
    z.object({ kind: z.enum(['turn-fold', 'turn-line', 'earlier-lines', 'turn-group']), key: z.string(), entry: turnEntrySchema }),
]);
type Row = z.infer<typeof rowSchema>;
type MessageInfo = z.infer<typeof messageInfoSchema>;

let storedCopy: { readonly raw: string | null; readonly records: Map<string, ReadRecord> } | null = null;

const parseStored = (raw: string | null): Map<string, ReadRecord> => {
    try {
        const parsed = storedSchema.safeParse(JSON.parse(raw ?? '[]'));
        return new Map(parsed.success ? parsed.data.slice(-KEPT_SESSIONS) : []);
    } catch {
        return new Map();
    }
};

const readStored = (): Map<string, ReadRecord> => {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (storedCopy?.raw !== raw) storedCopy = { raw, records: parseStored(raw) };
    return storedCopy.records;
};

export const readReadRecord = (sessionId: string): ReadRecord | null => {
    const record = readStored().get(sessionId);
    return record?.seen || record?.reached ? record : null;
};

const isAfter = (message: MessageMark, mark: MessageMark): boolean => (
    message.created > mark.created || (message.created === mark.created && message.messageId > mark.messageId)
);

const isFurther = (point: ReachedPoint, than: ReachedPoint): boolean => (
    point.messageId === than.messageId
        ? point.index > than.index || (point.index === than.index && point.depth > than.depth)
        : isAfter(point, than)
);

const newerSeen = (current: MessageMark | undefined, look: MessageMark | undefined): MessageMark | undefined => (
    current && (!look || !isAfter(look, current)) ? current : look
);

export const mergeReadRecord = (current: ReadRecord | null, look: ReadRecord): ReadRecord => {
    const seen = newerSeen(current?.seen, look.seen);
    let reached: ReachedPoint | undefined;
    for (const point of [current?.reached, look.reached]) {
        if (!point || (seen && !isAfter(point, seen))) continue;
        if (!reached || isFurther(point, reached)) reached = point;
    }
    return { seen, reached };
};

const sameRecord = (a: ReadRecord | null, b: ReadRecord): boolean => JSON.stringify(a ?? {}) === JSON.stringify(b);

export const recordRead = (sessionId: string, look: ReadRecord): boolean => {
    const current = readStored().get(sessionId) ?? null;
    const next = mergeReadRecord(current, look);
    if (sameRecord(current, next)) return false;
    const records = new Map(readStored());
    records.delete(sessionId);
    records.set(sessionId, next);
    const kept = [...records].slice(-KEPT_SESSIONS);
    const raw = JSON.stringify(kept);
    try {
        localStorage.setItem(STORAGE_KEY, raw);
    } catch {
        return false;
    }
    storedCopy = { raw, records: new Map(kept) };
    return true;
};

const readMessage = (info: MessageInfo): ReadMessage => ({
    messageId: info.id,
    created: info.time.created,
    done: info.role !== 'assistant' || (info.time.completed ?? 0) > 0,
});

const dividerFor = (rows: readonly Row[], index: number): Divider | null => {
    const row = rows[index];
    if (row.kind !== 'turn-head') return { rowKey: row.key, at: 'before' };
    const previous = rows[index - 1];
    return previous && previous.kind !== 'turn-head' ? { rowKey: previous.key, at: 'after' } : null;
};

const sliceOfRow = (row: Row, messageId: string): string | undefined => {
    const prefix = `step:${messageId}:`;
    return row.key.startsWith(prefix) ? row.key.slice(prefix.length) : undefined;
};

const parseRows = (list: ListRows | null): Row[] | null => {
    const rows = list?.rows?.();
    if (!rows) return null;
    return rows.flatMap((row) => {
        const parsed = rowSchema.safeParse(row);
        return parsed.success ? [parsed.data] : [];
    });
};

const timelineOf = (rows: readonly Row[]): ReadTimeline => {
    const messages = new Map<string, ReadMessage>();
    const sessionIds = new Set<string>();
    const slicesByMessage = new Map<string, Set<string>>();
    const targets: TargetRow[] = [];
    const add = (info: MessageInfo) => {
        if (info.sessionID) sessionIds.add(info.sessionID);
        if (!messages.has(info.id)) messages.set(info.id, readMessage(info));
    };
    const target = (messageId: string, index: number, slice?: string) => {
        const message = messages.get(messageId);
        if (!message) return;
        targets.push({ messageId, created: message.created, head: rows[index].kind === 'turn-head', slice, divider: dividerFor(rows, index) });
    };
    rows.forEach((row, index) => {
        if (row.kind === 'ungrouped') {
            add(row.entry.message.info);
            target(row.entry.message.info.id, index);
            return;
        }
        const { turn } = row.entry;
        add(turn.userMessage.info);
        for (const message of turn.assistantMessages) add(message.info);
        if (row.kind === 'turn-head') target(turn.userMessageId, index);
        if (row.kind !== 'turn-message') return;
        const slice = sliceOfRow(row, row.messageId);
        const known = slicesByMessage.get(row.messageId) ?? new Set<string>();
        known.add(slice ?? '');
        slicesByMessage.set(row.messageId, known);
        if (row.slice === null || row.slice.index === 0) target(row.messageId, index, slice);
    });
    return { sessionIds, messages, targets, slicesByMessage };
};

export const readTimeline = (list: ListRows | null): ReadTimeline | null => {
    const rows = parseRows(list);
    return rows ? timelineOf(rows) : null;
};

const viewedSince = (viewedBefore: number | undefined): MessageMark | null => (
    viewedBefore === undefined || viewedBefore <= 0 ? null : { messageId: '', created: viewedBefore }
);

const startedTarget = (timeline: ReadTimeline, first: TargetRow, next: TargetRow | undefined, reached: ReachedPoint): OpenTarget => {
    const divider = next?.divider ?? null;
    const known = timeline.slicesByMessage.get(reached.messageId)?.has(reached.slice ?? '') !== false;
    if (!known) return { messageId: first.messageId, slice: first.slice, offset: UNSEEN_CONTEXT_PX, divider };
    return { messageId: first.messageId, slice: reached.slice, offset: READ_OVERLAP_PX - reached.depth, divider };
};

export const chooseOpenTarget = (timeline: ReadTimeline, record: ReadRecord | null, viewedBefore: number | undefined): OpenTarget | null => {
    const reached = record?.reached;
    const since = record ? record.seen : viewedSince(viewedBefore);
    const unread = timeline.targets.filter((row) => (since ? isAfter(row, since) : reached !== undefined && !isAfter(reached, row)));
    const [first, next] = unread;
    if (first && reached?.messageId === first.messageId) return startedTarget(timeline, first, next, reached);
    if (first) return { messageId: first.messageId, slice: first.slice, offset: UNSEEN_CONTEXT_PX, divider: first.divider };
    if (record || viewedBefore !== 0) return null;
    const lastPrompt = timeline.targets.filter((row) => row.head).at(-1);
    return lastPrompt ? { messageId: lastPrompt.messageId, offset: UNSEEN_CONTEXT_PX, divider: null } : null;
};

const composerTop = (node: HTMLElement): number | null => {
    const input = node.closest('[data-chat-column]')?.querySelector<HTMLElement>('[data-chat-input="true"]');
    const top = (input?.closest('form') ?? input)?.getBoundingClientRect().top;
    return top !== undefined && top > node.getBoundingClientRect().top ? top : null;
};

const rowIndexOf = (element: HTMLElement): number => Number.parseInt(element.dataset.messageRow ?? '0', 10) || 0;

export const readScreen = (node: HTMLElement, timeline: ReadTimeline): ReadRecord => {
    const box = node.getBoundingClientRect();
    const bottom = Math.min(box.bottom, composerTop(node) ?? box.bottom);
    if (bottom - box.top < 1) return {};
    let seen: ReadMessage | undefined;
    let reached: ReachedPoint | undefined;
    for (const element of node.querySelectorAll<HTMLElement>('[data-message-id]')) {
        const message = timeline.messages.get(element.dataset.messageId ?? '');
        const rect = element.getBoundingClientRect();
        if (!message || rect.height <= 0) continue;
        if (rect.top < bottom - 1 && rect.bottom > bottom + 1) {
            reached = { messageId: message.messageId, created: message.created, slice: element.dataset.messageSlice, index: rowIndexOf(element), depth: Math.round(bottom - rect.top) };
        }
        const ends = !element.hasAttribute('data-message-continues') && rect.bottom > box.top && rect.bottom <= bottom + 1;
        if (ends && message.done && (!seen || isAfter(message, seen))) seen = message;
    }
    return { seen: seen && { messageId: seen.messageId, created: seen.created }, reached };
};

const dividerStyles = new WeakMap<HTMLElement, { readonly style: HTMLStyleElement; readonly rowKey: string }>();
let nextScope = 0;

const dividerRule = (scope: string, divider: Divider): string => {
    const line = 'linear-gradient(var(--border), var(--border))';
    const margin = divider.at === 'before' ? '4px 0 16px' : '16px 0 4px';
    return `[data-fork-read-scope="${scope}"] [data-list-row="${CSS.escape(divider.rowKey)}"] :not([aria-hidden="true"]) > .chat-message-column::${divider.at}{`
        + `content:${JSON.stringify(DIVIDER_LABEL)};display:block;margin:${margin};`
        + 'font-size:0.75rem;line-height:1rem;text-align:center;color:var(--muted-foreground);'
        + `background:${line} left center/calc(50% - 7.5em) 1px no-repeat,${line} right center/calc(50% - 7.5em) 1px no-repeat;}`;
};

const showUnseenDivider = (node: HTMLElement, divider: Divider | null): void => {
    const style = dividerStyles.get(node)?.style;
    if (!divider) {
        style?.remove();
        dividerStyles.delete(node);
        return;
    }
    nextScope += node.dataset.forkReadScope ? 0 : 1;
    const scope = node.dataset.forkReadScope ?? String(nextScope);
    node.dataset.forkReadScope = scope;
    const element = style ?? document.head.appendChild(document.createElement('style'));
    dividerStyles.set(node, { style: element, rowKey: divider.rowKey });
    element.textContent = dividerRule(scope, divider);
};

const dropDividerReadPast = (node: HTMLElement): void => {
    const shown = dividerStyles.get(node);
    const row = shown ? node.querySelector(`[data-list-row="${CSS.escape(shown.rowKey)}"]`) : null;
    if (row && row.getBoundingClientRect().bottom <= node.getBoundingClientRect().top) showUnseenDivider(node, null);
};

const viewedAtOpen = new Map<string, { readonly viewed: number | undefined; readonly at: number }>();

useSessionUIStore.subscribe((state, previous) => {
    const sessionId = state.currentSessionId;
    if (sessionId && sessionId !== previous.currentSessionId) viewedAtOpen.set(sessionId, { viewed: readVisitBaseline(sessionId), at: Date.now() });
});

const viewedBeforeVisit = (sessionId: string): number | undefined => {
    const opened = viewedAtOpen.get(sessionId);
    return opened && Date.now() - opened.at < VIEWED_AT_OPEN_MS ? opened.viewed : readVisitBaseline(sessionId);
};

export const withoutPlainOpenFork = (request: MessageFocusRequest | null): MessageFocusRequest | null => {
    if (request?.source !== 'guest' || request.messageId !== null) return request;
    settleMessageFocus(request);
    return null;
};

const linkYields = (timeline: ReadTimeline, target: OpenTarget, fromRecord: boolean, link: MessageFocusRequest | null): boolean => {
    if (!link?.messageId) return true;
    const linked = timeline.messages.get(link.messageId);
    const opened = timeline.messages.get(target.messageId);
    return Boolean(linked && opened && fromRecord && !isAfter(opened, linked));
};

export const unseenTargetFork = (
    sessionId: string | null,
    node: HTMLElement,
    list: ListRows | null,
    link: MessageFocusRequest | null,
    pinned: boolean,
): MessageViewportAnchor | null => {
    showUnseenDivider(node, null);
    if (!sessionId || (!pinned && isWaitingPageRevealPending(sessionId))) return null;
    const timeline = readTimeline(list);
    if (!timeline) return null;
    const record = readReadRecord(sessionId);
    const target = chooseOpenTarget(timeline, record, viewedBeforeVisit(sessionId));
    if (!target || !linkYields(timeline, target, record !== null || target.divider !== null, link)) return null;
    if (link) settleMessageFocus(link);
    showUnseenDivider(node, target.divider);
    return { messageId: target.messageId, offsetTop: messageLinkOffsetTop(node) + target.offset, slice: target.slice };
};

const isChatInFront = (node: HTMLElement): boolean => {
    if (!node.isConnected || node.clientHeight === 0 || node.closest('[data-timeline-reveal]')) return false;
    if (document.visibilityState !== 'visible' || !isSurfaceAttended()) return false;
    const ui = useUIStore.getState();
    return !isChatCoveredByPage(ui) && ui.openGuestPageId === null && !ui.isSettingsDialogOpen;
};

export const useReadPositionFork = (scrollNode: HTMLElement | null, sessionId: string | null, listRef: React.RefObject<ListRows | null>): void => {
    React.useEffect(() => {
        if (!scrollNode || !sessionId) return;
        const quietUntil = performance.now() + ENTRY_SETTLE_MS;
        let cancelLook: (() => void) | null = null;
        const recordScreen = () => {
            const timeline = readTimeline(listRef.current);
            const ownRows = timeline !== null && [...timeline.sessionIds].every((id) => id === sessionId);
            if (!timeline || !ownRows || !isChatInFront(scrollNode)) return;
            recordRead(sessionId, readScreen(scrollNode, timeline));
            dropDividerReadPast(scrollNode);
        };
        const look = () => {
            cancelLook = null;
            const wait = quietUntil - performance.now();
            if (wait > 0) {
                cancelLook = afterDelay(wait, look);
                return;
            }
            recordScreen();
        };
        const lookBeforeLeaving = () => {
            if (!cancelLook) return;
            cancelLook();
            cancelLook = null;
            if (performance.now() >= quietUntil) recordScreen();
        };
        const afterScroll = () => {
            cancelLook?.();
            cancelLook = afterDelay(LOOK_AFTER_SCROLL_MS, look);
        };
        const whileGrowing = () => {
            cancelLook ??= afterDelay(LOOK_WHILE_GROWING_MS, look);
        };
        const content = scrollNode.firstElementChild;
        const resizes = globalThis.ResizeObserver ? new ResizeObserver(whileGrowing) : null;
        if (content) resizes?.observe(content);
        resizes?.observe(scrollNode);
        scrollNode.addEventListener('scroll', afterScroll, { passive: true });
        window.addEventListener('focus', whileGrowing);
        document.addEventListener('visibilitychange', whileGrowing);
        const stopCovers = useUIStore.subscribe(whileGrowing);
        const stopSwitch = useSessionUIStore.subscribe((state, previous) => {
            if (previous.currentSessionId === sessionId && state.currentSessionId !== sessionId) lookBeforeLeaving();
        });
        whileGrowing();
        return () => {
            lookBeforeLeaving();
            stopSwitch();
            resizes?.disconnect();
            scrollNode.removeEventListener('scroll', afterScroll);
            window.removeEventListener('focus', whileGrowing);
            document.removeEventListener('visibilitychange', whileGrowing);
            stopCovers();
            showUnseenDivider(scrollNode, null);
        };
    }, [listRef, scrollNode, sessionId]);
};
