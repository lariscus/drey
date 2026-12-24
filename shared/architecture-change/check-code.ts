import type { Affected } from './checked-change';
import type { CodeFacts, ExportedName, KnownDecision } from './code-facts';
import { findingOf, type Finding, type FindingKind, type FindingNames } from './findings';
import { isChannel, memberOf, movedIn, ownerOf, type PlannedChange, type PlannedComponent, type PlannedDecision, type PlannedEdge, type PlannedItem } from './planned-change';
import type { ReadPage } from './weave';

/** A name of the code in a text: it has a small letter before a capital. */
const CODE_NAME = /^[\p{L}_$][\p{L}\p{N}_$]*[\p{Ll}\p{N}]\p{Lu}[\p{L}\p{N}_$]*$/u;
const numberOf = (id: string): number => Number(/\d+$/.exec(id)?.[0] ?? Number.NaN);
const found = (kind: FindingKind, line: number, names: FindingNames): readonly Finding[] => [findingOf(kind, line, names)];

/** Holds the lines of a change against the facts of the code. */
export class CodeCheck {
  private readonly byName = new Map<string, ExportedName[]>();
  private readonly namesOfFile = new Map<string, string[]>();
  private readonly known = new Set<string>();
  private readonly comes: ReadonlySet<string>;
  private readonly moved: ReadonlySet<string>;
  /** The files of the components the plan speaks of. */
  private readonly spokenOf: ReadonlySet<string>;

  constructor(
    private readonly change: PlannedChange,
    private readonly facts: CodeFacts,
  ) {
    for (const one of facts.names) {
      this.byName.set(one.name, [...(this.byName.get(one.name) ?? []), one]);
      this.namesOfFile.set(one.file, [...(this.namesOfFile.get(one.file) ?? []), one.name]);
      [one.name, ...one.members].forEach((name) => this.known.add(name));
    }
    this.comes = new Set(change.newComponents.map(({ name }) => name));
    this.moved = movedIn(change);
    const items = [...change.changed, ...change.gone, ...change.newMembers].flatMap((item) => this.exportsOf(item));
    this.spokenOf = new Set([...items, ...change.edges.flatMap(({ from }) => this.byName.get(from) ?? [])].map(({ file }) => file));
  }

  findings(pageOf: ReadPage): readonly Finding[] {
    const { newComponents, newMembers, edges, changed, gone, decisions } = this.change;
    return [
      ...newComponents.flatMap((one) => this.component(one)),
      ...newMembers.flatMap((one) => this.newMember(one)),
      ...edges.flatMap((one) => this.edge(one)),
      ...changed.flatMap((one) => this.target(one)),
      ...gone.flatMap((one) => [...this.target(one), ...this.stillUsed(one)]),
      ...decisions.flatMap((one) => this.decided(one)),
      ...this.texts(pageOf),
    ];
  }

  /** The files that use what changes or goes and that the plan does not speak of. */
  affected(): readonly Affected[] {
    const { changed, gone } = this.change;
    const found = [...changed, ...gone].flatMap((item) => this.usersOf(item).map((file) => ({ file, names: this.namesOfFile.get(file) ?? [], uses: ownerOf(item.target) })));
    return found.filter(({ file, uses }, i) => found.findIndex((other) => other.file === file && other.uses === uses) === i);
  }

  usersUnknown(): readonly string[] {
    const { changed, gone } = this.change;
    return [...new Set([...changed, ...gone].filter((item) => this.exportsOf(item).length === 0).map(({ target }) => target))];
  }

  decision(id: string): KnownDecision | undefined {
    return this.facts.decisions.find((one) => numberOf(one.id) === numberOf(id));
  }

  private component({ name, folder, line }: PlannedComponent): readonly Finding[] {
    const there = this.byName.get(name) ?? [];
    const isNewFolder = !this.facts.names.some(({ file }) => file === folder || file.startsWith(`${folder}/`));
    return [
      ...(there.length > 0 && !this.moved.has(name) ? found('already_there', line, { name, other: filesOf(there) }) : []),
      ...(isNewFolder ? found('folder_new', line, { name: folder }) : []),
    ];
  }

  private newMember(item: PlannedItem): readonly Finding[] {
    const { target, line } = item;
    const owner = ownerOf(target);
    const there = this.exportsOf(item);
    if (there.length === 0) {
      return this.comes.has(owner) ? [] : found('no_component', line, { name: nameWithFile(item) });
    }
    const having = there.filter(({ members }) => members.includes(memberOf(target) ?? ''));
    return having.length > 0 ? found('already_there', line, { name: target, other: filesOf(having) }) : [];
  }

  private edge({ from, to, member, line }: PlannedEdge): readonly Finding[] {
    const unknown = [from, to].filter((end) => !this.comes.has(end) && !this.byName.has(end));
    if (unknown.length > 0) {
      return unknown.flatMap((name) => found('no_component', line, { name }));
    }
    const target = this.byName.get(to) ?? [];
    const isPlanned = this.comes.has(to) || this.change.newMembers.some((one) => one.target === `${to}.${member}`);
    if (member !== '') {
      return isPlanned || target.some(({ members }) => members.includes(member)) ? [] : found('no_member', line, { name: member, other: to });
    }
    const files = (this.byName.get(from) ?? []).map(({ file }) => file);
    return target.some(({ users }) => files.some((file) => users.includes(file))) ? found('edge_exists', line, { name: from, other: to }) : [];
  }

  /** Whether what changes or goes was found. */
  private target(item: PlannedItem): readonly Finding[] {
    const { target, line } = item;
    if (isChannel(target)) {
      return found('not_checked', line, { name: target });
    }
    const owner = ownerOf(target);
    const there = this.exportsOf(item);
    if (there.length === 0) {
      return found('no_component', line, { name: nameWithFile(item) });
    }
    const name = memberOf(target);
    if (name !== null && !there.some(({ members }) => members.includes(name))) {
      return found('no_member', line, { name, other: owner });
    }
    return there.length > 1 ? found('name_twice', line, { name: owner, other: filesOf(there) }) : [];
  }

  /** Files that only start or pass on export no name a plan could use; they stand among the affected ones. */
  private stillUsed(item: PlannedItem): readonly Finding[] {
    const { target, line } = item;
    const users = memberOf(target) !== null || this.moved.has(target) ? [] : this.usersOf(item).filter((file) => this.namesOfFile.has(file));
    return users.length === 0 ? [] : found('gone_in_use', line, { name: target, other: users.join(', ') });
  }

  private usersOf(item: PlannedItem): readonly string[] {
    const users = this.exportsOf(item).flatMap((one) => one.users);
    return [...new Set(users)].filter((file) => !this.spokenOf.has(file)).sort();
  }

  /** The exported names a line means. */
  private exportsOf({ target, file }: PlannedItem): readonly ExportedName[] {
    const all = isChannel(target) ? [] : (this.byName.get(ownerOf(target)) ?? []);
    return file === '' ? all : all.filter((one) => one.file === file || one.file.startsWith(`${file}/`));
  }

  private decided({ id, stance, line }: PlannedDecision): readonly Finding[] {
    if (stance === 'new') {
      return [];
    }
    const decision = this.decision(id);
    if (decision === undefined) {
      return found('no_decision', line, { name: id });
    }
    return /^accepted\b/i.test(decision.status) ? [] : found('decision_not_accepted', line, { name: id, other: decision.status });
  }

  /** The new texts: names nobody has, a component that goes and is still named, one that comes and is not. */
  private texts(pageOf: ReadPage): readonly Finding[] {
    const { pages, gone, newComponents, edges, newMembers } = this.change;
    const texts = pages.filter(({ text }) => text !== '').map(({ page, text, line }) => ({ page, text, line, names: codeNamesIn(text) }));
    const planned = new Set([...this.comes, ...edges.map(({ member }) => member), ...newMembers.map(({ target }) => memberOf(target) ?? '')]);
    const leaves = gone.filter(({ target }) => memberOf(target) === null && !this.moved.has(target)).map(({ target }) => target);
    return [
      ...texts.flatMap(({ page, line, names }) => {
        const today = pageOf(page);
        const isKnown = (name: string): boolean => planned.has(name) || this.known.has(name) || (typeof today === 'string' && today.includes(name));
        const unknown = [...names].filter((name) => !leaves.includes(name) && !isKnown(name));
        return [
          ...leaves.filter((name) => names.has(name)).flatMap((name) => found('text_names_gone', line, { name })),
          ...(unknown.length === 0 ? [] : found('text_names_unknown', line, { name: unknown.join(', ') })),
        ];
      }),
      ...(texts.length === 0 ? [] : newComponents.filter(({ name }) => !this.moved.has(name) && !texts.some(({ text }) => text.includes(name))).flatMap(({ name, line }) => found('text_without_new', line, { name }))),
    ];
  }
}

const nameWithFile = ({ target, file }: PlannedItem): string => (file === '' ? ownerOf(target) : `${ownerOf(target)} in ${file}`);
const filesOf = (names: readonly ExportedName[]): string => names.map(({ file }) => file).join(', ');

/** The names of the code a text has in backticks: of `SaveQueue.later(tab)` both. */
function codeNamesIn(text: string): ReadonlySet<string> {
  const quoted = [...text.matchAll(/`([^`\n]+)`/g)].map(([, code = '']) => code.replace(/\(.*$/, ''));
  return new Set(quoted.flatMap((code) => code.split('.')).filter((name) => CODE_NAME.test(name)));
}
