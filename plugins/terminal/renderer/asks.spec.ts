// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi, FilesContextMenuItem, FilesContextMenuTarget, TerminalOptions } from '../../../shared/plugin-api/renderer';
import { ClipboardAsk } from './clipboard-ask';
import { registerFilesMenu } from './files-menu';
import { PaneSession } from './pane-session';
import { mayPaste } from './paste-ask';
import { SessionRouter } from './session-router';

/** The questions of the terminal: before a paste that runs, and before a program writes to the clipboard. */

const off = (): void => undefined;
let settings: Record<string, unknown>;
let toasts: string[];

const api = {
  i18n: { t: (key: string) => key },
  settings: { get: async (key: string) => settings[key] },
  ui: {
    toast: ({ text }: { text: string }) => void toasts.push(text),
    showModal: (mount: (box: HTMLElement) => void, { onClose }: { onClose: () => void }) => {
      const box = document.createElement('div');
      box.id = 'modal';
      document.body.append(box);
      mount(box);
      return () => {
        box.remove();
        onClose();
      };
    },
  },
} as unknown as DreyPluginApi;

const buttons = (root: ParentNode): Record<string, HTMLButtonElement> => Object.fromEntries([...root.querySelectorAll('button')].map((button) => [button.textContent, button]));

beforeEach(() => {
  [settings, toasts] = [{}, []];
});
afterEach(() => document.body.replaceChildren());

describe('a paste whose lines would run', () => {
  const paste = (text: string): Promise<boolean> => mayPaste(api, { text, bracketed: false });

  it('shows the lines, waits on Cancel, and goes through only on the button', async () => {
    for (const [press, result] of [['terminal.paste.cancel', false], ['terminal.action.paste', true]] as const) {
      const answer = paste('git add .\ngit commit\n');
      await vi.waitFor(() => expect(document.activeElement?.textContent).toBe('terminal.paste.cancel'));
      expect([...document.querySelectorAll('#modal li')].map((line) => line.textContent)).toEqual(['git add .', 'git commit']);
      buttons(document)[press]!.click();
      expect(await answer).toBe(result);
    }
  });

  it('is not asked about with the switch off, but hidden characters stay refused', async () => {
    settings = { confirmPaste: false };
    expect(await paste('a\nb')).toBe(true);
    expect(await paste('a\n\u202eb')).toBe(false);
    expect(toasts).toEqual(['terminal.paste.hidden']);
  });
});

describe('a program that writes to the clipboard', () => {
  it('is asked about once per shell, with its text', async () => {
    for (const [press, result] of [['terminal.clipboard.allow', true], ['terminal.clipboard.refuse', false]] as const) {
      const place = document.createElement('div');
      const ask = new ClipboardAsk(api, place, 'PowerShell');
      const first = ask.allows('one\u001b[2J');
      const second = ask.allows('two');
      await vi.waitFor(() => expect(place.querySelectorAll('.term-ask')).toHaveLength(1));
      expect(place.querySelector('pre')!.textContent).toBe('one\\u001b[2J');
      buttons(place)[press]!.click();
      expect([await first, await second, await ask.allows('three')]).toEqual([result, result, result]);
      ask.reset();
      const next = ask.allows('four');
      await vi.waitFor(() => expect(place.querySelectorAll('.term-ask')).toHaveLength(1));
      ask.reset();
      expect(await next).toBe(false);
      expect(place.childElementCount).toBe(0);
    }
  });

  it('follows the setting without a question', async () => {
    const place = document.createElement('div');
    const ask = new ClipboardAsk(api, place, 'PowerShell');
    settings = { programClipboard: 'allow' };
    expect(await ask.allows('x')).toBe(true);
    settings = { programClipboard: 'never' };
    expect(await ask.allows('x')).toBe(false);
    expect(place.childElementCount).toBe(0);
  });
});

describe('a pane', () => {
  let options: TerminalOptions;
  let drawn: () => void;
  let type: (data: string) => void;
  let invoked: [string, unknown][];
  const terminal = {
    onData: (listener: typeof type) => ((type = listener), off), onTitleChange: () => off, onResize: () => off, onFocus: () => off, onSearchResults: () => off,
    fit: () => ({ cols: 80, rows: 24 }), focus: off, dispose: off, write: (_text: string, done: () => void) => void (drawn = done),
  };
  const paneApi = (answers: Record<string, unknown>): DreyPluginApi =>
    ({
      ...api,
      ui: { icon: () => document.createElement('span'), state: () => document.createElement('div'), terminal: { create: async (_el: HTMLElement, given: TerminalOptions) => ((options = given), terminal) } },
      backend: { invoke: async (method: string, payload: unknown) => (invoked.push([method, payload]), answers[method] ?? null) },
    }) as unknown as DreyPluginApi;
  const pane = { id: 'p1', profileId: 'pwsh', profileName: 'PowerShell', cwd: 'C:/v/notes', title: null, exitCode: null, busy: false };
  const events = { changed: off, focused: off, chord: () => false, visible: () => false, startFolder: async () => 'C:/v' };

  beforeEach(() => {
    invoked = [];
    vi.stubGlobal('ResizeObserver', class {
      observe = off;
      disconnect = off;
    });
  });

  it('that draws old output again lets none of it reach the clipboard', async () => {
    settings = { programClipboard: 'allow' };
    const session = new PaneSession(paneApi({ adopt: { sessionId: 's1', title: '', pid: 1, replay: 'old' } }), { ...pane }, new SessionRouter(), events);
    await session.start({}, 's1');
    expect(await options.onClipboardWrite!('old')).toBe(false);
    drawn();
    expect(await options.onClipboardWrite!('new')).toBe(true);
    session.dispose();
  });

  it('sends a paste of more than main takes at once whole, and splits no character', async () => {
    const session = new PaneSession(paneApi({ spawn: { sessionId: 's1' } }), { ...pane }, new SessionRouter(), events);
    await session.start();
    const text = `x${'\u{1f956}'.repeat(700_000)}`;
    type(text);
    const pieces = invoked.filter(([method]) => method === 'write').map(([, payload]) => (payload as { data: string }).data);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.every((piece) => !/[\ud800-\udbff]$/.test(piece) && piece.length < 1_000_000)).toBe(true);
    expect(pieces.join('') === text).toBe(true);
    session.dispose();
  });

  it('opened in a folder says why that folder is refused, and opens no other one', async () => {
    vi.spyOn(console, 'error').mockImplementation(off);
    const session = new PaneSession(paneApi({ spawn: { failed: 'folder_outside', detail: 'x' } }), { ...pane, here: true }, new SessionRouter(), events);
    await session.start();
    expect(invoked.filter(([method]) => method === 'spawn').map(([, payload]) => payload)).toEqual([expect.objectContaining({ cwd: 'C:/v/notes', here: true })]);
    expect(session.element.querySelector('.term-overlay--failed')).not.toBeNull();
    session.dispose();
  });
});

describe('*Open in terminal*', () => {
  it('opens the folder of the row, and for a note the one it lies in', async () => {
    let items: (target: FilesContextMenuTarget) => readonly FilesContextMenuItem[] = () => [];
    const opened: string[] = [];
    const filesApi = { ...api, files: { registerContextMenuItems: (given: typeof items) => void (items = given) }, vault: { listVaults: async () => [{ id: 'v', path: 'C:\\v\\' }] } };
    registerFilesMenu(filesApi as unknown as DreyPluginApi, { openFolder: async (folder) => void opened.push(folder) });
    for (const [path, type] of [['', 'directory'], ['a/b', 'directory'], ['a/b/note.md', 'file'], ['note.md', 'file']] as const) {
      await items({ vaultId: 'v', vaultName: 'v', path, type })[0]!.run();
    }
    expect(opened).toEqual(['C:\\v\\', 'C:\\v/a/b', 'C:\\v/a/b', 'C:\\v\\']);
  });
});
