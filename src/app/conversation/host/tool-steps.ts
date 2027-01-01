/**
 * How the Assistant names its steps in the transcript (req-417, board
 * *Transcript*): one quiet summary line for the work between two replies
 * ("Read 2 files · Searched the workspace"), and per step an icon, a verb, the
 * target and a muted meta ("48 lines"). A `vault_read` that succeeded
 * carries its note, so the opened row shows it in the read-only editor.
 * Pure functions; the words come from the base's catalog (req-939, the literal guard over
 * `src/app/conversation/`), handed in as `t`.
 */
import type { MessageKey, MessageParams } from '../../../../shared/i18n';
import type { TranscriptToolState } from '../../../../shared/plugin-api/renderer';
import { readsOwnTabs, WEB_PAGE_OPEN_TOOL_NAME, WEB_PAGE_USE_TOOL_NAME, WEB_TAB_READ_TOOL_NAME, WEB_TAB_USE_TOOL_NAME, WEB_TABS_LIST_TOOL_NAME } from '../../../../shared/web-tab-tools';
import { PICTURE_NOT_SHOWN, WEB_PICTURE_TOOL_NAME } from '../../../../shared/web-picture-tool';
import { rowsShown } from '../../../../shared/office-files';
import { pagesShown } from '../../../../shared/pdf-text';
import { summarizeArguments } from '../../../../shared/conversation';

/** The catalog's `t`, as `api.i18n.t`. */
export type Translate = (key: MessageKey, params?: MessageParams) => string;

/** `mcp__<server>__<tool>` reads as "server · tool", the name of any other tool as words: `crew_look` as "Crew look". */
function toolDisplayName(name: string): string {
  const match = /^mcp__(.+?)__(.+)$/.exec(name);
  return match !== null ? `${match[1]} · ${match[2]}` : `${name.charAt(0).toUpperCase()}${name.slice(1)}`.replaceAll('_', ' ');
}

/** The host icon of each tool's row. */
const ICONS: Readonly<Record<string, string>> = {
  vault_read: 'file-text',
  vault_search: 'search',
  vault_look: 'eye',
  [WEB_PICTURE_TOOL_NAME]: 'eye',
  vault_insert_picture: 'image',
  __offered_picture: 'image',
  vault_list: 'list',
  __sought: 'search',
  __suggested: 'pencil',
  vault_edit: 'pencil',
  errand_write: 'pencil',
  vault_propose: 'pencil',
  vault_write: 'pencil',
  vault_drawing: 'shapes',
  vault_drawing_change: 'shapes',
  vault_drawing_create: 'shapes',
  vault_calendar_file: 'calendar',
  vault_word_create: 'file-text',
  vault_excel_create: 'table',
  file_report: 'file-text',
  day_entry: 'pencil',
  vault_move: 'arrow-right',
  vault_delete: 'trash',
  vault_comments: 'message-square',
  vault_comment_reply: 'message-square',
  vault_comment_add: 'message-square',
  vault_comment_resolve: 'check',
  tasks_list: 'check-square',
  web_search: 'globe',
  web_fetch: 'globe',
  web_needs_you: 'globe',
  [WEB_PAGE_OPEN_TOOL_NAME]: 'globe',
  [WEB_PAGE_USE_TOOL_NAME]: 'globe',
  [WEB_TABS_LIST_TOOL_NAME]: 'globe',
  [WEB_TAB_READ_TOOL_NAME]: 'globe',
  [WEB_TAB_USE_TOOL_NAME]: 'globe',
  question: 'message-square',
  open: 'arrow-right',
  guide_read: 'book-open',
  owner_skill_read: 'book-open',
  skill_draft: 'file-text',
  // The companion's tools (SDK `CompanionLayers.tools`).
  journal_read: 'book-open',
  propose: 'sparkles',
};

/** The verb a step's row starts with. */
const VERBS: Readonly<Record<string, MessageKey>> = {
  vault_read: 'conversation.step.verb.read',
  vault_search: 'conversation.step.verb.searched',
  vault_look: 'conversation.step.verb.looked_at',
  [WEB_PICTURE_TOOL_NAME]: 'conversation.step.verb.looked_at',
  vault_insert_picture: 'conversation.step.verb.inserted_picture',
  __offered_picture: 'conversation.step.verb.inserted_picture',
  vault_list: 'conversation.step.verb.listed',
  __sought: 'conversation.step.verb.looked_for',
  vault_edit: 'conversation.step.verb.edited',
  errand_write: 'conversation.step.verb.did_errand',
  vault_propose: 'conversation.step.verb.suggested',
  vault_write: 'conversation.step.verb.wrote',
  vault_drawing: 'conversation.step.verb.read',
  vault_drawing_change: 'conversation.step.verb.changed_drawing',
  vault_drawing_create: 'conversation.step.verb.made_drawing',
  vault_calendar_file: 'conversation.step.verb.made_calendar_file',
  vault_word_create: 'conversation.step.verb.made_word',
  vault_excel_create: 'conversation.step.verb.made_excel',
  file_report: 'conversation.step.verb.prepared',
  day_entry: 'conversation.step.verb.wrote',
  vault_move: 'conversation.step.verb.moved',
  vault_delete: 'conversation.step.verb.deleted',
  vault_comments: 'conversation.step.verb.read_comments',
  vault_comment_reply: 'conversation.step.verb.replied',
  vault_comment_add: 'conversation.step.verb.commented',
  vault_comment_resolve: 'conversation.step.verb.resolved',
  tasks_list: 'conversation.step.verb.listed_tasks',
  web_search: 'conversation.step.verb.searched_the_web',
  web_fetch: 'conversation.step.verb.fetched',
  web_needs_you: 'conversation.step.verb.asked_in_tab',
  [WEB_PAGE_OPEN_TOOL_NAME]: 'conversation.step.verb.opened_in_tab',
  [WEB_PAGE_USE_TOOL_NAME]: 'conversation.step.verb.used_page',
  [WEB_TABS_LIST_TOOL_NAME]: 'conversation.step.verb.listed_tabs',
  [WEB_TAB_READ_TOOL_NAME]: 'conversation.step.verb.read_tab',
  [WEB_TAB_USE_TOOL_NAME]: 'conversation.step.verb.used_tab',
  question: 'conversation.step.verb.asked',
  open: 'conversation.step.verb.opened',
  guide_read: 'conversation.step.verb.read_guide',
  owner_skill_read: 'conversation.step.verb.read_skill',
  skill_draft: 'conversation.step.verb.wrote_skill',
  __suggested: 'conversation.step.verb.suggested',
  journal_read: 'conversation.step.verb.read_journal',
  propose: 'conversation.step.verb.proposed',
};

/**
 * What a row says while its call runs or waits for him, and after it was refused, stopped or failed: what was to be
 * done, never that it happened. A tool that only reads what is his own keeps its one verb.
 */
const WANTED: Readonly<Record<string, MessageKey>> = {
  vault_edit: 'conversation.step.wanted.edit',
  errand_write: 'conversation.step.wanted.errand',
  vault_propose: 'conversation.step.wanted.suggest',
  vault_write: 'conversation.step.wanted.write',
  vault_drawing_change: 'conversation.step.wanted.change_drawing',
  vault_drawing_create: 'conversation.step.wanted.make_drawing',
  vault_calendar_file: 'conversation.step.wanted.make_calendar_file',
  vault_word_create: 'conversation.step.wanted.make_word',
  vault_excel_create: 'conversation.step.wanted.make_excel',
  file_report: 'conversation.step.wanted.prepare',
  day_entry: 'conversation.step.wanted.write',
  vault_move: 'conversation.step.wanted.move',
  vault_delete: 'conversation.step.wanted.delete',
  vault_comment_reply: 'conversation.step.wanted.reply',
  vault_comment_add: 'conversation.step.wanted.comment',
  vault_comment_resolve: 'conversation.step.wanted.resolve',
  web_search: 'conversation.step.wanted.search_the_web',
  web_fetch: 'conversation.step.wanted.fetch',
  [WEB_PAGE_OPEN_TOOL_NAME]: 'conversation.step.wanted.open_in_tab',
  [WEB_PAGE_USE_TOOL_NAME]: 'conversation.step.wanted.use_page',
  [WEB_TAB_USE_TOOL_NAME]: 'conversation.step.wanted.use_tab',
  open: 'conversation.step.wanted.open',
  skill_draft: 'conversation.step.wanted.write_skill',
  propose: 'conversation.step.wanted.propose',
};

/** Marks a kind of the summary line whose call did not happen (yet). */
const NOT_DONE = '!';

/** The kind a call counts under once it is known whether it was done. */
export const summaryKind = (kind: string, done: boolean): string => (done || WANTED[kind] === undefined ? kind : `${NOT_DONE}${kind}`);

/** Each tool's words in the summary line: an ICU plural on `count` (req-939: from the catalog). */
const SUMMARY: Readonly<Record<string, MessageKey>> = {
  vault_read: 'conversation.step.summary.vault_read',
  vault_search: 'conversation.step.summary.vault_search',
  vault_look: 'conversation.step.summary.vault_look',
  [WEB_PICTURE_TOOL_NAME]: 'conversation.step.summary.web_picture',
  vault_insert_picture: 'conversation.step.summary.insert_picture',
  __offered_picture: 'conversation.step.summary.offered_picture',
  vault_list: 'conversation.step.summary.vault_list',
  __sought: 'conversation.step.summary.looked_for',
  __chats: 'conversation.step.summary.chats_searched',
  vault_edit: 'conversation.step.summary.vault_edit',
  errand_write: 'conversation.step.summary.vault_edit',
  vault_propose: 'conversation.step.summary.suggested',
  vault_write: 'conversation.step.summary.vault_write',
  day_entry: 'conversation.step.summary.vault_edit',
  vault_drawing: 'conversation.step.summary.vault_drawing',
  vault_drawing_change: 'conversation.step.summary.vault_drawing_change',
  vault_drawing_create: 'conversation.step.summary.vault_drawing_create',
  vault_calendar_file: 'conversation.step.summary.vault_calendar_file',
  vault_word_create: 'conversation.step.summary.vault_word_create',
  vault_excel_create: 'conversation.step.summary.vault_excel_create',
  file_report: 'conversation.step.summary.file_report',
  vault_move: 'conversation.step.summary.vault_move',
  vault_delete: 'conversation.step.summary.vault_delete',
  vault_comments: 'conversation.step.summary.vault_comments',
  vault_comment_reply: 'conversation.step.summary.vault_comment_reply',
  vault_comment_add: 'conversation.step.summary.vault_comment_add',
  vault_comment_resolve: 'conversation.step.summary.vault_comment_resolve',
  tasks_list: 'conversation.step.summary.tasks_list',
  web_search: 'conversation.step.summary.web_search',
  web_fetch: 'conversation.step.summary.web_fetch',
  web_needs_you: 'conversation.step.summary.web_needs_you',
  [WEB_PAGE_OPEN_TOOL_NAME]: 'conversation.step.summary.web_page_open',
  [WEB_PAGE_USE_TOOL_NAME]: 'conversation.step.summary.web_page_use',
  [WEB_TABS_LIST_TOOL_NAME]: 'conversation.step.summary.web_tabs_list',
  [WEB_TAB_READ_TOOL_NAME]: 'conversation.step.summary.web_tab_read',
  [WEB_TAB_USE_TOOL_NAME]: 'conversation.step.summary.web_tab_use',
  question: 'conversation.step.summary.question',
  open: 'conversation.step.summary.open',
  guide_read: 'conversation.step.summary.guide_read',
  owner_skill_read: 'conversation.step.summary.skill_read',
  skill_draft: 'conversation.step.summary.skill_draft',
  __suggested: 'conversation.step.summary.suggested',
  __applied: 'conversation.step.summary.applied',
  __discarded: 'conversation.step.summary.discarded',
};

/**
 * A suggesting edit's answer (req-404): the change waits, or rewrote the model's open change in place
 * (req-830) — both count as a suggestion.
 */
const SUGGESTED = /It is not written into the note: it (?:waits as|rewrote your open change)/;

/** The icon of a tool this file names, or undefined for one it does not know (req-848: a worker's own tools keep theirs). */
export function knownStepIcon(name: string): string | undefined {
  return ICONS[name];
}

export function stepIcon(name: string): string {
  return ICONS[name] ?? 'circle-check';
}

/** `state`: the call's; absent for a row that stands for something done. */
export function stepVerb(t: Translate, name: string, state: TranscriptToolState = 'done'): string {
  const key = (state === 'done' ? undefined : WANTED[name]) ?? VERBS[name];
  return key === undefined ? toolDisplayName(name) : t(key);
}

/** What a step's row says beside its verb: the file, else its arguments short; an errand's result stands in the note. */
export const stepSubject = (name: string, args: unknown): string => (name === 'errand_write' || name === WEB_PAGE_USE_TOOL_NAME || readsOwnTabs(name) ? '' : name === WEB_PICTURE_TOOL_NAME ? webPicture(args) : (stepTarget(args) ?? summarizeArguments(args)));

/** The site of a picture and the name of its file; without one the site of the page. */
function webPicture(rawArgs: unknown): string {
  try {
    const { page, picture } = argsOf(rawArgs);
    const { host, pathname } = new URL(String(picture ?? ''), String(page));
    return picture === undefined ? host : `${host}/${pathname.slice(pathname.lastIndexOf('/') + 1)}`;
  } catch {
    return '';
  }
}

/** The name a call counts under in the summary: a suggesting edit counts as a suggestion, a list by a file's name as looking for it, a search of the chats for itself. */
export function stepKind(name: string, result: string | undefined, rawArgs?: unknown): string {
  if (name === 'vault_list' && soughtName(rawArgs) !== null) {
    return '__sought';
  }
  if (name === 'vault_search' && inChats(rawArgs)) {
    return '__chats';
  }
  // It is in the note once he pressed Insert, and not when he cancelled.
  if (name === 'vault_insert_picture' && (result === undefined || /^Error:/.test(result))) {
    return '__offered_picture';
  }
  return (name === 'vault_propose' || name === 'vault_edit' || name === 'vault_write') && result !== undefined && SUGGESTED.test(result) ? '__suggested' : name;
}

/** "Read 2 files · Searched the workspace": the calls of one turn, in first-occurrence order. */
export function stepSummary(t: Translate, kinds: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const kind of kinds) {
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([kind, n]) => {
      const wanted = kind.startsWith(NOT_DONE) ? WANTED[kind.slice(NOT_DONE.length)] : undefined;
      if (wanted !== undefined) {
        return n === 1 ? t(wanted) : t('conversation.step.mcp_count', { name: t(wanted), count: n });
      }
      const key = SUMMARY[kind];
      if (key !== undefined) {
        return t(key, { count: n });
      }
      return n === 1 ? toolDisplayName(kind) : t('conversation.step.mcp_count', { name: toolDisplayName(kind), count: n });
    })
    .join(' · ');
}

/** A call's arguments: the persisted object, or the provider's raw JSON while it streams. */
function argsOf(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    return JSON.parse(raw || '{}') as Record<string, unknown>;
  }
  return raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

/** The whole `path` argument of a call, or null. */
export function stepPath(rawArgs: unknown): string | null {
  try {
    const { path } = argsOf(rawArgs);
    return typeof path === 'string' ? path : null;
  } catch {
    return null;
  }
}

/** The file name a `vault_list` looks for, or null for one that lists. */
function soughtName(rawArgs: unknown): string | null {
  try {
    const { glob } = argsOf(rawArgs);
    const last = typeof glob === 'string' ? glob.slice(glob.lastIndexOf('/') + 1).replace(/^\*+|\*+$/g, '') : '';
    return last === '' || last.startsWith('.') ? null : last;
  } catch {
    return null;
  }
}

/** Whether a search went through the owner's chats instead of his notes. */
function inChats(rawArgs: unknown): boolean {
  try {
    return argsOf(rawArgs)['chats'] === true;
  } catch {
    return false;
  }
}

/** The PDF pages a read showed, or null. */
const pdfPages = (name: string, result: string): ReturnType<typeof pagesShown> => (name === 'vault_read' || name === 'web_fetch' ? pagesShown(result) : null);

/** A step's muted meta when its answer has a better one than its first line: `2 open` for a comment read, the pages of a PDF, the rows of a workbook. */
export function stepMeta(t: Translate, name: string, result: string | undefined): string | null {
  if (name === 'vault_comments' && result !== undefined) {
    const open = /(?:—|:) (\d+) threads?/.exec(result);
    return open !== null ? t('conversation.step.open', { count: Number(open[1]) }) : /has no open comments/.test(result) ? t('conversation.step.open', { count: 0 }) : null;
  }
  if (name === WEB_PICTURE_TOOL_NAME && result?.startsWith(PICTURE_NOT_SHOWN) === true) {
    return t('conversation.step.not_sent');
  }
  const rows = result === undefined || name !== 'vault_read' ? null : rowsShown(result);
  if (rows !== null) {
    return t('conversation.step.rows', { count: rows });
  }
  const pages = result === undefined ? null : pdfPages(name, result);
  return pages === null ? null : t('conversation.step.pages', { count: pages.to - pages.from + 1, from: pages.from, to: pages.to });
}

/** The file name of a call's `path` argument, or null; req-810: a question card's row names its question. */
export function stepTarget(rawArgs: unknown): string | null {
  try {
    const args = argsOf(rawArgs);
    const path = typeof args['path'] === 'string' ? args['path'] : typeof args['from'] === 'string' ? args['from'] : typeof args['kind'] === 'string' && typeof args['name'] === 'string' ? args['name'] : null;
    if (path === null) {
      const sought = soughtName(args);
      if (sought !== null) {
        return sought;
      }
      return typeof args['question'] === 'string' && args['question'] !== '' ? args['question'] : null;
    }
    return path.slice(path.lastIndexOf('/') + 1);
  } catch {
    return null;
  }
}

/**
 * The note a successful `vault_read` showed: its numbered lines without the
 * numbers, numbered from where they start, and the line count as meta.
 * `null` for anything else.
 */
export function readNote(name: string, rawArgs: unknown, result: string | undefined): { note: { name: string; text: string; firstLine: number }; meta: string } | null {
  // i18n-ignore: the tool loop's failure prefix, not text on screen
  if (name !== 'vault_read' || result === undefined || result.startsWith('Error') || pdfPages(name, result) !== null) {
    return null;
  }
  const lines: string[] = [];
  let first: number | null = null;
  for (const line of result.split('\n')) {
    const match = /^(\d+): ?(.*)$/.exec(line);
    if (match === null) {
      continue;
    }
    first ??= Number(match[1]);
    lines.push(match[2] ?? '');
  }
  if (first === null) {
    return null;
  }
  const target = stepTarget(rawArgs) ?? 'note';
  return { note: { name: target, text: lines.join('\n'), firstLine: first }, meta: `${lines.length} line${lines.length === 1 ? '' : 's'}` };
}
