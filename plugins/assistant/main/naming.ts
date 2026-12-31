/**
 * Which of a turn's files its message only names (ADR-0071): a text file `vault_read` reaches in this very call, and
 * too long to ride along (`ridesAlong`). The model then reads what it needs, as the owner sees it, unsaved changes
 * included. Everything else rides with its text: a short one, a call without tools, a tab that was never saved, a file outside the vaults or of a vault out of reach, and the
 * document of a review pass, whose order is about all of it. Decided per call, for a model may turn out to take no tools.
 */
import { readableByName, readablePath, ridesAlong, type RefusedAttachment } from '../../../shared/conversation';
import { drawingFormat } from '../../../shared/drawing/drawing-file';
import { isDescribedPath } from '../../../shared/described-file';
import type { LlmChatResult, ToolSpec } from '../../../shared/llm';
import type { AskFile, AskRequest } from '../shared/ask';
import type { SystemPromptInput } from './system-prompt';
import { NO_SCANS, type TurnScans } from './turn-scans';

export const VAULT_READ_TOOL = 'vault_read';
export const VAULT_LOOK_TOOL = 'vault_look';

export interface Naming {
  /** The document is named, not carried. */
  readonly document: boolean;
  /** The name each of the request's files is read by, in their order; null: it rides with its text. */
  readonly files: readonly (string | null)[];
  /** The name this call's model reads a file by; null: it cannot, so the file rides whatever its length. */
  label(path: string, vaultId: string | null | undefined): string | null;
}

/** Nothing is named: every file rides with its text. */
export const CARRIED: Naming = { document: false, files: [], label: () => null };

export interface NamingInput {
  readonly withTools: boolean;
  /** The call's tools as the host merges them; undefined where it does not report them. */
  readonly offered: readonly ToolSpec[] | undefined;
  readonly document: SystemPromptInput['document'];
  readonly request: Pick<AskRequest, 'note' | 'extraFiles'>;
  /** The vaults the call's reading tools reach beside the document. */
  readonly vaults: readonly string[];
}

export function namingOf({ withTools, offered, document, request, vaults }: NamingInput): Naming {
  if (!withTools || (offered !== undefined && !offered.some((tool) => tool.name === VAULT_READ_TOOL))) {
    return CARRIED;
  }
  const label: Naming['label'] = (path, vaultId) =>
    typeof vaultId === 'string' && vaults.includes(vaultId) && readableByName(path) ? readablePath(path, vaults.length > 1 ? vaultId : null) : null;
  const names = request.extraFiles.map((file) => label(file.path, file.vaultId));
  // The document stands first; whether it is named itself is said with the system prompt, which words it.
  const [, ...rides] = ridesAlong([request.note?.body ?? null, ...request.extraFiles.map((file, index) => (names[index] === null ? null : file.body))], [request.note?.path ?? '', ...request.extraFiles.map((file) => file.path)]);
  return { document: document?.named === true, files: names.map((name, index) => (rides[index] === true ? null : name)), label };
}

/** The request as its model gets it: without the PDFs, Word and Excel files it has no tool to open, which only their line would name, but for those it is shown (`scans`). */
export function withoutUnread<R extends Pick<AskRequest, 'extraFiles'>>(request: R, naming: Naming, scans: TurnScans = NO_SCANS): { readonly request: R; readonly naming: Naming; readonly refused: readonly RefusedAttachment[] } {
  const kept = request.extraFiles.map((file, index) => !isDescribedPath(file.path) || typeof naming.files[index] === 'string' || scans.lines.has(index));
  const extraFiles = request.extraFiles.map((file, index) => (scans.lines.has(index) ? { ...file, body: scans.lines.get(index)! } : file)).filter((_, index) => kept[index]);
  return {
    request: extraFiles.length === request.extraFiles.length && scans.lines.size === 0 ? request : { ...request, extraFiles },
    naming: { ...naming, files: naming.files.filter((_, index) => kept[index]) },
    refused: request.extraFiles.flatMap(({ path }, index) => (kept[index] === true ? [] : [{ path, reason: scans.refusals.get(index) ?? 'unsupported' }])),
  };
}

/** Whether a call that offers `vault_read` names the open document: a note of a vault, too long to ride along, or a drawing. */
export function documentNamed(note: AskFile, inVault: boolean): boolean {
  return inVault && readableByName(note.path) && (drawingFormat(note.path) !== null || ridesAlong([note.body], [note.path])[0] === false);
}

/** Whether the model read the file in this turn: a `vault_read` of its path that was answered with text. */
export function readInTrace(trace: LlmChatResult['toolTrace'], file: { readonly path: string; readonly vaultId?: string }): boolean {
  const names = new Set([file.path, readablePath(file.path, file.vaultId)]);
  const calls = new Set(
    (trace ?? []).flatMap((message) =>
      message.role === 'assistant' ? (message.tool_calls ?? []).filter((call) => call.function.name === VAULT_READ_TOOL && names.has(pathOf(call.function.arguments))).map((call) => call.id) : [],
    ),
  );
  return (trace ?? []).some((message) => message.role === 'tool' && calls.has(message.tool_call_id ?? '') && !(message.content ?? '').startsWith('Error:'));
}

function pathOf(args: string): string {
  try {
    const path = (JSON.parse(args) as { path?: unknown } | null)?.path;
    return typeof path === 'string' ? path.trim() : '';
  } catch {
    return '';
  }
}
