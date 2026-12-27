// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContextMenuItem, DreyPluginApi, EditorContextMenuTarget, PluginDocKindContrib } from '../../../shared/plugin-api/renderer';
import plugin from './index';

/** The diagram tab's frame and the *Edit diagram* rows, over a host with only what they touch. */

let file = '<mxfile/>';
let toasts: string[] = [];

interface Opened {
  readonly file?: { readonly vaultId: string; readonly path: string };
}

function activate(): { mount: PluginDocKindContrib['mount']; rows: (target: EditorContextMenuTarget) => readonly ContextMenuItem[]; opened: Opened[] } {
  let mount: PluginDocKindContrib['mount'] | undefined;
  let rows: (target: EditorContextMenuTarget) => readonly ContextMenuItem[] = () => [];
  const opened: Opened[] = [];
  const api = {
    ui: {
      state: () => document.createElement('div'),
      toast: (request: { text: string }) => toasts.push(request.text),
      registerDocKind: (kind: PluginDocKindContrib) => (mount = kind.mount),
      registerMenuContributions: () => undefined,
      registerRailItem: () => undefined,
      registerSettingsPage: () => undefined,
    },
    documents: {
      registerFileOpener: () => undefined,
      addDoc: (_kind: string, _key: string, _name: string, options?: Opened) => opened.push(options ?? {}),
      get: (path: string) => (path === 'v2::notes/n.md' ? { path: 'notes/n.md', vaultId: 'v2' } : null),
    },
    commands: { register: () => undefined },
    editor: {
      registerToolbarButtons: () => undefined,
      registerMermaidActions: () => undefined,
      registerExtension: () => undefined,
      registerContextMenuItems: (given: typeof rows) => (rows = given),
    },
    vault: {
      readFile: () => Promise.resolve({ content: file }),
      onChanged: () => () => undefined,
      writeFile: () => Promise.resolve({}),
      listFiles: () => Promise.resolve([{ relativePath: 'notes', children: [{ relativePath: 'notes/a.drawio.svg' }] }]),
    },
    backend: { invoke: async () => true },
    i18n: { t: (key: string) => key },
  } as unknown as DreyPluginApi;
  void plugin.activate(api);
  return { mount: mount!, rows: (target) => rows(target), opened };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('the diagram tab', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it("posts the diagram to the editor's own origin only", async () => {
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: true }));
    const el = document.createElement('div');
    document.body.append(el);
    const unmount = activate().mount(el, 'drawio://v1/a.drawio');
    await settle();
    const frame = el.querySelector('iframe')!.contentWindow!;
    const post = vi.spyOn(frame, 'postMessage').mockImplementation(() => undefined);
    window.dispatchEvent(new MessageEvent('message', { source: frame, data: JSON.stringify({ event: 'init' }) }));
    expect(post).toHaveBeenCalledWith(expect.stringContaining('"action":"load"'), 'plugin://drawio');
    unmount();
  });

  it('loads the frame anew in the theme the app switched to', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: true }));
    const surface = (color: string): void => document.documentElement.style.setProperty('--bg-main', color);
    surface('rgb(10, 10, 10)');
    const el = document.createElement('div');
    document.body.append(el);
    const unmount = activate().mount(el, 'drawio://v1/a.drawio');
    await settle();
    const view = el.querySelector('iframe')!;
    expect(view.src).toContain('dark=1');
    const say = (event: object): void => void window.dispatchEvent(new MessageEvent('message', { source: view.contentWindow, data: JSON.stringify(event) }));
    say({ event: 'init' });
    say({ event: 'load' });
    surface('rgb(250, 250, 250)');
    document.documentElement.setAttribute('data-theme', 'light');
    await settle();
    expect(view.src).toContain('dark=0');
    unmount();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('style');
  });

  /** A loaded dark tab, the frame's messages, and a switch of the app to light. */
  async function darkTab(): Promise<{ view: HTMLIFrameElement; say: (event: object) => void; lighten: () => Promise<void>; done: () => void }> {
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: true }));
    document.documentElement.style.setProperty('--bg-main', 'rgb(10, 10, 10)');
    const el = document.createElement('div');
    document.body.append(el);
    const unmount = activate().mount(el, 'drawio://v1/a.drawio');
    await settle();
    const view = el.querySelector('iframe')!;
    const say = (event: object): void => void window.dispatchEvent(new MessageEvent('message', { source: view.contentWindow, data: JSON.stringify(event) }));
    say({ event: 'init' });
    say({ event: 'load' });
    const lighten = async (): Promise<void> => {
      document.documentElement.style.setProperty('--bg-main', 'rgb(250, 250, 250)');
      document.documentElement.setAttribute('data-theme', 'light');
      await settle();
    };
    const done = (): void => {
      unmount();
      document.documentElement.removeAttribute('data-theme');
      document.documentElement.removeAttribute('style');
    };
    return { view, say, lighten, done };
  }

  it('keeps the frame, and with it the undo steps, once the diagram was edited', async () => {
    const tab = await darkTab();
    tab.say({ event: 'save', xml: '<mxfile>edited</mxfile>' });
    await settle();
    await tab.lighten();
    expect(tab.view.src).toContain('dark=1');
    tab.done();
  });

  it.each([
    ['a shape', 'a.drawio.svg', 'image=https://example.com/x.png;', 1],
    ['a label', 'a.drawio.svg', '&lt;img src=&quot;https://example.com/x.png&quot;&gt;', 1],
    ['a picture in the diagram', 'a.drawio.svg', 'image=data:image/png,abc;', 0],
    ['a plain diagram file, which keeps the address', 'a.drawio', 'image=https://example.com/x.png;', 0],
  ])('says once that a picture from the web is not loaded: %s', async (_, name, part, times) => {
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: true }));
    const xml = `<mxfile><mxCell style="${part}"/></mxfile>`;
    file = name.endsWith('.svg') ? `<svg xmlns="http://www.w3.org/2000/svg" content="${xml.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')}"/>` : xml;
    toasts = [];
    const el = document.createElement('div');
    document.body.append(el);
    const unmount = activate().mount(el, `drawio://v1/${name}`);
    await settle();
    const { contentWindow } = el.querySelector('iframe')!;
    vi.spyOn(contentWindow!, 'postMessage').mockImplementation(() => undefined);
    for (const event of ['init', 'load', 'autosave']) {
      window.dispatchEvent(new MessageEvent('message', { source: contentWindow, data: JSON.stringify({ event }) }));
    }
    expect(toasts).toEqual(Array<string>(times).fill('drawio.web_pictures'));
    unmount();
    file = '<mxfile/>';
  });

  it('waits with the reload while the frame has the focus', async () => {
    const tab = await darkTab();
    tab.view.focus();
    expect(document.activeElement).toBe(tab.view);
    await tab.lighten();
    expect(tab.view.src).toContain('dark=1');
    tab.view.blur();
    window.dispatchEvent(new Event('focus'));
    expect(tab.view.src).toContain('dark=0');
    tab.done();
  });
});

describe('Edit diagram', () => {
  it('opens the picture of an image tab in the vault the tab names', () => {
    const { rows, opened } = activate();
    rows({ surface: 'image', imagePath: 'pics/a.drawio.svg', vaultId: 'v2' })[0].run?.();
    expect(opened).toEqual([{ file: { vaultId: 'v2', path: 'pics/a.drawio.svg' } }]);
  });

  it("resolves a source line beside the note, in the note's vault", async () => {
    const { rows, opened } = activate();
    rows({ surface: 'editor', docPath: 'v2::notes/n.md', target: document.createElement('div'), lineNumber: 1, lineText: '![a](a.drawio.svg)' })[0].run?.();
    await settle();
    expect(opened).toEqual([{ file: { vaultId: 'v2', path: 'notes/a.drawio.svg' } }]);
  });
});
