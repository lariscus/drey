import * as fs from 'node:fs';
import * as path from 'node:path';
import type { PiaAccess, PiaAccessState } from '../../packages/workspace/src/index';
import { applyMarkChanges, closedAround, marksOff, marksOnto, marksUnder, placeOf, relativeInside, sourceInside, strictestPia, type Arriving, type MarkChange, type PlacedMark, type PlacedSource } from '../../packages/workspace/src/pia-places';
import { namesOf } from './access-lists';

/**
 * The access lists follow a folder Drey renames, moves or copies (ADR-0141): a mark lies on the folder, not on its
 * name. `VaultManager` is the one point every such change passes, so it asks here, twice: before the folder has its
 * new name the rules for it are written, and the ones for the old name go only after. A crash in between leaves both,
 * never none.
 */

/** One change on disk, absolute paths. */
export interface FolderStep {
  readonly from: string;
  readonly to: string;
  /** Where the folder lies meanwhile (a move across vaults, a name that changes only its case). */
  readonly via?: string;
  readonly folder: boolean;
  /** The folder stays where it is and is made again at `to`. */
  readonly copy?: true;
}

/** What {@link FolderMarks.follow} answers: called once, for how the change on disk ended. Neither throws. */
export interface MarkStep {
  done(): void;
  undone(): void;
}

/** What the vault manager asks. */
export interface FolderMarks {
  /** Reads the workspace files again when one changed outside Drey. */
  refresh(): void;
  /** Writes the marks for the folder's new name; throws when they cannot be written, and then nothing may move. */
  follow(step: FolderStep): MarkStep;
}

/** Several kinds of marks on the same folders, one after the other: when a later one cannot be written, the earlier ones are taken back. */
export function allMarks(kinds: readonly FolderMarks[]): FolderMarks {
  return {
    refresh: () => kinds.forEach((kind) => kind.refresh()),
    follow: (step) => {
      const steps: MarkStep[] = [];
      try {
        for (const kind of kinds) {
          steps.push(kind.follow(step));
        }
      } catch (error) {
        steps.forEach((one) => one.undone());
        throw error;
      }
      return { done: () => steps.forEach((one) => one.done()), undone: () => steps.forEach((one) => one.undone()) };
    },
  };
}

/** One workspace as its marks are placed. */
export interface MarkedWorkspace {
  readonly id: string;
  readonly name: string;
  readonly pia: PiaAccess;
  /** The lists cannot be read whole: they are not changed. */
  readonly unreadable: boolean;
  /** The folder that holds its file is not there: a drive that is away. */
  readonly away?: boolean;
  readonly sources: readonly PlacedSource[];
}

/** The workspace manager's part. */
export interface MarksHost {
  refresh(): void;
  workspaces(): readonly MarkedWorkspace[];
  /** Which workspaces there are cannot be read: any folder may carry a mark. */
  unread(): boolean;
  changeLists(id: string, change: (pia: PiaAccess) => PiaAccess): void;
  /** The sources that lie in `from` lie in `to` now. */
  sourcesMoved(from: string, to: string): void;
  changed(): void;
  /** Whether a folder stands at `path` under any spelling of its case. */
  folderStands(path: string): boolean;
}

const NOTHING: MarkStep = { done: () => undefined, undone: () => undefined };

/** What one workspace's lists get for a step. */
interface Plan {
  readonly id: string;
  /** Written before the folder moves. */
  readonly on: readonly MarkChange[];
  /** Written once it has. */
  readonly after: readonly MarkChange[];
  /** The rules for the old name, dropped once it has and nothing stands there any more; each with its folder. */
  readonly off: readonly { readonly change: MarkChange; readonly folder: string }[];
}

/** A step with every name of its two ends: a source may reach the folder through a link. */
interface Named {
  readonly step: FolderStep;
  readonly from: readonly string[];
  readonly to: readonly string[];
}

const holds = (workspace: MarkedWorkspace, names: readonly string[]): boolean => names.some((name) => placeOf(workspace.sources, name) !== null);
const sourcesIn = (workspace: MarkedWorkspace, names: readonly string[]): PlacedSource[] => workspace.sources.filter((source) => sourceInside(source, names) !== null);
const sameRule = (a: MarkChange, b: MarkChange): boolean => a.list === b.list && a.key.toLowerCase() === b.key.toLowerCase();

const sourceKeyOf = (rule: Pick<MarkChange, 'list' | 'key'>): string => (rule.list === 'sources' ? rule.key : rule.key.slice(0, rule.key.indexOf('/'))).toLowerCase();

/** The folder a rule names, through its source. */
function folderOf(workspace: MarkedWorkspace, rule: MarkChange): string {
  const source = workspace.sources.find((one) => one.key.toLowerCase() === sourceKeyOf(rule));
  return path.join(source?.path ?? '', rule.list === 'sources' ? '' : rule.key.slice(rule.key.indexOf('/') + 1));
}

/** {@link marksOnto} for every name of the new place, each rule once. */
function onto({ pia, sources }: MarkedWorkspace, arriving: Arriving, names: readonly string[]): MarkChange[] {
  const changes: MarkChange[] = [];
  for (const name of names) {
    const more = marksOnto(applyMarkChanges(pia, changes), sources, arriving, name);
    changes.push(...more.filter((change) => !changes.some((one) => sameRule(one, change))));
  }
  return changes;
}

/** What arrives in one workspace: its own rules, those of a workspace the folder leaves, and what closed the folder where none says it. */
interface Marks {
  readonly own: readonly PlacedMark[];
  readonly others: readonly PlacedMark[];
  readonly around?: PiaAccessState;
}

export class AccessMarks implements FolderMarks {
  constructor(private readonly host: MarksHost) {}

  refresh(): void {
    this.host.refresh();
  }

  follow(step: FolderStep): MarkStep {
    if (!step.folder) {
      return NOTHING; // a rule names a folder
    }
    this.host.refresh();
    if (this.host.unread()) {
      throw new Error('The list of workspaces on this computer cannot be read, so a mark could be lost. Nothing was moved. Repair workspace-config.json, and Drey reads it by itself.');
    }
    const named: Named = { step, from: namesOf(step.from), to: namesOf(step.to) };
    const workspaces = this.host.workspaces();
    const plans = workspaces.map((workspace) => this.planOf(workspace, named, this.arriving(workspace, workspaces, named)));
    const moves = step.copy !== true && workspaces.some((workspace) => sourcesIn(workspace, named.from).length > 0);
    if (!moves && plans.every((plan) => plan.on.length + plan.after.length + plan.off.length === 0)) {
      return NOTHING;
    }
    this.write(plans);
    // Files a failed copy left behind keep their marks; a name that changes only its case is the old one too, so it says nothing.
    const ends = [step.via, ...((step.copy === true || step.via !== undefined) && relativeInside(step.from, step.to) !== '' ? [step.to] : [])];
    const left = (): boolean => ends.some((place) => place !== undefined && fs.existsSync(place));
    return { done: () => this.finish(plans, moves ? named : null), undone: () => (left() ? this.tell() : this.takeBack(plans)) };
  }

  /**
   * The marks that arrive in one workspace: its own, and those of a workspace the folder leaves (nothing there holds
   * the new place), so no mark is lost between two workspaces.
   */
  private arriving(workspace: MarkedWorkspace, all: readonly MarkedWorkspace[], { from, to }: Named): Marks {
    const under = (one: MarkedWorkspace): PlacedMark[] => marksUnder(one.pia, one.sources, from);
    const own = under(workspace);
    const leaving = holds(workspace, to) ? all.filter((other) => other !== workspace && (!holds(workspace, from) || !holds(other, to))) : [];
    const others = leaving.flatMap(under);
    const touched = holds(workspace, from) || own.length > 0 || sourcesIn(workspace, from).length > 0;
    if (workspace.unreadable && (touched || others.length > 0)) {
      throw new Error(`The access lists of the workspace "${workspace.name}" cannot be read, so a mark could be lost. ${workspace.away === true ? 'Connect the drive it lies on, or remove the workspace in Settings' : 'Fix the workspace file first'}; nothing was moved.`);
    }
    const closed = [workspace, ...leaving].flatMap((one) => from.map((name) => closedAround(one.pia, one.sources, name)));
    const around = closed.reduce<PiaAccessState | undefined>((strict, state) => (strict === undefined ? state : strictestPia(strict, state)), undefined);
    return { own, others, ...(around === undefined ? {} : { around }) };
  }

  private planOf(workspace: MarkedWorkspace, { step, from, to }: Named, arriving: Marks): Plan {
    const { pia } = workspace;
    const { own, others, around } = arriving;
    const at = (marks: readonly PlacedMark[]): MarkChange[] => onto(workspace, { marks, ...(around === undefined ? {} : { around }) }, to);
    const target = at([...own, ...others]);
    const staged = step.via === undefined || own.length === 0 ? [] : onto(workspace, { marks: own }, namesOf(step.via));
    if (step.copy === true) {
      return { id: workspace.id, on: target, after: [], off: [] };
    }
    // A source that lies in the folder goes along and keeps its own rules: what stood in for them until then goes again.
    const along = new Set(sourcesIn(workspace, from).map((source) => source.key.toLowerCase()));
    const staying = own.filter((mark) => !along.has(sourceKeyOf(mark)));
    const kept = at([...staying, ...others]);
    const standIns = target
      .map((change): MarkChange => ({ ...change, was: change.now, now: (kept.find((one) => sameRule(one, change)) ?? { now: change.was }).now }))
      .filter((change) => change.was !== change.now);
    const unstaged = staged.map((change): MarkChange => ({ ...change, was: change.now, now: change.was }));
    const off = marksOff(staying, kept).map((change) => ({ change, folder: folderOf(workspace, change) }));
    return { id: workspace.id, on: [...target, ...staged], after: [...standIns, ...unstaged], off };
  }

  private write(plans: readonly Plan[]): void {
    const written: Plan[] = [];
    try {
      for (const plan of plans.filter((one) => one.on.length > 0)) {
        this.host.changeLists(plan.id, (pia) => applyMarkChanges(pia, plan.on));
        written.push(plan);
      }
    } catch (error) {
      this.takeBack(written);
      throw error;
    }
  }

  private finish(plans: readonly Plan[], moved: Named | null): void {
    moved?.from.forEach((name, at) => this.quietly(() => this.host.sourcesMoved(name, path.resolve(moved.to[at] ?? moved.to[0]!))));
    for (const plan of plans) {
      this.quietly(() => {
        // Where the disk tells cases apart, a neighbour may stand under the same rule: it keeps it.
        const after = [...plan.after, ...plan.off.filter(({ folder }) => !this.host.folderStands(folder)).map(({ change }) => change)];
        if (after.length > 0) {
          this.host.changeLists(plan.id, (pia) => applyMarkChanges(pia, after));
        }
      });
    }
    this.tell();
  }

  private takeBack(plans: readonly Plan[]): void {
    for (const plan of plans.filter((one) => one.on.length > 0)) {
      this.quietly(() => this.host.changeLists(plan.id, (pia) => applyMarkChanges(pia, plan.on, 'was')));
    }
    this.tell();
  }

  /** The change on disk has ended by now: whoever listens cannot make it look failed. */
  private tell(): void {
    this.quietly(() => this.host.changed());
  }

  /** The folder has moved already: a rule too many stays, closes its path, and the access card shows it as missing. */
  private quietly(change: () => void): void {
    try {
      change();
    } catch (error) {
      console.warn(`[drey] an access list was not tidied after a move: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
