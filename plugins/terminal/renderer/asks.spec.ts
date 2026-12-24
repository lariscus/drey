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
  let place: HTMLElement;
  let ask: ClipboardAsk;
  const answered = vi.fn();
  const card = (): Promise<string> => vi.waitFor(() => (expect(place.querySelectorAll('.term-ask')).toHaveLength(1), place.querySelector('pre')!.textContent!));

  beforeEach(() => {
    place = document.createElement('div');
    answered.mockClear();
    ask = new ClipboardAsk(api, place, 'PowerShell', answered);
    ask.start();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  });

  it('is asked about once per shell, with the newest text', async () => {
    for (const [press, result] of [['terminal.clipboard.allow', true], ['terminal.clipboard.refuse', false]] as const) {
      const first = ask.allows('one');
      expect(await card()).toBe('one');
      const second = ask.allows('two\u001b[2J');
      expect(await first).toBe(false);
      expect(await card()).toBe('two\\u001b[2J');
      buttons(place)[press]!.click();
      expect([await second, await ask.allows('three')]).toEqual([result, result]);
      expect(answered).toHaveBeenCalled();
      ask.start();
      const next = ask.allows('four');
      await card();
      ask.stop();
      expect([await next, await ask.allows('five')]).toEqual([false, false]);
      expect(place.childElementCount).toBe(0);
      ask.start();
    }
  });

  it('shows only the beginning of a long text', async () => {
    void ask.allows('x'.repeat(500_000));
    expect((await card()).length).toBeLessThan(5_000);
    expect(place.textContent).toContain('terminal.clipboard.rest');
  });

  it('follows the setting, and is offered the text when Drey was in the background', async () => {
    settings = { programClipboard: 'never' };
    expect(await ask.allows('x')).toBe(false);
    settings = { programClipboard: 'allow' };
    expect(await ask.allows('x')).toBe(true);
    expect(place.childElementCount).toBe(0);
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const missed = ask.allows('x');
    await card();
    buttons(place)['terminal.clipboard.copy']!.click();
    expect(await missed).toBe(true);
  });
});

describe('a pane', () => {
  let options: TerminalOptions;
  /** What the terminal still has to draw. */
  let drawing: (() => void)[];
  const drawn = (): void => drawing.splice(0).forEach((done) => done());
  let type: (data: string) => void;
  let invoked: [string, unknown][];
  const terminal = {
    onData: (listener: typeof type) => ((type = listener), off), onTitleChange: () => off, onResize: () => off, onFocus: () => off, onSearchResults: () => off,
    fit: () => ({ cols: 80, rows: 24 }), focus: off, dispose: off, clear: off, write: (_text: string, done?: () => void) => void drawing.push(done ?? off),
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
    [invoked, drawing] = [[], []];
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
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

  it('keeps an answer for one shell: what an ended one still prints asks and writes nothing', async () => {
    const router = new SessionRouter();
    const session = new PaneSession(paneApi({ spawn: { sessionId: 's1' } }), { ...pane }, router, events);
    await session.start();
    drawn();
    const first = options.onClipboardWrite!('one') as Promise<boolean>;
    await vi.waitFor(() => expect(session.element.querySelector('.term-ask')).not.toBeNull());
    buttons(session.element)['terminal.clipboard.allow']!.click();
    expect(await first).toBe(true);
    router.exit({ sessionId: 's1', exitCode: 0 });
    expect(await options.onClipboardWrite!('bye')).toBe(false);
    expect(session.element.querySelector('.term-ask')).toBeNull();
    await session.restart();
    expect(await options.onClipboardWrite!('late, from the first shell')).toBe(false);
    drawn();
    void options.onClipboardWrite!('two');
    await vi.waitFor(() => expect(session.element.querySelector('.term-ask pre')?.textContent).toBe('two'));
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
