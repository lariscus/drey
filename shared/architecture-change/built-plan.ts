import type { ComparedTrees, ShapeChange } from '../../packages/code-facts/src';
import type { BuiltItem, BuiltKind, BuiltStanding } from './built-change';
import type { CodeFacts, ExportedName } from './code-facts';
import { isUnknownId, memberOf, ownerOf, type PlannedChange, type PlannedComponent, type PlannedDecision, type PlannedEdge, type PlannedItem } from './planned-change';

export const isIn = (file: string, place: string): boolean => file === place || file.startsWith(`${place}/`);
export const numberIn = (name: string): number => Number(/\d+/.exec(name)?.[0] ?? Number.NaN);
const filesOf = (names: readonly { readonly file: string }[]): string => [...new Set(names.map(({ file }) => file))].join(', ');

type Answer = readonly [standing: BuiltStanding, seen?: string];
const CONFIRMED: Answer = ['as_confirmed'];

/** Holds each line of a plan against the code as it was built. */
export class BuiltPlan {
  private readonly byName = new Map<string, ExportedName[]>();

  constructor(
    private readonly plan: PlannedChange,
    private readonly compared: ComparedTrees,
    head: CodeFacts,
  ) {
    head.names.forEach((one) => this.byName.set(one.name, [...(this.byName.get(one.name) ?? []), one]));
  }

  items(): readonly BuiltItem[] {
    const { newComponents, newMembers, edges, changed, gone, decisions } = this.plan;
    return [
      ...newComponents.map((one) => item('new', { name: one.name, place: one.folder, planned: one.decides, line: one.line }, this.component(one))),
      ...newMembers.map((one) => this.about('new', one, this.newMember(one))),
      ...edges.map((one) => item('edge', { name: `${one.from} -> ${one.to}`, place: filesOf(this.byName.get(one.from) ?? []), planned: one.member, line: one.line }, this.edge(one))),
      ...changed.map((one) => this.about('change', one, this.change(one))),
      ...gone.map((one) => this.about('gone', one, this.gone(one))),
      ...decisions.filter(({ stance }) => stance !== 'fits').map((one) => item('decision', { name: one.id, place: '', planned: one.text, line: one.line }, this.decision(one))),
    ].sort((a, b) => a.line - b.line);
  }

  /**
   * The exported names a line means. A path of the plan may be an old one, as files are renamed while building: then it
   * is every one of that name.
   */
  meantBy({ target, file }: Pick<PlannedItem, 'target' | 'file'>): readonly ExportedName[] {
    const all = this.byName.get(ownerOf(target)) ?? [];
    const here = file === '' ? all : all.filter((one) => isIn(one.file, file));
    return here.length > 0 ? here : all;
  }

  /** Where a new component stands: in its folder, or, when nothing is there, wherever the name is. */
  placesOf({ name, folder }: PlannedComponent): readonly string[] {
    return this.meantBy({ target: name, file: folder }).map(({ file }) => file);
  }

  /** The files of both ends of a planned connection. */
  endsOf({ from, to }: PlannedEdge): readonly [from: readonly string[], to: readonly string[]] {
    const files = (name: string): readonly string[] => (this.byName.get(name) ?? []).map(({ file }) => file);
    return [files(from), files(to)];
  }

  shapeOf({ name, file }: Pick<ExportedName, 'name' | 'file'>): ShapeChange | undefined {
    return this.compared.change.shapes.find((shape) => shape.name === name && shape.file === file);
  }

  private about(kind: BuiltKind, one: PlannedItem, answer: Answer): BuiltItem {
    const place = one.file === '' ? filesOf(this.meantBy(one)) : one.file;
    return item(kind, { name: one.target, place, planned: one.text, line: one.line }, answer);
  }

  private component({ name, folder }: PlannedComponent): Answer {
    const there = this.byName.get(name) ?? [];
    if (there.some(({ file }) => isIn(file, folder))) {
      return CONFIRMED;
    }
    const unread = this.compared.change.unread.files.filter((file) => isIn(file, folder));
    if (unread.length > 0) {
      return ['not_proven', `These files were not read: ${unread.join(', ')}.`];
    }
    return ['missing', there.length === 0 ? '' : `It stands in ${filesOf(there)}.`];
  }

  private newMember(one: PlannedItem): Answer {
    const member = memberOf(one.target) ?? '';
    const [owner, open] = this.oneOf(one, ({ members }) => members.includes(member));
    if (owner === null) {
      return open;
    }
    if (owner.members.includes(member)) {
      return CONFIRMED;
    }
    if (owner.hidden?.includes(member) === true) {
      return ['missing', 'It is there, but nobody outside can use it.'];
    }
    return owner.isOpen === true ? ['not_proven', NOT_WRITTEN_OUT] : ['missing'];
  }

  private edge({ from, to, member }: PlannedEdge): Answer {
    const [users, used] = [this.byName.get(from) ?? [], this.byName.get(to) ?? []];
    const lost = [users.length === 0 ? from : '', used.length === 0 ? to : ''].filter((name) => name !== '');
    if (lost.length > 0) {
      return ['missing', `There is no ${lost.join(' and no ')}.`];
    }
    const files = new Set(users.map(({ file }) => file));
    const isUsedBy = (all: readonly string[] | undefined): boolean => all?.some((file) => files.has(file)) === true;
    const calls = ({ memberUsers = {} }: ExportedName): boolean => Object.hasOwn(memberUsers, member) && isUsedBy(memberUsers[member]);
    if (used.some((one) => (member === '' ? isUsedBy(one.users) : calls(one)))) {
      return CONFIRMED;
    }
    if (member !== '' && used.every((one) => !one.members.includes(member) && one.isOpen !== true)) {
      return ['missing', `${to} has no ${member}.`];
    }
    // One that is handed over while the program runs, or only called through an interface, leaves no use in the code.
    return ['not_proven', used.some(({ users: all }) => isUsedBy(all)) ? `${from} uses ${to}, but no call of ${member} was found.` : `No use of ${to} was found in ${filesOf(users)}.`];
  }

  private change(one: PlannedItem): Answer {
    const member = memberOf(one.target);
    const [owner, open] = this.oneOf(one, (own) => this.shapeOf(own) !== undefined);
    if (owner === null) {
      return open;
    }
    const shape = this.shapeOf(owner);
    if (shape !== undefined && (member === null || membersOf(shape).includes(member))) {
      return CONFIRMED;
    }
    if (member !== null && ![...owner.members, ...(owner.hidden ?? [])].includes(member) && owner.isOpen !== true) {
      return ['missing', `${owner.name} has no ${member}.`];
    }
    return this.compared.change.files.includes(owner.file)
      ? ['not_proven', `${owner.file} changed, but not what ${one.target} offers to others.`]
      : ['missing', `${owner.file} was not changed.`];
  }

  private gone(one: PlannedItem): Answer {
    const member = memberOf(one.target);
    if (this.isIdOnly(one)) {
      return ['not_proven', AN_ID];
    }
    if (member === null) {
      return this.goneWhole(one);
    }
    const owners = this.meantBy(one);
    const having = owners.filter(({ members }) => members.includes(member));
    if (having.length === 0) {
      const went = owners.length === 0 || owners.some((own) => this.shapeOf(own)?.removed.includes(member));
      return went || owners.every(({ isOpen }) => isOpen !== true) ? CONFIRMED : ['not_proven', NOT_WRITTEN_OUT];
    }
    return owners.length === 1 ? ['missing', `It stands in ${filesOf(having)}.`] : ['not_proven', several(one, owners)];
  }

  private goneWhole({ target, file }: PlannedItem): Answer {
    const isMeant = (one: { readonly file: string }): boolean => file === '' || isIn(one.file, file);
    // Another one of that name may stay.
    if (this.compared.change.gone.some((one) => one.name === target && isMeant(one))) {
      return CONFIRMED;
    }
    // One that moves stands among what comes as well, and one whose file only got another name is not gone.
    const comes = this.plan.newComponents.filter(({ name }) => name === target);
    const stays = (this.byName.get(target) ?? []).filter((one) => !comes.some(({ folder }) => isIn(one.file, folder)));
    const hasLeft = stays.length === 0 || (comes.length > 0 && !stays.some(isMeant));
    return hasLeft ? CONFIRMED : ['missing', `It stands in ${filesOf(stays)}.`];
  }

  private decision({ id, stance, line }: PlannedDecision): Answer {
    const { decisions } = this.compared.change;
    if (stance === 'replaced') {
      return decisions.some(({ file, what }) => what === 'status' && numberIn(nameOf(file)) === numberIn(id)) ? CONFIRMED : ['missing', `The status of ${id} is as before.`];
    }
    // A plan cannot say what a new record will be called: the first line takes the first one, and so on.
    const nth = this.plan.decisions.filter((other) => other.stance === 'new').findIndex((other) => other.line === line);
    const file = decisions.filter(({ what }) => what === 'new')[nth]?.file;
    return file === undefined ? ['missing'] : ['as_confirmed', file];
  }

  /** The one name a line is about; where several files have it, the only one that `shows` what the line says. */
  private oneOf(one: PlannedItem, shows: (own: ExportedName) => boolean): readonly [ExportedName, Answer] | readonly [null, Answer] {
    if (this.isIdOnly(one)) {
      return [null, ['not_proven', AN_ID]];
    }
    const all = this.meantBy(one);
    const showing = all.length > 1 ? all.filter(shows) : all;
    if (showing.length === 1) {
      return [showing[0]!, CONFIRMED];
    }
    return [null, all.length === 0 ? ['missing', `There is no ${ownerOf(one.target)}.`] : ['not_proven', several(one, all)]];
  }

  private isIdOnly({ target }: PlannedItem): boolean {
    return isUnknownId(target, (owner) => this.byName.has(owner) || this.compared.change.gone.some(({ name }) => name === owner));
  }
}

const AN_ID = 'The id of a channel or a command is not among the exported names.';
const NOT_WRITTEN_OUT = 'It takes members over that are not listed.';
const several = ({ target }: PlannedItem, names: readonly ExportedName[]): string => `Several files export ${ownerOf(target)}: ${filesOf(names)}.`;
const nameOf = (file: string): string => file.slice(file.lastIndexOf('/') + 1);
export const membersOf = ({ added, removed, changed }: ShapeChange): readonly string[] => [...added, ...removed, ...changed.map(({ name }) => name)];

type About = Pick<BuiltItem, 'name' | 'place' | 'planned' | 'line'>;
const item = (kind: BuiltKind, about: About, [standing, seen = '']: Answer): BuiltItem => ({ kind, level: 'stop', ...about, standing, seen });
