import type { FindQuery } from '../../../shared/plugin-api/renderer';
import type { TaskRecord } from '../shared/tasks.js';

/** What the owner chose in the panel; it outlives a restart. */
export interface TaskPrefs {
  readonly scope: FindQuery['scope'];
  readonly hideDone: boolean;
  readonly kinds: readonly TaskRecord['kind'][];
  readonly sort: 'file' | 'due' | 'priority';
}

const KEY = 'drey.tasks';
const KINDS: readonly unknown[] = ['checkbox', 'tag'] satisfies TaskPrefs['kinds'];

/** Whatever of the stored choices cannot be used is as at the first start. The note's scope is stored as `document`. */
export function readPrefs(): TaskPrefs {
  let raw: Record<string, unknown> = {};
  try {
    raw = (JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown> | null) ?? {};
  } catch {
    // Not readable: as at the first start.
  }
  const { scope, hideDone, sort } = raw;
  const kinds = (Array.isArray(raw['kinds']) ? raw['kinds'] : KINDS).filter((kind) =>
    KINDS.includes(kind),
  ) as TaskPrefs['kinds'];
  return {
    scope: scope === 'document' ? 'file' : scope === 'all' ? 'all' : 'vault',
    hideDone: typeof hideDone === 'boolean' ? hideDone : true,
    // None would hide every task, with no sign of why.
    kinds: kinds.length > 0 ? kinds : (KINDS as TaskPrefs['kinds']),
    sort: sort === 'file' || sort === 'priority' ? sort : 'due',
  };
}

/** The words of the filter are stored empty: a list that starts filtered would hide tasks. */
export function writePrefs({ scope, hideDone, kinds, sort }: TaskPrefs): void {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        scope: scope === 'file' ? 'document' : scope,
        hideDone,
        kinds,
        queryTags: [],
        queryText: '',
        sort,
      }),
    );
  } catch {
    // Without a storage the choices hold until the window closes.
  }
}
