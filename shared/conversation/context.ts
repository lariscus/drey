/**
 * Context providers (SDK 1.163, req-883, ADR-0133): what rides a turn as reference, gathered in the renderer
 * by the providers the composer switches on, and handed to the responder as blocks (`TurnRequest.blocks`) instead of
 * one flattened string. The base provides the open document (`base.document`) and the selection (`base.selection`);
 * a plugin may add its own (on its own chip).
 */
import { EXTERNAL_KEY_PREFIX } from '../external-open';
import type { ConversationRef } from './responder';
import type { ContextChipId } from './context-chips';
import { readablePath } from './readable-path';

/** The base's provider of the document a conversation is about: named, never pasted (req-813). */
export const BASE_DOCUMENT_CONTEXT = 'base.document';
/** The base's provider of the editor's selection. */
export const BASE_SELECTION_CONTEXT = 'base.selection';

/** One piece of reference text, marked as such — never the owner's words. */
export interface ContextBlock {
  /** The provider's id (`base.document`, `base.selection`), or the caller's own for a block it adds itself. */
  readonly source: string;
  /** The block as the model reads it, already worded (its head line, then the text). */
  readonly text: string;
  /**
   * SDK 1.169 (req-944): what the block stands for, for a responder that does more than pass the text on — the
   * document (`base.document`: its path) or the selection (`base.selection`: the path it lies in and its text). Third
   * later change of 858: `vaultId`, the vault of a selection's file (the active one when absent) — main judges a
   * selection as text of that file, whatever the note chip says. `unsaved` (milestone 937, review
   * round 4, M3): the selection's tab was never saved — the window's mark; main refuses a target's selection of no
   * known vault without it. SDK 1.230: a plugin's block that names a file here (of the active vault) reaches a target
   * only where a reader without the *Private* flag may read that file.
   */
  readonly subject?: { readonly path: string | null; readonly text?: string; readonly vaultId?: string; readonly unsaved?: true };
  /**
   * SDK 1.171 (req-945, review of 95f3e3f18): the data of a block a responder reads itself (its own namespace, as the
   * Assistant's `assistant.ask`) — a plain JSON object, never JSON inside a text. Main takes a turn only when every
   * block's data parses (`parseBlockData`: JSON values only, at most `BLOCK_DATA_MAX` characters); the reader checks
   * each field it takes. A remote turn carries no blocks.
   */
  readonly data?: BlockData;
}

/** A JSON value a block's data may hold. */
export type BlockValue = string | number | boolean | null | readonly BlockValue[] | BlockData;
/** A block's data: a plain JSON object. */
export interface BlockData {
  readonly [key: string]: BlockValue;
}

/** The most characters a block's data may take as JSON, and the deepest it may nest. */
export const BLOCK_DATA_MAX = 256 * 1024;
const BLOCK_DATA_DEPTH = 8;

/** A block's data read from untrusted data: a plain JSON object within the bounds, else null. */
export function parseBlockData(value: unknown): BlockData | null {
  if (!isJsonValue(value, 0) || typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return JSON.stringify(value).length <= BLOCK_DATA_MAX ? (value as BlockData) : null;
}

function isJsonValue(value: unknown, depth: number): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (depth >= BLOCK_DATA_DEPTH || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.every((item) => isJsonValue(item, depth + 1));
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return (proto === Object.prototype || proto === null) && Object.values(value as Record<string, unknown>).every((item) => isJsonValue(item, depth + 1));
}

/** What a turn is about to send, as the providers read it. */
export interface ContextDraft {
  readonly responderId: string;
  readonly conversation: ConversationRef;
  /** The owner's words. */
  readonly text: string;
  /** The providers switched on for this turn, in the order their blocks ride; a provider not named gathers nothing. */
  readonly on: readonly string[];
  /**
   * SDK 1.165 (req-939): the composer's chips that are on — every provider on one of them (`ContextProvider.chip`)
   * gathers too, after those of `on`. The base's composer names them; a provider need not be known to it.
   */
  readonly chips?: readonly ContextChipId[];
  /** The document the conversation is about (vault path); absent = the base reads the focus document. */
  readonly document?: string;
  /** What a provider reads only of this draft, by its id . */
  readonly options?: Readonly<Record<string, unknown>>;
  /**
   * The send's Stop: aborted, the gathering ends at once and `gatherContext` rejects, so nothing is sent. A provider
   * may pass it on to its own work. There is no time limit: a slow provider is waited for, or stopped by the owner.
   */
  readonly signal?: AbortSignal;
}

/**
 * The block that stands for a provider that failed (review of req-883): the turn says what is missing rather than
 * dropping it silently, so the responder can tell the owner — by `label`, the provider's name for the owner (from a
 * catalog, never an id or a raw error; the error is logged).
 */
export function missingContextBlock(source: string, label: string): ContextBlock {
  return { source, text: `CONTEXT MISSING — ${label} could not be gathered. If the answer depends on it, tell the owner it is missing.` };
}

export interface ContextProvider {
  /** Namespaced: `base.document`, `base.selection`. */
  readonly id: string;
  /**
   * What the owner calls it, lower case, from the plugin's catalog ("the open document"): a provider
   * that fails stands in the turn under this name (`missingContextBlock`). Required: never an id.
   */
  readonly label: string;
  /**
   * SDK 1.165 (req-939): the composer chip that switches it on — the provider gathers whenever the draft names that
   * chip (`ContextDraft.chips`), without the composer knowing its id: its own chip (`registerComposerChip`).
   */
  readonly chip?: ContextChipId;
  /** The blocks for the draft; none when there is nothing. A provider that fails stands as a missing block. */
  gather(draft: ContextDraft): Promise<readonly ContextBlock[]>;
}

/**
 * The base's document block (`base.document`): the document named, never pasted (req-813). `key` is its tab's: the text
 * names the file as a tool reads it (`vault:path`). `edited`: the tab holds changes the file does not have yet.
 */
export function documentBlock(key: string, edited = false): ContextBlock {
  const name = key.startsWith(EXTERNAL_KEY_PREFIX) ? key.slice(EXTERNAL_KEY_PREFIX.length) : key.replace('::', ':');
  const older = edited ? ' It has changes that are not saved yet: the file still holds the text before them.' : '';
  return { source: BASE_DOCUMENT_CONTEXT, text: `OPEN DOCUMENT ${name} — the document the owner has open; this message is about it.${older}`, subject: { path: key } };
}

/** The base's selection block: the passage the owner selected (in `path`), read-only reference. */
export function selectionBlock(text: string, path: string | null, vaultId?: string | null, unsaved?: boolean): ContextBlock {
  const where = path === null ? '' : ` in ${readablePath(path, vaultId)}`;
  // M1: the vault rides with the path, so main judges the selection's file where it lies.
  const vault = vaultId === undefined || vaultId === null || path === null ? {} : { vaultId };
  // M3 (review round 4): a tab that was never saved says so; a file of a vault never does.
  const mark = unsaved === true && path !== null && !('vaultId' in vault) ? { unsaved: true as const } : {};
  return { source: BASE_SELECTION_CONTEXT, text: `SELECTION${where} — the passage the owner has selected; read-only reference.\n${text}`, subject: { path, text, ...vault, ...mark } };
}

/** The blocks as one string, for a receiver that takes one (a conversation target's `send`). */
export function flattenContext(blocks: readonly ContextBlock[]): string {
  return blocks
    .map((block) => block.text)
    .filter((text) => text !== '')
    .join('\n\n');
}
