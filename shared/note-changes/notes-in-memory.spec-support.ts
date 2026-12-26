import type { MainPluginContext, MainPluginModule, NoteListingGaps, SectionSearchProvider } from '../plugin-api';

export const NOTES: Record<string, string> = {
  'v1:a.md': '## A #old\nalpha\n',
  'v1:b.md': '## B #old\nalpha\n',
  'v2:a.md': '## A #old\nalpha\n',
};

/** A main half over notes in memory; `call` is the window's side of its channel, `provider` the index it reads. */
export async function startOverNotes(module: MainPluginModule, provider: SectionSearchProvider | null = null) {
  const notes: Record<string, string | undefined> = { ...NOTES };
  const handlers = new Map<string, (payload: unknown) => unknown>();
  let saved: (event: { vaultId: string; path: string; content: string }) => void = () => undefined;
  const at = (path: string, opts?: { vaultId?: string }): string => `${opts?.vaultId}:${path}`;
  const vault = {
    onChanged: () => undefined,
    listVaults: async () => [{ id: 'v1', name: 'One', active: true }, { id: 'v2', name: 'Two', active: false }],
    listMarkdownFiles: async ({ vaultId }: { vaultId: string; gaps?: (gaps: NoteListingGaps) => void }) =>
      Object.keys(notes).filter((key) => key.startsWith(`${vaultId}:`)).map((key) => key.slice(vaultId.length + 1)),
    read: async (path: string, opts?: { vaultId?: string }) => {
      const text = notes[at(path, opts)];
      if (text === undefined) {
        throw Object.assign(new Error('no such file'), { code: 'ENOENT' });
      }
      return text;
    },
    openTab: async () => null,
    rewrite: async (path: string, change: (text: string) => string | null, opts?: { vaultId?: string }) => {
      const text = notes[at(path, opts)];
      if (text === undefined) {
        throw new Error('no such file');
      }
      const content = change(text);
      if (content === null) {
        return { kind: 'unchanged' };
      }
      notes[at(path, opts)] = content;
      return { kind: 'written', content };
    },
  };
  const ctx = {
    appConfig: { get: () => ({ templates: { dir: 'templates', promptsDir: 'prompts' } }) },
    config: { get: async () => undefined },
    save: { onNoteSaved: (hook: typeof saved) => (saved = hook) },
    search: { registerSectionSearch: () => undefined, registerTagStyles: () => undefined, notifyChanged: () => undefined, queryProvider: () => provider },
    guides: { register: () => () => undefined },
    ipc: { handle: (method: string, handler: (payload: unknown) => unknown) => handlers.set(method, handler) },
    log: () => undefined,
    vault,
  } as unknown as MainPluginContext;
  await module.activate(ctx);
  for (const [key, content] of Object.entries(notes)) {
    saved({ vaultId: key.slice(0, 2), path: key.slice(3), content: content! });
  }
  // The index takes a vault's saves in order, a few turns after the hook returns.
  const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
  await settle();
  const call = async <T>(method: string, payload: unknown): Promise<T> => (await handlers.get(method)!(payload)) as T;
  return { notes, call, save: saved, settle, vault };
}

export const names = (ops: readonly { vaultId: string; path: string }[]): string[] => ops.map((op) => `${op.vaultId}:${op.path}`).sort();
