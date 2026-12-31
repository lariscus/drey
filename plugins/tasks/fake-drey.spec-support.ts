/* eslint-disable @typescript-eslint/no-restricted-imports -- stands in for the host, so it brings the host's CodeMirror and catalog */
/**
 * Drey around the Tasks plugin, in memory: both halves of the real plugin, started over the same notes, tabs and
 * settings. A spec speaks to it as the owner, a model or the host does, and knows nothing of how the plugin is built.
 */
import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { MainPluginContext, PluginGuide, SdkTaskRecord, TaskQueryProvider, VaultChangeEvent } from '../../shared/plugin-api';
import type {
  DatePickerOptions,
  DocumentChangeEvent,
  DreyPluginApi,
  FindHeaderOptions,
  NotifyRequest,
  PanelMenuRow,
  PluginSettingsPageContrib,
  PluginWidgetContrib,
} from '../../shared/plugin-api/renderer';
import type { OpenTabChange, OpenTabOutcome } from '../../shared/change-in-tab';
import { i18n } from '../../shared/i18n';
import { sweepOver } from '../../shared/swept-note-index.spec-support';
import { HOST_CODEMIRROR } from '../../src/app/plugin-host/runtime-exports';
import mainHalf from './main/index';

export interface Tab {
  readonly path: string;
  readonly vaultId: string | null;
  readonly kind?: string;
  buffer: string;
  saved: string;
}

type Handler = (payload?: unknown) => unknown;

export const settle = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

export class FakeDrey {
  vaults: { id: string; name: string; active: boolean; notes?: true }[] = [{ id: 'home', name: 'Home', active: true }];
  tabs: Tab[] = [];
  active: Tab | null = null;
  readonly settings = new Map<string, unknown>();
  /** Holds the reading round back until it resolves; a rejection is a folder that cannot be listed. */
  gate: Promise<void> = Promise.resolve();
  /** What of a vault could not be read. */
  unread: Record<string, string[]> = {};
  /** What another program writes between a read and the write after it, one text for each write. */
  meanwhile: string[] = [];
  /** What the owner types into a tab before each write into it. */
  typed: string[] = [];
  tabAnswer: OpenTabOutcome | null = null;
  /** What becomes of a save from the window. */
  onSave: (tab: Tab) => void = (tab) => {
    tab.saved = tab.buffer;
    this.files[tab.vaultId ?? '']![tab.path] = tab.buffer;
  };

  readonly handlers = new Map<string, Handler>();
  readonly pushes: string[] = [];
  readonly log: string[] = [];
  readonly notified: NotifyRequest[] = [];
  readonly toasts: string[] = [];
  readonly opened: unknown[][] = [];
  readonly picks: DatePickerOptions[] = [];
  readonly commands = new Map<string, () => void>();
  guide!: PluginGuide;
  provider!: TaskQueryProvider;
  widget!: PluginWidgetContrib;
  page!: PluginSettingsPageContrib;
  header!: FindHeaderOptions;
  headerFocused = 0;
  menuRow!: { readonly menu: string; readonly label: string; readonly hint?: string; run(): void };
  menu: readonly PanelMenuRow[] | null = null;
  held: HTMLElement[] = [];
  extensions: Extension[] = [];
  saved!: (note: { vaultId: string; path: string; content: string }) => void;

  private readonly editors: EditorView[] = [];
  private vaultChanged: ((event: VaultChangeEvent) => void)[] = [];
  private documentChanged: ((event: DocumentChangeEvent) => void) | null = null;
  private updated: (() => void) | null = null;
  private stop: () => void = () => undefined;

  constructor(public files: Record<string, Record<string, string>> = { home: {} }) {}

  readonly change = (event: VaultChangeEvent): void => this.vaultChanged.forEach((listener) => listener(event));
  readonly say = (event: DocumentChangeEvent): void => this.documentChanged?.(event);
  readonly ask = <T>(method: string, payload?: unknown): Promise<T> => Promise.resolve(this.handlers.get(method)!(payload)) as Promise<T>;
  readonly list = (): Promise<SdkTaskRecord[]> => this.ask('list');

  open(path: string, vaultId: string | null = 'home', buffer = this.files[vaultId ?? '']?.[path] ?? '', kind = 'text'): Tab {
    const tab = { path, vaultId, kind, buffer, saved: this.files[vaultId ?? '']?.[path] ?? '' };
    this.tabs.push(tab);
    this.active = tab;
    return tab;
  }

  /** The main half, with its first round through unless `gate` holds it. */
  async startMain(wait = true): Promise<this> {
    await mainHalf.activate({
      appConfig: { get: () => this.appConfig },
      save: { onNoteSaved: (hook: FakeDrey['saved']) => (this.saved = hook) },
      ipc: {
        handle: (method: string, handler: Handler) => this.handlers.set(method, handler),
        emit: (name: string) => {
          this.pushes.push(name);
          this.updated?.();
        },
      },
      log: (message: string) => this.log.push(message),
      i18n,
      guides: { register: (guide: PluginGuide) => (this.guide = guide) },
      tasks: { registerTaskQuery: (provider: TaskQueryProvider) => (this.provider = provider) },
      vault: {
        onChanged: (hook: (event: VaultChangeEvent) => void) => this.vaultChanged.push(hook),
        listVaults: async () => this.vaults,
        read: async (path: string, { vaultId }: { vaultId: string }) => this.read(vaultId, path),
        sweepNotes: async (request: Parameters<MainPluginContext['vault']['sweepNotes']>[0]) => {
          await this.gate;
          request.gaps?.({ unread: this.unread[request.vaultId] ?? [], ignoresSome: true, isIgnored: (path) => path.startsWith('out/') });
          return sweepOver(
            async (id) => Object.keys(this.files[id] ?? {}).sort(),
            (id, path) => this.read(id, path),
          )(request);
        },
        rewrite: (path: string, change: (text: string) => string | null, { vaultId }: { vaultId: string }) =>
          this.rewrite(path, change, vaultId),
        openTab: async (path: string, { vaultId }: { vaultId: string }) => {
          const tab = this.tabOf(path, vaultId);
          return tab?.kind !== 'text' ? null : { content: tab.buffer, dirty: false };
        },
        writeOpenTab: async (path: string, change: OpenTabChange, { vaultId }: { vaultId: string }) =>
          this.writeTab(this.tabOf(path, vaultId)!, change),
      },
    } as unknown as MainPluginContext);
    if (wait) {
      this.change({ kind: 'refresh' });
      await settle();
    }
    return this;
  }

  /** The window's half on top of it. */
  async startWindow(): Promise<this> {
    await this.startMain();
    const { default: windowHalf } = await import('./renderer/index');
    await windowHalf.activate(this.api());
    this.stop = () => void windowHalf.deactivate?.();
    await settle();
    return this;
  }

  readonly end = (): void => {
    this.stop();
    this.editors.forEach((editor) => editor.destroy());
    document.body.replaceChildren();
  };

  /** An editor with the plugin's extensions, focused with the caret at `anchor`. */
  editor(doc: string, anchor: number | null = null, extra: Extension = []): EditorView {
    const { state, view } = HOST_CODEMIRROR;
    const editor = new view.EditorView({
      state: state.EditorState.create({ doc, selection: { anchor: anchor ?? 0 }, extensions: [...this.extensions, extra] }),
      parent: document.body,
    });
    this.editors.push(layOut(editor));
    if (anchor !== null) {
      editor.focus();
      editor.dispatch({ selection: { anchor } });
    }
    return editor;
  }

  readonly appConfig = { templates: { dir: 'meta/patterns', promptsDir: 'prompts' } };

  private readonly tabOf = (path: string, vaultId: string | null): Tab | undefined =>
    this.tabs.find((tab) => tab.path === path && tab.vaultId === vaultId);

  private async read(vaultId: string, path: string): Promise<string> {
    const text = this.files[vaultId]?.[path];
    if (text === undefined) {
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    }
    return text;
  }

  /** As the host's `rewriteFile`: one more try from the text that was in the way. */
  private async rewrite(path: string, change: (text: string) => string | null, vaultId: string) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const before = await this.read(vaultId, path);
      const after = change(before);
      if (after === null || after === before) {
        return { kind: 'unchanged' };
      }
      const other = this.meanwhile.shift();
      this.files[vaultId]![path] = other ?? after;
      if (other === undefined) {
        this.change({ kind: 'write', vaultId, path });
        return { kind: 'written', content: after };
      }
    }
    return { kind: 'conflict' };
  }

  private writeTab(tab: Tab, { before, after }: OpenTabChange): OpenTabOutcome {
    tab.buffer += this.typed.shift() ?? '';
    if (tab.buffer !== before) {
      return 'refused';
    }
    if (this.tabAnswer !== 'undone' && this.tabAnswer !== 'unanswered') {
      tab.buffer = after;
    }
    return this.tabAnswer ?? 'saved';
  }

  private api(): DreyPluginApi {
    const info = (tab: Tab | null | undefined) => (tab ? { kind: 'text', name: tab.path, ...tab, dirty: tab.buffer !== tab.saved } : null);
    const el = (tag: string, text = ''): HTMLElement => Object.assign(document.createElement(tag), { textContent: text });
    return {
      i18n,
      appConfig: { get: async () => this.appConfig },
      settings: {
        get: async (key: string) => this.settings.get(key),
        set: async (key: string, value: unknown) => void this.settings.set(key, value),
      },
      backend: {
        invoke: (method: string, payload?: unknown) => this.ask(method, payload),
        on: (_name: string, listener: () => void) => (this.updated = listener),
      },
      vault: { listVaults: async () => this.vaults, onChanged: (hook: (event: VaultChangeEvent) => void) => this.vaultChanged.push(hook) },
      commands: { register: ({ id, run }: { id: string; run(): void }) => this.commands.set(id, run) },
      documents: {
        active: () => info(this.active),
        list: () => this.tabs.map(info),
        get: (path: string, at: { vaultId: string | null }) => info(this.tabOf(path, at.vaultId)),
        open: async (...args: unknown[]) => void this.opened.push(args),
        setBuffer: (path: string, content: string, at: { vaultId: string | null }) => {
          this.tabOf(path, at.vaultId)!.buffer = content;
          return true;
        },
        save: async (path: string, at: { vaultId: string | null }) => this.onSave(this.tabOf(path, at.vaultId)!),
        onChange: (listener: (event: DocumentChangeEvent) => void) => (this.documentChanged = listener),
      },
      editor: {
        cm: HOST_CODEMIRROR,
        registerExtension: (_slot: string, factory: () => unknown) => this.extensions.push(factory() as Extension),
      },
      ui: {
        icon: (name: string) => Object.assign(el('i'), { id: `icon-${name}` }),
        state: ({ text }: { text: string }) => el('p', text),
        notify: async (request: NotifyRequest) => this.notified.push(request),
        toast: ({ text }: { text: string }) => this.toasts.push(text),
        registerSettingsPage: (page: PluginSettingsPageContrib) => (this.page = page),
        registerWidget: (widget: PluginWidgetContrib) => (this.widget = widget),
        registerMenuContributions: ([row]: [FakeDrey['menuRow']]) => (this.menuRow = row),
        revealWidget: (id: string) => this.pushes.push(`reveal ${id}`),
        refreshStatus: () => this.pushes.push('status'),
        holdOverlay: (element: HTMLElement) => this.held.push(element),
        pickDate: (options: DatePickerOptions) => this.picks.push(options),
        openPanelMenu: (_at: HTMLElement, rows: readonly PanelMenuRow[], closed: () => void) => {
          this.menu = rows;
          return () => {
            this.menu = null;
            closed();
          };
        },
        createFindHeader: (options: FindHeaderOptions) => {
          this.header = options;
          const none = (): void => undefined;
          const element = el('header');
          return {
            element,
            actions: element.appendChild(el('nav')),
            show: none,
            attachList: none,
            announce: none,
            dispose: none,
            focus: () => (this.headerFocused += 1),
          };
        },
        settings: {
          card: () => {
            const element = el('section');
            const row = ({ label }: { label: string }) => ({
              toggle: ({ value, onChange }: { value: boolean; onChange(value: boolean): void }) => {
                const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: value, title: label });
                box.addEventListener('change', () => onChange(box.checked));
                return element.appendChild(box);
              },
            });
            return { element, row };
          },
        },
      },
    } as unknown as DreyPluginApi;
  }
}

/** jsdom has no layout: every character is 10 wide, and every line is 20 high. */
function layOut(editor: EditorView): EditorView {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  return Object.assign(editor, {
    coordsAtPos: (pos: number) => {
      const line = editor.state.doc.lineAt(pos);
      const [left, top] = [(pos - line.from) * 10, line.number * 20];
      return { left, right: left, top, bottom: top + 18 };
    },
    posAtCoords: ({ x, y }: { x: number; y: number }) => {
      const { doc } = editor.state;
      const line = doc.line(Math.min(doc.lines, Math.max(1, Math.floor(y / 20))));
      return Math.min(line.to, line.from + Math.round(x / 10));
    },
  });
}

/** The one note's tasks, as the plugin's main half lists them. */
export async function tasksOf(text: string, path = 'n.md'): Promise<SdkTaskRecord[]> {
  return (await new FakeDrey({ home: { [path]: text } }).startMain()).list();
}
