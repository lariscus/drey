/**
 * The files an earlier answer's tool entries hold something of (ADR-0141): their text, or their names. Text in, places
 * out; `replay-access.ts` judges them before the entry is sent again. {@link FINDERS} is the one place that says of every
 * tool a chat may be offered how its files are found, or that it holds none (`tool-files.spec.ts` finds one that is
 * missing). Any other tool, such as one of a server the owner connected, is asked for whatever reads like a path.
 */
import type { AbilityDone } from '../../../shared/plugin-api';
import type { ChatCardEntry, ChatNoteTurn, ChatToolEntry } from '../shared/chat-note.js';
import { pictureAsked } from '../../../shared/pictures';
import { ENDING, isAccessRefusal, pathsIn } from '../../../shared/vault-tools';

/** A file as the entry names it. */
export interface ToolFile {
  /** `''`: the entry holds text of a file it does not name, which no one can judge open. */
  readonly path: string;
  /** The id or the name of its vault; absent: the call named none. */
  readonly vault?: string;
  /** `path` is a name in the template library. */
  readonly template?: true;
  /** The daily note of a day the entry names: it lies in the folder for daily notes. */
  readonly daily?: true;
  /**
   * What is held: the text (absent), the name alone, or something of a whole folder that does not say which files; or a
   * word that may be a path (`guess`), of a tool that knows no vaults: it may lie in any.
   */
  readonly of?: 'name' | 'folder' | 'guess';
  /** It is not known that the call read or changed it: closed, it is left out, but it makes no conversation private. */
  readonly loose?: true;
}

/** One entry of a turn's tools that holds something of files. */
export interface ToolStep {
  /** Its index among the turn's entries. */
  readonly at: number;
  readonly files: readonly ToolFile[];
}

/** A call with what it was answered; `vault` is where its unlabelled paths lie, as far as the entry says it. */
interface AnsweredCall {
  readonly args: Readonly<Record<string, unknown>>;
  readonly answer: string;
  readonly vault: { readonly vault?: string };
  /** Where the files lie that the answer speaks of without naming them; absent: the entry does not say. */
  readonly folders?: readonly string[];
}

type Finder = (call: AnsweredCall) => readonly ToolFile[];

/** An answer without anything of a file: a failure, or one the model's window had no room for. */
const EMPTY = /^(Error:|This tool ran, but its answer is left out|$)/;

export function toolSteps(turn: Pick<ChatNoteTurn, 'tool'>): readonly ToolStep[] {
  return turn.tool.flatMap((entry, at) => {
    const files = entry.kind === 'edit' ? (entry.after === undefined ? [] : [{ path: entry.path }]) : entry.kind === 'card' ? cardFiles(entry) : entry.kind === 'call' ? filesOf(entry, answerOf(turn.tool, at, entry.id)) : [];
    return files.length === 0 ? [] : [{ at, files }];
  });
}

/** What the call at `at` was answered. */
function answerOf(entries: readonly ChatToolEntry[], at: number, id: string): string {
  const answer = entries.find((entry, place) => place > at && entry.kind === 'result' && entry.id === id);
  return answer?.kind === 'result' ? answer.content : '';
}

function filesOf({ name, arguments: raw, vault: worked, folders, done }: Extract<ChatToolEntry, { kind: 'call' }>, answer: string): readonly ToolFile[] {
  if (done !== undefined) {
    // An error came without a word on its files.
    return [...pathsIn(raw, ...(answer.startsWith('Error:') ? [answer] : [])).map(guess), ...doneFiles(done)];
  }
  const args = objectOf(raw);
  const named = worked ?? args['vault'];
  const vault = typeof named === 'string' && named !== '' && named !== 'all' ? { vault: named } : {};
  const finder = FINDERS.get(name);
  return finder === undefined ? pathsIn(raw, answer).map(guess) : finder({ args, answer, vault, ...(folders === undefined ? {} : { folders }) });
}

/** The files a plugin said the answer of its ability holds. */
const doneFiles = (done: AbilityDone | undefined): readonly ToolFile[] => (done?.files ?? []).map(({ path, vaultId, of }) => ({ path, vault: vaultId, ...(of === undefined ? {} : { of }) }));

/** The files a card's answer holds; an error came without a word on them. */
const cardFiles = ({ state, answer = '', done }: ChatCardEntry): readonly ToolFile[] => [...(state === 'failed' ? pathsIn(answer).map(guess) : []), ...doneFiles(done)];

const guess = (path: string): ToolFile => ({ path, of: 'guess', loose: true });

const textArg = (args: AnsweredCall['args'], name: string): string => (typeof args[name] === 'string' ? args[name].trim() : '');

/** A tool that shows the text of the one file its `path` names. A failure holds none, but for a heading that is not there: it is answered with the others. */
const reads: Finder = ({ args, answer, vault }) => (answer.startsWith('Error:') && !answer.includes(' Its headings: ') ? [] : [{ path: textArg(args, 'path'), ...vault }]);

/** A tool whose arguments hold text of that file, also when it fails; none where there is no such file. */
const changes: Finder = ({ args, answer, vault }) => (/^Error: there is no file /.test(answer) ? [] : [{ path: textArg(args, 'path'), ...vault }]);

/** The refusal of a place that was closed already: the model gave the name, and learned nothing. */
const refused = (answer: string): boolean => isAccessRefusal(answer) || answer.startsWith('Error: nothing can be filed at ');

/** A tool that holds the names its arguments `keys` give; one that failed did not reach them. */
const names = (...keys: readonly string[]): Finder => ({ args, answer, vault }) =>
  (refused(answer) ? [] : keys).flatMap((key) => (textArg(args, key) === '' ? [] : [{ path: textArg(args, key), of: 'name' as const, ...(answer.startsWith('Error:') ? { loose: true as const } : {}), ...vault }]));

/** The template tools: `name` is a name in the library. */
const template = (of: { readonly of?: 'name' }): Finder => ({ args, answer, vault }) => (/^Error: there is no file /.test(answer) ? [] : [{ path: textArg(args, 'name'), template: true, ...of, ...vault }]);

/** A tool that says in its answer which file it wrote. */
const wrote = (said: RegExp): Finder => ({ answer, vault }) => {
  const path = said.exec(answer)?.[1];
  return path === undefined ? [] : [{ path, ...vault }];
};

/** A new drawing: its text comes from the note it was made for, and lies in the file the answer names. */
const made: Finder = (call) => [{ path: textArg(call.args, 'note'), ...call.vault }, ...wrote(/^Created (.+?)\. This line shows it in /)(call)];

/** A new Word or Excel file: its text comes from the note it was made from, or lies in the file the answer names. */
const madeOffice: Finder = (call) => {
  const from = textArg(call.args, 'from');
  const filed = wrote(/^Created (.+?\.(?:docx|xlsx))\./)(call);
  return [...(from === '' ? [] : [{ path: from, ...call.vault }]), ...(filed.length > 0 || from !== '' ? filed : [{ path: textArg(call.args, 'path'), ...call.vault }])];
};

const search: Finder = ({ answer, vault }) => (EMPTY.test(answer) || answer.startsWith('No ') ? [] : searched(headLines(answer), vault));

/** The lines of a listing that name nothing, or a closed folder, which every reader may hear of. */
const NO_NAME = /^(\d+ files? in |No (allowed )?files in |Files directly here:$|\(\+\d+ more |\(\d+ more\)$|\(headings shown |Call vault_list |Denied \u2014 |\[(vault "|\u2026 cut |the listing |searched allowed )|The template library |<\/untrusted>$|\s|$)/;

/** Where a name of a listing stands for all of its folder; one without an ending is taken as it is, for it may be a folder. */
const folderKey = (path: string): string => (ENDING.test(path) ? `${path.slice(0, path.lastIndexOf('/') + 1)}*` : path);

/** The names of a listing, each folder once; a folder stands there with the number of its files. A cut listing ends in the middle of a name. */
function listed(lines: readonly string[], vault: AnsweredCall['vault']): readonly ToolFile[] {
  const found = lines.filter((line) => !NO_NAME.test(line)).map((line) => line.replace(/\/? \(\d+ files?\)$/, '').replace(/[. ]+$/, ''));
  return [...new Map(found.map((path) => [folderKey(path), path])).values()].map((path) => ({ path, of: 'name', ...vault }));
}

/** The day a listing with `changed_since` puts behind a name; a cut one may end in it. */
const CHANGED = / \(changed [\d-]*\)?$/;

const list: Finder = ({ args, answer: said, vault }) => {
  if (EMPTY.test(said)) {
    return [];
  }
  const answer = said.split('\n').map((line) => line.replace(CHANGED, '')).join('\n');
  const heads = args['headings'] === true ? headLines(answer).map((path) => ({ path, ...vault })) : [];
  return [...heads, ...listed(answer.split('\n'), vault)];
};

/** A repository's tool: its answer names the repository where the call left it out; a refusal holds nothing of it. */
const repository = (find: (lines: readonly string[], call: AnsweredCall) => readonly ToolFile[]): Finder => (call) => {
  const origin = /^<untrusted source="repo" origin="([^"]*)">\n/.exec(call.answer)?.[1];
  if (origin === undefined) {
    return [];
  }
  const path = textArg(call.args, 'path');
  const repo = textArg(call.args, 'repo') || (path === '' ? origin : origin.slice(0, -path.length - 1));
  return find(call.answer.split('\n').slice(2), { ...call, vault: { vault: call.vault.vault ?? repo } });
};

const repoGrep = repository((lines, { vault }) => {
  const paths = new Set(lines.flatMap((line) => /^(.+?):\d+: /.exec(line)?.[1] ?? []));
  return paths.size > 0 ? [...paths].map((path) => ({ path, ...vault })) : /^No line in /.test(lines[0] ?? '') ? [] : [{ path: '' }];
});

/** The subject of a commit speaks of files the answer does not name. An entry that does not say where they lie is judged by all of the folder asked for. */
const log = repository((lines, { args, vault, folders }) => {
  if (/^No (allowed )?commits in /.test(lines[0] ?? '')) {
    return [];
  }
  return folders === undefined ? [{ path: textArg(args, 'path'), of: 'folder', ...vault }] : folders.map((folder) => ({ path: folder === '' ? 'x' : `${folder}/x`, of: 'name', ...vault }));
});

/** A proposed view: the documents of its columns. */
const viewed: Finder = ({ args }) => pathsIn(args['layout']).map(guess);

/** A question: the picture files beside its answers. */
const pictured: Finder = ({ args }) =>
  (Array.isArray(args['options']) ? args['options'] : []).flatMap((option: unknown): ToolFile[] => {
    const asked = pictureAsked(textArg(objectOf(option), 'picture'));
    return asked === null ? [] : [asked.vault === undefined ? guess(asked.path) : { path: asked.path, vault: asked.vault, of: 'name', loose: true }];
  });

/** A tool that holds nothing of the vaults' files, or what is judged elsewhere. */
const none: Finder = () => [];

/** The project whose memory it told of, when it did. */
function memoryFolder({ vault, folders }: AnsweredCall): readonly ToolFile[] {
  return (folders ?? []).map((path) => ({ path, ...vault, of: 'folder' }));
}

/** Every tool a chat may be offered by name. */
export const FINDERS: ReadonlyMap<string, Finder> = new Map<string, Finder>([
  ['vault_read', reads],
  ['vault_look', reads],
  ['vault_comments', reads],
  ...['vault_comment_reply', 'vault_comment_resolve', 'vault_comment_add', 'vault_edit', 'vault_propose', 'vault_write', 'vault_calendar_file', 'vault_insert_picture'].map((name): [string, Finder] => [name, changes]),
  ['vault_drawing', reads],
  ['vault_drawing_change', changes],
  ['vault_drawing_create', made],
  ['vault_word_create', madeOffice],
  ['vault_excel_create', madeOffice],
  ['vault_list', list],
  ['vault_search', search],
  ['vault_move', names('from', 'to')],
  ['vault_delete', names('path')],
  ['errand_write', wrote(/^Written into (.+?) at line \d+/)],
  ['tasks_list', ({ answer }) => answer.split('\n').flatMap(taskFile)],
  ['template_list', ({ answer, vault }) => (EMPTY.test(answer) ? [] : listed(answer.split('\n'), vault))],
  ['template_read', (call) => (call.answer.startsWith('Error:') ? [] : template({})(call))],
  ['template_write', template({})],
  ['template_delete', template({ of: 'name' })],
  ['repo_read', repository((_lines, { args, vault }) => [{ path: textArg(args, 'path'), ...vault }])],
  ['repo_grep', repoGrep],
  ['repo_list', repository((lines, { vault }) => listed(lines, vault))],
  ['git_log', log],
  ['skill_draft', wrote(/^Made (.+?)\. It is open /)],
  // The text of a report stands in its own line, which goes with its note (`ReplayAccess.filedOpen`).
  ['file_report', names('path')],
  ['build', names('note')],
  ['propose_view', viewed],
  // Only a file is one of the vaults; a chat, a panel or a ticket is named by his own words.
  ['open', (call) => (textArg(call.args, 'kind') === 'file' ? names('name')(call) : [])],
  // The skills a turn read are judged by its record of them (`ReplayAccess.skillsClosed`).
  ['owner_skill_read', none],
  // A guide names nothing that is not open to every reader.
  ['guide_read', none],
  // Text of a page, not of a file. It stands in the entry and is sent again, also when its site was blocked since.
  ['web_search', none],
  ['web_fetch', none],
  // The picture itself was never kept, and lies in no vault.
  ['web_picture', none],
  ['web_needs_you', none],
  ['web_page_open', none],
  ['web_page_use', none],
  // Text of a page too. The entry never holds what the owner's own tabs showed (`withoutTabTexts`), so nothing of a site he blocks later is sent again.
  ['web_tabs_list', none],
  ['web_tab_read', none],
  ['web_tab_use', none],
  ['question', pictured],
  ['needs_web', none],
  ['crew_request', none],
  ['journal_read', ({ answer }) => (answer.startsWith('Journal of ') ? [{ path: '', daily: true, of: 'folder' }] : [])],
  // The entry holds his own words or those of the card; the note they went into is never told.
  ['day_entry', none],
  ['propose', none],
  // Lines about the owner lie in no vault, and a chat that read a private one is private itself. The call names the folder of a project's.
  ['memory_search', memoryFolder],
  ['remember', memoryFolder],
  ['forget', memoryFolder],
]);

/** The lines with an indented one below them: a search and a listing put a file's name over what they show of it. */
function headLines(answer: string): readonly string[] {
  const lines = answer.split('\n');
  return lines.filter((line, at) => line !== '' && !line.startsWith(' ') && (lines[at + 1] ?? '').startsWith('  '));
}

/** The files a search names: `path`, `path — heading` or `path:line — heading`. */
function searched(heads: readonly string[], vault: AnsweredCall['vault']): readonly ToolFile[] {
  return heads.length === 0 ? [{ path: '' }] : heads.map((head) => ({ path: /^(.+?\.[a-z0-9]+)(?::\d+)?(?: \u2014 .*)?$/i.exec(head)?.[1] ?? '', ...vault }));
}

/** The note of one task, a JSON line each. */
function taskFile(line: string): readonly ToolFile[] {
  const { path, vaultId } = line.startsWith('{') ? objectOf(line) : {};
  return typeof path === 'string' ? [{ path, ...(typeof vaultId === 'string' ? { vault: vaultId } : {}) }] : [];
}

function objectOf(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try {
      return objectOf(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}
