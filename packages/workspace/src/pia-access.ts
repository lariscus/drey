/**
 * The access lists of a workspace's folders (req-814, ADR-0141): what a model
 * may read. A rule sits on a source of the workspace (`main` is the main folder)
 * or on any folder inside one, and the most specific one counts; a folder
 * without a rule takes the workspace's default. It is kept in the definition as
 * `pia:`, beside `deny:`, because it is a fact about the folders.
 *
 * This file is the format and the rule. The one read point that decides a path
 * is `shared/vault-tools/access.ts` (`decideAccess`).
 */
import { definitionUnreadable, foldersUnreadable } from './definition-problems';

/**
 * `open` the Settings card's *Allow* list, `none` its *Deny* list, `local` its *Private* list, and `ask` a folder
 * on no list: the former *On request*, no longer offered, which the read point reads as `UNLISTED_READS_AS`
 * (ADR-0141). `local` (req-819, renamed by req-1007, owner 2026-12-17/20): read by a connection the owner trusted with
 * private folders, closed to every other. `local` is the name in code only: the definition file holds `private`
 * ({@link PIA_PRIVATE_WORD}), and `local` written before req-1007 is still read.
 */
export type PiaAccessState = 'open' | 'ask' | 'none' | 'local';

export const PIA_ACCESS_STATES: readonly PiaAccessState[] = ['open', 'ask', 'none', 'local'];

/** A folder without a rule is on no list (`ask`); ADR-0141 reads it as `UNLISTED_READS_AS`. */
export const PIA_ACCESS_DEFAULT: PiaAccessState = 'ask';

/** The main folder's key under `sources:` and in a rule on a folder inside it. */
export const PIA_MAIN_SOURCE = 'main';

export interface PiaAccess {
  /** What counts for a folder that no rule names. */
  readonly default: PiaAccessState;
  /** A rule on a source of the workspace, by its name; `main` is the main folder. */
  readonly sources?: Readonly<Record<string, PiaAccessState>>;
  /** A rule on a folder inside a source, by `<source>/<folder>` with `/` between the folders, as `docs:` names its source. */
  readonly folders?: Readonly<Record<string, PiaAccessState>>;
}

/** A workspace whose file has no `pia:` key: every folder on no list. */
export const PIA_ACCESS_INITIAL: PiaAccess = { default: PIA_ACCESS_DEFAULT };

/** req-1007: the word the definition file holds for the *Private* list (`local` before it, still read). */
export const PIA_PRIVATE_WORD = 'private';

const isState = (value: unknown): value is PiaAccessState =>
  typeof value === 'string' && (PIA_ACCESS_STATES as readonly string[]).includes(value);

/** A value as written in a file or a Settings edit: `private` and the old `local` are the *Private* list. */
function stateOf(value: unknown): PiaAccessState | undefined {
  if (value === PIA_PRIVATE_WORD) {
    return 'local';
  }
  return isState(value) ? value : undefined;
}

/** A state as the definition file writes it. */
const writtenState = (state: PiaAccessState): string => (state === 'local' ? PIA_PRIVATE_WORD : state);

/**
 * A folder inside a source as a rule names it: `/`-separated, with `.` and `..`
 * resolved, and no trailing dot or space on a name (Windows drops both, so they
 * must not tell two names apart at the gate). '' when the folder cannot be one:
 * it leaves its source — a `..` with nothing above it to pop.
 */
export function piaFolderPath(raw: string): string {
  const parts: string[] = [];
  for (const written of raw.replace(/\\/g, '/').split('/')) {
    const part = written.trim();
    if (part === '' || part === '.') {
      continue;
    }
    if (part === '..') {
      if (parts.length === 0) {
        return '';
      }
      parts.pop();
      continue;
    }
    const name = part.replace(/[. ]+$/, '');
    if (name !== '') {
      parts.push(name);
    }
  }
  return parts.join('/');
}

/** A rule's value by its key: the key as it is written, or as it is written in another case. */
function lookup(rules: Readonly<Record<string, PiaAccessState>> | undefined, key: string): PiaAccessState | undefined {
  if (rules === undefined) {
    return undefined;
  }
  const own = Object.prototype.hasOwnProperty.call(rules, key) ? rules[key] : undefined;
  if (own !== undefined) {
    return own;
  }
  const folded = key.toLowerCase();
  return Object.entries(rules).find(([name]) => name.toLowerCase() === folded)?.[1];
}

/** Whether a rule of `pia` is *Private*: the default, a source or a folder. */
export function isPrivateRule(pia: PiaAccess): boolean {
  return pia.default === 'local' || Object.values(pia.sources ?? {}).includes('local') || Object.values(pia.folders ?? {}).includes('local');
}

/** The right without a rule that is not one, and without an empty map — the initial one when nothing is left. */
export function compactPiaAccess(pia: PiaAccess): PiaAccess {
  const keep = (rules: Readonly<Record<string, PiaAccessState>> | undefined): Record<string, PiaAccessState> =>
    Object.fromEntries(Object.entries(rules ?? {}).filter(([, state]) => isState(state)));
  const sources = keep(pia.sources);
  const folders = keep(pia.folders);
  const fallback: PiaAccessState = isState(pia.default) ? pia.default : PIA_ACCESS_DEFAULT;
  if (fallback === PIA_ACCESS_DEFAULT && Object.keys(sources).length === 0 && Object.keys(folders).length === 0) {
    return PIA_ACCESS_INITIAL;
  }
  return {
    default: fallback,
    ...(Object.keys(sources).length === 0 ? {} : { sources }),
    ...(Object.keys(folders).length === 0 ? {} : { folders }),
  };
}

export function isPiaAccessInitial(pia: PiaAccess | undefined): boolean {
  return pia === undefined || compactPiaAccess(pia) === PIA_ACCESS_INITIAL;
}

/**
 * The right that counts for `folder` inside `source` (req-814): the rule on the
 * deepest folder of it wins, then the source's rule, then the default. Keys are
 * compared without regard to case, so `Private/` cannot slip past a rule on
 * `private/`. A path that leaves its source is closed: the gate fails shut.
 */
export function piaAccessOf(pia: PiaAccess | undefined, source: string, folder: string): PiaAccessState {
  const path = piaFolderPath(folder);
  if (path === '' && folder.trim() !== '') {
    return 'none';
  }
  const parts = path.split('/').filter((part) => part !== '');
  for (let depth = parts.length; depth > 0; depth -= 1) {
    const state = lookup(pia?.folders, `${source}/${parts.slice(0, depth).join('/')}`);
    if (state !== undefined) {
      return state;
    }
  }
  return lookup(pia?.sources, source) ?? pia?.default ?? PIA_ACCESS_DEFAULT;
}

/** One rule on a single folder, as the Settings card lists it. */
export interface PiaFolderRule {
  /** The key as the definition holds it. */
  readonly key: string;
  /** The source the folder lies in: `main`, or a source's name. */
  readonly source: string;
  /** The folder inside the source. */
  readonly folder: string;
  readonly state: PiaAccessState;
}

/** The rules on single folders, by key. */
export function piaFolderRules(pia: PiaAccess | undefined): readonly PiaFolderRule[] {
  return Object.entries(pia?.folders ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, state]): PiaFolderRule => {
      const at = key.indexOf('/');
      return { key, source: at < 0 ? key : key.slice(0, at), folder: at < 0 ? '' : key.slice(at + 1), state };
    });
}

/** A rule set, replaced when it is written again in another case: one folder, one rule. */
function withRule(pia: PiaAccess, kind: 'sources' | 'folders', key: string, state: PiaAccessState): PiaAccess {
  const kept = Object.fromEntries(Object.entries(pia[kind] ?? {}).filter(([name]) => name.toLowerCase() !== key.toLowerCase()));
  return compactPiaAccess({ ...pia, [kind]: { ...kept, [key]: state } });
}

export function withPiaDefault(pia: PiaAccess, state: PiaAccessState): PiaAccess {
  return compactPiaAccess({ ...pia, default: state });
}

export function withPiaSource(pia: PiaAccess, source: string, state: PiaAccessState): PiaAccess {
  return withRule(pia, 'sources', source, state);
}

/** A rule on a folder inside a source; `pia` as it was when the folder cannot be one. */
export function withPiaFolder(pia: PiaAccess, source: string, folder: string, state: PiaAccessState): PiaAccess {
  const inside = piaFolderPath(folder);
  return inside === '' ? compactPiaAccess(pia) : withRule(pia, 'folders', `${source}/${inside}`, state);
}

/**
 * One change of the lists, as a surface asks for it: a rule set or removed under its key
 * (a source's name, or `<source>/<folder>`), or the default. The main process applies it
 * to the lists as the file holds them at that moment, so a surface that shows an older
 * state takes nothing else with it.
 */
export type PiaChange =
  | { readonly op: 'set'; readonly list: 'sources' | 'folders'; readonly key: string; readonly state: PiaAccessState; readonly guarded?: true }
  | { readonly op: 'remove'; readonly list: 'sources' | 'folders'; readonly key: string; readonly guarded?: true }
  | { readonly op: 'default'; readonly state: PiaAccessState };

/**
 * Whether a `guarded` change no longer is what the surface offered. The folder menu shows no
 * lists, so its change holds only against the ones in the file: onto *Private* while that still
 * narrows (no *Deny*, not closed or private already), off it while the folder's own rule is on it.
 * A change from the card, which shows the lists, is not guarded.
 */
export function piaChangeOutdated(pia: PiaAccess, change: PiaChange): boolean {
  if (change.op === 'default' || change.guarded !== true) {
    return false;
  }
  const at = change.list === 'folders' ? change.key.indexOf('/') : -1;
  const source = at < 0 ? change.key : change.key.slice(0, at);
  const folder = at < 0 ? '' : change.key.slice(at + 1);
  if (change.op === 'remove') {
    const own = change.list === 'sources' ? piaSourceRule(pia, source)?.state : lookup(pia.folders, `${source}/${piaFolderPath(folder)}`);
    return own !== 'local';
  }
  const around = piaAccessOf(pia, source, folder);
  return around === 'local' || around === 'none';
}

/** `pia` with one change; unchanged when the change is not one (a state that is none, a folder that cannot be one). */
export function applyPiaChange(pia: PiaAccess, change: PiaChange): PiaAccess {
  if (change.op === 'remove') {
    const folded = change.key.toLowerCase();
    const rest = Object.fromEntries(Object.entries(pia[change.list] ?? {}).filter(([name]) => name.toLowerCase() !== folded));
    return compactPiaAccess({ ...pia, [change.list]: rest });
  }
  if (!isState(change.state)) {
    return pia;
  }
  if (change.op === 'default') {
    return withPiaDefault(pia, change.state);
  }
  if (change.list === 'sources') {
    return withPiaSource(pia, change.key, change.state);
  }
  const at = change.key.indexOf('/');
  return at < 0 ? pia : withPiaFolder(pia, change.key.slice(0, at), change.key.slice(at + 1), change.state);
}

/** The rule on a source as the definition holds it (req-820: one row of a list). */
export interface PiaSourceRule {
  /** The key as the definition holds it. */
  readonly key: string;
  readonly state: PiaAccessState;
}

/**
 * The rule on a source of the workspace, found as the gate finds it (req-820): under the key as it is written, or
 * as it is written in another case. Undefined when the source has no rule and takes the default.
 */
export function piaSourceRule(pia: PiaAccess | undefined, source: string): PiaSourceRule | undefined {
  const rules = pia?.sources;
  if (rules === undefined) {
    return undefined;
  }
  const key = Object.prototype.hasOwnProperty.call(rules, source) ? source : Object.keys(rules).find((name) => name.toLowerCase() === source.toLowerCase());
  return key === undefined ? undefined : { key, state: rules[key] };
}

/** One entry of `sources:` or `folders:` as read: the rule under its key, or the sentence that leaves it out. */
type RuleReading = { readonly rule: string; readonly state: PiaAccessState } | { readonly problem: string };

/** `sources:` or `folders:` as read: every rule that reads as one; the others are a sentence each. */
function readRules(value: unknown, key: string, onFolder: boolean, problems: string[]): Record<string, PiaAccessState> {
  if (value === undefined || value === null) {
    return {};
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    problems.push(`"${key}" is not a map of names; its rules are left out.`);
    return {};
  }
  const rules: Record<string, PiaAccessState> = {};
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  for (const [name, raw] of entries) {
    const read = onFolder ? readFolderRule(name, raw) : readSourceRule(name, raw);
    if ('problem' in read) {
      problems.push(`"${key}: ${name}" ${read.problem}`);
      continue;
    }
    rules[read.rule] = read.state;
  }
  return rules;
}

/** One entry of `sources:`: the key as a rule is written, or why it is left out. */
function readSourceRule(name: string, raw: unknown): RuleReading {
  const state = stateOf(raw);
  if (state === undefined) {
    return { problem: 'is not open, ask, none or private; the rule is left out.' };
  }
  const source = name.trim();
  return source === '' || source.includes('/') ? { problem: 'names no source; the rule is left out.' } : { rule: source, state };
}

/** One entry of `folders:`: the key as a rule is written, `<source>/<folder>`, or why it is left out. */
function readFolderRule(name: string, raw: unknown): RuleReading {
  const state = stateOf(raw);
  if (state === undefined) {
    return { problem: 'is not open, ask, none or private; the rule is left out.' };
  }
  const at = name.indexOf('/');
  const source = at < 0 ? '' : name.slice(0, at).trim();
  const inside = at < 0 ? '' : piaFolderPath(name.slice(at + 1));
  return source === '' || inside === '' ? { problem: 'names no folder inside a source; the rule is left out.' } : { rule: `${source}/${inside}`, state };
}

/**
 * Reads `pia:` as a definition or a Settings edit holds it. Tolerant: a default
 * that is not a state reads as the initial one, a rule that does not read is left
 * out with its sentence, and any other shape (a list, a switch, a text) keeps no
 * rule. Each of those is a problem that {@link piaUnreadable} reports, and an
 * unreadable list closes the workspace (ADR-0141).
 */
export function readPiaAccess(value: unknown, problems: string[]): { pia?: PiaAccess } {
  if (value === undefined || value === null) {
    return {};
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    problems.push('"pia" is not a map of the default and the rules; no model reads this workspace until it is fixed.');
    return {};
  }
  const data = value as Record<string, unknown>;
  let fallback: PiaAccessState = PIA_ACCESS_DEFAULT;
  if (data['default'] !== undefined && data['default'] !== null) {
    const state = stateOf(data['default']);
    if (state !== undefined) {
      fallback = state;
    } else {
      problems.push(`"pia.default: ${String(data['default'])}" is not open, ask, none or private; no model reads this workspace until it is fixed.`);
    }
  }
  const sources = readRules(data['sources'], 'pia.sources', false, problems);
  const folders = readRules(data['folders'], 'pia.folders', true, problems);
  const pia = compactPiaAccess({
    default: fallback,
    ...(Object.keys(sources).length === 0 ? {} : { sources }),
    ...(Object.keys(folders).length === 0 ? {} : { folders }),
  });
  return isPiaAccessInitial(pia) ? {} : { pia };
}

/**
 * Whether the access lists of a definition could not be read whole (review of milestone
 * 896): an entry of `pia:` was dropped or read as the default, or the frontmatter that would
 * hold it could not be read or is not fenced. So are folders that cannot be read: a mark on one has no place then. A reader that would open a folder on no list must not take the rest for the owner's
 * word.
 */
export function piaUnreadable(problems: readonly string[]): boolean {
  return definitionUnreadable(problems) || foldersUnreadable(problems) || problems.some((problem) => problem.startsWith('"pia'));
}

/** The `pia:` of the definition file: nothing when the right is the initial one; the *Private* list as `private` (req-1007). */
export function piaAccessKey(pia: PiaAccess | undefined): Record<string, unknown> {
  if (isPiaAccessInitial(pia) || pia === undefined) {
    return {};
  }
  const sorted = (rules: Readonly<Record<string, PiaAccessState>>): Record<string, string> =>
    Object.fromEntries(Object.entries(rules).sort(([a], [b]) => a.localeCompare(b)).map(([key, state]) => [key, writtenState(state)]));
  return {
    ...(pia.default === PIA_ACCESS_DEFAULT ? {} : { default: writtenState(pia.default) }),
    ...(pia.sources === undefined ? {} : { sources: sorted(pia.sources) }),
    ...(pia.folders === undefined ? {} : { folders: sorted(pia.folders) }),
  };
}
