/**
 * What an ability leaves in a chat note (ADR-0204): the words beside a call that ran, and the card of one that waits.
 * Each is read defensively: a mangled piece is dropped, for a card says what a click does.
 */
import type { AbilityAsk, AbilityDone, AbilityFile } from '../../plugin-api';
import type { ChatCardEntry } from './types.js';

type Fields = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isStrings = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(isString);
const text = (raw: Fields, key: string): Record<string, string> => (isString(raw[key]) ? { [key]: raw[key] } : {});

const EFFECTS: ReadonlySet<unknown> = new Set<AbilityAsk['does']>(['reads', 'prepares', 'changes', 'deletes']);
const OUTSIDE: ReadonlySet<unknown> = new Set<AbilityAsk['outside']>(['model', 'world']);
const STATES: ReadonlySet<unknown> = new Set<ChatCardEntry['state']>(['open', 'running', 'done', 'failed', 'unsure', 'declined']);
const OF: ReadonlySet<unknown> = new Set<AbilityFile['of']>(['name', 'folder']);

/** A file that cannot be read stands as one nobody can judge, so the text beside it stays closed. */
const fileOf = (raw: unknown): AbilityFile =>
  isObject(raw) && isString(raw['vaultId']) && isString(raw['path']) ? { vaultId: raw['vaultId'], path: raw['path'], ...(OF.has(raw['of']) ? { of: raw['of'] as 'name' } : {}) } : { vaultId: '', path: '' };

/** A picture whose line is mangled is not shown again. */
const pictureOf = (raw: unknown): Pick<AbilityDone, 'picture'> =>
  isObject(raw) && isString(raw['vaultId']) && isString(raw['path']) && isString(raw['hash']) && /^[0-9a-f]{32}$/.test(raw['hash']) ? { picture: { vaultId: raw['vaultId'], path: raw['path'], hash: raw['hash'] } } : {};

export function parseDone(raw: unknown): AbilityDone | undefined {
  if (!isObject(raw) || !isString(raw['ability']) || !isString(raw['title']) || !Array.isArray(raw['files'])) {
    return undefined;
  }
  return { ability: raw['ability'], title: raw['title'], files: raw['files'].map(fileOf), ...pictureOf(raw['picture']), ...text(raw, 'brief'), ...(isStrings(raw['shows']) ? { shows: raw['shows'] } : {}) };
}

function parseAsk(raw: unknown): AbilityAsk | null {
  if (!isObject(raw)) {
    return null;
  }
  const { id, ability, source, tool, title, args, does, outside, workspaceId, foreign } = raw;
  if (![id, ability, source, tool, title].every(isString) || id === '' || !isObject(args) || !EFFECTS.has(does) || (outside !== undefined && !OUTSIDE.has(outside)) || !(workspaceId === null || isString(workspaceId)) || !isStrings(foreign)) {
    return null;
  }
  return { id, ability, source, tool, title, args, does, workspaceId, foreign, ...(outside === undefined ? {} : { outside }), ...text(raw, 'text'), ...text(raw, 'button') } as AbilityAsk;
}

/** The card a line holds; null for anything mangled. */
export function parseCard(raw: unknown): ChatCardEntry | null {
  const ask = isObject(raw) ? parseAsk(raw['ask']) : null;
  if (!isObject(raw) || ask === null || !STATES.has(raw['state'])) {
    return null;
  }
  const done = parseDone(raw['done']);
  return { kind: 'card', ask, state: raw['state'] as ChatCardEntry['state'], ...text(raw, 'answer'), ...(done === undefined ? {} : { done }) };
}
