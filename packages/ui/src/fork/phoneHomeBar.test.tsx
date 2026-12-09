// Fork test: the buttons the phone's Inbox bar draws for the page, New list only once the page says it handles it.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { PhoneHomeBarButtons } from './ForkPhoneGuestPane';
import { usePhoneHomeStatusStore } from './phoneHomeStatus';

const dom = new Window({ url: 'http://phone.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();
let root: Root;
let container: HTMLElement;
const told: string[] = [];

const buttonNames = () => Array.from(container.querySelectorAll('button')).map((button) => button.getAttribute('aria-label'));

beforeAll(() => {
  for (const [key, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterAll(async () => {
  await act(async () => root.unmount());
  usePhoneHomeStatusStore.setState({ status: null, barEvents: [] });
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  await dom.happyDOM.close();
});

describe('the phone Inbox bar', () => {
  test('an Inbox that does not handle New list gets New thread and settings only', async () => {
    usePhoneHomeStatusStore.setState({ status: { text: 'All quiet', attention: false }, barEvents: [] });
    await act(async () => root.render(<PhoneHomeBarButtons tell={(event) => told.push(event)} />));
    expect(buttonNames()).toEqual(['New thread', 'Inbox settings']);
  });

  test('an Inbox that handles it gets New list before New thread, which sends it the new-list event', async () => {
    await act(async () => usePhoneHomeStatusStore.setState({ barEvents: ['new-list'] }));
    expect(buttonNames()).toEqual(['New list', 'New thread', 'Inbox settings']);

    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="New list"]')?.click());
    expect(told).toEqual(['new-list']);
  });
});
