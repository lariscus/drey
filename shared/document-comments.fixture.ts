import { CommentDocumentRegistry, type CommentDocument, type CommentDocumentSource, type DocumentThread } from './comment-documents';
import type { VaultStatus } from './ipc-api';
import { NO_LINKS } from './no-links.fixture';
import { VaultTools, vaultAccessOf, type AccessWorkspace, type VaultCallOptions, type VaultToolDeps } from './vault-tools';

/** The harness of `document-comments.spec.ts`: one vault with a closed and a *Private* folder, and a plugin whose documents take comments. */
const WORKSPACE: AccessWorkspace = {
  active: true,
  pia: { default: 'open', folders: { 'main/diary': 'local', 'main/closed': 'none' } },
  sources: [{ name: 'Notes', kind: 'main', vaultId: 'notes' }],
};

/** A connected program; `readsPrivate`: a model on this computer. */
export const reader = (author: string, readsPrivate = false): VaultCallOptions => ({ author, access: vaultAccessOf([WORKSPACE], readsPrivate) });

export const thread = (id: string, over: Partial<DocumentThread> & { sent?: boolean; text?: string } = {}): DocumentThread => {
  const { sent = true, text = `words of ${id}`, ...rest } = over;
  return {
    id,
    part: 'goal',
    heading: 'Goal',
    quote: 'a basket for two',
    resolved: false,
    messages: [{ id: `${id}-m`, author: 'Robert', at: '2026-12-25T10:00:00Z', text, by: 'owner', sent }],
    ...rest,
  };
};

export const plan = (id: string, folder: string | null, threads: readonly DocumentThread[] = []): CommentDocument => ({
  id,
  title: `Plan ${id}`,
  folder,
  texts: [
    { part: 'goal', heading: 'Goal', text: 'We build\na basket for two squirrels.' },
    { part: 'steps', heading: 'Steps', text: 'First the handle, then the handle again.' },
  ],
  threads,
});

export interface DocumentHarness {
  readonly tools: VaultTools;
  readonly registry: CommentDocumentRegistry;
  /** What the plugin was asked to keep, in order. */
  readonly asked: unknown[][];
  /** What Drey's log says for the user. */
  readonly log: string[];
  /** The questions the user got. */
  readonly questions: { readonly tool: string; readonly reason?: string }[];
  documents: CommentDocument[];
}

export function documentHarness(documents: CommentDocument[], options: { readonly agrees?: () => boolean; readonly limitMs?: number } = {}): DocumentHarness {
  const asked: unknown[][] = [];
  const log: string[] = [];
  const questions: DocumentHarness['questions'] = [];
  const registry = new CommentDocumentRegistry((message) => log.push(message), options.limitMs);
  const deps: VaultToolDeps = {
    vault: {
      listVaults: () => [{ id: 'notes', name: 'Notes', path: 'C:\\work\\notes', exists: true, active: true } as VaultStatus],
      getActiveVaultId: () => 'notes',
      listFiles: async () => [],
      listMarkdownFiles: async () => [],
      readFile: () => Promise.reject(new Error('missing')),
      writeFile: async () => 1,
      deleteEntry: async () => ({ trashed: false }),
      readReviewSidecar: async () => null,
      ...NO_LINKS,
    },
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
    confirmWrite: async () => true,
    approve: async ({ tool, reason }) => (questions.push({ tool, ...(reason === undefined ? {} : { reason }) }), options.agrees?.() ?? true),
    rename: () => Promise.reject(new Error('no rename')),
    announce: () => undefined,
    announceRefresh: () => undefined,
    documents: registry,
  };
  const harness: DocumentHarness = { tools: new VaultTools(deps), registry, asked, log, questions, documents };
  const keep = (...call: unknown[]) => (asked.push(call), Promise.resolve({ kept: true as const, thread: 'new' }));
  const source: CommentDocumentSource = {
    list: async () => harness.documents,
    read: async (id) => harness.documents.find((one) => one.id === id) ?? null,
    add: (id, comment) => keep('add', id, comment),
    reply: (id, to, message) => keep('reply', id, to, message),
    resolve: (id, of, resolved, by) => keep('resolve', id, of, resolved, by),
  };
  registry.register('plans', source);
  return harness;
}
