/**
 * Chat note text out (ADR-0048): one turn serialised, a turn appended, an edit outcome added to the last answer,
 * the turns from one on dropped. Pure string in, pure string out — the vault IO is the store's.
 */
import type { ChatMessage } from '../../llm';
import { normalizeEol } from './frontmatter.js';
import { endsInLinks, fenceAround, withoutOwnMarks } from './own-marks.js';
import { isUnasked } from './chat-news.js';
import { parseChatNote } from './parse.js';
import { isKnownSpeaker, speakerOf } from './speaker.js';
import {
  CONTEXT_FENCE_TAG,
  EDIT_PROPOSAL_MARKER,
  THINKING_FENCE_TAG,
  TOOL_FENCE_TAG,
  type ChatContextEntry,
  type ChatContextStatus,
  type ChatNoteAttachment,
  type ChatNoteTurn,
  type ChatToolEntry,
} from './types.js';

/** Serialises one attachment link line. */
function attachmentLine(attachment: ChatNoteAttachment): string {
  return attachment.kind === 'note'
    ? `[[${attachment.path}]]`
    : `![${attachment.alt}](${attachment.path})`;
}

/** One `{"call":…}` / `{"result":…}` / `{"edit":…}` fence line. */
export function toolEntryLine(entry: ChatToolEntry): string {
  switch (entry.kind) {
    case 'call':
      return JSON.stringify({
        call: { id: entry.id, name: entry.name, arguments: entry.arguments, ...(entry.vault === undefined ? {} : { vault: entry.vault }), ...(entry.folders === undefined ? {} : { folders: entry.folders }), ...(entry.done === undefined ? {} : { done: entry.done }) },
      });
    case 'result':
      return JSON.stringify({ result: { id: entry.id, content: entry.content } });
    case 'edit':
      return JSON.stringify({
        edit: { path: entry.path, applied: entry.applied, ...(entry.after !== undefined ? { after: entry.after } : {}) },
      });
    case 'card': {
      const { kind: _kind, ...card } = entry;
      return JSON.stringify({ card });
    }
    case 'memory': {
      const { kind: _kind, ...memory } = entry;
      return JSON.stringify({ memory });
    }
    case 'report': {
      const { kind: _kind, ...report } = entry;
      return JSON.stringify({ report });
    }
    case 'written': {
      const { path, sections, vault, step, record, places, created, name } = entry;
      const kept = step !== undefined ? { vault, step, places } : record !== undefined ? { vault, record, places } : {};
      return JSON.stringify({ written: { path, sections, ...kept, ...(created === true ? { vault, created } : {}), ...(name === undefined ? {} : { name }) } });
    }
  }
}

/** One `{"cite":…}` fence line (```drey-context). */
export function contextEntryLine(entry: ChatContextEntry): string {
  return JSON.stringify({
    cite: {
      ...(entry.vault !== undefined ? { vault: entry.vault } : {}),
      path: entry.path,
      heading: entry.heading,
      line: entry.line,
    },
  });
}

/** One `{"status":…}` fence line (```drey-context) — the no-hits explanation. */
export function contextStatusLine(status: ChatContextStatus): string {
  switch (status.kind) {
    case 'empty':
      return JSON.stringify({
        status: 'empty',
        ...(status.floor !== undefined ? { floor: status.floor } : {}),
      });
    case 'unavailable':
      return JSON.stringify({ status: 'unavailable' });
    case 'disabled':
      return JSON.stringify({ status: 'disabled' });
    case 'unregistered':
      return JSON.stringify({ status: 'unregistered' });
    case 'error':
      return JSON.stringify({ status: 'error', message: status.message });
  }
}

/**
 * Maps an LLM result's `toolTrace` (the provider tool loop's
 * `assistant(tool_calls)` / `tool` messages, in order) onto persisted
 * entries. Mid-round assistant prose is dropped (it is empty in practice;
 * the final answer is the turn text).
 */
export function toolEntriesFromTrace(trace: readonly ChatMessage[] | undefined): ChatToolEntry[] {
  if (!trace || trace.length === 0) {
    return [];
  }
  const entries: ChatToolEntry[] = [];
  for (const message of trace) {
    if (message.role === 'assistant' && Array.isArray(message.tool_calls)) {
      for (const call of message.tool_calls) {
        entries.push({
          kind: 'call',
          id: call.id,
          name: call.function.name,
          arguments: call.function.arguments,
        });
      }
    } else if (message.role === 'tool') {
      entries.push({
        kind: 'result',
        id: message.tool_call_id ?? '',
        content: message.content ?? '',
      });
    }
  }
  return entries;
}

/** ADR-0141: the attachments' vault ids for the meta comment, by path; undefined when none carries one. */
function attachmentVaultsOf(attachments: readonly ChatNoteAttachment[]): Record<string, string> | undefined {
  const vaults = Object.fromEntries(attachments.flatMap((one) => (one.vaultId === undefined ? [] : [[one.path, one.vaultId]])));
  return Object.keys(vaults).length === 0 ? undefined : vaults;
}

/** The heading line of a turn, exactly as it is written back. */
function headingOf(turn: Pick<ChatNoteTurn, 'role' | 'at'>, speaker: string): string {
  return `## ${turn.role === 'user' ? 'User' : speaker}${turn.at ? ` — ${turn.at}` : ''}`;
}

/**
 * Serialises one turn to Markdown. Layout: heading, meta comment
 * (assistant, when it has content), blank line, text, blank line +
 * attachment lines (user), then the ```drey-tool fence (when the turn has
 * tool entries). An answer is headed with `name`, the assistant's name in force.
 */
export function serializeTurn(turn: ChatNoteTurn, name?: string): string {
  const speaker = speakerOf(name);
  const out: string[] = [headingOf(turn, speaker)];
  const by = turn.role === 'user' || isKnownSpeaker(speaker) ? undefined : speaker;
  const metaEntries = [['by', by] as const, ...Object.entries(turn.meta), ['attachmentVaults', attachmentVaultsOf(turn.attachments)] as const, ['attached', turn.role === 'user' && turn.attachments.length === 0 && endsInLinks(turn.text) ? 0 : undefined] as const].filter(([, v]) => v !== undefined);
  if (metaEntries.length > 0) {
    // A page's title may hold what ends a comment; written as an escape it reads back the same.
    out.push(`<!-- drey: ${JSON.stringify(Object.fromEntries(metaEntries)).replace(/-->/g, '--\\u003e')} -->`);
  }
  if (turn.thinking !== undefined && turn.thinking !== '') {
    const fence = fenceAround(turn.thinking);
    out.push('', fence + THINKING_FENCE_TAG, withoutOwnMarks(turn.thinking), fence);
  }
  if (turn.text !== '') {
    out.push('', withoutOwnMarks(turn.text));
  }
  if (turn.attachments.length > 0) {
    out.push('', ...turn.attachments.map(attachmentLine));
  }
  if (turn.tool.length > 0) {
    out.push('', '```' + TOOL_FENCE_TAG, ...turn.tool.map(toolEntryLine), '```');
  }
  if (turn.context.length > 0 || turn.contextStatus !== null) {
    out.push(
      '',
      '```' + CONTEXT_FENCE_TAG,
      ...(turn.contextStatus !== null ? [contextStatusLine(turn.contextStatus)] : []),
      ...turn.context.map(contextEntryLine),
      '```',
    );
  }
  return out.join('\n');
}

/**
 * Appends a turn to the note TEXT (no IO): raw concatenation, so anything
 * the user hand-wrote outside the turns survives. The caller writes the
 * result back and bumps `updated:`.
 */
export function appendTurn(noteText: string, turn: ChatNoteTurn, name?: string): string {
  const base = noteText === '' ? '' : noteText.endsWith('\n') ? noteText : `${noteText}\n`;
  return `${base}\n${serializeTurn(turn, name)}\n`;
}

/** Appends an edit-outcome line to the LAST assistant turn's fence. */
export function appendEditOutcome(
  noteText: string,
  outcome: { path: string; applied: boolean; after?: string },
  name?: string,
): string {
  const normalized = normalizeEol(noteText);
  const view = parseChatNote(normalized);
  let lastIndex = -1;
  for (let i = view.turns.length - 1; i >= 0; i--) {
    if (view.turns[i].role === 'assistant' && !isUnasked(view.turns[i])) {
      lastIndex = i;
      break;
    }
  }
  if (lastIndex === -1) {
    // No assistant turn to attach to — synthesize a minimal one.
    return appendTurn(noteText, {
      role: 'assistant',
      at: null,
      meta: {},
      text: `${EDIT_PROPOSAL_MARKER} \`${outcome.path}\`]`,
      attachments: [],
      tool: [
        { kind: 'edit', path: outcome.path, applied: outcome.applied, ...(outcome.after !== undefined ? { after: outcome.after } : {}) },
      ],
      context: [],
      contextStatus: null,
      start: 0,
    }, name);
  }
  const line = toolEntryLine({
    kind: 'edit',
    path: outcome.path,
    applied: outcome.applied,
    ...(outcome.after !== undefined ? { after: outcome.after } : {}),
  });
  const next = view.turns[lastIndex + 1];
  const insertAt = next ? next.start : normalized.length;
  const segment = normalized.slice(0, insertAt);
  const rest = normalized.slice(insertAt);
  // Before the closing ``` line of the turn's own fence, never of a code block of the answer.
  const fence = segment.lastIndexOf(`\n\`\`\`${TOOL_FENCE_TAG}\n`);
  const fenceEnd = segment.indexOf('\n```', fence + 1);
  if (fence > view.turns[lastIndex].start && fenceEnd !== -1) {
    return segment.slice(0, fenceEnd) + '\n' + line + segment.slice(fenceEnd) + rest;
  }
  // The turn has no fence yet (an edit proposal without tool rounds) — one goes at its end.
  return `${segment.replace(/\n+$/, '\n')}\n\`\`\`${TOOL_FENCE_TAG}\n${line}\n\`\`\`\n\n${rest.replace(/^\n+/, '')}`;
}

/**
 * Drops every turn from `turnIndex` on. Used by "restart from here" —
 * the caller also clears the frontmatter `session:` afterwards (truncated
 * history no longer matches the provider session). Offsets come from the
 * EOL-normalised text, so the slice runs on the normalised copy.
 */
export function truncateFrom(noteText: string, turnIndex: number): string {
  const normalized = normalizeEol(noteText);
  const turn = parseChatNote(normalized).turns[turnIndex];
  if (!turn) {
    return noteText;
  }
  return `${normalized.slice(0, turn.start).replace(/\n+$/, '')}\n`;
}
