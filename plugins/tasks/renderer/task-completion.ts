// i18n: catalog
/** What the editor offers on a task line for `due` or `fällig`, `remind` or `erinnern`, and `prio` or `priority`. */
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { formatDate, formatTime } from '../../../shared/timestamp.js';
import { changeTaskLine, isTaskLine, marksOf, markText, PRIORITIES, type MarkChange } from '../shared/task-line.js';
import { quietLines, writeAt } from './editor-marks.js';
import { anchorBelow, openPicker, priorityLabel } from './marks.js';

const DUE_WORD = /^(due|fällig)$/i;
const REMIND_WORD = /^(remind|erinnern)$/i;
const PRIORITY_WORD = /^(prio|priority)$/i;

/** The host's own completion of Markdown takes this source in, so there is one list of offers. */
export function taskCompletionExtension(api: DreyPluginApi): unknown {
  return api.editor.cm.langMarkdown.markdownLanguage.data.of({
    autocomplete: (context: CompletionContext) => offers(api, context),
  });
}

function offers(api: DreyPluginApi, context: CompletionContext): CompletionResult | null {
  const word = context.matchBefore(/\p{L}+$/u);
  const line = context.state.doc.lineAt(context.pos);
  if (word === null || !isTaskLine(line.text) || quietLines(context.state.doc)[line.number - 1]) {
    return null;
  }
  const kind = KINDS.find(([wanted]) => wanted.test(word.text))?.[1];
  if (kind === undefined) {
    return null;
  }
  const marked = marksOf(line.text).some((mark) => mark.kind === kind);
  // CodeMirror would look for the typed word in the labels, and find it in none.
  return {
    from: word.from,
    options: OFFERS[kind](api, marked),
    filter: false,
  };
}

const offer = (label: string, change: MarkChange, detail?: string): Completion => ({
  label,
  detail,
  apply: (view, _completion, from, to) => writeMark(view, from, to, change),
});

function dueOffers(api: DreyPluginApi, marked: boolean): Completion[] {
  const t = api.i18n.t;
  const inDays = (label: string, days: number): Completion => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    const due = formatDate(date);
    return offer(`📅 ${label}`, { kind: 'due', due }, due);
  };
  return [
    inDays(t('tasks.panel.due.today'), 0),
    inDays(t('tasks.complete.tomorrow'), 1),
    inDays(t('tasks.complete.in_a_week'), 7),
    {
      label: `📅 ${t('tasks.complete.pick_date')}`,
      detail: t('tasks.complete.calendar'),
      apply: (view, _completion, from, to) =>
        openPicker(api, anchorBelow(view.coordsAtPos(from)), { kind: 'due', due: null }, (change) =>
          writeMark(view, from, to, change),
        ),
    },
    ...(marked ? [offer(t('tasks.complete.remove_due'), { kind: 'due', due: null })] : []),
  ];
}

/** The time is text in the note, so any other one is typed over it. */
function remindOffers(api: DreyPluginApi, marked: boolean): Completion[] {
  const t = api.i18n.t;
  const [soon, tomorrow] = [new Date(), new Date()];
  soon.setHours(soon.getHours() + 1);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const at = (label: string, remind: string): Completion => offer(`⏰ ${label}`, { kind: 'remind', remind }, remind);
  return [
    at(t('tasks.complete.in_an_hour'), `${formatDate(soon)} ${formatTime(soon)}`),
    at(t('tasks.complete.tomorrow'), `${formatDate(tomorrow)} 09:00`),
    ...(marked ? [offer(t('tasks.complete.remove_remind'), { kind: 'remind', remind: null })] : []),
  ];
}

const priorityOffers = (api: DreyPluginApi, marked: boolean): Completion[] => [
  ...PRIORITIES.map((priority) => offer(priorityLabel(api, priority), { kind: 'priority', priority })),
  ...(marked ? [offer(api.i18n.t('tasks.priority.normal'), { kind: 'priority', priority: null })] : []),
];

const KINDS = [
  [DUE_WORD, 'due'],
  [REMIND_WORD, 'remind'],
  [PRIORITY_WORD, 'priority'],
] as const;
const OFFERS = { due: dueOffers, remind: remindOffers, priority: priorityOffers };

/**
 * Writes the mark where the typed word stands. On a line that has such a mark the word goes, and the mark changes as
 * from the list.
 */
function writeMark(view: EditorView, from: number, to: number, change: MarkChange): void {
  const line = view.state.doc.lineAt(from);
  if (marksOf(line.text).some(({ kind }) => kind === change.kind)) {
    const rest = line.text.slice(0, from - line.from) + line.text.slice(to - line.from);
    writeAt(view, line.from, line.to, changeTaskLine(rest, change));
  } else {
    writeAt(view, from, to, markText(change) ?? '');
  }
}
