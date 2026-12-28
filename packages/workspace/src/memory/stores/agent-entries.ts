/** What agents and the tidying do with the entries of a project, and what of it needs the owner's click. Pure. */
import { MEMORY_DEFAULT_ROLES, MEMORY_ROLES, isJudgingRole, type MemoryEntry, type MemoryRole } from '../memory-entry';

/** The roles that make something. Who judges gets a line only from the owner. */
export type MakingRole = Exclude<MemoryRole, 'reviewer' | 'tester'>;

/**
 * On whose word entries change. `pressed`: the owner clicked exactly that, and every entry may be meant. `agent`: nobody
 * did, so only entries an agent or the tidying wrote; one that names him or Pia as its source, or a role that judges, is
 * refused with {@link OwnersEntry}. So is one he brought back, and one that is part of a correction that waits for him.
 */
export type MemoryWord = 'pressed' | 'agent';

/** A new entry with a title of its own. Only the owner stores one as his, and only he names who judges. */
export type EntryDraft = { readonly title: string; readonly body: string } & (
  | { readonly word: 'pressed'; readonly roles?: readonly MemoryRole[] }
  | {
      readonly word: 'agent';
      /** `pia`: she stores it in a chat, where nothing is replaced without his click. */
      readonly by: 'run' | 'pia';
      readonly ticket?: string;
      readonly run?: string;
      readonly roles?: readonly MakingRole[];
      /** The id of an entry it puts right. One that may not go without his click stays beside it, and the new one names it (`corrects`) until he decides. */
      readonly replaces?: string;
    }
);

export interface EntryStored {
  readonly entry: MemoryEntry;
  /** The same title and text stand there, nothing was written. */
  readonly already: boolean;
  /** The entry it would have replaced and may not. */
  readonly stays?: MemoryEntry;
}

export type RolesChange = { readonly word: 'pressed'; readonly roles: readonly MemoryRole[] } | { readonly word: 'agent'; readonly roles: readonly MakingRole[] };

/** Several entries become this one. `merged`: they said the same; `resolved`: they contradicted each other. */
export interface EntryMerge {
  readonly ids: readonly string[];
  readonly why: 'merged' | 'resolved';
  readonly title: string;
  readonly body: string;
  readonly ticket?: string;
}

/** Why the tidying puts an agent's entry away: it is wrong or over, or there are too many. */
export type TidiedWhy = 'dream' | 'over-cap';

/** The change means an entry only the owner may change, and he has not clicked. */
export class OwnersEntry extends Error {
  constructor(readonly id: string) {
    super(`"${id}" is the owner's to change`);
    this.name = 'OwnersEntry';
  }
}

/** The header key of an entry he took out of the archive, with the day: it stays until he says otherwise. */
export const BROUGHT_BACK = 'brought-back';

const isAgents = ({ source, roles, extra }: MemoryEntry): boolean => (source.kind === 'run' || source.kind === 'dream') && !(roles ?? []).some(isJudgingRole) && extra[BROUGHT_BACK] === undefined;

/** Those of all entries that change without a click: an agent or the tidying wrote them, for nobody who judges, and he has nothing to decide about them. */
export function agentsEntries(all: readonly MemoryEntry[]): readonly MemoryEntry[] {
  const waiting = new Set(correctionsIn(all).flatMap(({ entry, old }) => [entry.id, old.id]));
  return all.filter((entry) => isAgents(entry) && !waiting.has(entry.id));
}

export function askWord(meant: readonly MemoryEntry[], all: readonly MemoryEntry[], word: MemoryWord): void {
  const free = word === 'pressed' ? all : agentsEntries(all);
  const his = meant.find((entry) => !free.includes(entry));
  if (his !== undefined) {
    throw new OwnersEntry(his.id);
  }
}

/** The header key of an entry that waits for his word: the id of the one it would replace. */
const CORRECTS = 'corrects';
export const correcting = (entry: MemoryEntry, old: string): MemoryEntry => ({ ...entry, extra: { ...entry.extra, [CORRECTS]: old } });
/** It waits no longer. Where what it `replaced` waited itself, it goes on with that one's question. */
export function settled(entry: MemoryEntry, replaced?: MemoryEntry): MemoryEntry {
  const { [CORRECTS]: _old, ...extra } = entry.extra;
  const open = replaced?.extra[CORRECTS];
  return { ...entry, extra: open === undefined ? extra : { ...extra, [CORRECTS]: open } };
}

/** An entry, and the one it says is wrong. Both stand until the owner decides. */
export interface Correction {
  readonly entry: MemoryEntry;
  readonly old: MemoryEntry;
}

export const correctionsIn = (entries: readonly MemoryEntry[]): readonly Correction[] =>
  entries.flatMap((entry) => {
    const old = entries.find(({ id }) => id !== entry.id && id === entry.extra[CORRECTS]);
    return old === undefined ? [] : [{ entry, old }];
  });

/** The type says it, and a caller over IPC has no types. */
export const making = (roles: RolesChange['roles']): RolesChange['roles'] => roles.filter((role) => !isJudgingRole(role));

export const rolesInOrder = (roles: readonly MemoryRole[]): readonly MemoryRole[] => MEMORY_ROLES.filter((role) => roles.includes(role));

/** One entry of several: for everybody one of them was for, with their uses added up. His click makes it one he confirmed. */
export function mergedEntry(merge: EntryMerge, originals: readonly MemoryEntry[], named: { readonly id: string; readonly date: string; readonly word: MemoryWord }): MemoryEntry {
  const sum = (of: 'used' | 'useful'): number => originals.reduce((all, { use }) => all + use[of], 0);
  const lastUsed = originals.map(({ use }) => use.lastUsed).filter((day) => day !== undefined).sort().pop();
  const roles = originals.every((one) => one.roles === undefined) ? {} : { roles: rolesInOrder(originals.flatMap((one) => one.roles ?? MEMORY_DEFAULT_ROLES)) };
  return {
    id: named.id,
    title: merge.title,
    body: merge.body,
    ...roles,
    source: { kind: named.word === 'pressed' ? 'pia' : 'dream', ...(merge.ticket === undefined ? {} : { ticket: merge.ticket }), date: named.date },
    use: { used: sum('used'), useful: sum('useful'), ...(lastUsed === undefined ? {} : { lastUsed }) },
    extra: { 'merged-from': [...merge.ids] },
  };
}
