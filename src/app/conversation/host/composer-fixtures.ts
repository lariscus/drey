/**
 * The fixtures of the base composer's specs (req-945 B1/B2): the plugin API it reads, a controller whose sends the
 * spec answers, the composer mounted over it, Pia (a target that keeps no composer parts) and a conversation that
 * keeps them, the way the Assistant's chat does.
 */
import * as autocomplete from '@codemirror/autocomplete';
import * as state from '@codemirror/state';
import * as view from '@codemirror/view';
import { i18n } from '../../../../shared/i18n';
import type { ConversationComposer, ConversationTarget, ConversationThread, TurnAttachment } from '../../../../shared/plugin-api/renderer';
import type { ConversationHostParts } from '../conversation-parts.service';
import type { ConversationPanelApi } from '../panel-api';
import { mountComposer, type ComposerConversation } from './composer';
import { DraftStore } from './drafts';
import type { TargetController, TargetSendOptions } from './targets';

export const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** ResizeObserver for jsdom, around a spec file. */
export function withResizeObserver(hooks: { beforeAll(run: () => void): void; afterAll(run: () => void): void }): void {
  const real = globalThis.ResizeObserver;
  hooks.beforeAll(() => {
    globalThis.ResizeObserver ??= class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    };
  });
  hooks.afterAll(() => {
    globalThis.ResizeObserver = real;
  });
}

/** What a spec stands in for itself, over the fixture's plugin API. */
export interface ApiParts {
  readonly dictation?: ConversationPanelApi['dictation'];
  readonly conversations?: Partial<ConversationPanelApi['conversations']>;
  readonly toast?: ConversationPanelApi['ui']['toast'];
}

function api(more: ApiParts): ConversationPanelApi {
  const value: ConversationPanelApi = {
    i18n,
    editor: { cm: { view, state, autocomplete } },
    dictation: more.dictation ?? { available: false, start: () => Promise.resolve({ ok: true }) },
    llm: { onCapabilitiesChanged: () => () => undefined },
    documents: { get: () => null },
    vault: { listVaults: () => Promise.resolve([{ id: 'notes', name: 'Notes', active: true }]) }, // i18n-ignore: spec data, never on screen
    conversations: {
      models: () => Promise.resolve(null),
      slash: () => Promise.resolve([]),
      composerChips: () => [],
      onComposerChips: () => () => undefined,
      mentions: () => Promise.resolve([]),
      ...more.conversations,
    },
    ui: { holdOverlay: () => () => undefined, toast: more.toast ?? (() => () => undefined) },
  } as unknown as ConversationPanelApi;
  return value;
}

/** A controller over the target on screen; `send` is held open until the spec answers it (or fails it). */
export function controller(target: ConversationTarget, options: { stops?: boolean } = {}) {
  const sends: { text: string; options: TargetSendOptions | undefined; target: string; answer: (sent: boolean, landed?: string) => void; fail: () => void }[] = [];
  const stops: string[] = [];
  let busy = false;
  let current = target;
  let thread: ConversationThread = { id: 's-1', title: 'Today', messages: [] }; // i18n-ignore: spec data, never on screen
  const value = {
    activeId: () => current.id,
    active: () => current,
    side: () => current.composer ?? null,
    thread: () => thread,
    opened: () => null,
    busy: () => busy,
    stoppable: () => options.stops !== false,
    stop: () => stops.push(current.id),
    act: () => Promise.resolve(),
    send: (text: string, sent?: TargetSendOptions) =>
      new Promise<boolean>((resolve, reject) => {
        busy = true;
        sends.push({
          text,
          options: sent,
          target: current.id,
          answer: (taken, landed) => {
            // As the base's controller: the turn names the chat it landed in, then the send resolves.
            if (taken && landed !== undefined) {
              sent?.landed?.(landed);
            }
            busy = false;
            resolve(taken);
          },
          fail: () => {
            busy = false;
            reject(new Error('the gathering failed')); // i18n-ignore: spec data, never on screen
          },
        });
      }),
  } as unknown as TargetController;
  return { value, sends, stops, show: (next: ConversationTarget) => (current = next), open: (id: string) => (thread = { ...thread, id }), reference: (reference: ConversationThread['reference']) => (thread = { ...thread, reference }), running: (on: boolean) => (busy = on) };
}

export function mount(target: ConversationTarget, options: { stops?: boolean; draft?: string; api?: ApiParts; drafts?: DraftStore; dictation?: ComposerConversation['dictation']; talk?: ComposerConversation['talk'] } = {}) {
  const panel = document.createElement('div');
  document.body.appendChild(panel);
  const targets = controller(target, options);
  let chat = 'c1';
  const drafts = options.drafts ?? new DraftStore();
  if (options.draft !== undefined) {
    drafts.set(`${target.id}|${chat}`, options.draft);
  }
  const composer = mountComposer(panel, api(options.api ?? {}), targets.value, { drafts, key: () => `${targets.value.activeId()}|${chat}`, ...(options.dictation === undefined ? {} : { dictation: options.dictation }), ...(options.talk === undefined ? {} : { talk: options.talk }) });
  composer.render();
  const editor = view.EditorView.findFromDOM(panel.querySelector<HTMLElement>('.cm-editor')!)!;
  const type = (text: string): void => editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: text } });
  const send = (): void => panel.querySelector<HTMLButtonElement>('button.send')!.click();
  /** Another chat or target on screen, as the panel shows it. */
  const show = (next: { target?: ConversationTarget; chat?: string }): void => {
    if (next.target !== undefined) {
      targets.show(next.target);
    }
    chat = next.chat ?? chat;
    composer.render();
  };
  return { panel, composer, editor, drafts, type, send, show, sends: targets.sends, stops: targets.stops, running: targets.running, open: targets.open, reference: targets.reference, button: () => panel.querySelector<HTMLButtonElement>('button.send')! };
}

export const pia = { id: 't.mc', label: 'Pia' } as unknown as ConversationTarget; // i18n-ignore: spec data, never on screen

/** A conversation that keeps its composer parts, the way the Assistant's chat does (B2). */
export function sided() {
  const calls: string[] = [];
  let attachments: TurnAttachment[] = [{ kind: 'file', path: 'notes/a.md' }];
  let listener: (() => void) | null = null;
  const side: ConversationComposer = {
    note: () => 'notes/open.md',
    dropNote: () => calls.push('drop-note'),
    selection: () => ({ text: 'picked' }),
    dropSelection: () => calls.push('drop-selection'),
    attachments: () => attachments,
    attach: (one) => (attachments = [...attachments, one]),
    detach: (one) => (attachments = attachments.filter((kept) => kept !== one)),
    stage: (files) => calls.push(`stage:${files.map((file) => file.name).join(',')}`),
    attachSections: () => [{ id: 'vault', label: 'Vault', entries: [{ id: 'vault-files', icon: 'file-text', label: 'Files', run: (place) => calls.push(`run:${place.anchor.className}`) }] }], // i18n-ignore: spec data, never on screen
    sent: () => calls.push('sent'),
    taken: (gone) => calls.push(`taken:${gone.map((one) => ('path' in one ? one.path : one.kind)).join(',')}`),
    onChange: (next) => {
      listener = next;
      return () => (listener = null);
    },
  };
  const target = { id: 'assistant', label: 'Assistant', composer: side } as unknown as ConversationTarget; // i18n-ignore: spec data, never on screen
  return { target, side, calls, change: (next: TurnAttachment[]) => ((attachments = next), listener?.()), attachments: () => attachments };
}

/** What the plugin host gives the base host beside the API, over a fake api whose targets are the registered ones. */
export function hostParts(api: ConversationPanelApi): ConversationHostParts {
  return { targets: () => api.conversations.targets(), partsOf: (target) => target.composer ?? null, strips: () => [], dictation: () => null, microphone: () => Promise.resolve('allowed'), dialog: { open: () => false, onChange: () => () => undefined }, onChange: () => () => undefined };
}
