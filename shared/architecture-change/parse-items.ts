import { findingOf, type Finding } from './findings';
import type { LineRange } from './markdown-page';
import { isPagePath } from './page-path';
import { ASKING, type PlannedAsk, type PlannedComponent, type PlannedDecision, type PlannedEdge, type PlannedItem } from './planned-change';

/** One `- key: value` of the chapter, wrapped lines joined. */
export interface Entry {
  readonly key: string;
  readonly value: string;
  readonly line: number;
}

const NAME = '[\\p{L}_$][\\p{L}\\p{N}_$]*';
const COMPONENT = new RegExp(`^(${NAME})\\s+in\\s+([^\\s;]+)\\s*(?:;\\s*(.*))?$`, 'su');
const PLACE = '(?:\\s+in\\s+([^\\s:;>]+))?';
const EDGE = new RegExp(`^(${NAME})${PLACE}\\s*->\\s*(${NAME})${PLACE}(?:\\s*:\\s*(${NAME}))?$`, 'u');
/** A component, a member of one, or the id of a channel or a command, which has colons or dots of its own. */
const ITEM = new RegExp(`^(${NAME}(?:\\.${NAME})?|[\\w-]+(?:[.:][\\w-]+)+)(?:\\s+in\\s+([^\\s:;]+))?(?:\\s*:(?:\\s+(.*))?)?$`, 'su');
/** At the end; the look back keeps a long run from being tried from each of its places. */
const SLASHES = /(?<!\/)\/+$/;
const DECISION = /^(?:(ADR-\d+)\s+(fits|replaced)|(new))\s*(?::\s*(.*))?$/s;

const ASK = /^(\w+)\s*;\s*(?:false\s*:\s*"(.+)"\s+in\s+(.+)|missing\s*:\s*"(.+)")$/s;

/** `behaviour; false: "A sentence." in docs/a.md`, or `interface; missing: "A sentence."` */
export function askOf({ value, line }: Entry): PlannedAsk | null {
  const [, kind, quoted, page = '', missing] = ASK.exec(value) ?? [];
  const about = ASKING.find((known) => known === kind?.toLowerCase());
  const sentence = (quoted ?? missing ?? '').trim();
  if (about === undefined || sentence === '' || (quoted !== undefined && !isPagePath(page))) {
    return null;
  }
  return { about, says: quoted === undefined ? 'missing' : 'false', sentence, page, line };
}

/** `Name in folder; decides: ...; not: ...` */
export function componentOf({ value, line }: Entry): PlannedComponent | null {
  const [, name, folder, said = ''] = COMPONENT.exec(value) ?? [];
  const parts = /^(?:decides:\s*(.*?))?(?:(?:^|;\s*)not:\s*(.*))?$/s.exec(said);
  if (name === undefined || folder === undefined || parts === null) {
    return null;
  }
  return { name, folder: folder.replace(SLASHES, ''), decides: (parts[1] ?? '').replace(/;\s*$/, '').trim(), doesNotDecide: (parts[2] ?? '').trim(), line };
}

/** `From -> To: member`, or `From in path -> To in path: member` */
export function edgeOf({ value, line }: Entry): PlannedEdge | null {
  const [, from, fromFile, to, toFile, member = ''] = EDGE.exec(value) ?? [];
  if (from === undefined || to === undefined) {
    return null;
  }
  return { from, ...(fromFile === undefined ? {} : { fromFile: fromFile.replace(SLASHES, '') }), to, ...(toFile === undefined ? {} : { toFile: toFile.replace(SLASHES, '') }), member, line };
}

/** `Component.member: what is said of it`, or `Component.member in file: ...` */
export function itemOf({ value, line }: Entry): PlannedItem | null {
  const [, target, file = '', text = ''] = ITEM.exec(value) ?? [];
  return target === undefined ? null : { target, file: file.replace(SLASHES, ''), text: text.trim(), line };
}

/** What is new without being a component. */
export function memberItemOf(entry: Entry): PlannedItem | null {
  const item = itemOf(entry);
  return item !== null && /[.:]/.test(item.target) ? item : null;
}

/** `ADR-0060 fits: ...`, `ADR-0060 replaced: ...` or `new: ...` */
export function decisionOf({ value, line }: Entry): PlannedDecision | null {
  const [whole, id = '', stance, , text = ''] = DECISION.exec(value) ?? [];
  return whole === undefined ? null : { id, stance: stance === 'fits' || stance === 'replaced' ? stance : 'new', text: text.trim(), line };
}

const ROW = /^([-*+])\s+(\*\*)?([\p{L}][\p{L}\p{N}_-]*)(?:\s*:\s*\*\*|\*\*\s*:|\s*:)\s*(.*)$/u;
/** Their value is no name of the code: backticks in it stay. */
const TEXT_KEYS = new Set(['why', 'verdict', 'asks']);

/** What a line of each key looks like, for the finding that it could not be read. */
export const FORMS: Readonly<Record<string, string>> = {
  verdict: '- verdict: changes',
  asks: `- asks: <${ASKING.join('|')}>; false: "<sentence>" in <page>, or - asks: <${ASKING.join('|')}>; missing: "<sentence>"`,
  new: '- new: Name in folder; decides: ...; not: ..., or - new: Component.member: ..., or - new: note:save: ...',
  edge: '- edge: Component -> Component: member, or - edge: Component in path -> Component in path: member',
  change: '- change: Component: ..., or - change: Component.member in path: ...',
  gone: '- gone: Component, or - gone: Component.member in path: ...',
  decision: '- decision: ADR-0001 fits: ..., or - decision: ADR-0001 replaced: ..., or - decision: new: ...',
};
const ANY_FORM = '- key: value, with one of the keys verdict, why, asks, new, edge, change, gone, decision';

/** Gathers the rows of a list line by line; the parts of a wrapped value are joined at the end. */
class RowReader {
  readonly findings: Finding[] = [];
  private readonly rows: { readonly entry: Entry; readonly parts: string[] }[] = [];
  private open = false;

  entries(): readonly Entry[] {
    return this.rows.map(({ entry, parts }) => ({ ...entry, value: parts.join(' ').trim() }));
  }

  take(text: string, line: number): void {
    const row = ROW.exec(text);
    const last = this.rows.at(-1);
    if (row !== null) {
      const { entry, loose } = entryOf(row, line);
      this.rows.push({ entry, parts: [entry.value] });
      this.open = true;
      if (loose) {
        this.findings.push(findingOf('loose_form', line, { name: text.trim() }));
      }
    } else if (text.trim() === '') {
      this.open = false;
    } else if (/^\s*(?:[-*+]|\d+[.)])\s/.test(text) && !(this.open && /^\s/.test(text))) {
      this.unreadable(text, line);
    } else if (last !== undefined && (this.open || /^\s/.test(text))) {
      last.parts.push(text.trim());
    } else {
      this.findings.push(findingOf('unread_text', line, { name: text.trim() }));
    }
  }

  unreadable(text: string, line: number): void {
    this.findings.push(findingOf('unreadable', line, { name: text.trim(), other: ANY_FORM }));
    this.open = false;
  }
}

/**
 * The rows of the chapter in some of its lines. What keeps its meaning but not the form is read and noted. A code block
 * is not read: `blocks` holds the first line of each, and the line after it.
 */
export function entriesIn(lines: readonly string[], range: LineRange, blocks: ReadonlyMap<number, number>): { readonly entries: readonly Entry[]; readonly findings: readonly Finding[] } {
  const reader = new RowReader();
  for (let at = range.from; at < range.to; at++) {
    const end = blocks.get(at);
    if (end === undefined) {
      reader.take(lines[at] ?? '', at + 1);
    } else {
      reader.unreadable(lines[at] ?? '', at + 1);
      at = end - 1;
    }
  }
  return { entries: reader.entries(), findings: reader.findings };
}

function entryOf([, mark, bold, written = '', rest = '']: RegExpExecArray, line: number): { readonly entry: Entry; readonly loose: boolean } {
  const key = written.toLowerCase();
  const value = TEXT_KEYS.has(key) ? rest.trim() : withoutQuotes(key, rest.trim());
  return { entry: { key, value, line }, loose: mark !== '-' || bold !== undefined || key !== written || value !== rest.trim() };
}

/** Backticks around the names a line is about are left out; those in what is said of them stay. */
function withoutQuotes(key: string, value: string): string {
  const colon = key === 'edge' ? -1 : value.search(/:(?:\s|$)/);
  const head = colon < 0 ? value : value.slice(0, colon);
  return head.replaceAll('`', '') + value.slice(head.length);
}
