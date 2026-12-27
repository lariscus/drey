// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi, PluginDocKindContrib, StateSpec, ToastRequest } from '../../../shared/plugin-api/renderer';
import plugin from './index';

/** What becomes of an edit when its file cannot be written or read for a while, over a fake vault. */

const KEY = 'drawio://v1/a.drawio';
const READ_ERROR = 'EBUSY: resource busy or locked';

let file: string | null;
/** Why reads and writes fail now, null when they work. */
let held: string | null;
/** What a read or a write waits for before it answers. */
let reading: Promise<void> | null;
let writing: Promise<void> | null;
let changed: Array<() => void>;
let toasts: ToastRequest[];
/** Files the plugin put beside others. */
let beside: Array<[name: string | undefined, content: string]>;
let kind: PluginDocKindContrib;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
};

function state(spec: StateSpec): HTMLElement {
  const element = document.createElement('div');
  element.textContent = spec.text ?? '';
  if (spec.action !== undefined) {
    const button = document.createElement('button');
    button.addEventListener('click', () => spec.action?.run());
    element.append(button);
  }
  return element;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', () => Promise.resolve({ ok: true }));
  file = '<mxfile/>';
  held = null;
  reading = null;
  writing = null;
  changed = [];
  toasts = [];
  beside = [];
  const access = (): void => {
    if (held !== null) {
      throw new Error(held);
    }
  };
  void plugin.activate({
    ui: {
      state,
      toast: (request: ToastRequest) => toasts.push(request),
      registerDocKind: (given: PluginDocKindContrib) => (kind = given),
      registerMenuContributions: () => undefined,
      registerRailItem: () => undefined,
      registerSettingsPage: () => undefined,
    },
    documents: { registerFileOpener: () => undefined },
    commands: { register: () => undefined },
    editor: { registerToolbarButtons: () => undefined, registerMermaidActions: () => undefined, registerExtension: () => undefined, registerContextMenuItems: () => undefined },
    vault: {
      readFile: async () => {
        access();
        if (file === null) {
          throw new Error('ENOENT: no such file or directory');
        }
        const content = file;
        await reading;
        return { content };
      },
      writeFile: async (_path: string, content: string) => {
        await writing;
        access();
        file = content;
        return 1;
      },
      saveAsset: async (bytes: Uint8Array, _ext: string, _note: string, opts: { name?: string }) => {
        access();
        beside.push([opts.name, new TextDecoder().decode(bytes)]);
        return 'attachments/a.drawio';
      },
      listFiles: () => Promise.resolve([]),
      onChanged: (listener: () => void) => (changed.push(listener), () => (changed = changed.filter((l) => l !== listener))),
    },
    backend: { invoke: async () => true },
    i18n: { t: (key: string) => key },
  } as unknown as DreyPluginApi);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

async function open(took = true, key = KEY): Promise<{ el: HTMLElement; say: (message: object) => void; close: () => void; loaded: () => unknown; loads: () => unknown[] }> {
  const el = document.createElement('div');
  document.body.append(el);
  const close = kind.mount(el, key);
  await settle();
  const posted: Array<{ action?: string; xml?: string }> = [];
  const frame = el.querySelector('iframe')?.contentWindow ?? null;
  if (frame !== null) {
    vi.spyOn(frame, 'postMessage').mockImplementation((message: unknown) => void posted.push(JSON.parse(String(message))));
  }
  const say = (message: object): void =>
    void window.dispatchEvent(new MessageEvent('message', { source: frame, data: JSON.stringify(message) }));
  say({ event: 'init' });
  if (took) {
    say({ event: 'load' });
  }
  const loads = (): unknown[] => posted.filter((message) => message.action === 'load').map((message) => message.xml);
  return { el, say, close, loads, loaded: () => posted.find((message) => message.action === 'load')?.xml };
}

const notice = (el: HTMLElement): HTMLElement => el.querySelector<HTMLElement>('.drawio-notice')!;

describe('a diagram whose file is held for a while', () => {
  it('is saved once the file is free, and the error goes away', async () => {
    const tab = await open();
    held = READ_ERROR;
    tab.say({ event: 'save', xml: '<mine/>' });
    await settle();
    expect(notice(tab.el).hidden).toBe(false);
    expect(notice(tab.el).textContent).toBe('drawio.save_failed');
    held = null;
    await vi.advanceTimersByTimeAsync(6000);
    expect(file).toBe('<mine/>');
    expect(notice(tab.el).hidden).toBe(true);
  });

  it('keeps the edits of a closed tab: a tab opened again shows them, and one word says so', async () => {
    const tab = await open();
    held = READ_ERROR;
    tab.say({ event: 'autosave', xml: '<mine/>' });
    tab.close();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(toasts).toEqual([{ kind: 'error', text: 'drawio.save_failed_closed' }]);
    const again = await open();
    expect(again.loaded()).toBe('<mine/>');
    held = null;
    await vi.advanceTimersByTimeAsync(6000);
    expect(file).toBe('<mine/>');
  });

  it('stays open with its edits when the file cannot be read after a change round', async () => {
    const tab = await open();
    tab.say({ event: 'autosave', xml: '<mine/>' });
    held = READ_ERROR;
    changed.forEach((listener) => listener());
    await settle();
    expect(tab.el.querySelector('iframe')).not.toBeNull();
    held = null;
    await vi.advanceTimersByTimeAsync(6000);
    expect(file).toBe('<mine/>');
  });

  it('says it cannot be read when opened, and Retry opens it', async () => {
    held = READ_ERROR;
    const tab = await open();
    expect(notice(tab.el).textContent).toContain('drawio.unreadable');
    held = null;
    tab.el.querySelector('button')?.click();
    await settle();
    expect(tab.el.querySelector('iframe')).not.toBeNull();
  });

  it('is not written back once the file is gone', async () => {
    const tab = await open();
    tab.say({ event: 'autosave', xml: '<mine/>' });
    file = null;
    changed.forEach((listener) => listener());
    await settle();
    expect(notice(tab.el).textContent).toBe('drawio.gone');
    await vi.advanceTimersByTimeAsync(6000);
    expect(file).toBeNull();
  });
});

describe('a tab closed again while the tab before it is still being written', () => {
  it('leaves nothing open, and the change goes to the next tab', async () => {
    const first = await open();
    let failWrite: () => void = () => undefined;
    writing = new Promise((resolve) => (failWrite = resolve));
    first.say({ event: 'autosave', xml: '<mine/>' });
    first.close();
    const second = await open();
    expect(second.el.querySelector('iframe')).toBeNull();
    second.close();
    held = READ_ERROR;
    failWrite();
    await settle();
    // Nothing stays mounted for the closed tab, and its content still waits.
    expect(document.querySelector('iframe')).toBeNull();
    expect(await kind.flush?.()).toBe(1);
    const third = await open();
    expect(third.loaded()).toBe('<mine/>');
    held = null;
    await vi.advanceTimersByTimeAsync(6000);
    expect(file).toBe('<mine/>');
    third.close();
    await settle();
    expect(changed).toEqual([]);
  });

  it('keeps the change when the retry under way fails too', async () => {
    const first = await open();
    held = READ_ERROR;
    first.say({ event: 'autosave', xml: '<mine/>' });
    first.close();
    await settle();
    let failWrite: () => void = () => undefined;
    writing = new Promise((resolve) => (failWrite = resolve));
    await vi.advanceTimersByTimeAsync(5000);
    const el = document.createElement('div');
    document.body.append(el);
    kind.mount(el, KEY);
    await settle();
    failWrite();
    await settle();
    held = null;
    await vi.advanceTimersByTimeAsync(6000);
    expect(file).toBe('<mine/>');
  });
});

describe('two tabs waiting for one unsaved diagram', () => {
  it('shows the second one what the first one took and is still writing', async () => {
    const first = await open();
    held = READ_ERROR;
    first.say({ event: 'save', xml: '<mine/>' });
    first.close();
    await settle();
    // A try is under way when the next two tabs open; the first of them is closed again.
    let failTry: (error: Error) => void = () => undefined;
    writing = new Promise((_resolve, reject) => (failTry = reject));
    held = null;
    await vi.advanceTimersByTimeAsync(5000);
    const second = await open();
    second.close();
    const el = document.createElement('div');
    document.body.append(el);
    kind.mount(el, KEY);
    await settle();
    let endWrite: () => void = () => undefined;
    const next = new Promise<void>((resolve) => (endWrite = resolve));
    failTry(new Error(READ_ERROR));
    writing = next;
    await settle();
    // The second tab's write has not landed yet: the third must not show the old file.
    expect(el.querySelector('iframe')).toBeNull();
    endWrite();
    await settle();
    expect(file).toBe('<mine/>');
    expect(el.querySelector('iframe')).not.toBeNull();
  });
});

describe('a closed tab whose file goes away', () => {
  it('leaves no watch and nothing to wait for', async () => {
    const tab = await open();
    held = READ_ERROR;
    tab.say({ event: 'save', xml: '<mine/>' });
    tab.close();
    await settle();
    expect(changed).toHaveLength(1);
    held = null;
    file = null;
    [...changed].forEach((listener) => listener());
    await settle();
    expect(changed).toEqual([]);
    await vi.advanceTimersByTimeAsync(6000);
    expect(file).toBeNull();
    expect(await kind.flush?.()).toBe(0);
  });
});

describe('a change of the file while the owner draws', () => {
  it('waits for the editor to take the first diagram, and follows it', async () => {
    const tab = await open(false);
    file = '<pulled/>';
    changed.forEach((listener) => listener());
    await settle();
    expect(tab.loads()).toEqual(['<mxfile/>']);
    tab.say({ event: 'load' });
    expect(tab.loads()).toEqual(['<mxfile/>', '<pulled/>']);
    tab.say({ event: 'load' });
    expect(tab.loads()).toHaveLength(2);
  });

  it('is not loaded over an edit that was saved while the file was being read', async () => {
    const tab = await open();
    let read: () => void = () => undefined;
    reading = new Promise((resolve) => (read = resolve));
    changed.forEach((listener) => listener());
    tab.say({ event: 'save', xml: '<mine/>' });
    await settle();
    expect(file).toBe('<mine/>');
    read();
    await settle();
    expect(tab.loads()).toEqual(['<mxfile/>']);
  });
});

describe('a file somebody else changed while his drawing was still on its way into it', () => {
  it('is not written over by the closing tab: his drawing goes beside it, and he is told where', async () => {
    const tab = await open();
    tab.say({ event: 'autosave', xml: '<mine/>' });
    file = '<theirs/>';
    tab.close();
    await settle();
    expect([file, beside]).toEqual(['<theirs/>', [['a', '<mine/>']]]);
    expect(toasts).toEqual([{ kind: 'error', text: 'drawio.kept_beside' }]);
    expect(await kind.flush?.()).toBe(0);
  });

  it('is not written over by the tab that takes his drawing over either, and that tab shows the file', async () => {
    const tab = await open();
    held = READ_ERROR;
    tab.say({ event: 'autosave', xml: '<mine/>' });
    tab.close();
    await settle();
    held = null;
    file = '<theirs/>';
    const again = await open();
    await vi.advanceTimersByTimeAsync(6000);
    expect([file, beside, again.loaded()]).toEqual(['<theirs/>', [['a', '<mine/>']], '<theirs/>']);
  });

  it('keeps his drawing waiting while it cannot be put beside it', async () => {
    const tab = await open();
    tab.say({ event: 'autosave', xml: '<mine/>' });
    file = '<theirs/>';
    held = READ_ERROR;
    tab.close();
    await settle();
    expect(await kind.flush?.()).toBe(1);
    held = null;
    await vi.advanceTimersByTimeAsync(6000);
    expect([file, beside]).toEqual(['<theirs/>', [['a', '<mine/>']]]);
  });

  it('is his own again after the tab has loaded the change', async () => {
    const tab = await open();
    file = '<theirs/>';
    changed.forEach((listener) => listener());
    await settle();
    tab.say({ event: 'autosave', xml: '<mine/>' });
    tab.close();
    await settle();
    expect([file, beside]).toEqual(['<mine/>', []]);
  });
});

describe('closing the window', () => {
  it('writes the change of the last second first', async () => {
    const tab = await open();
    tab.say({ event: 'autosave', xml: '<mine/>' });
    expect(await kind.flush?.()).toBe(0);
    expect(file).toBe('<mine/>');
  });

  it('counts a diagram that could not be written, open or closed', async () => {
    const tab = await open();
    held = READ_ERROR;
    tab.say({ event: 'autosave', xml: '<mine/>' });
    expect(await kind.flush?.()).toBe(1);
    tab.close();
    await settle();
    expect(await kind.flush?.()).toBe(1);
  });
});

describe('a tool that is about to change the diagram', () => {
  it('waits for the picture that is being drawn, which would be written over its change later', async () => {
    const at = { vaultId: 'v1', path: 'a.drawio.svg' };
    file = '<svg content="&lt;mxfile/&gt;"/>';
    const tab = await open(true, 'drawio://v1/a.drawio.svg');
    tab.say({ event: 'autosave', xml: '<mine/>' });
    let settled: boolean | null = null;
    void kind.settle?.(at).then((ok) => (settled = ok));
    await vi.advanceTimersByTimeAsync(500);
    expect(settled).toBeNull();
    tab.say({ event: 'export', data: `data:image/svg+xml;base64,${btoa('<svg content="mine"/>')}` });
    await vi.advanceTimersByTimeAsync(100);
    expect([settled, file]).toEqual([true, '<svg content="mine"/>']);
    await vi.advanceTimersByTimeAsync(60_000);
    file = 'the change';
    await vi.advanceTimersByTimeAsync(60_000);
    expect(file).toBe('the change');
  });

  it('is told that the file does not hold everything, and nothing about another diagram', async () => {
    const tab = await open();
    held = READ_ERROR;
    tab.say({ event: 'autosave', xml: '<mine/>' });
    expect(await kind.settle?.({ vaultId: 'v1', path: 'a.drawio' })).toBe(false);
    expect(await kind.settle?.({ vaultId: 'v1', path: 'other.drawio' })).toBe(true);
  });
});
