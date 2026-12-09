import { afterAll, beforeAll, beforeEach, describe, expect, jest, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';

import { reportHostViewerState } from '@/lib/surfaceAttention';
import { useSessionUIStore } from '@/sync/session-ui-store';

import {
    chooseOpenTarget,
    mergeReadRecord,
    READ_OVERLAP_PX,
    readReadRecord,
    readScreen,
    readTimeline,
    recordRead,
    UNSEEN_CONTEXT_PX,
    unseenTargetFork,
    useReadPositionFork,
} from './readPosition';

const dom = new Window({ url: 'http://host.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
    for (const [name, value] of Object.entries({
        window: dom, document: dom.document, localStorage: dom.localStorage, CSS: { escape: dom.CSS.escape.bind(dom.CSS) },
        Event: dom.Event, getComputedStyle: dom.getComputedStyle.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
    })) {
        originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
});
afterAll(async () => {
    for (const [name, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
    }
    await dom.happyDOM.close();
});
beforeEach(() => localStorage.clear());

// A thread as the transcript list holds it: each turn is its prompt's row
// and a row per answer; `folded` steps belong to the turn but have no row.
type Answer = { id: string; at: number; done?: boolean; folded?: boolean };
const info = (id: string, role: 'user' | 'assistant', created: number, done = true) => (
    role === 'user' ? { id, sessionID: 's', role, time: { created } } : { id, sessionID: 's', role, time: done ? { created, completed: created + 1 } : { created } }
);
const thread = (...turns: Array<{ prompt: string; at: number; answers: Answer[] }>): unknown[] => turns.flatMap(({ prompt, at, answers }) => {
    const entry = {
        kind: 'turn', key: `turn:${prompt}`, isLastTurn: false,
        turn: {
            turnId: prompt, userMessageId: prompt, userMessage: { info: info(prompt, 'user', at), parts: [] },
            assistantMessages: answers.map((answer) => ({ info: info(answer.id, 'assistant', answer.at, answer.done), parts: [] })),
        },
    };
    return [
        { kind: 'turn-head', key: `turn:${prompt}`, entry },
        ...answers.filter((answer) => !answer.folded).map((answer) => ({ kind: 'turn-message', key: `step:${answer.id}`, messageId: answer.id, slice: null, entry })),
    ];
});

const rows = thread(
    { prompt: 'p1', at: 100, answers: [{ id: 'a1', at: 101 }] },
    { prompt: 'p2', at: 200, answers: [{ id: 'a2', at: 201 }] },
    { prompt: 'p3', at: 300, answers: [{ id: 's3', at: 301, folded: true }, { id: 'a3', at: 302 }] },
);
const timelineOf = (listRows: unknown[]) => {
    const read = readTimeline({ rows: () => listRows });
    if (!read) throw new Error('The list has no rows');
    return read;
};
const timeline = timelineOf(rows);
const mark = (messageId: string, created: number) => ({ messageId, created });

// A transcript 600px tall whose composer floats over its bottom 100px, so
// the owner reads down to 500px.
const screen = (messages: Array<{ id: string; top: number; bottom: number; continues?: boolean }>) => {
    const column = document.createElement('div');
    column.setAttribute('data-chat-column', 'main');
    const node = document.createElement('div');
    node.getBoundingClientRect = () => new dom.DOMRect(0, 0, 800, 600);
    const form = document.createElement('form');
    form.getBoundingClientRect = () => new dom.DOMRect(0, 500, 800, 100);
    const input = document.createElement('div');
    input.setAttribute('data-chat-input', 'true');
    form.append(input);
    for (const message of messages) {
        const element = document.createElement('div');
        element.dataset.messageId = message.id;
        if (message.continues) element.setAttribute('data-message-continues', '');
        element.getBoundingClientRect = () => new dom.DOMRect(0, message.top, 800, message.bottom - message.top);
        node.append(element);
    }
    column.append(node, form);
    document.body.append(column);
    return node;
};

describe('what counts as read', () => {
    test('a short message fully on screen is seen', () => {
        expect(readScreen(screen([{ id: 'a1', top: 100, bottom: 300 }]), timeline)).toEqual({ seen: mark('a1', 101) });
    });

    test('a tall message read halfway is not seen, and the point reached is kept', () => {
        const look = readScreen(screen([{ id: 'p2', top: 100, bottom: 200 }, { id: 'a2', top: 220, bottom: 1500 }]), timeline);
        expect(look).toEqual({ seen: mark('p2', 200), reached: { ...mark('a2', 201), index: 0, depth: 280 } });
    });

    test('a tall message read to its end is seen', () => {
        expect(readScreen(screen([{ id: 'a2', top: -700, bottom: 450 }]), timeline)).toEqual({ seen: mark('a2', 201) });
    });

    test('the end of a message under the composer is not on screen', () => {
        expect(readScreen(screen([{ id: 'a1', top: 100, bottom: 560 }]), timeline)).toEqual({ reached: { ...mark('a1', 101), index: 0, depth: 400 } });
    });

    test('a row that continues the message below does not end it', () => {
        expect(readScreen(screen([{ id: 'a2', top: -700, bottom: 300, continues: true }]), timeline)).toEqual({});
    });

    test('an answer still being written is not seen', () => {
        const streaming = timelineOf(thread({ prompt: 'p9', at: 900, answers: [{ id: 'a9', at: 901, done: false }] }));
        expect(readScreen(screen([{ id: 'a9', top: 100, bottom: 300 }]), streaming)).toEqual({});
    });
});

describe('the read record', () => {
    test('moves forward only: rereading an earlier message keeps it', () => {
        const record = mergeReadRecord({ seen: mark('a2', 201) }, { seen: mark('a1', 101) });
        expect(record).toEqual({ seen: mark('a2', 201) });
    });

    test('keeps the furthest point in a message, and drops it once the message is seen whole', () => {
        const deep = { ...mark('a2', 201), index: 0, depth: 900 };
        const shallow = { ...mark('a2', 201), index: 0, depth: 300 };
        expect(mergeReadRecord({ seen: mark('p2', 200), reached: deep }, { reached: shallow })).toEqual({ seen: mark('p2', 200), reached: deep });
        expect(mergeReadRecord({ seen: mark('p2', 200), reached: deep }, { seen: mark('a2', 201) })).toEqual({ seen: mark('a2', 201) });
    });

    test('survives a restart in local storage, one record per thread', () => {
        expect(recordRead('ses_a', { seen: mark('a1', 101) })).toBe(true);
        expect(recordRead('ses_a', { seen: mark('a1', 101) })).toBe(false);
        expect(readReadRecord('ses_a')).toEqual({ seen: mark('a1', 101) });
        expect(readReadRecord('ses_b')).toBeNull();
    });

    test('keeps the 500 threads read last', () => {
        for (let index = 0; index < 501; index += 1) recordRead(`ses_${index}`, { seen: mark('a1', 101) });
        expect(readReadRecord('ses_0')).toBeNull();
        expect(readReadRecord('ses_500')).not.toBeNull();
    });

    test('unreadable storage reads as no record', () => {
        localStorage.setItem('fork-read-position', '{ broken');
        expect(readReadRecord('ses_a')).toBeNull();
        expect(recordRead('ses_a', { seen: mark('a1', 101) })).toBe(true);
    });
});

describe('where a thread opens', () => {
    test('at the first prompt not seen, with the divider under the answer before it', () => {
        expect(chooseOpenTarget(timeline, { seen: mark('a1', 101) }, 500)).toEqual({
            messageId: 'p2', offset: UNSEEN_CONTEXT_PX, divider: { rowKey: 'step:a1', at: 'after' },
        });
    });

    test('at the first answer not seen, with the divider at its start', () => {
        expect(chooseOpenTarget(timeline, { seen: mark('p2', 200) }, 500)).toEqual({
            messageId: 'a2', offset: UNSEEN_CONTEXT_PX, divider: { rowKey: 'step:a2', at: 'before' },
        });
    });

    test('past folded work, at the answer it ends in', () => {
        expect(chooseOpenTarget(timeline, { seen: mark('p3', 300) }, 500)?.messageId).toBe('a3');
    });

    test('nowhere of its own when nothing is new', () => {
        expect(chooseOpenTarget(timeline, { seen: mark('a3', 302) }, 500)).toBeNull();
    });

    test('at the point reached in a half-read message, without a divider on it', () => {
        const reached = { ...mark('a2', 201), index: 0, depth: 900 };
        expect(chooseOpenTarget(timeline, { seen: mark('p2', 200), reached }, 500)).toEqual({
            messageId: 'a2', offset: READ_OVERLAP_PX - 900, divider: { rowKey: 'step:a2', at: 'after' },
        });
    });

    test('at the top of a half-read message whose row is gone', () => {
        const reached = { ...mark('a2', 201), slice: 'part:3650', index: 1, depth: 400 };
        expect(chooseOpenTarget(timeline, { seen: mark('p2', 200), reached }, 500)).toEqual({
            messageId: 'a2', offset: UNSEEN_CONTEXT_PX, divider: { rowKey: 'step:a2', at: 'after' },
        });
    });

    test('opened first on this device: after what another device viewed', () => {
        expect(chooseOpenTarget(timeline, null, 250)?.messageId).toBe('p3');
        expect(chooseOpenTarget(timeline, null, 400)).toBeNull();
    });

    test('never viewed anywhere: at its last prompt, without a divider', () => {
        expect(chooseOpenTarget(timeline, null, 0)).toEqual({ messageId: 'p3', offset: UNSEEN_CONTEXT_PX, divider: null });
        expect(chooseOpenTarget(timeline, null, undefined)).toBeNull();
    });

    test('a prompt right after a prompt gets no divider: the row above can stick', () => {
        const prompts = timelineOf(thread({ prompt: 'p1', at: 100, answers: [] }, { prompt: 'p2', at: 200, answers: [{ id: 'a2', at: 201 }] }));
        expect(chooseOpenTarget(prompts, { seen: mark('p1', 100) }, 500)).toEqual({ messageId: 'p2', offset: UNSEEN_CONTEXT_PX, divider: null });
    });
});

describe('leaving a thread', () => {
    const Reader: React.FC<{ node: HTMLElement; list: { current: { rows: () => unknown[] } } }> = ({ node, list }) => {
        useReadPositionFork(node, 's', list);
        return null;
    };

    // The owner scrolls to the end of a1, then leaves within the 400 ms the look waits for the scroll to stop.
    const scrollThenLeave = async (leave: (unmount: () => void, list: { current: { rows: () => unknown[] } }) => void) => {
        const now = spyOn(performance, 'now');
        now.mockReturnValue(10_000);
        reportHostViewerState({ windowFocused: true, surfaceVisible: true });
        useSessionUIStore.setState({ currentSessionId: 's' });
        const node = screen([{ id: 'p1', top: 0, bottom: 80 }, { id: 'a1', top: 100, bottom: 300 }]);
        Object.defineProperty(node, 'clientHeight', { value: 600 });
        const list = { current: { rows: () => rows } };
        const host = document.createElement('div');
        document.body.append(host);
        const root = createRoot(host);
        await act(async () => root.render(React.createElement(Reader, { node, list })));
        now.mockReturnValue(11_000);
        node.dispatchEvent(new Event('scroll'));
        await act(async () => leave(() => root.unmount(), list));
        now.mockRestore();
        return readReadRecord('s');
    };

    test('a switch to another thread right after scrolling records what was on screen', async () => {
        expect(await scrollThenLeave((unmount) => {
            useSessionUIStore.setState({ currentSessionId: 'other' });
            unmount();
        })).toEqual({ seen: mark('a1', 101) });
    });

    test('a column closed right after scrolling records what was on screen', async () => {
        expect(await scrollThenLeave((unmount) => unmount())).toEqual({ seen: mark('a1', 101) });
    });

    test('a column that already shows another thread\'s rows records nothing for the one it left', async () => {
        const otherRows = rows.map((row) => JSON.parse(JSON.stringify(row).replaceAll('"sessionID":"s"', '"sessionID":"other"')));
        expect(await scrollThenLeave((unmount, list) => {
            list.current = { rows: () => otherRows };
            unmount();
        })).toBeNull();
    });
});

describe('the divider once read past', () => {
    test('goes when its row has left the top of the transcript, and stays while it shows', async () => {
        jest.useFakeTimers();
        try {
            reportHostViewerState({ windowFocused: true, surfaceVisible: true });
            useSessionUIStore.setState({ currentSessionId: 's' });
            recordRead('s', { seen: mark('a1', 101) });
            const node = screen([{ id: 'a1', top: 100, bottom: 300 }]);
            Object.defineProperty(node, 'clientHeight', { value: 600 });
            const row = document.createElement('div');
            row.setAttribute('data-list-row', 'step:a1');
            let rowBottom = 300;
            row.getBoundingClientRect = () => new dom.DOMRect(0, rowBottom - 200, 800, 200);
            node.append(row);
            const list = { current: { rows: () => rows } };
            expect(unseenTargetFork('s', node, list.current, null, false)).not.toBeNull();
            const dividers = () => [...document.head.querySelectorAll('style')].filter((style) => style.textContent?.includes('data-fork-read-scope')).length;
            expect(dividers()).toBe(1);
            const host = document.createElement('div');
            document.body.append(host);
            const root = createRoot(host);
            await act(async () => root.render(React.createElement(() => { useReadPositionFork(node, 's', list); return null; })));
            act(() => { jest.advanceTimersByTime(1_000); });
            node.dispatchEvent(new Event('scroll'));
            act(() => { jest.advanceTimersByTime(500); });
            expect(dividers()).toBe(1);
            rowBottom = -20;
            node.dispatchEvent(new Event('scroll'));
            act(() => { jest.advanceTimersByTime(500); });
            expect(dividers()).toBe(0);
            await act(async () => root.unmount());
        } finally {
            jest.useRealTimers();
        }
    });
});
