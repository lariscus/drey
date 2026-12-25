import { TextCheck } from './check-texts';
import type { Affected, UnsureCall } from './checked-change';
import type { CodeFacts, ExportedName, KnownDecision } from './code-facts';
import { EdgeEnds } from './edge-ends';
import { findingOf, type Finding, type FindingKind, type FindingNames } from './findings';
import { hasEnded, isId, isIn, isUnknownId, memberOf, movedIn, ownerOf, type PlannedChange, type PlannedComponent, type PlannedDecision, type PlannedEdge, type PlannedItem } from './planned-change';
import type { ReadPage } from './weave';

/** Stands for the name of a member that is only known at run time. */
const ANY = '*';
/** So many of the things that were not read are named with a line. */
const SHOWN = 3;
/** Before the value of a line about a connection. */
const EDGE = 'edge: ';
const numberOf = (id: string): number => Number(/\d+$/.exec(id)?.[0] ?? Number.NaN);
const found = (kind: FindingKind, line: number, names: FindingNames): readonly Finding[] => [findingOf(kind, line, names)];

function addTo<T>(map: Map<string, T[]>, key: string, value: T): void {
  const own = map.get(key);
  if (own === undefined) {
    map.set(key, [value]);
  } else {
    own.push(value);
  }
}

/** Holds the lines of a change against the facts of the code. */
export class CodeCheck {
  private readonly byName = new Map<string, ExportedName[]>();
  private readonly namesOfFile = new Map<string, string[]>();
  private readonly comes: ReadonlySet<string>;
  private readonly newMembers: ReadonlySet<string>;
  private readonly moved: ReadonlySet<string>;
  /** What the lines under `gone` mean as a whole. */
  private readonly leaves: ReadonlySet<ExportedName>;
  private readonly goneNames: ReadonlySet<string>;
  private readonly goneMembers: ReadonlySet<string>;
  /** The files of the components a line says something about. */
  private readonly settled: ReadonlySet<string>;
  /** Those, and the files of the components that begin to use another one. */
  private readonly spokenOf: ReadonlySet<string>;
  private readonly ends: EdgeEnds;

  constructor(
    private readonly change: PlannedChange,
    private readonly facts: CodeFacts,
  ) {
    for (const one of facts.names) {
      addTo(this.byName, one.name, one);
      addTo(this.namesOfFile, one.file, one.name);
    }
    this.ends = new EdgeEnds(change, this.byName);
    this.comes = new Set(change.newComponents.map(({ name }) => name));
    this.newMembers = new Set(change.newMembers.map(({ target }) => target));
    this.moved = movedIn(change);
    const whole = change.gone.filter(({ target }) => memberOf(target) === null);
    this.leaves = new Set(whole.flatMap((item) => this.exportsOf(item)));
    this.goneNames = new Set(whole.map(({ target }) => target));
    this.goneMembers = new Set(change.gone.filter(({ target }) => memberOf(target) !== null).map(({ target }) => target));
    const items = [...change.changed, ...change.gone, ...change.newMembers].flatMap((item) => this.exportsOf(item));
    this.settled = new Set(items.map(({ file }) => file));
    this.spokenOf = new Set([...this.settled, ...change.edges.flatMap(({ from, fromFile }) => this.ends.meant(from, fromFile)).map(({ file }) => file)]);
  }

  findings(pageOf: ReadPage): readonly Finding[] {
    const { newComponents, newMembers, edges, changed, gone, decisions } = this.change;
    return [
      ...newComponents.flatMap((one) => this.component(one)),
      ...newMembers.flatMap((one) => this.newMember(one)),
      ...edges.flatMap((one) => this.edge(one)),
      ...changed.flatMap((one) => [...this.target(one), ...this.goesToo(one)]),
      ...gone.flatMap((one) => [...this.target(one), ...this.stillUsed(one)]),
      ...decisions.flatMap((one) => this.decided(one)),
      ...new TextCheck(this.change, this.byName, (name) => this.goes(name)).findings(pageOf),
    ];
  }

  /** The files that use what changes or goes and that the plan does not speak of. */
  affected(): readonly Affected[] {
    const { changed, gone } = this.change;
    const all = [
      ...changed.flatMap((item) => this.usersOf(item, this.spokenOf).map((file) => ({ file, item }))),
      ...gone.flatMap((item) => this.usersOf(item, this.settled).map((file) => ({ file, item }))),
    ].map(({ file, item }) => ({ file, names: this.namesOfFile.get(file) ?? [], uses: ownerOf(item.target) }));
    return [...new Map(all.map((one) => [`${one.uses}\n${one.file}`, one])).values()];
  }

  /** The calls nobody could place that have the name of a member that changes. What the plan speaks of is left out. */
  unsure(): readonly UnsureCall[] {
    const { unsure = {} } = this.facts;
    const { changed, gone } = this.change;
    const names = [...changed, ...gone].flatMap((item) => {
      const member = memberOf(item.target);
      const there = this.exportsOf(item);
      return there.length === 0 ? [] : member !== null ? [member, ANY] : [...there.flatMap(({ members }) => members), ANY];
    });
    const calls = [...new Set(names)].flatMap((member) => (Object.hasOwn(unsure, member) ? unsure[member]! : []).map((spot) => ({ ...spot, member })));
    return calls.filter(({ file }) => !this.settled.has(file));
  }

  usersUnknown(): readonly string[] {
    const { changed, gone } = this.change;
    return [...new Set([...changed, ...gone].filter((item) => this.exportsOf(item).length === 0).map(({ target }) => target))];
  }

  decision(id: string): KnownDecision | undefined {
    return this.facts.decisions.find((one) => numberOf(one.id) === numberOf(id));
  }

  private component({ name, folder, line }: PlannedComponent): readonly Finding[] {
    // What the plan takes away does not stand in the way of a new one with the same name.
    const there = (this.byName.get(name) ?? []).filter((one) => !this.leaves.has(one));
    const here = there.filter(({ file }) => isIn(file, folder));
    if (here.length > 0) {
      return found('already_there', line, { name, other: filesOf(here) });
    }
    return [
      ...(there.length > 0 ? found('name_elsewhere', line, { name, other: filesOf(there) }) : []),
      ...(this.facts.names.some(({ file }) => isIn(file, folder)) ? [] : found('folder_new', line, { name: folder })),
      ...this.notAll(line, name),
    ];
  }

  private newMember(item: PlannedItem): readonly Finding[] {
    const { target, line } = item;
    const owner = ownerOf(target);
    if (this.isUnknownId(item)) {
      return found('not_checked', line, { name: target });
    }
    const there = this.exportsOf(item);
    if (there.length === 0) {
      return this.comes.has(owner) ? [] : found('no_component', line, { name: nameWithFile(item) });
    }
    const having = there.filter(({ members }) => members.includes(memberOf(target) ?? ''));
    return having.length > 0 ? found('already_there', line, { name: target, other: filesOf(having) }) : [...this.hiddenIn(there, memberOf(target) ?? '', line), ...this.goesToo(item)];
  }

  /** A line about a connection that cannot be read, with the words that would have said what the code tells it means. */
  withExample(finding: Finding): Finding {
    const { kind, names: { name = '' } } = finding;
    const exact = kind === 'unreadable' && name.startsWith(EDGE) ? this.ends.readable(name.slice(EDGE.length)) : null;
    return exact === null ? finding : { ...finding, names: { name, other: exact } };
  }

  private edge(edge: PlannedEdge): readonly Finding[] {
    const { from, fromFile = '', to, toFile = '', member, line } = edge;
    const unknown = ([[from, fromFile], [to, toFile]] as const).filter(([end, file]) => !this.comes.has(end) && this.ends.meant(end, file).length === 0);
    if (unknown.length > 0) {
      return unknown.flatMap(([target, file]) => found('no_component', line, { name: nameWithFile({ target, file }) }));
    }
    return [...this.ends.open(edge), ...this.connection(edge)];
  }

  private connection({ from, fromFile, to, toFile, member, line }: PlannedEdge): readonly Finding[] {
    const goes = [from, to].find((end) => this.goes(end)) ?? (this.goneMembers.has(`${to}.${member}`) ? `${to}.${member}` : undefined);
    if (goes !== undefined) {
      return found('goes_too', line, { name: goes });
    }
    if (this.comes.has(to) || this.newMembers.has(`${to}.${member}`)) {
      return [];
    }
    const target = this.ends.meant(to, toFile);
    if (member !== '' && !target.some((one) => this.offers(one, member))) {
      const hidden = this.hiddenIn(target, member, line);
      const isSpokenOf = this.change.changed.some((item) => item.target === `${to}.${member}`);
      return hidden.length > 0 && !isSpokenOf ? found('hidden_used', line, { name: member, other: to }) : this.comesWith(target, to) ? found('member_open', line, { name: member, other: to }) : this.noMember(target, member, line);
    }
    if (this.comes.has(from)) {
      return [];
    }
    // The facts know which file uses a component, not which of its names does, nor which member it uses.
    const files = new Set(this.ends.meant(from, fromFile).map(({ file }) => file));
    const using = target.flatMap(({ file, users }) => [file, ...users]).filter((file) => files.has(file));
    if (using.length === 0) {
      return this.notAll(line, `${from} -> ${to}`);
    }
    const isSure = member === '' && target.every(({ file }) => !files.has(file)) && using.some((file) => this.namesOfFile.get(file)?.length === 1);
    return found(isSure ? 'edge_exists' : 'edge_known', line, { name: from, other: to });
  }

  /** A member, a function by its own name, or what stands beside the component in its file and belongs to it. */
  private offers(one: ExportedName, member: string): boolean {
    return one.members.includes(member) || (one.isFunction === true && member === one.name) || this.namesOfFile.get(one.file)?.includes(member) === true;
  }

  /** What a component takes and offers is not all written out, or a line says that it changes: a name can be new with it. */
  private comesWith(target: readonly ExportedName[], name: string): boolean {
    return target.some(({ isOpen }) => isOpen === true) || this.change.changed.some((item) => item.target === name);
  }

  /** Whether nothing with this name is left when the plan is carried out. */
  private goes(name: string): boolean {
    return this.goneNames.has(name) && !this.comes.has(name) && (this.byName.get(name) ?? []).every((one) => this.leaves.has(one));
  }

  private goesToo({ target, line }: PlannedItem): readonly Finding[] {
    const goes = [ownerOf(target), target].find((name) => this.goes(name) || this.goneMembers.has(name));
    return goes === undefined ? [] : found('goes_too', line, { name: goes });
  }

  /** What was not found may stand in what was left out. */
  private notAll(line: number, name: string): readonly Finding[] {
    const { leftOut } = this.facts;
    const more = leftOut.length > SHOWN ? `, and ${leftOut.length - SHOWN} more` : '';
    return leftOut.length === 0 ? [] : found('not_all_read', line, { name, other: `${leftOut.slice(0, SHOWN).join(', ')}${more}` });
  }

  private isUnknownId({ target }: PlannedItem): boolean {
    return isUnknownId(target, (owner) => this.byName.has(owner) || this.comes.has(owner));
  }

  /** Whether what changes or goes was found. */
  private target(item: PlannedItem): readonly Finding[] {
    const { target, line } = item;
    if (this.isUnknownId(item)) {
      return found('not_checked', line, { name: target });
    }
    const owner = ownerOf(target);
    const there = this.exportsOf(item);
    if (there.length === 0) {
      return found('no_component', line, { name: nameWithFile(item) });
    }
    const name = memberOf(target);
    if (name !== null && !there.some(({ members }) => members.includes(name))) {
      return this.noMember(there, name, line);
    }
    return there.length > 1 ? found('name_twice', line, { name: owner, other: filesOf(there) }) : [];
  }

  /** The code has the member, but nobody outside can name it. */
  private hiddenIn(there: readonly ExportedName[], name: string, line: number): readonly Finding[] {
    const having = there.find(({ hidden = [] }) => hidden.includes(name));
    return having === undefined ? [] : found('member_hidden', line, { name, other: having.name });
  }

  private noMember(there: readonly ExportedName[], name: string, line: number): readonly Finding[] {
    const hidden = this.hiddenIn(there, name, line);
    return hidden.length > 0 ? hidden : found('no_member', line, { name, other: there[0]?.name ?? '' });
  }

  /** Files that only start or pass on export no name a plan could use; they stand among the affected ones. */
  private stillUsed(item: PlannedItem): readonly Finding[] {
    const { target, line } = item;
    const member = memberOf(target);
    if (isId(target) || this.moved.has(target) || this.exportsOf(item).length === 0) {
      return [];
    }
    const using = member === null ? this.usersOf(item, this.settled) : this.exportsOf(item).flatMap(({ memberUsers = {} }) => (Object.hasOwn(memberUsers, member) ? memberUsers[member]! : []));
    const users = [...new Set(using)].filter((file) => this.namesOfFile.has(file) && !this.settled.has(file)).sort();
    return users.length === 0 && member !== null ? [] : users.length === 0 ? this.notAll(line, target) : found('gone_in_use', line, { name: target, other: users.join(', ') });
  }

  private usersOf(item: PlannedItem, without: ReadonlySet<string>): readonly string[] {
    const users = this.exportsOf(item).flatMap((one) => one.users);
    return [...new Set(users)].filter((file) => !without.has(file)).sort();
  }

  /** The exported names a line means. */
  private exportsOf({ target, file }: PlannedItem): readonly ExportedName[] {
    const all = isId(target) ? [] : (this.byName.get(ownerOf(target)) ?? []);
    return file === '' ? all : all.filter((one) => isIn(one.file, file));
  }

  private decided({ id, stance, line }: PlannedDecision): readonly Finding[] {
    if (stance === 'new') {
      return [];
    }
    const decision = this.decision(id);
    if (decision === undefined) {
      return found('no_decision', line, { name: id });
    }
    const names = { name: id, other: decision.status };
    if (hasEnded(decision.status)) {
      return found('decision_ended', line, names);
    }
    return /^accepted\b/i.test(decision.status) ? [] : found('decision_not_accepted', line, names);
  }
}

const nameWithFile = ({ target, file }: Pick<PlannedItem, 'target' | 'file'>): string => (file === '' ? ownerOf(target) : `${ownerOf(target)} in ${file}`);
const filesOf = (names: readonly ExportedName[]): string => names.map(({ file }) => file).join(', ');
