/**
 * The single-line pieces of a chat note (ADR-0048): the meta comment's view and usage, the attachment links,
 * the ```drey-tool and ```drey-context fence lines. Each parse is defensive: a mangled piece is dropped.
 */
import { parseCard, parseDone } from './card-line.js';
import { parseMemory } from './memory-line.js';
import type {
  ChatContextEntry,
  ChatContextStatus,
  ChatNoteAttachment,
  ChatReportEntry,
  ChatToolEntry,
  ChatTurnUsage,
  ChatViewMeta,
} from './types.js';
import type { ViewPlan } from '../../plugin-api';

/** A view meta as the note holds it; undefined for anything mangled. */
export function parseView(raw: unknown): ChatViewMeta | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const view = raw as { label?: unknown; layout?: unknown; plan?: unknown; sentence?: unknown };
  const plan = view.plan as { columns?: unknown } | null | undefined;
  if (typeof view.label !== 'string' || view.label === '' || plan === null || typeof plan !== 'object' || !Array.isArray(plan.columns)) {
    return undefined;
  }
  return {
    label: view.label,
    layout: view.layout,
    plan: view.plan as ViewPlan,
    ...(typeof view.sentence === 'string' && view.sentence !== '' ? { sentence: view.sentence } : {}),
  };
}

const USAGE_KEYS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheCreationTokens', 'rounds', 'contextWindow'] as const;

/** The usage a meta comment holds; `undefined` when it holds none or a mangled one. */
export function parseUsage(raw: unknown): ChatTurnUsage | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const source = raw as Record<string, unknown>;
  const number = (key: (typeof USAGE_KEYS)[number]): number | undefined =>
    typeof source[key] === 'number' && Number.isFinite(source[key]) && source[key] >= 0
      ? (source[key] as number)
      : undefined;
  const inputTokens = number('inputTokens');
  const outputTokens = number('outputTokens');
  if (inputTokens === undefined && outputTokens === undefined) {
    return undefined;
  }
  const cacheReadTokens = number('cacheReadTokens');
  const cacheCreationTokens = number('cacheCreationTokens');
  const rounds = number('rounds');
  const contextWindow = number('contextWindow');
  return {
    inputTokens: inputTokens ?? 0,
    outputTokens: outputTokens ?? 0,
    ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}),
    ...(cacheCreationTokens !== undefined ? { cacheCreationTokens } : {}),
    ...(rounds !== undefined ? { rounds } : {}),
    ...(contextWindow !== undefined ? { contextWindow } : {}),
  };
}

/** A whole line that is exactly one attachment link and nothing else. */
const WIKILINK_LINE = /^\[\[([^\]]+)\]\]$/;
const IMAGE_LINE = /^!\[([^\]]*)\]\(([^)\s]+)\)$/;

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

const REPORT_STATES: ReadonlySet<unknown> = new Set<ChatReportEntry['state']>(['open', 'filed', 'kept']);

/** The report a line holds; null for anything mangled, and for a waiting one without its text. */
function parseReport(raw: unknown): ChatReportEntry | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const { id, vault, path, state, text } = raw as Record<string, unknown>;
  if (typeof id !== 'string' || id === '' || typeof vault !== 'string' || typeof path !== 'string' || !REPORT_STATES.has(state)) {
    return null;
  }
  const open = state === 'open';
  if (open && (typeof text !== 'string' || text === '')) {
    return null;
  }
  return { kind: 'report', id, vault, path, state: state as ChatReportEntry['state'], ...(open ? { text: text as string } : {}) };
}

/** Where the text before a change is kept: a step of the note, or the record beside a drawing. */
function keptAt({ vault, step, record, places }: Record<string, unknown>): Partial<Extract<ChatToolEntry, { kind: 'written' }>> {
  if (typeof vault !== 'string' || typeof places !== 'number') {
    return {};
  }
  return typeof step === 'string' ? { vault, step, places } : typeof record === 'string' ? { vault, record, places } : {};
}

const isStrings = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every((one) => typeof one === 'string');

/** Parses one ```drey-tool fence body line; null when it is not a tool line. */
export function parseToolLine(line: string): ChatToolEntry | null {
  let obj: Record<string, unknown>;
  try {
    const parsed = JSON.parse(line) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    obj = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const call = obj['call'];
  const result = obj['result'];
  const edit = obj['edit'];
  const written = obj['written'];
  if (obj['card'] !== undefined) {
    return parseCard(obj['card']);
  }
  if (obj['memory'] !== undefined) {
    return parseMemory(obj['memory']);
  }
  if (obj['report'] !== undefined) {
    return parseReport(obj['report']);
  }
  if (written && typeof written === 'object' && !Array.isArray(written)) {
    const w = written as Record<string, unknown>;
    if (typeof w['path'] !== 'string' || w['path'] === '') {
      return null;
    }
    const made = typeof w['vault'] === 'string' && w['created'] === true ? { vault: w['vault'], created: true as const } : {};
    const name = typeof w['name'] === 'string' && w['name'] !== '' ? { name: w['name'] } : {};
    return { kind: 'written', path: w['path'], sections: stringList(w['sections']), ...keptAt(w), ...made, ...name };
  }
  if (call && typeof call === 'object' && !Array.isArray(call)) {
    const c = call as Record<string, unknown>;
    if (typeof c['name'] !== 'string' || c['name'] === '') {
      return null;
    }
    const done = parseDone(c['done']);
    return {
      kind: 'call',
      id: typeof c['id'] === 'string' ? c['id'] : '',
      name: c['name'],
      arguments: c['arguments'] ?? '',
      ...(typeof c['vault'] === 'string' ? { vault: c['vault'] } : {}),
      ...(isStrings(c['folders']) ? { folders: c['folders'] } : {}),
      ...(done === undefined ? {} : { done }),
    };
  }
  if (result && typeof result === 'object' && !Array.isArray(result)) {
    const r = result as Record<string, unknown>;
    return {
      kind: 'result',
      id: typeof r['id'] === 'string' ? r['id'] : '',
      content: typeof r['content'] === 'string' ? r['content'] : String(r['content'] ?? ''),
    };
  }
  if (edit && typeof edit === 'object' && !Array.isArray(edit)) {
    const e = edit as Record<string, unknown>;
    if (typeof e['path'] !== 'string' || e['path'] === '') {
      return null;
    }
    return {
      kind: 'edit',
      path: e['path'],
      applied: e['applied'] === true,
      ...(typeof e['after'] === 'string' ? { after: e['after'] } : {}),
    };
  }
  return null;
}

/** Parses one ```drey-context fence body line; null when it is neither a citation nor a status. */
export function parseContextLine(line: string): ChatContextEntry | ChatContextStatus | null {
  let obj: Record<string, unknown>;
  try {
    const parsed = JSON.parse(line) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    obj = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const status = obj['status'];
  if (typeof status === 'string') {
    if (status === 'empty') {
      const floor = obj['floor'];
      return typeof floor === 'number' && Number.isFinite(floor)
        ? { kind: 'empty', floor }
        : { kind: 'empty' };
    }
    if (status === 'unavailable') {
      return { kind: 'unavailable' };
    }
    if (status === 'disabled') {
      return { kind: 'disabled' };
    }
    if (status === 'unregistered') {
      return { kind: 'unregistered' };
    }
    if (status === 'error' && typeof obj['message'] === 'string') {
      return { kind: 'error', message: obj['message'] };
    }
    return null;
  }
  const cite = obj['cite'];
  if (!cite || typeof cite !== 'object' || Array.isArray(cite)) {
    return null;
  }
  const c = cite as Record<string, unknown>;
  if (typeof c['path'] !== 'string' || c['path'] === '') {
    return null;
  }
  return {
    ...(typeof c['vault'] === 'string' && c['vault'] !== '' ? { vault: c['vault'] } : {}),
    path: c['path'],
    heading: typeof c['heading'] === 'string' ? c['heading'] : '',
    line: typeof c['line'] === 'number' ? c['line'] : 0,
  };
}

/** True when the line is exactly one attachment link (a wikilink or an image). */
export function isAttachmentLine(line: string): ChatNoteAttachment | null {
  const wiki = WIKILINK_LINE.exec(line.trim());
  if (wiki) {
    return { kind: 'note', path: wiki[1].trim() };
  }
  const image = IMAGE_LINE.exec(line.trim());
  if (image) {
    return { kind: 'image', path: image[2], alt: image[1] };
  }
  return null;
}
