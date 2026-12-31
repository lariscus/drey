import {
  type ChatNoteTurn,
  type ChatToolEntry,
  type StreamingTurn,
  firstLine,
  formatArguments,
  hiddenWriteEntries,
} from '../../../../shared/conversation';
import type { ConversationCard, ConversationStepEntry, ConversationSteps, TranscriptTool } from '../../../../shared/plugin-api/renderer';
import { saysNoText } from '../../../../shared/pdf-text';
import { lookedAt, lookedUrl } from '../../../../shared/pictures';
import { WEB_PICTURE_TOOL_NAME } from '../../../../shared/web-picture-tool';
import { readsOwnTabs } from '../../../../shared/web-tab-tools';
import { pageRows } from './page-steps';
import { readNote, stepIcon, stepKind, stepMeta, stepSummary, stepSubject, stepVerb, summaryKind, type Translate } from '../host';

import { notSent } from './look-cards';

/** The very pictures a look showed the model. */
function picturesOf(entry: Extract<ChatToolEntry, { kind: 'call' }>, result: string | undefined): TranscriptTool['pictures'] {
  const looked = entry.name === 'vault_look' || entry.name === WEB_PICTURE_TOOL_NAME ? lookedAt(result) : null;
  return looked?.hashes.map((_, index) => ({ src: lookedUrl(looked, index), alt: looked.path }));
}

/** The file of a look, for a PDF with its pages. */
function lookedTarget(t: Translate, result: string | undefined, file: string): string {
  const pages = lookedAt(result)?.pages;
  if (pages === undefined) {
    return file;
  }
  const { from, to, count } = pages;
  return t(count === 1 ? 'conversation.step.looked_page' : 'conversation.step.looked_pages', { file, from, to, count, shown: to - from + 1 });
}

/** A failed vault tool call goes back to the model as `Error: …` (ADR-0071). */
const ERROR_RESULT = /^Error:\s*/;

/** One persisted call (with its paired result) as a tool row; a read note opens in the editor (req-417). */
function callTool(t: Translate, entry: Extract<ChatToolEntry, { kind: 'call' }>, result: string | undefined): TranscriptTool {
  // The box under the steps says why.
  const kept = notSent(entry, result) !== null;
  const failed = !kept && result !== undefined && ERROR_RESULT.test(result);
  const kind = stepKind(entry.name, result, entry.arguments);
  const pictures = picturesOf(entry, result);
  const said = result === undefined ? undefined : firstLine(result.replace(ERROR_RESULT, ''));
  const named = stepSubject(entry.name, entry.arguments);
  const detail = `${formatArguments(entry.arguments)}${result !== undefined ? `\n\n${result}` : ''}`;
  if (entry.name === 'vault_read' && result !== undefined && saysNoText(result)) {
    return { name: t('conversation.step.no_text', { file: named }), icon: stepIcon(entry.name), state: 'done', detail };
  }
  if (entry.done !== undefined && !failed) {
    const shown = entry.done.picture;
    return { name: entry.done.title, icon: stepIcon(kind), state: 'done', ...(entry.done.brief === undefined ? {} : { result: entry.done.brief }), ...(shown === undefined ? {} : { pictures: [{ src: lookedUrl({ ...shown, hashes: [shown.hash] }, 0), alt: shown.path }] }), detail };
  }
  const target = pictures === undefined ? named : lookedTarget(t, result, named);
  const read = failed ? null : readNote(entry.name, entry.arguments, result);
  const meta = kept ? t('conversation.step.not_sent') : pictures !== undefined || kind === '__sought' ? undefined : read?.meta ?? (failed ? null : stepMeta(t, entry.name, result)) ?? said;
  const state = result === undefined || kept ? 'called' : failed ? 'failed' : 'done';
  return {
    name: stepVerb(t, kind, state),
    icon: stepIcon(kind),
    state,
    ...(target !== '' ? { target } : {}),
    ...(meta !== undefined && meta !== '' ? { result: meta } : {}),
    ...(read !== null ? { note: read.note } : {}),
    ...(pictures !== undefined ? { pictures } : {}),
    detail,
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
  const hidden = turn.tool.some((entry) => entry.kind === 'written' && entry.step === undefined && entry.record === undefined && entry.created !== true) ? hiddenWriteEntries(turn.tool) : new Set<number>();
  const paired = new Set<number>();
  turn.tool.forEach((entry, i) => {
    if (entry.kind === 'call') {
      const answer = turn.tool.find((e, k) => k > i && e.kind === 'result' && e.id === entry.id);
      const said = answer?.kind === 'result' ? answer.content : undefined;
      kinds.push(summaryKind(stepKind(entry.name, said, entry.arguments), said !== undefined && !ERROR_RESULT.test(said)));
    }
    if (hidden.has(i) || paired.has(i) || (written && entry.kind === 'edit')) {
      return;
    }
    if (entry.kind === 'written' || entry.kind === 'report' || entry.kind === 'card' || entry.kind === 'memory') {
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
    const target = stepSubject(tool.name, tool.argsJson);
    const kind = stepKind(tool.name, undefined, tool.argsJson);
    return [{ name: stepVerb(t, kind, tool.state), icon: stepIcon(kind), state: tool.state, ...(target !== '' ? { target } : {}) }];
  });
  return { label: stepSummary(t, streaming.tools.map((tool) => summaryKind(stepKind(tool.name, undefined, tool.argsJson), tool.state === 'done'))), tools };
}
