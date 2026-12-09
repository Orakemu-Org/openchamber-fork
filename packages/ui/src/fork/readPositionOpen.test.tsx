import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import { rememberSessionScrollPosition } from '@/components/chat/lib/scroll/sessionScrollMemory';
import type { MessageViewportAnchor } from '@/components/chat/lib/scroll/messageViewportAnchor';
import { useChatTimelineScroll, type TimelineListHandle } from '@/hooks/useChatTimelineScroll';
import type { Session } from '@/lib/opencode/model';
import { releaseMessageFocusOutside, requestGuestSessionFocus, requestMessageFocus } from '@/lib/router/messageFocus';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

import { returnKeyboardToChat } from './forkFocus';
import { READ_OVERLAP_PX, UNSEEN_CONTEXT_PX } from './readPosition';

// The chat's own scroll hook, as a column mounts it, with a transcript of
// three turns: p1 → a1, p2 → a2, p3 → a3.
const SESSION = 'ses_read';
const KEY = `runtime\n/repo\n${SESSION}`;
const LINK_GAP = 12;

const info = (id: string, role: 'user' | 'assistant', created: number) => (
    role === 'user' ? { id, sessionID: SESSION, role, time: { created } } : { id, sessionID: SESSION, role, time: { created, completed: created + 1 } }
);
const rows = [1, 2, 3].flatMap((n) => {
    const prompt = `p${n}`;
    const answer = `a${n}`;
    const entry = {
        kind: 'turn', key: `turn:${prompt}`, isLastTurn: n === 3,
        turn: { turnId: prompt, userMessageId: prompt, userMessage: { info: info(prompt, 'user', n * 100), parts: [] }, assistantMessages: [{ info: info(answer, 'assistant', n * 100 + 1), parts: [] }] },
    };
    return [{ kind: 'turn-head', key: `turn:${prompt}`, entry }, { kind: 'turn-message', key: `step:${answer}`, messageId: answer, slice: null, entry }];
});

let dom: Window;
let root: Root;
let node: HTMLDivElement;
let scroll: ReturnType<typeof useChatTimelineScroll>;
let frames: Map<number, FrameRequestCallback>;
let anchors: MessageViewportAnchor[];
let endWrites: number;
let scrollHeight: number;
const descriptors = new Map<string, PropertyDescriptor | undefined>();

function Column() {
    scroll = useChatTimelineScroll({
        currentSessionId: SESSION, currentSessionKey: KEY, composerOverlayHeight: 0, sessionIsWorking: true,
        messageListRef: { current: { alignViewportAnchor: (anchor) => { anchors.push(anchor); node.scrollTop = 700; return 'aligned'; } } },
        loadHistoryUntilMessage: async () => false,
    });
    const { registerList } = scroll;
    React.useLayoutEffect(() => {
        const list: TimelineListHandle = {
            getScrollableNode: () => node,
            getState: () => ({ data: [], scroll: node.scrollTop, scrollLength: 500, contentLength: scrollHeight, positionAtIndex: () => undefined, sizeAtIndex: () => undefined }),
            rows: () => rows,
            scrollToEnd: () => { endWrites += 1; }, scrollToOffset: () => {}, scrollToIndex: () => {},
        };
        registerList(list);
        return () => registerList(null);
    }, [registerList]);
    return null;
}

const open = async () => {
    await act(async () => root.render(<Column />));
    await frame();
};
const frame = async () => {
    const pending = [...frames.values()];
    frames.clear();
    await act(async () => { for (const callback of pending) callback(performance.now()); });
};
type Stored = { seen?: { messageId: string; created: number }; reached?: { messageId: string; created: number; index: number; depth: number } };
const remember = (record: Stored) => localStorage.setItem('fork-read-position', JSON.stringify([[SESSION, record]]));
const dividerRules = () => [...document.head.querySelectorAll('style')].map((style) => style.textContent ?? '').filter((text) => text.includes('data-fork-read-scope'));

beforeEach(() => {
    dom = new Window({ url: 'https://app.test' });
    frames = new Map(); anchors = []; endWrites = 0; scrollHeight = 4000;
    let nextFrame = 0;
    const request = (callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame; };
    const cancel = (id: number) => { frames.delete(id); };
    Object.assign(dom, { requestAnimationFrame: request, cancelAnimationFrame: cancel });
    const globals = {
        window: dom, document: dom.document, HTMLElement: dom.HTMLElement, Element: dom.Element, CustomEvent: dom.CustomEvent, WheelEvent: dom.WheelEvent,
        CSS: { escape: dom.CSS.escape.bind(dom.CSS), supports: () => false },
        localStorage: dom.localStorage, sessionStorage: dom.sessionStorage, getComputedStyle: dom.getComputedStyle.bind(dom),
        requestAnimationFrame: request, cancelAnimationFrame: cancel, MutationObserver: undefined, ResizeObserver: undefined, IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const [name, value] of Object.entries(globals)) {
        descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    node = document.createElement('div');
    document.body.append(node);
    Object.defineProperties(node, { scrollHeight: { get: () => scrollHeight }, clientHeight: { value: 500 } });
    node.scrollTo = () => { endWrites += 1; };
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});
afterEach(async () => {
    await act(async () => root.unmount());
    releaseMessageFocusOutside(null);
    useGlobalSessionsStore.setState({ entityById: new Map() });
    for (const [name, descriptor] of descriptors) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
    }
    descriptors.clear();
    await dom.happyDOM.close();
});

describe('a thread with messages the owner has not seen', () => {
    test('opens with the first unseen message at the top, under the divider', async () => {
        remember({ seen: { messageId: 'a1', created: 101 } });
        await open();
        expect(anchors[0]).toEqual({ messageId: 'p2', offsetTop: LINK_GAP + UNSEEN_CONTEXT_PX });
        expect(node.scrollTop).toBe(700);
        expect(dividerRules()).toHaveLength(1);
        expect(dividerRules()[0]).toContain('step\\:a1');
        expect(scroll.showScrollButton).toBe(true);
    });

    test('opens a half-read answer at the point reached, with two lines read above it', async () => {
        remember({ seen: { messageId: 'p2', created: 200 }, reached: { messageId: 'a2', created: 201, index: 0, depth: 900 } });
        await open();
        expect(anchors[0]).toEqual({ messageId: 'a2', offsetTop: LINK_GAP + READ_OVERLAP_PX - 900 });
        expect(dividerRules()[0]).toContain('step\\:a2"] :not([aria-hidden="true"]) > .chat-message-column::after');
    });

    test('keeps the reader where they are while the agent writes more below', async () => {
        remember({ seen: { messageId: 'a1', created: 101 } });
        await open();
        for (let step = 0; step < 4; step += 1) {
            scrollHeight += 800;
            act(() => scroll.onTimelineDataChange());
            await frame();
        }
        expect(node.scrollTop).toBe(700);
        expect(endWrites).toBe(0);
        expect(scroll.showScrollButton).toBe(true);
    });

    test('an Inbox open, which upstream sends to the end, opens at the first unseen message', async () => {
        remember({ seen: { messageId: 'a1', created: 101 } });
        requestGuestSessionFocus(SESSION);
        await open();
        expect(anchors[0]?.messageId).toBe('p2');
        expect(endWrites).toBe(0);
    });

    test('a push tap linking the newest reply opens at the first unseen message; a link to a read one keeps its message', async () => {
        remember({ seen: { messageId: 'a1', created: 101 } });
        requestMessageFocus(SESSION, 'a3');
        await open();
        expect(anchors[0]?.messageId).toBe('p2');

        await act(async () => root.unmount());
        root = createRoot(document.body.appendChild(document.createElement('div')));
        anchors = [];
        requestMessageFocus(SESSION, 'a1');
        await open();
        expect(anchors[0]).toEqual({ messageId: 'a1', offsetTop: LINK_GAP });
    });
});

describe('a thread with nothing new', () => {
    test('opens at the end, as upstream does', async () => {
        remember({ seen: { messageId: 'a3', created: 301 } });
        await open();
        expect(anchors).toEqual([]);
        expect(node.scrollTop).toBe(scrollHeight - 500);
        expect(dividerRules()).toEqual([]);
    });

    test('keeps the reading position upstream remembered', async () => {
        remember({ seen: { messageId: 'a3', created: 301 } });
        rememberSessionScrollPosition(KEY, { messageId: 'a2', offsetTop: -40 });
        await open();
        expect(anchors[0]).toEqual({ messageId: 'a2', offsetTop: -40 });
        rememberSessionScrollPosition(KEY, null);
    });

    test('an Inbox open keeps the remembered position too, as a sidebar open does', async () => {
        remember({ seen: { messageId: 'a3', created: 301 } });
        rememberSessionScrollPosition(KEY, { messageId: 'a2', offsetTop: -40 });
        requestGuestSessionFocus(SESSION);
        await open();
        expect(anchors[0]).toEqual({ messageId: 'a2', offsetTop: -40 });
        expect(endWrites).toBe(0);
        rememberSessionScrollPosition(KEY, null);
    });

    test('an Inbox open with nothing remembered opens at the end, as a sidebar open does', async () => {
        remember({ seen: { messageId: 'a3', created: 301 } });
        requestGuestSessionFocus(SESSION);
        await open();
        expect(anchors).toEqual([]);
        expect(node.scrollTop).toBe(scrollHeight - 500);
    });
});

describe('the Inbox opening the thread that is already open, then handing the keyboard back', () => {
    const reopenFromInbox = async () => {
        const input = document.createElement('div');
        input.setAttribute('data-chat-input', 'true');
        const editor = document.createElement('div');
        editor.className = 'cm-content';
        editor.tabIndex = 0;
        input.append(editor);
        document.body.append(input);
        act(() => requestGuestSessionFocus(SESSION));
        await frame();
        act(() => returnKeyboardToChat());
        await frame();
        expect(document.activeElement).toBe(editor);
    };

    test('moves nothing, where the owner had scrolled to', async () => {
        remember({ seen: { messageId: 'a3', created: 301 } });
        await open();
        node.scrollTop = 1234;
        endWrites = 0;
        anchors = [];
        await reopenFromInbox();
        expect(node.scrollTop).toBe(1234);
        expect(endWrites).toBe(0);
        expect(anchors).toEqual([]);
    });

    test('moves nothing either when it opened at the first unseen message', async () => {
        remember({ seen: { messageId: 'a1', created: 101 } });
        await open();
        expect(node.scrollTop).toBe(700);
        endWrites = 0;
        anchors = [];
        await frame();
        await frame();
        const settling = anchors.length;
        await reopenFromInbox();
        expect(node.scrollTop).toBe(700);
        expect(endWrites).toBe(0);
        expect(anchors.slice(settling).every((anchor) => anchor.messageId === 'p2')).toBe(true);
    });

    test('a link to a message in it still goes to that message', async () => {
        remember({ seen: { messageId: 'a3', created: 301 } });
        await open();
        anchors = [];
        act(() => requestGuestSessionFocus(SESSION, 'a1'));
        await frame();
        expect(anchors[0]?.messageId).toBe('a1');
    });
});

describe('a thread opened for the first time on this device', () => {
    const known = (time: Session['time']) => {
        const session: Session = { id: SESSION, projectID: 'p', directory: '/repo', title: 'Thread', cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time };
        useGlobalSessionsStore.getState().upsertSession(session);
    };

    test('never viewed anywhere: opens at its last prompt, without a divider', async () => {
        known({ created: 1, updated: 302, idle: 302 });
        await open();
        expect(anchors[0]).toEqual({ messageId: 'p3', offsetTop: LINK_GAP + UNSEEN_CONTEXT_PX });
        expect(dividerRules()).toEqual([]);
    });

    test('viewed on another device: opens after what was viewed there', async () => {
        known({ created: 1, updated: 302, idle: 302, viewed: 202 });
        await open();
        expect(anchors[0]?.messageId).toBe('p3');
        expect(dividerRules()).toHaveLength(1);
    });
});

describe('the divider', () => {
    // The rows as the native engine builds them: a row nested under a tool group (depth > 0) carries an
    // aria-hidden overlay with a column of its own for the indent lines, beside the message's column.
    const buildRows = () => {
        node.replaceChildren();
        for (const row of rows) {
            const element = document.createElement('div');
            element.setAttribute('data-list-row', row.key);
            if (row.key === 'step:a1') {
                const overlay = document.createElement('div');
                overlay.setAttribute('aria-hidden', 'true');
                overlay.className = 'pointer-events-none absolute inset-0';
                const lines = document.createElement('div');
                lines.className = 'chat-message-column h-full';
                overlay.append(lines);
                element.append(overlay);
            }
            const message = document.createElement('div');
            const column = document.createElement('div');
            column.className = 'chat-message-column relative';
            column.setAttribute('data-own-column', row.key);
            message.append(column);
            element.append(message);
            node.append(element);
        }
    };
    const drawnOn = () => dividerRules().flatMap((rule) => [...document.querySelectorAll(rule.slice(0, rule.indexOf('::')))]
        .map((element) => element.getAttribute('data-own-column') ?? 'indent lines'));

    test('is drawn once, on the message column of a row nested under a tool group', async () => {
        remember({ seen: { messageId: 'a1', created: 101 } });
        buildRows();
        await open();
        expect(drawnOn()).toEqual(['step:a1']);
    });

    test('stays one after another render, a switch away and back, and a reopen from the Inbox', async () => {
        remember({ seen: { messageId: 'a1', created: 101 } });
        buildRows();
        await open();
        await act(async () => root.render(<Column />));
        await frame();
        expect(drawnOn()).toEqual(['step:a1']);
        await act(async () => root.unmount());
        expect(dividerRules()).toEqual([]);
        root = createRoot(document.body.appendChild(document.createElement('div')));
        await open();
        expect(drawnOn()).toEqual(['step:a1']);
        act(() => requestGuestSessionFocus(SESSION));
        await frame();
        expect(drawnOn()).toEqual(['step:a1']);
        expect(document.head.querySelectorAll('style').length).toBeGreaterThan(0);
        expect(dividerRules()).toHaveLength(1);
    });
});
