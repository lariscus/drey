import {
  type ChatNoteTurn,
  type ChatToolEntry,
  type StreamingTurn,
  firstLine,
  formatArguments,
  hiddenWriteEntries,
  summarizeArguments,
} from '../../../../shared/conversation';
import type { ConversationCard, ConversationStepEntry, ConversationSteps, TranscriptTool } from '../../../../shared/plugin-api/renderer';
import { readsOwnTabs } from '../../../../shared/web-tab-tools';
import { pageRows } from './page-steps';
import { readNote, stepIcon, stepKind, stepMeta, stepSummary, stepTarget, stepVerb, type Translate } from '../host';

/** A failed vault tool call goes back to the model as `Error: …` (ADR-0071). */
const ERROR_RESULT = /^Error:\s*/;

/** What a call was about. The name of one of the owner's tabs is only for the model: it is drawn anew for each list. */
const targetOf = (name: string, args: unknown): string => (readsOwnTabs(name) ? '' : (stepTarget(args) ?? summarizeArguments(args)));

/** One persisted call (with its paired result) as a tool row; a read note opens in the editor (req-417). */
function callTool(t: Translate, entry: Extract<ChatToolEntry, { kind: 'call' }>, result: string | undefined): TranscriptTool {
  const failed = result !== undefined && ERROR_RESULT.test(result);
  const said = result === undefined ? undefined : firstLine(result.replace(ERROR_RESULT, ''));
  const target = targetOf(entry.name, entry.arguments);
  const read = failed ? null : readNote(entry.name, entry.arguments, result);
  const meta = read?.meta ?? (failed ? null : stepMeta(t, entry.name, result)) ?? said;
  return {
    name: stepVerb(t, stepKind(entry.name, result)),
    icon: stepIcon(entry.name),
    state: result === undefined ? 'called' : failed ? 'failed' : 'done',
    ...(target !== '' ? { target } : {}),
    ...(meta !== undefined && meta !== '' ? { result: meta } : {}),
    ...(read !== null ? { note: read.note } : {}),
    detail: `${formatArguments(entry.arguments)}${result !== undefined ? `\n\n${result}` : ''}`,
  };
}

/** The row of an edit the owner applied or discarded (*Applied · notes/a.md*). */
function editTool(t: Translate, entry: Extract<ChatToolEntry, { kind: 'edit' }>): TranscriptTool {
  return {
    name: t(entry.applied ? 'conversation.turn.applied' : 'conversation.turn.discarded'),
    state: 'done',
    glyph: 'edit',
    target: entry.path,
    detail: entry.after ?? t('conversation.turn.discarded_detail'),
  };
}

/**
 * The tool part of a persisted turn as its folded steps; null without any. `cards` stand in place of a call's row.
 * The writing calls of a turn whose note records what it wrote have no row: that is the responder's `written` cards' to say.
 */
export function turnSteps(t: Translate, turn: ChatNoteTurn, cards: Readonly<Record<number, ConversationCard>>): ConversationSteps | null {
  const inside: ConversationStepEntry[] = [];
  const kinds: string[] = [];
  const written = turn.tool.some((entry) => entry.kind === 'written');
  // A change kept as a step has its line under the answer: its calls stay steps like any other.
  const hidden = turn.tool.some((entry) => entry.kind === 'written' && entry.step === undefined) ? hiddenWriteEntries(turn.tool) : new Set<number>();
  const paired = new Set<number>();
  turn.tool.forEach((entry, i) => {
    if (entry.kind === 'call') {
      const answer = turn.tool.find((e, k) => k > i && e.kind === 'result' && e.id === entry.id);
      kinds.push(stepKind(entry.name, answer?.kind === 'result' ? answer.content : undefined));
    }
    if (hidden.has(i) || paired.has(i) || (written && entry.kind === 'edit')) {
      return;
    }
    if (entry.kind === 'written' || entry.kind === 'report') {
      return; // the note's own record of what the turn wrote or handed over, not a step
    }
    if (entry.kind === 'edit') {
      kinds.push(entry.applied ? '__applied' : '__discarded');
      inside.push({ tool: editTool(t, entry) });
      return;
    }
    if (entry.kind === 'result') {
      inside.push({ tool: { name: t('conversation.turn.result'), state: 'done', result: firstLine(entry.content), detail: entry.content } });
      return;
    }
    const resultIndex = turn.tool.findIndex((e, k) => k > i && e.kind === 'result' && e.id === entry.id);
    const result = resultIndex >= 0 ? turn.tool[resultIndex] : undefined;
    if (result?.kind === 'result') {
      paired.add(resultIndex);
    }
    const page = turn.meta.pages?.find((one) => one.call === i);
    if (page !== undefined) {
      const last = callTool(t, entry, result?.kind === 'result' ? result.content : undefined);
      inside.push(...pageRows(t, page, { args: entry.arguments, state: last.state, detail: last.detail }).map((tool) => ({ tool })));
      return;
    }
    const card = cards[i];
    inside.push(card !== undefined ? { card } : { tool: callTool(t, entry, result?.kind === 'result' ? result.content : undefined) });
  });
  if (inside.length === 0) {
    return null;
  }
  const tools = inside.flatMap((step) => ('tool' in step ? [step.tool] : []));
  return { label: stepSummary(t, kinds), tools, entries: inside, ...(turn.meta.toolsMs !== undefined ? { ms: turn.meta.toolsMs } : {}) };
}

/** The running turn's tool rows so far, as its steps (null without any). */
export function streamSteps(t: Translate, streaming: StreamingTurn): ConversationSteps | null {
  if (streaming.tools.length === 0) {
    return null;
  }
  const tools = streaming.tools.flatMap((tool): TranscriptTool[] => {
    if (tool.page !== undefined) {
      return pageRows(t, tool.page, { args: tool.argsJson, state: tool.state });
    }
    const target = targetOf(tool.name, tool.argsJson);
    return [{ name: stepVerb(t, tool.name), icon: stepIcon(tool.name), state: tool.state, ...(target !== '' ? { target } : {}) }];
  });
  return { label: stepSummary(t, streaming.tools.map((tool) => tool.name)), tools };
}
