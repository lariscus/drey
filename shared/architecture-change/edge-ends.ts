import type { ExportedName } from './code-facts';
import { findingOf, type Finding } from './findings';
import { isIn, memberOf, ownerOf, type PlannedChange, type PlannedEdge } from './planned-change';

/** So many of the names a part has are told. */
const SHOWN = 6;
type End = readonly [name: string, file: string | undefined];

const filesOf = (names: readonly ExportedName[]): readonly string[] => [...new Set(names.map(({ file }) => file))].sort();
const lineOf = ([from, fromFile]: End, [to, toFile]: End, member: string): string => {
  const said = (name: string, file: string | undefined): string => (file === undefined || file === '' ? name : `${name} in ${file}`);
  return `- edge: ${said(from, fromFile)} -> ${said(to, toFile)}${member === '' ? '' : `: ${member}`}`;
};

/** Which components the ends of a planned connection mean, and the line that says it where a name alone does not. */
export class EdgeEnds {
  constructor(
    private readonly change: PlannedChange,
    private readonly byName: ReadonlyMap<string, readonly ExportedName[]>,
  ) {}

  /** All an end can mean. Without a file of its own it is the one the other lines of the plan are about. */
  meant(name: string, file = ''): readonly ExportedName[] {
    const all = this.byName.get(name) ?? [];
    const places = file === '' ? this.placesOf(name) : [file];
    const own = all.filter((one) => places.some((place) => isIn(one.file, place)));
    return file === '' && own.length === 0 ? all : own;
  }

  /** The finding that an end can mean several files, with the line that would say which. */
  open({ from, fromFile, to, toFile, member, line }: PlannedEdge): readonly Finding[] {
    const [user, used] = [this.several(from, fromFile), this.several(to, toFile)];
    const [twice, files] = user.length > 1 ? [from, user] : [to, used];
    if (files.length < 2) {
      return [];
    }
    // Two of one name that are connected are two files.
    const other = from === to && user.length > 1 ? used.find((file) => file !== user[0]) : used[0];
    const exact = lineOf([from, user.length > 1 ? user[0] : fromFile], [to, used.length > 1 ? other : toFile], member);
    return [findingOf('end_twice', line, { name: twice, other: `${files.join(', ')}. This says it: ${exact}` })];
  }

  /** What a line that cannot be read should look like, as far as the code tells what it means; null = it does not. */
  readable(value: string): string | null {
    const [left = '', right, ...more] = value.replaceAll('`', '').split('->');
    if (right === undefined || more.length > 0) {
      return null;
    }
    const [, end = '', said = ''] = /^([^:]*)(?::\s*(.*))?$/s.exec(right.trim()) ?? [];
    const [users, targets] = [this.saidBy(left), this.saidBy(end)];
    const user = users[0];
    const used = targets.find((one) => one !== user);
    if (user === undefined || used === undefined) {
      return null;
    }
    const several = ([[left, users], [end, targets]] as const).filter(([, names]) => names.length > 1 && !names.some((one) => this.isSpokenOf(one)));
    const member = used.members.includes(said) || said === used.name ? said : '';
    const twice = [...new Set([user.name, used.name])].map((name) => [name, filesOf(this.byName.get(name) ?? [])] as const).filter(([, files]) => files.length > 1);
    const place = ({ name, file }: ExportedName): End => [name, twice.some(([one]) => one === name) ? file : undefined];
    return [
      lineOf(place(user), place(used), member),
      ...twice.map(([name, files]) => `Several files export ${name}: ${files.join(', ')}`),
      ...several.map(([text, names]) => `${text.trim()} can also mean ${names.slice(1, SHOWN).map(({ name }) => name).join(', ')}`),
    ].join('. ');
  }

  private several(name: string, file: string | undefined): readonly string[] {
    return filesOf(this.meant(name, file));
  }

  /** A component by its name and its file, or what a part of the project exports, by the name of the part. */
  private saidBy(text: string): readonly ExportedName[] {
    const [, name = '', file = ''] = /^(.*?)(?:\s+in\s+(\S+))?$/s.exec(text.trim()) ?? [];
    const own = this.meant(ownerOf(name), file);
    const inPart = [...this.byName.values()].flat().filter(({ part }) => part?.toLowerCase() === text.trim().toLowerCase());
    return own.length > 0 ? own : inPart.sort((a, b) => Number(this.isSpokenOf(b)) - Number(this.isSpokenOf(a)));
  }

  private isSpokenOf({ name, file }: ExportedName): boolean {
    return [...this.change.changed, ...this.change.newMembers].some((one) => ownerOf(one.target) === name && (one.file === '' || isIn(file, one.file)));
  }

  private placesOf(name: string): readonly string[] {
    const { changed, newMembers, gone } = this.change;
    return [...changed, ...newMembers, ...gone].filter(({ target, file }) => file !== '' && ownerOf(target) === name && (memberOf(target) !== null || !gone.some((one) => one.target === target && one.file === file))).map(({ file }) => file);
  }
}
