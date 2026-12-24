/**
 * Which of a turn's files its message only names (ADR-0071): a text file `vault_read` reaches in this very call. The
 * model then reads what it needs, as the owner sees it, unsaved changes included. Everything else rides with its text:
 * a call without tools, a tab that was never saved, a file outside the vaults or of a vault out of reach, and the
 * document of a review pass, whose order is about all of it. Decided per call, for a model may turn out to take no tools.
 */
import { readableByName, readablePath } from '../../../shared/conversation';
import type { LlmChatResult, ToolSpec } from '../../../shared/llm';
import type { SystemPromptInput } from './system-prompt';

export const VAULT_READ_TOOL = 'vault_read';

export interface Naming {
  /** The document is named, not carried. */
  readonly document: boolean;
  /** The name a file is read by; null: it rides with its text. */
  label(path: string, vaultId: string | null | undefined): string | null;
}

/** Nothing is named: every file rides with its text. */
export const CARRIED: Naming = { document: false, label: () => null };

export interface NamingInput {
  readonly withTools: boolean;
  /** The call's tools as the host merges them; undefined where it does not report them. */
  readonly offered: readonly ToolSpec[] | undefined;
  readonly document: SystemPromptInput['document'];
  /** The vaults the call's reading tools reach beside the document. */
  readonly vaults: readonly string[];
}

export function namingOf({ withTools, offered, document, vaults }: NamingInput): Naming {
  if (!withTools || (offered !== undefined && !offered.some((tool) => tool.name === VAULT_READ_TOOL))) {
    return CARRIED;
  }
  return {
    document: document?.named === true,
    label: (path, vaultId) =>
      typeof vaultId === 'string' && vaults.includes(vaultId) && readableByName(path) ? readablePath(path, vaults.length > 1 ? vaultId : null) : null,
  };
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
