/**
 * The workspace memory's format (req-701, ADR-0127, simple flow D2, D10, D16, D17): files under
 * `.drey/memory/` in the main folder — one Markdown file per insight and a generated index of fixed size.
 * Pure types and constants, no YAML import, so a renderer may take them; the reader and writer are
 * `memory-file.ts`, the index `memory-index.ts`, the order by use and the archive rules `memory-rank.ts`, the
 * dream's log `memory-dream-log.ts` (req-702). Use counts absent read as zero, and every key a version does not
 * know is kept, so files of milestone 650 read unchanged.
 */

/** The memory's folder, relative to the main folder. */
export const MEMORY_DIR = '.drey/memory';
/** The folder of the memory that holds for all workspaces (ADR-0166), relative to the folder new workspaces are made in. */
export const SHARED_MEMORY_DIR = '.drey/agents-memory';
/** The generated index inside it: rewritten on every change, never edited by hand. */
export const MEMORY_INDEX_FILE = 'index.md';
/** Where the dream moves what is merged, resolved or no longer used (req-702): nothing is deleted. */
export const MEMORY_ARCHIVE_DIR = 'archive';
/** The dream's log beside the insights (req-702): what each dream did, newest first. Never an insight. */
export const MEMORY_DREAM_LOG_FILE = 'dreams.md';
/** File names in the folder that are never an insight. */
export const MEMORY_RESERVED_FILES: ReadonlySet<string> = new Set([MEMORY_INDEX_FILE, MEMORY_DREAM_LOG_FILE]);

/** An insight's one-line title — what the index shows. */
export const MEMORY_TITLE_MAX = 200;
/** An insight's text. */
export const MEMORY_BODY_MAX = 2000;
/**
 * The cap (req-702): the index shows at most this many insights, and the dream archives the lowest-ranked ones
 * until no more than this many are live.
 */
export const MEMORY_CAP = 50;
/** The index's size: at most {@link MEMORY_CAP} lines … */
export const MEMORY_INDEX_MAX_LINES = MEMORY_CAP;
/** … and at most this many characters, whichever comes first. */
export const MEMORY_INDEX_MAX_CHARS = 6_000;
/** An insight younger than this many days is new: it leads the index until sessions had a chance to use it. */
export const MEMORY_FRESH_DAYS = 7;
/** No rule reads it: age alone moves no entry (`memory-rank.ts`). Kept for the callers that still name it. */
export const MEMORY_UNUSED_DAYS = 30;
/** A dream is due after this many new insights since the last one (or when the memory is over its cap). */
export const MEMORY_DREAM_NEW_ENTRIES = 5;

/** An insight's id: its file name without `.md`. */
export const MEMORY_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,79}$/;

/** For whom an insight is (ADR-0166), in the order they are shown. */
export const MEMORY_ROLES = ['architect', 'planner', 'builder', 'reviewer', 'tester'] as const;
export type MemoryRole = (typeof MEMORY_ROLES)[number];
/** What a file that names no roles counts as: for everybody who makes something, never for one who judges it. */
export const MEMORY_DEFAULT_ROLES: readonly MemoryRole[] = ['architect', 'planner', 'builder'];

/** Whether the role judges the work of others: its insights come from the owner alone, and the file itself does not prove that. */
export function isJudgingRole(role: MemoryRole): boolean {
  return role === 'reviewer' || role === 'tester';
}

/** Who wrote an insight: a worker's run, Pia, the owner on the Memory page, or a dream that merged others (req-702). */
export type MemoryAuthor = 'run' | 'pia' | 'owner' | 'dream';

/** Where an insight came from — every entry names it (ADR-0127 rule 3). */
export interface MemorySource {
  readonly kind: MemoryAuthor;
  /** The ticket the session worked; absent = none (Pia's chat, the owner). */
  readonly ticket?: string;
  /** The run id of a worker's session; absent for Pia and the owner. */
  readonly run?: string;
  /** `YYYY-MM-DD`, the day it was stored. */
  readonly date: string;
}

/** How an insight is used (req-702): `used` counts a session's `memory_read`, `useful` its `memory_useful`. */
export interface MemoryUse {
  readonly used: number;
  readonly useful: number;
  /** `YYYY-MM-DD`; absent = never. */
  readonly lastUsed?: string;
}

/** One insight, as read from its file. */
export interface MemoryEntry {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  /** What the file names, in the order of {@link MEMORY_ROLES}; absent = none named ({@link MEMORY_DEFAULT_ROLES}), empty = nobody. */
  readonly roles?: readonly MemoryRole[];
  readonly source: MemorySource;
  /** `YYYY-MM-DD` of the last edit; absent = never edited. */
  readonly updated?: string;
  readonly use: MemoryUse;
  /** Frontmatter keys this version does not know, kept as read so a later version's fields survive an edit. */
  readonly extra: Readonly<Record<string, unknown>>;
}

export const NO_USE: MemoryUse = { used: 0, useful: 0 };

/** One line, trimmed and cut to `max` characters (an ellipsis marks a cut). */
export function memoryLine(text: string, max: number): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return cutTo(line, max);
}

/** The text, trimmed, line ends normalized; as long as it is. */
export const memoryText = (text: string): string => text.replace(/\r\n/g, '\n').trim();

/** The same, cut to {@link MEMORY_BODY_MAX}: what a session stores. */
export const memoryBody = (text: string): string => cutTo(memoryText(text), MEMORY_BODY_MAX);

/** `text` within `max` characters, an ellipsis for what is cut; never between the two halves of one character. */
function cutTo(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…`;
}

/** `<date>-<slug of the title>`, unique against `taken` (`-2`, `-3`, …). */
export function memoryIdFor(title: string, date: string, taken: ReadonlySet<string>): string {
  const slug = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  const base = `${date}-${slug === '' ? 'insight' : slug}`;
  let id = base;
  for (let n = 2; taken.has(id); n += 1) {
    id = `${base}-${n}`;
  }
  return id;
}

/** Whether `id` names an insight file (and nothing outside the folder). */
export function isMemoryId(id: string): boolean {
  return MEMORY_ID_PATTERN.test(id);
}
