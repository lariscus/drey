import { parseDocument, stringify as stringifyYaml } from 'yaml';
import { MEMORY_ROLES, MEMORY_TITLE_MAX, NO_USE, memoryBody, memoryLine, memoryText, type MemoryAuthor, type MemoryEntry, type MemoryRole, type MemorySource, type MemoryUse } from './memory-entry';
import { frontmatterBlock } from '../../../../shared/frontmatter-end';
import { headerProblem, valuesAsWritten } from '../../../../shared/frontmatter-problem';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const AUTHORS: readonly MemoryAuthor[] = ['run', 'pia', 'owner', 'dream'];
/** The keys this version reads; every other key is kept in `extra`. */
const KNOWN = new Set(['title', 'roles', 'source', 'ticket', 'run', 'created', 'updated', 'used', 'useful', 'last-used']);

function text(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  return value instanceof Date ? value.toISOString().slice(0, 10) : '';
}

function day(value: unknown): string | undefined {
  const raw = text(value).trim();
  return DAY.test(raw) ? raw : undefined;
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0;
}

function sourceOf(data: Record<string, unknown>, fallbackDate: string): MemorySource {
  const kind = AUTHORS.includes(data['source'] as MemoryAuthor) ? (data['source'] as MemoryAuthor) : 'owner';
  const ticket = text(data['ticket']).trim();
  const run = text(data['run']).trim();
  return { kind, ...(ticket === '' ? {} : { ticket }), ...(run === '' ? {} : { run }), date: day(data['created']) ?? fallbackDate };
}

function useOf(data: Record<string, unknown>): MemoryUse {
  const lastUsed = day(data['last-used']);
  return { used: count(data['used']), useful: count(data['useful']), ...(lastUsed === undefined ? {} : { lastUsed }) };
}

/** The roles a file names; a name this version does not know is none. */
function rolesOf(data: Record<string, unknown>): { roles?: readonly MemoryRole[] } {
  if (!('roles' in data)) {
    return {};
  }
  const named = [data['roles']].flat();
  return { roles: MEMORY_ROLES.filter((role) => named.includes(role)) };
}

/** The file's text from its first word on: a byte order mark, a space or an empty line before the header is typed easily, and hides it. */
export const insightText = (raw: string): string => raw.replace(/^\s+/, '');

/**
 * Reads one insight file (`<id>.md`): YAML frontmatter and the text as body. Tolerant: a file without
 * frontmatter is an insight whose title is its first line; a missing date reads as `fallbackDate`. One whose
 * frontmatter does not read is told by its body alone and never written back (`MemoryFolder`). A title or
 * a text over its cap is read whole, so that writing the file again for another reason cuts nothing.
 */
export function parseMemoryEntry(id: string, raw: string, fallbackDate: string): MemoryEntry {
  const bare = insightText(raw);
  const block = frontmatterBlock(bare);
  const doc = block === null || headerProblem(block.yaml) !== null ? null : parseDocument(block.yaml);
  const data = (doc?.toJS() ?? {}) as Record<string, unknown>;
  const words = (doc === null ? {} : (valuesAsWritten(doc) ?? {})) as Record<string, unknown>;
  const body = memoryText(block === null ? bare : bare.slice(block.end));
  const title = memoryLine(text(words['title']), Number.MAX_SAFE_INTEGER) || memoryLine((body.split('\n')[0] ?? '') || id, MEMORY_TITLE_MAX);
  const extra = Object.fromEntries(Object.entries(data).filter(([key]) => !KNOWN.has(key)));
  const updated = day(data['updated']);
  return { id, title, body, ...rolesOf(data), source: sourceOf(words, fallbackDate), ...(updated === undefined ? {} : { updated }), use: useOf(data), extra };
}

/** The file text of an insight: the known keys in a fixed order, then the kept ones, then the body. */
export function serializeMemoryEntry(entry: Omit<MemoryEntry, 'id'>): string {
  const { source, use } = entry;
  const data: Record<string, unknown> = {
    title: entry.title,
    ...(entry.roles === undefined ? {} : { roles: [...entry.roles] }),
    source: source.kind,
    ...(source.ticket === undefined ? {} : { ticket: source.ticket }),
    ...(source.run === undefined ? {} : { run: source.run }),
    created: source.date,
    ...(entry.updated === undefined ? {} : { updated: entry.updated }),
    used: use.used,
    useful: use.useful,
    ...(use.lastUsed === undefined ? {} : { 'last-used': use.lastUsed }),
    ...entry.extra,
  };
  const front = stringifyYaml(data, { lineWidth: 0 }).trimEnd();
  return `---\n${front}\n---\n\n${entry.body}\n`;
}

/** A new entry from a draft: lines cut to their caps, no use yet, nothing extra. */
export function entryOfDraft(id: string, draft: Pick<MemoryEntry, 'title' | 'body' | 'roles' | 'source'>): MemoryEntry {
  return { id, title: memoryLine(draft.title, MEMORY_TITLE_MAX), body: memoryBody(draft.body), ...(draft.roles === undefined ? {} : { roles: draft.roles }), source: draft.source, use: NO_USE, extra: {} };
}
