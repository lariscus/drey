import type { ComparedTrees, ShapeChange } from '../../../packages/code-facts/src';
import type { CodeFacts, ExportedName } from '../code-facts';
import { isIn, memberOf, ownerOf, type PlannedChange, type PlannedEdge, type PlannedItem } from '../planned-change';

/** What a name of the plan means in the code after building. */
export interface Meant {
  /** Several = nothing tells which one; none = the one that is meant is not there. */
  readonly names: readonly ExportedName[];
  readonly place: string;
}

type Names = ReadonlyMap<string, readonly ExportedName[]>;

function namesIn({ names }: CodeFacts): Names {
  const byName = new Map<string, ExportedName[]>();
  names.forEach((one) => byName.set(one.name, [...(byName.get(one.name) ?? []), one]));
  return byName;
}

/** Finds the components of a plan before and after the change, and never takes another one of the same name for it. */
export class BuiltNames {
  private readonly base: Names;
  private readonly head: Names;

  constructor(
    private readonly plan: PlannedChange,
    private readonly compared: ComparedTrees,
    base: CodeFacts,
    private readonly after: CodeFacts,
  ) {
    [this.base, this.head] = [namesIn(base), namesIn(after)];
  }

  before(name: string): readonly ExportedName[] {
    return this.base.get(name) ?? [];
  }

  now(name: string): readonly ExportedName[] {
    return this.head.get(name) ?? [];
  }

  /** What a line is about. Without a path of its own it is the one another line of the plan gives a place. */
  meantBy({ target, file }: Pick<PlannedItem, 'target' | 'file'>): Meant {
    const name = ownerOf(target);
    const places = file === '' ? this.placesOf(name) : [file];
    if (places.length > 1) {
      const names = places.flatMap((one) => this.meantBy({ target, file: one }).names);
      return { place: '', names: [...new Set(names)] };
    }
    const [place = ''] = places;
    const [before, all] = [this.before(name), this.now(name)];
    const went = this.compared.change.gone.filter((one) => one.name === name);
    if (place === '') {
      return { place, names: before.length > 1 && all.length === 1 ? [...all, ...before.filter((one) => one.file !== all[0]!.file)] : all };
    }
    const here = all.filter((one) => isIn(one.file, place));
    if (here.length > 0 || went.some((one) => isIn(one.file, place))) {
      return { place, names: here };
    }
    // Files are renamed while building. One that stood at its place before is another component.
    return { place, names: all.filter((one) => !this.wasAt(one)) };
  }

  /** The ends of a connection. Where the lines of the plan speak of several with the name of the user, it is the one that uses the other end. */
  endsOf({ from, to, fromFile = '', toFile = '' }: PlannedEdge): { readonly user: Meant; readonly used: Meant } {
    const [user, used] = [this.meantBy({ target: from, file: fromFile }), this.meantBy({ target: to, file: toFile })];
    const using = this.placesOf(from).length > 1 ? user.names.filter(({ file }) => used.names.some(({ users }) => users.includes(file))) : [];
    return { user: using.length === 1 ? { ...user, names: using } : user, used };
  }

  /** What to call a component: as the project calls its part, where several files export the name. */
  called({ name, file, part }: ExportedName): string {
    const others = [...this.before(name), ...this.now(name)].filter((one) => one.file !== file);
    return others.length === 0 ? name : part === undefined || others.some((one) => one.part === part) ? `${name} in ${file}` : part;
  }

  /** The same for what a line is about; as the line has it when nothing tells what is meant. */
  calledIn({ target, names }: { readonly target: string; readonly names: readonly ExportedName[] }): string {
    const member = memberOf(target);
    const own = names.length === 1 ? this.called(names[0]!) : null;
    return own === null || own === ownerOf(target) ? target : member === null ? own : `${own}: ${member}`;
  }

  shapeOf({ name, file }: Pick<ExportedName, 'name' | 'file'>): ShapeChange | undefined {
    return this.compared.change.shapes.find((shape) => shape.name === name && shape.file === file);
  }

  /** The change brought it. */
  isAdded({ name, file }: Pick<ExportedName, 'name' | 'file'>): boolean {
    return this.compared.change.added.some((one) => one.name === name && one.file === file);
  }

  wasAt({ name, file }: Pick<ExportedName, 'name' | 'file'>): boolean {
    return this.before(name).some((one) => one.file === file);
  }

  hadFile(file: string): boolean {
    return [...this.base.values()].some((names) => names.some((one) => one.file === file));
  }

  /** The same component before the change, also where its file had another name; none when the change brought it. */
  asBefore(own: ExportedName): readonly ExportedName[] {
    if (this.isAdded(own)) {
      return [];
    }
    const same = this.before(own.name).filter(({ file }) => file === own.file);
    return same.length > 0 ? same : this.before(own.name).filter(({ name, file }) => !this.now(name).some((one) => one.file === file));
  }

  /** Files at a place, or where the name stood before, that nobody read. */
  unreadAt(place: string, name: string): readonly string[] {
    const places = place === '' ? this.before(name).map(({ file }) => file) : [place];
    const files = [...this.compared.change.unread.files, ...this.after.leftOut.filter((text) => !text.includes(' > '))];
    return [...new Set(files)].filter((file) => places.some((one) => isIn(file.split('::')[0]!, one)));
  }

  /** Where the lines of the plan say that it stands. */
  private placesOf(name: string): readonly string[] {
    const { newComponents, newMembers, changed, gone } = this.plan;
    const comes = newComponents.find((one) => one.name === name)?.folder;
    const given = [...changed, ...newMembers, ...gone].filter((one) => ownerOf(one.target) === name && one.file !== '').map(({ file }) => file);
    return comes === undefined ? [...new Set(given)] : [comes];
  }
}
