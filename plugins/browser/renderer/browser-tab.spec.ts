// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledPluginCatalogs } from '../../../test-support/plugin-catalogs';
import type { MessageKey } from '../../../shared/i18n';
import type { ElementNote, ElementNoteOutcome } from '../../../shared/plugin-api/renderer';
import type { BrowserEvent } from '../shared/browser.js';
import { mountBrowserTab } from './browser-tab.js';
import { PointingStore } from './pointing.js';
import { createBrowserStore, type BrowserPorts, type BrowserStore } from './state.js';

/** The tab's own page (crash, failed load) against the native view, which paints above everything in the tab. */

const TAB = 'browser://1';
const i18n = {
  t: (key: MessageKey, params: Record<string, unknown> = {}): string =>
    (bundledPluginCatalogs.browser as Record<string, string>)[key].replace(/\{(\w+)\}/g, (_all, name: string) => String(params[name])),
};

let store: BrowserStore;
let pointing: PointingStore;
let receivers: { id: string; label: string }[];
let host: HTMLElement;
let shown: boolean;
let unmount: () => void;

const say = (event: object): void => store.reduce({ tabId: TAB, ...event } as BrowserEvent);
const page = (): HTMLElement => host.querySelector<HTMLElement>('.drey-browser-crashed')!;

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe(): void { return; } disconnect(): void { return; } });
  const none = (): void => undefined;
  const ports = {
    create: none, destroy: none, setBounds: none, navigate: none, goBack: none, goForward: none, reload: none, stop: none, find: none, stopFind: none, point: none, assistant: none,
    setVisible: ({ visible }) => (shown = visible),
  } as BrowserPorts;
  receivers = [];
  pointing = new PointingStore(ports, { receivers: () => receivers, onReceiversChange: () => none, send: () => Promise.resolve({ taken: false, reason: '' }) }, i18n);
  store = createBrowserStore(ports, { openDoc: none, closeDoc: none, renameDoc: none, newTabTitle: 'New tab' });
  store.openTab('https://nowhere.invalid');
  host = document.createElement('div');
  document.body.append(host);
  unmount = mountBrowserTab(host, TAB, store, ports, i18n, pointing).cleanup;
});
afterEach(() => {
  unmount();
  host.remove();
  vi.unstubAllGlobals();
});

describe('a restored tab', () => {
  it('loads its page when it is mounted, before the view is shown', () => {
    const calls: string[] = [];
    const none = (): void => undefined;
    const ports = {
      create: ({ url }) => calls.push(`create ${url}`), destroy: none, setBounds: none, navigate: none, goBack: none, goForward: none, reload: none, stop: none, find: none, stopFind: none, point: none, assistant: none,
      setVisible: ({ visible }) => calls.push(`visible ${visible}`),
    } as BrowserPorts;
    const restored = createBrowserStore(ports, { openDoc: none, closeDoc: none, renameDoc: none, newTabTitle: 'New tab' });
    restored.restoreTab('browser://7', 'https://example.com/');
    expect(calls).toEqual([]);

    const el = document.createElement('div');
    mountBrowserTab(el, 'browser://7', restored, ports, i18n, pointing).cleanup();

    expect(calls.slice(0, 2)).toEqual(['create https://example.com/', 'visible true']);
  });
});

describe('pointing at an element', () => {
  const ELEMENT = {
    page: { address: 'http://localhost:3000/', title: 'Shop' }, selector: 'button', tag: 'button', role: 'button', name: '<img src=x>', text: '',
    box: { x: 10, y: 10, width: 80, height: 30 }, viewport: { width: 800, height: 600 }, styles: {}, source: [],
  };

  it('has a button only while somebody takes notes', () => {
    const button = host.querySelector<HTMLButtonElement>('button[aria-pressed]')!;
    say({ kind: 'loading', loading: false });
    expect(button.hidden).toBe(true);
    receivers = [{ id: 'assistant.chat', label: 'Assistant' }];
    say({ kind: 'loading', loading: false });
    expect([button.hidden, button.disabled]).toEqual([false, false]);
  });

  it('a note on its way cannot be closed, and only the latest attempt says how it ended', async () => {
    vi.useFakeTimers();
    const answers: ((outcome: ElementNoteOutcome) => void)[] = [];
    const ids: string[] = [];
    const door = { receivers: () => [{ id: 'a.b', label: 'Assistant' }], onReceiversChange: () => () => undefined, send: (_to: string, note: ElementNote) => (ids.push(note.id), new Promise<ElementNoteOutcome>((resolve) => answers.push(resolve))) };
    const store = new PointingStore({ point: () => undefined }, door, i18n);
    store.reduce({ tabId: TAB, kind: 'picked', picked: { element: ELEMENT, picture: null, still: null } });
    store.write(TAB, 'Make it larger');
    void store.send(TAB);
    store.cancel(TAB);
    expect(store.note(TAB)).toMatchObject({ sending: true, failure: 'The note is on its way. Wait for the answer.' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store.note(TAB)?.sending).toBe(false);
    void store.send(TAB);
    answers[0]!({ taken: false, reason: 'late' });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.note(TAB)).toMatchObject({ sending: true, failure: '' });
    answers[1]!({ taken: false, reason: 'busy' });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.note(TAB)).toMatchObject({ sending: false, failure: 'busy' });
    store.write(TAB, 'Make it smaller');
    void store.send(TAB);
    expect([ids[1] === ids[0], ids[2] === ids[0]]).toEqual([true, false]);
    vi.useRealTimers();
  });

  it('offers a receiver first in the list, and a note on its way keeps the one it went to', async () => {
    const chat = { id: 'assistant.chat', label: 'Assistant, in a new chat' };
    const open = { id: 'assistant.open-chat', label: 'This chat: Train and ferry' };
    receivers = [chat];
    pointing.reduce({ tabId: TAB, kind: 'picked', picked: { element: ELEMENT, picture: null, still: null } });
    pointing.write(TAB, 'Make it larger');
    const select = host.querySelector<HTMLSelectElement>('.drey-browser-note-receiver')!;
    expect([select.value, select.disabled]).toEqual([chat.id, true]);
    const sent = pointing.send(TAB);
    receivers = [open, chat];
    await sent;
    expect([select.value, select.disabled]).toEqual([chat.id, false]);
    pointing.reduce({ tabId: TAB, kind: 'picked', picked: { element: { ...ELEMENT }, picture: null, still: null } });
    expect(host.querySelector<HTMLSelectElement>('.drey-browser-note-receiver')!.selectedOptions[0]!.text).toBe(open.label);
  });

  it('puts the note in the place of the page, sets what the page says as text only, and keeps his words when nobody took it', async () => {
    receivers = [{ id: 'assistant.chat', label: 'Assistant' }];
    pointing.reduce({ tabId: TAB, kind: 'picked', picked: { element: ELEMENT, picture: null, still: null } });
    expect(shown).toBe(false);
    expect(host.querySelector('.drey-browser-note img')).toBeNull();
    pointing.write(TAB, 'Make it larger');
    await pointing.send(TAB);
    expect(host.querySelector('textarea')!.value).toBe('Make it larger');
    expect(host.querySelector('.drey-browser-note-failure')!.textContent).toBe('The note was not taken. Try again.');
    pointing.close(TAB);
    expect(shown).toBe(true);
  });
});

describe('a tab without a page to show', () => {
  it('says that the page crashed where the view makes room for it, until it loads again', () => {
    expect(shown).toBe(true);
    say({ kind: 'crashed', reason: 'crashed' });
    expect(shown).toBe(false);
    expect(page().hidden).toBe(false);
    expect(page().textContent).toContain('This page crashed.');
    say({ kind: 'loading', loading: true });
    expect(shown).toBe(true);
    expect(page().hidden).toBe(true);
  });

  it.each([
    ['ERR_NAME_NOT_RESOLVED', 'nowhere.invalid was not found.'],
    ['ERR_INTERNET_DISCONNECTED', 'This computer is not connected to the internet.'],
    ['ERR_CONNECTION_REFUSED', 'nowhere.invalid refused the connection.'],
    ['ERR_CONNECTION_TIMED_OUT', 'nowhere.invalid did not answer in time.'],
    ['ERR_CERT_AUTHORITY_INVALID', 'The certificate of nowhere.invalid is not valid'],
    ['ERR_SSL_PROTOCOL_ERROR', 'does not answer over a secure connection'],
    ['ERR_EMPTY_RESPONSE', 'nowhere.invalid could not be loaded (ERR_EMPTY_RESPONSE).'],
  ])('says why a page did not load: %s', (reason, text) => {
    say({ kind: 'loading', loading: true });
    say({ kind: 'failed', url: 'https://nowhere.invalid/a', reason });
    say({ kind: 'loading', loading: false });
    expect(shown).toBe(false);
    expect(page().textContent).toContain(text);
    expect(host.querySelector<HTMLInputElement>('.drey-browser-address')!.value).toBe('https://nowhere.invalid/a');
    say({ kind: 'did-navigate', url: 'https://nowhere.invalid/a', canGoBack: false, canGoForward: false });
    expect(shown).toBe(true);
  });

  it.each([
    ['https://192.168.1.20/', 'ERR_CONNECTION_REFUSED', true],
    ['https://nas.local:8443/', 'ERR_CONNECTION_TIMED_OUT', true],
    ['http://192.168.1.20/', 'ERR_CONNECTION_REFUSED', false],
    ['https://172.32.0.1/', 'ERR_CONNECTION_REFUSED', false],
    ['https://example.com/', 'ERR_CONNECTION_REFUSED', false],
  ])('suggests http:// only for an https address of the own network: %s', (url, reason, hinted) => {
    say({ kind: 'failed', url, reason });
    expect(page().textContent!.includes('try http://')).toBe(hinted);
  });

  it('opens the find bar when the page asks for it', () => {
    say({ kind: 'find-requested' });
    expect(host.querySelector<HTMLElement>('.drey-browser-findbar')!.hidden).toBe(false);
    expect(document.activeElement).toBe(host.querySelector('.drey-browser-find-input'));
  });
});

describe("the toolbar of the Assistant's tab", () => {
  const AT = 'browser://assistant-a1';
  const asked: unknown[] = [];
  let bar: HTMLElement;
  let close: () => void;
  const button = (title: string): HTMLButtonElement => bar.querySelector<HTMLButtonElement>(`button[title="${title}"]`)!;
  const state = (value: string): void => store.reduce({ tabId: AT, kind: 'assistant', state: value } as BrowserEvent);
  const visit = (): void => store.reduce({ tabId: AT, kind: 'did-navigate', url: 'https://ferries.example/fares', canGoBack: true, canGoForward: false } as BrowserEvent);

  beforeEach(() => {
    asked.length = 0;
    const none = (): void => undefined;
    const ports = {
      create: none, destroy: none, setBounds: none, navigate: (args) => asked.push(args), goBack: none, goForward: none, reload: none, stop: none, find: none, stopFind: none, point: none, setVisible: none,
      assistant: (args) => asked.push(args),
    } as BrowserPorts;
    receivers = [{ id: 'a', label: 'A' }];
    store = createBrowserStore(ports, { openDoc: none, closeDoc: none, renameDoc: none, newTabTitle: 'New tab' });
    store.showAssistantTab(AT);
    bar = document.createElement('div');
    document.body.append(bar);
    close = mountBrowserTab(bar, AT, store, ports, i18n, pointing).cleanup;
    visit();
  });
  afterEach(() => {
    close();
    bar.remove();
  });

  it('only lets him stop it while it reads', () => {
    state('reading');
    expect(bar.querySelector('.drey-browser-sign')?.textContent).toBe('Assistant is reading');
    expect([button('Back').disabled, button('Reload').disabled, button('Nothing here waits for you').disabled, button('The Assistant is using this page').disabled]).toEqual([true, true, true, true]);
    const address = bar.querySelector<HTMLInputElement>('.drey-browser-address')!;
    address.value = 'elsewhere.example';
    address.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(asked).toEqual([]);
    button('Stop the Assistant').click();
    expect(asked).toEqual([{ tabId: AT, action: 'stop' }]);
  });

  it('waits for his press once the page needs him, and gives him the page', () => {
    state('waiting');
    expect(bar.querySelector('.drey-browser-sign')?.textContent).toBe('This page needs you');
    expect([button('Back').disabled, button('Reload').disabled]).toEqual([false, false]);
    button('Done, let the Assistant continue').click();
    expect(asked).toEqual([{ tabId: AT, action: 'continue' }]);
  });

  it('is his to use when the work is over', () => {
    state('reading');
    state('quiet');
    expect([button('Nothing here waits for you').disabled, button('The Assistant is not working here').disabled, button('Point at an element').disabled]).toEqual([true, true, false]);
  });

  it('says in a tab he released that the Assistant uses it or may, takes nothing from him, and ends the release', () => {
    const own = (value: string | null): void => store.reduce({ tabId: AT, kind: 'assistant', state: value } as BrowserEvent);
    own('using');
    expect([bar.querySelector('.drey-browser-sign')?.textContent, button('Back').disabled, button('Reload').disabled]).toEqual(['Assistant uses this tab', true, true]);
    own('released');
    expect([bar.querySelector('.drey-browser-sign')?.textContent, button('Back').disabled, button('Point at an element').disabled]).toEqual(['Assistant may use this tab', false, false]);
    button('End the release of this tab').click();
    expect(asked).toEqual([{ tabId: AT, action: 'stop' }]);
    own(null);
    expect(bar.querySelector<HTMLElement>('.drey-browser-sign')?.hidden).toBe(true);
  });

  it('has no such part in a tab of his own', () => {
    expect([...host.querySelectorAll<HTMLElement>('.drey-browser-sign, button[title="Stop the Assistant"]')].every((node) => node.hidden)).toBe(true);
  });

  it.each([['local', 'on this computer or its network'], ['gate', 'nothing was loaded'], ['proxy', "network's proxy did not lead to"], ['proxy-login', 'asks for a password'], ['windows-login', 'asks for your Windows account']])('says why nothing was loaded: %s', (reason, words) => {
    store.reduce({ tabId: AT, kind: 'failed', url: 'http://router/', reason });
    expect(bar.querySelector('.drey-browser-crashed')?.textContent).toContain(words);
  });
});
