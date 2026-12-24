import { findingOf, type Finding } from './findings';
import type { PlannedComponent, PlannedDecision, PlannedEdge, PlannedItem } from './planned-change';

/** One `- key: value` of the chapter, wrapped lines joined. */
export interface Entry {
  readonly key: string;
  readonly value: string;
  readonly line: number;
}

const NAME = '[\\p{L}_$][\\p{L}\\p{N}_$]*';
const COMPONENT = new RegExp(`^(${NAME})\\s+in\\s+([^\\s;]+)\\s*(?:;\\s*(.*))?$`, 'su');
const EDGE = new RegExp(`^(${NAME})\\s*->\\s*(${NAME})(?:\\s*:\\s*(${NAME}))?$`, 'u');
/** A component, a member of one, or a channel, whose name has colons of its own. */
const ITEM = new RegExp(`^(${NAME}(?:\\.${NAME})?|[\\w-]+(?::[\\w-]+)+)(?:\\s+in\\s+([^\\s:;]+))?(?:\\s*:(?:\\s+(.*))?)?$`, 'su');
const MEMBER = new RegExp(`^${NAME}\\.${NAME}$`, 'u');
const DECISION = /^(?:(ADR-\d+)\s+(fits|replaced)|(new))\s*(?::\s*(.*))?$/s;

/** `Name in folder; decides: ...; not: ...` */
export function componentOf({ value, line }: Entry): PlannedComponent | null {
  const [, name, folder, said = ''] = COMPONENT.exec(value) ?? [];
  const parts = /^(?:decides:\s*(.*?))?(?:(?:^|;\s*)not:\s*(.*))?$/s.exec(said);
  if (name === undefined || folder === undefined || parts === null) {
    return null;
  }
  return { name, folder: folder.replace(/\/+$/, ''), decides: (parts[1] ?? '').replace(/;\s*$/, '').trim(), doesNotDecide: (parts[2] ?? '').trim(), line };
}

/** `From -> To: member` */
export function edgeOf({ value, line }: Entry): PlannedEdge | null {
  const [, from, to, member = ''] = EDGE.exec(value) ?? [];
  return from === undefined || to === undefined ? null : { from, to, member, line };
}

/** `Component.member: what is said of it`, or `Component.member in file: ...` */
export function itemOf({ value, line }: Entry): PlannedItem | null {
  const [, target, file = '', text = ''] = ITEM.exec(value) ?? [];
  return target === undefined ? null : { target, file: file.replace(/\/+$/, ''), text: text.trim(), line };
}

export function memberItemOf(entry: Entry): PlannedItem | null {
  const item = itemOf(entry);
  return item !== null && MEMBER.test(item.target) ? item : null;
}

/** `ADR-0060 fits: ...`, `ADR-0060 replaced: ...` or `new: ...` */
export function decisionOf({ value, line }: Entry): PlannedDecision | null {
  const [whole, id = '', stance, , text = ''] = DECISION.exec(value) ?? [];
  return whole === undefined ? null : { id, stance: stance === 'fits' || stance === 'replaced' ? stance : 'new', text: text.trim(), line };
}

const ROW = /^([-*+])\s+(\*\*)?([\p{L}][\p{L}\p{N}_-]*)(?:\s*:\s*\*\*|\*\*\s*:|\s*:)\s*(.*)$/u;
const TEXT_KEYS = new Set(['why', 'verdict', 'status']);

/** The rows of the chapter between two of its lines. What keeps its meaning but not the form is read and noted. */
export function entriesIn(lines: readonly string[], from: number, to: number): { readonly entries: readonly Entry[]; readonly findings: readonly Finding[] } {
  const entries: Entry[] = [];
  const findings: Finding[] = [];
  let open = false;
  for (let at = from; at < to; at++) {
    const text = lines[at] ?? '';
    const row = ROW.exec(text);
    const last = entries.at(-1);
    if (row !== null) {
      const entry = entryOf(row, at + 1);
      entries.push(entry.entry);
      open = true;
      if (entry.loose) {
        findings.push(findingOf('loose_form', at + 1, { name: text.trim() }));
      }
    } else if (text.trim() === '') {
      open = false;
    } else if (/^\s*(?:[-*+]|\d+[.)])\s/.test(text) && !(open && /^\s/.test(text))) {
      findings.push(findingOf('unreadable', at + 1, { name: text.trim() }));
      open = false;
    } else if (last !== undefined && (open || /^\s/.test(text))) {
      entries[entries.length - 1] = { ...last, value: `${last.value} ${text.trim()}`.trim() };
    } else {
      findings.push(findingOf('unread_text', at + 1, { name: text.trim() }));
    }
  }
  return { entries, findings };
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
