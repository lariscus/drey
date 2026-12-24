/**
 * The task-line completion (req-37): `due` / `fällig` offer date tokens, `prio` / `priority` the priority
 * glyphs. Registered through `markdownLanguage.data.of`; guards like the scanner.
 */
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import type { CodeMirrorModules } from '../../../shared/plugin-api/renderer';
import {
  type TaskPriority,
  glyphOfPriority,
  isTaskLine,
  setDueOnLine,
  setPriorityOnLine,
  taskLineTokens,
  todayIso,
} from '../shared/tasks.js';
import { anchorOf, applyTokenAt, inFence, inFrontmatter, openDuePicker } from './task-meta.js';
import { priorityLabel, taskText } from './task-text.js';

/** The trigger words, matched against the word before the caret. */
const DUE_TRIGGER = /^(due|fällig)$/i;
const PRIORITY_TRIGGER = /^(prio|priority)$/i;
/** `YYYY-MM-DD` `days` from today (local timezone). */
function isoOffset(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return todayIso(date);
}

type Mark = { kind: 'due'; value: string | null } | { kind: 'priority'; value: TaskPriority | null };

/**
 * A chosen completion, over the typed word: a line that carries such a mark already (`📅` or the `due:`
 * word) is changed as the list changes it, else the mark is written where the word stood.
 */
function applyMark(view: EditorView, from: number, to: number, mark: Mark): void {
  const line = view.state.doc.lineAt(from);
  if (!taskLineTokens(line.text).some((span) => span.kind === mark.kind)) {
    const token = mark.value === null ? '' : mark.kind === 'due' ? `📅 ${mark.value}` : glyphOfPriority(mark.value);
    applyTokenAt(view, from, to, token);
    return;
  }
  const rest = line.text.slice(0, from - line.from) + line.text.slice(to - line.from);
  const next = mark.kind === 'due' ? setDueOnLine(rest, 1, mark.value) : setPriorityOnLine(rest, 1, mark.value);
  applyTokenAt(view, line.from, line.from + line.text.length, next);
}

function dueOptions(marked: boolean): Completion[] {
  const options: Completion[] = [];
  const today = todayIso();
  const tomorrow = isoOffset(1);
  const week = isoOffset(7);
  const replaceWith = (value: string | null) => (view: EditorView, _c: unknown, from: number, to: number): void => {
    applyMark(view, from, to, { kind: 'due', value });
  };
  options.push(
    { label: `📅 ${taskText('tasks.panel.due.today')}`, detail: today, apply: replaceWith(today) },
    { label: `📅 ${taskText('tasks.complete.tomorrow')}`, detail: tomorrow, apply: replaceWith(tomorrow) },
    { label: `📅 ${taskText('tasks.complete.in_a_week')}`, detail: week, apply: replaceWith(week) },
    {
      label: `📅 ${taskText('tasks.complete.pick_date')}`,
      detail: taskText('tasks.complete.calendar'),
      apply: (view, _c, from, to) => {
        openDuePicker(
          anchorOf(view.coordsAtPos(from)),
          null,
          (value) => applyMark(view, from, to, { kind: 'due', value }),
        );
      },
    },
  );
  if (marked) {
    options.push({ label: taskText('tasks.complete.remove_due'), apply: replaceWith(null) });
  }
  return options;
}

function priorityOptions(marked: boolean): Completion[] {
  const options: Completion[] = [];
  const levels: readonly TaskPriority[] = ['highest', 'high', 'low'];
  for (const level of levels) {
    options.push({
      label: priorityLabel(level),
      apply: (view, _c, from, to) => applyMark(view, from, to, { kind: 'priority', value: level }),
    });
  }
  if (marked) {
    options.push({
      label: taskText('tasks.priority.normal'),
      apply: (view, _c, from, to) => applyMark(view, from, to, { kind: 'priority', value: null }),
    });
  }
  return options;
}

/**
 * The completion rides the host's markdown language data, the same seam the base uses for tag / wikilink / word
 * completion, so the popups merge.
 */
export function taskCompletionExtension(cm: CodeMirrorModules): unknown {
  return cm.langMarkdown.markdownLanguage.data.of({ autocomplete: taskMetaCompletionSource });
}

/** The completion source; registered through `markdownLanguage.data.of`. */
export function taskMetaCompletionSource(context: CompletionContext): CompletionResult | null {
  // Letters only: `.text` is then exactly the typed word and `.from` its
  // start (a `(?:^|\s)…$` pattern would swallow the leading separator into
  // the match and the whole-word trigger test would never fire).
  const word = context.matchBefore(/[\p{L}]+$/u);
  if (word === null) {
    return null;
  }
  const state = context.state;
  const line = state.doc.lineAt(context.pos);
  if (inFrontmatter(state, line.number) || inFence(state, line.number)) {
    return null;
  }
  if (!isTaskLine(line.text)) {
    return null;
  }
  const marked = (kind: Mark['kind']): boolean => taskLineTokens(line.text).some((span) => span.kind === kind);
  // `filter: false`: CM would otherwise fuzzy-match the typed trigger against the option LABELS and drop every
  // option; the whole-word trigger is the filter here (the source simply re-runs per keystroke).
  if (DUE_TRIGGER.test(word.text)) {
    return { from: word.from, options: dueOptions(marked('due')), filter: false };
  }
  return PRIORITY_TRIGGER.test(word.text)
    ? { from: word.from, options: priorityOptions(marked('priority')), filter: false }
    : null;
}
