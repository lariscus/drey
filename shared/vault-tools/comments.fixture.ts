import type { VaultFileEntry, VaultStatus } from '../ipc-api';
import { MrsfSidecar, type HeldSpan } from '../review';
import type { OpenDocs, ToolVault, VaultCallOptions, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';
import { suggestSession } from './suggest';
import { NO_LINKS } from '../no-links.fixture';

/** The harness of the comment-tool specs (`comments.spec.ts`, `suggest.spec.ts`): one note, its sidecar, the tools over both. */
export const NOTE = ['# Game', '', 'Mouse moves the basket; space collects the nut.', '', 'Soft forest ambience.', ''].join('\n');

const SIDECAR = [
  'mrsf_version: "1.0"',
  'document: game.md',
  'comments:',
  '  - id: c1',
  '    author: Robert',
  "    timestamp: '2026-11-20T10:00:00Z'",
  '    text: Space is Pause already. Click or arrow up?',
  '    resolved: false',
  '    line: 3',
  '    selected_text: space collects the nut',
  '    x_other_tool: kept',
  '  - id: c2',
  '    author: Robert',
  "    timestamp: '2026-11-20T10:05:00Z'",
  '    text: Old remark.',
  '    resolved: true',
  '    line: 5',
  '    selected_text: Soft forest ambience.',
  '',
].join('\n');

/** `confirm`: the owner's answer to the write question, each one named in `asks`; `open`: the note's open tab; `changes`: where that tab holds the open changes (D-279), read at each peek. */
export function harness(opts: { open?: string; withSidecar?: boolean; changes?: Record<string, HeldSpan[]>; otherEncoding?: boolean; approve?: () => Promise<boolean>; confirm?: () => boolean } = {}): {
  tools: VaultTools;
  vault: ToolVault;
  files: Record<string, string>;
  announced: string[];
  asks: string[];
} {
  const files: Record<string, string> = { 'game.md': NOTE, 'img.png': 'png' };
  if (opts.withSidecar !== false) {
    files['game.md.review.yaml'] = SIDECAR;
  }
  const announced: string[] = [];
  const asks: string[] = [];
  const vault: ToolVault = {
    listVaults: () => [{ id: 'notes', name: 'Notes', path: '/v/notes', exists: true, active: true } as VaultStatus],
    getActiveVaultId: () => 'notes',
    listFiles: async () => Object.keys(files).map((p): VaultFileEntry => ({ name: p, relativePath: p, type: 'file' })),
    listMarkdownFiles: async () => Object.keys(files).filter((p) => p.endsWith('.md')),
    readFile: async (p) => {
      if (files[p] === undefined) {
        throw new Error('missing');
      }
      return { content: files[p]!, modifiedMs: 1 };
    },
    writeFile: async (p, content) => {
      files[p] = content;
      return 2;
    },
    otherEncoding: async () => opts.otherEncoding === true,
    ...NO_LINKS,
    deleteEntry: async () => ({ trashed: false }),
    readReviewSidecar: async (p) => files[`${p}.review.yaml`] ?? null,
    changeReviewSidecar: async (p, change) => {
      const next = change(files[`${p}.review.yaml`] ?? null);
      if (next === null) {
        delete files[`${p}.review.yaml`];
      } else {
        files[`${p}.review.yaml`] = next;
      }
    },
  };
  const openDocs: OpenDocs | undefined =
    opts.open === undefined
      ? undefined
      : {
          peek: async (_v, p) => (p === 'game.md' ? { content: opts.open!, dirty: true, ...(opts.changes === undefined ? {} : { changes: opts.changes }) } : null),
          dirty: async () => [],
          apply: async () => 'unsaved',
          relink: async () => true,
          moved: async () => undefined,
          closed: async () => undefined,
        };
  const deps: VaultToolDeps = {
    vault,
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
    confirmWrite: async ({ path }) => {
      asks.push(path);
      return opts.confirm?.() ?? true;
    },
    approve: opts.approve ?? (async () => true),
    rename: async (request) => ({ path: request.toRel, written: [], buffers: [], assets: [], failed: [] }),
    announce: () => undefined,
    announceRefresh: () => undefined,
    announceReview: (vaultId, notePath) => announced.push(`${vaultId}:${notePath}`),
    ...(openDocs !== undefined ? { openDocs } : {}),
  };
  return { tools: new VaultTools(deps), vault, files, announced, asks };
}

export const ASSISTANT: VaultCallOptions = { origin: 'assistant', write: 'confirm' };
export const textOf = (result: { content: { text: string }[] }): string => result.content.map((c) => c.text).join('\n');
export const sidecarOf = (files: Record<string, string>): MrsfSidecar => (MrsfSidecar.parse(files['game.md.review.yaml']!) as { sidecar: MrsfSidecar }).sidecar;
/** req-829: a review pass signed by a profile — its changes only ever become suggestions. */
export const REVIEWER = (author: string): VaultCallOptions => ({ origin: 'assistant', write: 'auto', author, suggest: suggestSession(author, true) });
/** Pia's own session on a note: every change waits as one change with its reason (req-830). */
export const PIA = (): VaultCallOptions => ({ origin: 'assistant', write: 'auto', suggest: suggestSession('Pia') });
