// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import plugin from './index';

/** *Insert diagram* while the owner shows another note before the file is made. */
function host() {
  const notes: Record<string, string> = { 'a.md': 'one two', 'b.md': 'other' };
  const state = { front: 'a.md', made: (): void => undefined };
  const messages: string[] = [];
  let insert = (): void => undefined;
  const doc = (path: string) => (notes[path] === undefined ? null : { path, vaultId: 'v1', kind: 'text', buffer: notes[path], caret: 3, selection: null });
  const known = {
    ui: { registerMenuContributions: vi.fn(), showMessage: (text: string) => Promise.resolve(void messages.push(text)) },
    documents: {
      active: () => doc(state.front),
      get: doc,
      insertAtCursor: (text: string) => ((notes[state.front] += text), true),
      setBuffer: (path: string, text: string) => ((notes[path] = text), true),
      addDoc: vi.fn(),
    },
    editor: { registerToolbarButtons: ([button]: { run: () => void }[]) => (insert = button!.run) },
    vault: { listVaults: () => Promise.resolve([{}]), writeFile: () => new Promise<void>((resolve) => (state.made = resolve)), onChanged: () => () => undefined },
    settings: { get: () => Promise.resolve('svg') },
    backend: { invoke: () => Promise.resolve(true) },
    i18n: { t: (key: string, params?: { note?: string }) => `${key} ${params?.note ?? ''}` },
  };
  const rest = (part: object): object => new Proxy(part, { get: (target, name) => Reflect.get(target, name) ?? (() => undefined) });
  const api = new Proxy(known, { get: (target, name) => rest((Reflect.get(target, name) as object | undefined) ?? {}) });
  void plugin.activate(api as unknown as DreyPluginApi);
  return { notes, state, messages, addDoc: known.documents.addDoc, insert: () => insert() };
}

describe('Insert diagram', () => {
  const EMBED = /!\[diagram\]\(attachments\/diagram-[^)]*\.drawio\.svg\)/;

  it('goes to the note it was asked for in, at its caret, when another one is shown meanwhile', async () => {
    const { notes, state, addDoc, insert } = host();
    insert();
    await vi.waitFor(() => expect(state.made.length).toBe(1));
    state.front = 'b.md';
    state.made();
    await vi.waitFor(() => expect(addDoc).toHaveBeenCalledOnce());
    expect(notes['b.md']).toBe('other');
    expect(notes['a.md']?.replace(EMBED, '|')).toBe('one| two');
  });

  it('changes no note, and says so, when that note was closed meanwhile', async () => {
    const { notes, state, messages, addDoc, insert } = host();
    insert();
    await vi.waitFor(() => expect(state.made.length).toBe(1));
    state.front = 'b.md';
    delete notes['a.md'];
    state.made();
    await vi.waitFor(() => expect(addDoc).toHaveBeenCalledOnce());
    expect(notes).toEqual({ 'b.md': 'other' });
    expect(messages).toEqual(['drawio.not_embedded a.md']);
  });
});
