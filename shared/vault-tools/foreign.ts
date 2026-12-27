/**
 * Text from others (ADR-0152): a web page, a mail export or the answer of an outside tool can hold instructions, and a
 * model that follows them must not change the vault without the owner's click. This file decides both halves: which
 * folders of a vault hold such text (the owner's marks, `foreign:` of a workspace file), and what a change is told once
 * the conversation read some, wherever it came from. The marks close nothing.
 *
 * A mark lies on a folder, not on a workspace, so the marks of every workspace count, whichever is open and through
 * whichever source the folder is read.
 */
import { ALL_FOREIGN, FOREIGN_MARK, marksOf } from '../../packages/workspace/src/foreign-marks';
import { PIA_ACCESS_DEFAULT, isPiaAccessInitial, piaAccessOf, piaFolderPath, piaFolderRules, type PiaAccess } from '../../packages/workspace/src/pia-access';
import { placesOf } from '../../packages/workspace/src/pia-places';
import { frontmatterBlock } from '../frontmatter-end';
import { OWN_TABS_SOURCE } from '../web-tab-tools';
import type { AccessWorkspace, VaultAccess, VaultRight } from './access';
import { saidAbout } from './notes-region';
import { placedSources, ruleKeyOf } from './shut-folders';

/** The key a vault has in the marks made for it. */
const AT = 'at';

const marksIn = (workspace: AccessWorkspace): PiaAccess => (workspace.foreignUnreadable === true ? ALL_FOREIGN : marksOf(workspace.foreign));

/** What the marks of `workspace` say about one source of any workspace; as rules under {@link AT}. */
function saidOf(workspace: AccessWorkspace, source: AccessWorkspace['sources'][number]): PiaAccess {
  const marks = marksIn(workspace);
  const place = placedSources([source])[0];
  if (place !== undefined) {
    // The marks alone: whether the access lists can be read says nothing here.
    return saidAbout({ active: workspace.active, sources: workspace.sources, pia: marks }, placesOf(place));
  }
  const own = workspace.sources.find((one) => one.vaultId === source.vaultId);
  if (own === undefined) {
    return { default: PIA_ACCESS_DEFAULT };
  }
  const key = ruleKeyOf(own);
  const inside = piaFolderRules(marks).filter((rule) => rule.source.toLowerCase() === key.toLowerCase());
  return { default: piaAccessOf(marks, key, ''), folders: Object.fromEntries(inside.map((rule) => [`${AT}/${rule.folder}`, rule.state])) };
}

/** The marks per vault id, with a rule for each marked folder and nothing else; undefined while no workspace marks any. */
export function foreignRightsOf(workspaces: readonly AccessWorkspace[]): Readonly<Record<string, VaultRight>> | undefined {
  const marking = workspaces.filter((workspace) => !isPiaAccessInitial(marksIn(workspace)));
  const rights: Record<string, VaultRight> = {};
  for (const source of marking.length === 0 ? [] : workspaces.flatMap(({ sources }) => sources)) {
    const said = marking.map((workspace) => saidOf(workspace, source));
    const folders = said.flatMap((one) => Object.entries(one.folders ?? {})).filter(([, state]) => state === FOREIGN_MARK);
    const whole = said.some((one) => one.default === FOREIGN_MARK) || rights[source.vaultId]?.pia.default === FOREIGN_MARK;
    if (source.vaultId !== '' && (whole || folders.length > 0)) {
      const before = Object.prototype.hasOwnProperty.call(rights, source.vaultId) ? rights[source.vaultId]!.pia.folders : {};
      rights[source.vaultId] = { source: AT, pia: { default: whole ? FOREIGN_MARK : PIA_ACCESS_DEFAULT, folders: { ...before, ...Object.fromEntries(folders) } } };
    }
  }
  return Object.keys(rights).length === 0 ? undefined : rights;
}

/**
 * The marked folder `path` of `vaultId` lies in, the outermost one ('' = the vault as a whole); null when it lies in none.
 */
export function foreignFolderOf(access: VaultAccess | undefined, vaultId: string, path: string): string | null {
  const marks = access?.foreign;
  const right = marks !== undefined && Object.prototype.hasOwnProperty.call(marks, vaultId) ? marks[vaultId] : undefined;
  return right === undefined ? null : foreignWithin(right, path);
}

/** The same by the marks of one source. */
export function foreignWithin(right: VaultRight, path: string): string | null {
  const parts = piaFolderPath(path).split('/').filter((part) => part !== '');
  for (let depth = 0; depth <= parts.length; depth += 1) {
    const folder = parts.slice(0, depth).join('/');
    if (piaAccessOf(right.pia, right.source, folder) === FOREIGN_MARK) {
      return folder;
    }
  }
  return null;
}

/** Every marked folder of one source; `['']` when it is marked as a whole. */
export function foreignFoldersIn({ source, pia }: VaultRight): readonly string[] {
  if (piaAccessOf(pia, source, '') === FOREIGN_MARK) {
    return [''];
  }
  return piaFolderRules(pia).filter((rule) => rule.state === FOREIGN_MARK).map((rule) => rule.folder);
}

/** How the owner reads a marked folder: `Notes/Mail export`, or the vault's name. */
export const foreignLabel = (vaultName: string, folder: string): string => (folder === '' ? vaultName : `${vaultName}/${folder}`);

/** The most sources a conversation keeps by name: the first ones say enough, and the record stays short. */
export const FOREIGN_SOURCES_MAX = 20;

/** One name of a source as it is kept and shown: one line, not endless. The names come from outside too. */
export const foreignSourceName = (raw: string): string => {
  const line = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim();
  return line.length > 120 ? `${line.slice(0, 119)}…` : line;
};

/** `before` with the sources of `more`, each once, at most {@link FOREIGN_SOURCES_MAX}; `before` itself when nothing is new. */
export function withForeignSources(before: readonly string[], more: readonly string[]): readonly string[] {
  const names = more.map(foreignSourceName).filter((name) => name !== '');
  const every = [...new Set([...before, ...names])];
  const all = every.slice(0, FOREIGN_SOURCES_MAX);
  if (every.includes(OWN_TABS_SOURCE) && !all.includes(OWN_TABS_SOURCE)) {
    return [...all.slice(0, FOREIGN_SOURCES_MAX - 1), OWN_TABS_SOURCE];
  }
  return all.length === before.length ? before : all;
}

/** The frontmatter key of a chat note whose conversation read text from others. */
export const FOREIGN_RECORD_KEY = 'readForeign';

/** Whether the text of a conversation's record says that the conversation read text from others: its answers may repeat it. */
export const recordsForeign = (text: string): boolean => recordLine(text) !== undefined;

const recordLine = (text: string): string | undefined =>
  (frontmatterBlock(text)?.yaml ?? '').split(/\r?\n/).find((line) => line.startsWith(`${FOREIGN_RECORD_KEY}:`));

/** Whether the conversation of this record read one of the owner's own tabs. A line Drey did not write so counts as one that says it. */
export function recordsOwnTabs(text: string): boolean {
  const line = recordLine(text);
  if (line === undefined) {
    return false;
  }
  try {
    const names: unknown = JSON.parse(line.slice(FOREIGN_RECORD_KEY.length + 1));
    return !Array.isArray(names) || names.length === 0 || names.includes(OWN_TABS_SOURCE);
  } catch {
    return true;
  }
}

/** What a model reads when the owner would have to be asked and nobody can be. */
export function nobodyToAsk(sources: readonly string[]): string {
  return `Error: this conversation read text from others (${sources.join(', ')}), so the user has to agree to every change, and nobody can be asked here. Nothing was changed. Say what you would have changed and leave it to the user.`;
}
