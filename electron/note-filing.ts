/**
 * `ctx.vault.filing` (SDK 1.248): a text becomes a note where the owner says, over the one vault tool set (ADR-0071). A
 * new note is `vault_write` in mode `create`, which refuses where a note stands: the owner's click on the card is the
 * question ADR-0141 and ADR-0152 ask for. A section at the end of a note is mode `append`, a step he can take back, and
 * asked with the comparison where those rules say so. Mode `overwrite` is not reachable from here.
 */
import type { FilingPlace, FilingReads, FilingResult, FilingStep, NoteFilingApi } from '../shared/plugin-api';
import type { VaultStatus } from '../shared/ipc-api';
import type { VaultAccess, VaultCallOptions, VaultTools } from '../shared/vault-tools';
import { cleanPath } from '../shared/vault-tools';
import { assistantVaultOptions } from './plugin-host';

export interface NoteFilingDeps {
  readonly tools: Pick<VaultTools, 'call' | 'filingFolders' | 'filingState'>;
  /** The rights of the workspaces as a reader with or without the flag reads them. */
  readonly access: (mayReadPrivate: boolean) => VaultAccess | undefined;
  readonly vaults: () => readonly VaultStatus[];
}

/** How the vault tools begin what a model reads after the owner's no (`write-commit.ts`). */
const DECLINED = 'the user declined';

type Reader = Pick<FilingReads, 'mayReadPrivate'>;

/** The text with every heading one level down when it opens with a title of its own: a note has one title. */
export function asSection(text: string): string {
  const lines = text.trim().split('\n');
  if (!/^#[ \t]/.test(lines[0] ?? '')) {
    return lines.join('\n');
  }
  let fence: string | null = null;
  return lines
    .map((line) => {
      const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
      if (mark !== undefined && (fence === null || (mark.startsWith(fence) && line.trim() === mark))) {
        fence = fence === null ? mark : null;
        return line;
      }
      return fence === null && /^#{1,5}[ \t]/.test(line) ? `#${line}` : line;
    })
    .join('\n');
}

export function noteFiling(deps: NoteFilingDeps): NoteFilingApi {
  const options = (reader: Reader, scope: readonly string[], extra: Partial<VaultCallOptions> = {}): VaultCallOptions => {
    const access = deps.access(reader.mayReadPrivate);
    return { ...assistantVaultOptions(scope, 'auto', { direct: true, ...(access === undefined ? {} : { access }) }), ...extra };
  };
  const write = async (place: FilingPlace, mode: 'create' | 'append', content: string, call: VaultCallOptions): Promise<FilingResult> => {
    const steps: FilingStep[] = [];
    const path = cleanPath(place.path);
    const result = await deps.tools.call('vault_write', { vault: place.vaultId, path, mode, content }, {
      ...call,
      onChange: ({ step, before, after }) => void (step === undefined ? undefined : steps.push({ step, before, after })),
    });
    if (result.isError === true) {
      const error = result.content.map((block) => block.text).join('\n').replace(/^Error: /, '');
      return { ok: false, error, ...(error.startsWith(DECLINED) ? { declined: true as const } : {}) };
    }
    const step = steps.at(-1);
    return { ok: true, path, ...(step === undefined ? {} : { step }) };
  };
  return {
    folders: (reader) => deps.tools.filingFolders(options(reader, deps.vaults().map((vault) => vault.id))),
    check: (place, reader) => deps.tools.filingState(place, options(reader, [place.vaultId])),
    create: (place, text, reader) => write(place, 'create', `${text.trim()}\n`, options(reader, [place.vaultId])),
    append: (place, text, reads) => write(place, 'append', `\n${asSection(text)}\n`, options(reads, [place.vaultId], { bound: () => reads.private, foreign: () => reads.foreign })),
  };
}
