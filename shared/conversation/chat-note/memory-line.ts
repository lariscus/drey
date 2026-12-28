import type { MemoryChange } from '../../plugin-api';
import type { ChatMemoryEntry } from './types.js';

type Fields = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

const STATES: ReadonlySet<unknown> = new Set<ChatMemoryEntry['state']>(['kept', 'undone', 'open', 'declined']);
const WORDS: ReadonlySet<unknown> = new Set<ChatMemoryEntry['words']>(['said', 'written', 'confirmed']);

function changeOf(raw: unknown): MemoryChange | undefined {
  if (!isObject(raw)) {
    return undefined;
  }
  const { project, kept, seal, left } = raw;
  return { ...(isText(project) ? { project } : {}), ...(isText(kept) ? { kept } : {}), ...(isText(seal) ? { seal } : {}), ...(isText(left) ? { left } : {}) };
}

/** What a line says of the memory; null for anything mangled, for the line says what a click does. */
export function parseMemory(raw: unknown): ChatMemoryEntry | null {
  if (!isObject(raw)) {
    return null;
  }
  const { id, state, about, text, words, old, change, project } = raw;
  const left = isObject(old) && isText(old['id']) && isText(old['text']) ? { id: old['id'], text: old['text'] } : undefined;
  if (!isText(id) || !STATES.has(state) || (about !== 'owner' && about !== 'project') || !WORDS.has(words) || (!isText(text) && left === undefined)) {
    return null;
  }
  const done = changeOf(change);
  return {
    kind: 'memory',
    id,
    state: state as ChatMemoryEntry['state'],
    about,
    words: words as ChatMemoryEntry['words'],
    ...(isText(text) ? { text } : {}),
    ...(left === undefined ? {} : { old: left }),
    ...(raw['pressed'] === true ? { pressed: true } : {}),
    ...(raw['private'] === true ? { private: true } : {}),
    ...(done === undefined ? {} : { change: done }),
    ...(isText(project) ? { project } : {}),
  };
}
