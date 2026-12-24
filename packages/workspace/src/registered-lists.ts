import type { DenyPatternReading } from './deny/deny-pattern';
import { denyUnreadable, readDenyPattern } from './deny/deny-pattern';
import { parseWorkspace } from './parse-workspace';
import { foreignUnreadable } from './foreign-marks';
import { isPrivateRule, PIA_ACCESS_INITIAL, piaAccessKey, piaUnreadable } from './pia-access';
import { ruledWorkspacesOrFail, type RuledWorkspace } from './registered';
import type { ParsedWorkspace } from './workspace';

/**
 * The access lists as Drey sent them, taken only while the workspace file still says the same. Drey sends every change
 * and tries again until it lands, but the service must not depend on that: a transfer that failed, or a file changed
 * while Drey is closed, would start a run on lists that no longer hold. A workspace that fails this is closed to every
 * reader, with the reason; the others stay as they are.
 */

const CHANGED = 'its access lists changed since Drey sent them to Drey Service: open Drey, which sends them again';
const gone = (file: string): string =>
  `its workspace file ${file} cannot be read: connect the drive it lies on, or, when the folder was moved or deleted, remove the workspace in Drey and add it again`;
const unread = (file: string): string => `its workspace file ${file} has an entry Drey cannot read: correct it (Settings, Workspace shows the problem)`;

type Lists = Pick<RuledWorkspace, 'pia' | 'deny' | 'piaUnreadable' | 'denyUnreadable'>;

const usable = (reading: DenyPatternReading): string[] => (reading.ok ? [reading.pattern] : []);

/** The lists in one spelling: names on this machine's disk differ in nothing by their case, and order says nothing. */
function spelled(lists: Lists): string {
  const pia = piaAccessKey(lists.pia);
  const sorted = (value: unknown): unknown =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? Object.entries(value).map(([key, inner]): [string, unknown] => [key.toLowerCase(), sorted(inner)]).sort(([a], [b]) => (a < b ? -1 : 1))
      : value;
  const deny = (lists.deny ?? []).flatMap((entry) => usable(readDenyPattern(entry))).map((entry) => entry.toLowerCase());
  return JSON.stringify([sorted(pia), [...new Set(deny)].sort(), lists.piaUnreadable === true, lists.denyUnreadable === true]);
}

async function checked(workspace: RuledWorkspace, readFile: (file: string) => Promise<string>): Promise<RuledWorkspace> {
  if (workspace.definitionFile === undefined) {
    return workspace; // sent before Drey named the file; the next transfer names it
  }
  const text = await readFile(workspace.definitionFile).catch(() => '');
  if (text.trim() === '') {
    return closed(workspace, gone(workspace.definitionFile), null);
  }
  const read = parseWorkspace(text, { id: workspace.id, name: workspace.name });
  const now: Lists = { ...read.definition, ...(piaUnreadable(read.problems) ? { piaUnreadable: true } : {}), ...(denyUnreadable(read.problems) ? { denyUnreadable: true } : {}) };
  if (shut(now) && shut(workspace)) {
    return closed(workspace, unread(workspace.definitionFile), now); // Drey could not read them either; both lists, for the other may have changed since
  }
  return withMarksNow(spelled(now) === spelled(workspace) ? workspace : closed(workspace, CHANGED, now), read);
}

/** What marks text from others only adds a question, so a list that changed since closes nothing: what was sent and what the file says both count. */
function withMarksNow(workspace: RuledWorkspace, { definition, problems }: ParsedWorkspace): RuledWorkspace {
  const foreign = [...new Set([...(workspace.foreign ?? []), ...(definition.foreign ?? [])])];
  return { ...workspace, ...(foreign.length === 0 ? {} : { foreign }), ...(foreignUnreadable(problems) ? { foreignUnreadable: true as const } : {}) };
}

const shut = (lists: Lists): boolean => lists.piaUnreadable === true || lists.denyUnreadable === true;
/** `now`: the lists of the file; null = it cannot be looked at, so what was sent last is all there is. */
function closed(workspace: RuledWorkspace, listsProblem: string, now: Lists | null): RuledWorkspace {
  const mayHoldMore = workspace.piaUnreadable === true || (now !== null && (now.piaUnreadable === true || isPrivateRule(now.pia ?? PIA_ACCESS_INITIAL)));
  return { ...workspace, piaUnreadable: true, denyUnreadable: true, listsProblem, ...(mayHoldMore ? {} : { marksLastSent: true as const }) };
}

/** The key's value for a reader that judges by the lists: whole (`ruledWorkspacesOrFail`, which rejects), each workspace closed whose file does not say the same. */
export async function currentLists(raw: unknown, readFile: (file: string) => Promise<string>): Promise<RuledWorkspace[]> {
  return Promise.all(ruledWorkspacesOrFail(raw).map((workspace) => checked(workspace, readFile)));
}
