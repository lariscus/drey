import type { ComparedTrees, ShapeChange } from '../../../packages/code-facts/src';
import type { BuiltItem, BuiltKind, BuiltStanding } from './built-change';
import type { BuiltNames, Meant } from './built-names';
import type { ExportedName } from '../code-facts';
import { hasEnded, isIn, isUnknownId, memberOf, ownerOf, type PlannedChange, type PlannedComponent, type PlannedDecision, type PlannedEdge, type PlannedItem } from '../planned-change';

export const numberIn = (name: string): number => Number(/\d+/.exec(name)?.[0] ?? Number.NaN);
const nameOf = (file: string): string => file.slice(file.lastIndexOf('/') + 1);
const filesOf = (names: readonly { readonly file: string }[]): string => [...new Set(names.map(({ file }) => file))].join(', ');

type Answer = readonly [standing: BuiltStanding, seen?: string];
const CONFIRMED: Answer = ['as_confirmed'];
const AN_ID: Answer = ['not_proven', 'The id of a channel or a command is not among the exported names.'];
const NOT_WRITTEN_OUT: Answer = ['not_proven', 'It takes members over that are not listed.'];
const WAS_THERE: Answer = ['not_proven', 'It was there before the change.'];
const NEVER_THERE: Answer = ['not_proven', 'It was not there before the change either.'];
const several = (name: string, names: readonly ExportedName[]): Answer => ['not_proven', `Several files export ${name}: ${filesOf(names)}.`];
const notRead = (files: readonly string[]): Answer => ['not_proven', `These files were not read: ${files.join(', ')}.`];

/**
 * Holds each line of a plan against the code as it was built. A line is as confirmed only when the change proves it: that
 * the code looks right afterwards is no proof, for it may have done so before.
 */
export class BuiltPlan {
  constructor(
    private readonly plan: PlannedChange,
    private readonly compared: ComparedTrees,
    private readonly names: BuiltNames,
  ) {}

  items(): readonly BuiltItem[] {
    const { newComponents, newMembers, edges, changed, gone, decisions } = this.plan;
    const about = (kind: BuiltKind, answer: (one: PlannedItem) => Answer) => (one: PlannedItem) =>
      item(kind, { name: one.target, label: this.labelOf(one), place: one.file === '' ? filesOf(this.names.meantBy(one).names) : one.file, planned: one.text, line: one.line }, this.isIdOnly(one) ? AN_ID : answer(one));
    return [
      ...newComponents.map((one) => item('new', { name: one.name, place: one.folder, planned: one.decides, line: one.line }, this.component(one))),
      ...newMembers.map(about('new', (one) => this.newMember(one))),
      ...edges.map((one) => this.edgeItem(one)),
      ...changed.map(about('change', (one) => this.change(one))),
      ...gone.map(about('gone', (one) => this.gone(one))),
      ...decisions.filter(({ stance }) => stance !== 'fits').map((one) => item('decision', { name: one.id, place: '', planned: one.text, line: one.line }, this.decision(one))),
    ].sort((a, b) => a.line - b.line);
  }

  private edgeItem(edge: PlannedEdge): BuiltItem {
    const { user, used } = this.names.endsOf(edge);
    const label = `${this.names.calledIn({ target: edge.from, names: user.names })} -> ${this.names.calledIn({ target: edge.to, names: used.names })}`;
    return item('edge', { name: `${edge.from} -> ${edge.to}`, label, place: filesOf(user.names), planned: edge.member, line: edge.line }, this.edge(edge));
  }

  /** What is gone is called as it was. */
  private labelOf(one: PlannedItem): string {
    const { names } = this.names.meantBy(one);
    const before = this.names.before(ownerOf(one.target)).filter(({ file }) => one.file === '' || isIn(file, one.file));
    return this.names.calledIn({ target: one.target, names: names.length > 0 ? names : before });
  }

  private component({ name, folder }: PlannedComponent): Answer {
    const there = this.names.meantBy({ target: name, file: folder }).names;
    const here = there.filter(({ file }) => isIn(file, folder));
    if (here.length === 0) {
      const unread = this.names.unreadAt(folder, name);
      return unread.length > 0 ? notRead(unread) : ['missing', there.length === 0 ? '' : `It stands in ${filesOf(there)}.`];
    }
    if (here.some((one) => this.names.isAdded(one))) {
      return CONFIRMED;
    }
    const before = this.names.before(name);
    if (before.some(({ file }) => isIn(file, folder))) {
      return WAS_THERE;
    }
    return this.plan.gone.some(({ target }) => target === name) ? CONFIRMED : ['not_proven', `It is no new one: it stood in ${filesOf(before)}.`];
  }

  /** The one name a line is about, or the answer when there is none or nobody can tell. */
  private oneOf(target: string, { names, place }: Meant): ExportedName | Answer {
    if (names.length === 0) {
      const unread = this.names.unreadAt(place, ownerOf(target));
      return unread.length > 0 ? notRead(unread) : ['missing', `There is no ${ownerOf(target)}${place === '' ? '' : ` in ${place}`}.`];
    }
    return names.length === 1 ? names[0]! : several(ownerOf(target), names);
  }

  private newMember(one: PlannedItem): Answer {
    const member = memberOf(one.target) ?? '';
    const owner = this.oneOf(one.target, this.names.meantBy(one));
    if (!isName(owner)) {
      return owner;
    }
    if (owner.members.includes(member)) {
      return this.names.isAdded(owner) || this.names.shapeOf(owner)?.added.includes(member) === true ? CONFIRMED : WAS_THERE;
    }
    if (owner.hidden?.includes(member) === true) {
      return ['missing', 'It is there, but nobody outside can use it.'];
    }
    return owner.isOpen === true ? NOT_WRITTEN_OUT : ['missing'];
  }

  private edge(edge: PlannedEdge): Answer {
    const { from, to, member } = edge;
    const ends = this.names.endsOf(edge);
    const [user, used] = [this.oneOf(from, ends.user), this.oneOf(to, ends.used)];
    if (!isName(user)) {
      return user;
    }
    if (!isName(used)) {
      return used;
    }
    if (this.uses(user, used, member)) {
      return this.usedBefore(user, used, member) ? WAS_THERE : CONFIRMED;
    }
    if (member !== '' && !used.members.includes(member) && used.isOpen !== true && this.besideIn(used, member, false) === undefined) {
      return ['missing', `${this.names.called(used)} has no ${member}.`];
    }
    return ['not_proven', this.whyNot(user, used, member)];
  }

  /** One that is handed over while the program runs, or only called through an interface, leaves no use in the code. */
  private whyNot(user: ExportedName, used: ExportedName, member: string): string {
    const [a, b] = [this.names.called(user), this.names.called(used)];
    const others = this.otherCallers(user, used, member);
    if (others !== null) {
      return `${user.file} uses ${b}, but ${others.length === 0 ? `nothing says that ${a} does it` : `in ${others.join(', ')} and not in ${a}`}.`;
    }
    // The member can be a part of what a function takes: who calls it is known, what it is given is not.
    if (used.isFunction === true && member !== '' && member !== used.name && this.uses(user, used, used.name)) {
      return `${a} calls ${b}${this.usedBefore(user, used, used.name) ? ', as it did before the change' : ''}. Whether it hands over ${member} was not checked.`;
    }
    return this.uses(user, used, '') ? `${a} uses ${b}, but no call of ${member} was found.` : `No use of ${b} was found in ${user.file}.`;
  }

  private usedBefore(user: ExportedName, used: ExportedName, member: string): boolean {
    return this.names.asBefore(user).some((a) => this.names.asBefore(used).some((b) => this.uses(a, b, member, true)));
  }

  /** Whether the user itself does it. Before the change (`was`), a call nobody can tell the caller of counts as one of it. */
  private uses(user: ExportedName, used: ExportedName, member: string, was = false): boolean {
    if (member === '') {
      return used.users.includes(user.file) && (was || this.otherCallers(user, used, member) === null);
    }
    return this.callsIn(user.file, used, member, was).some((caller) => caller === undefined || caller === user.name || (was && caller === null));
  }

  /** Who calls it in the file of the user, when that is not the user: none = nobody can tell. null = the user does it, or nobody there does. */
  private otherCallers(user: ExportedName, used: ExportedName, member: string): readonly string[] | null {
    const callers = member === '' ? Object.keys(used.callers ?? {}).flatMap((one) => callersIn(user.file, used, one)) : this.callsIn(user.file, used, member, false);
    return callers.length === 0 || callers.some((caller) => caller === undefined || caller === user.name) ? null : callers.includes(null) ? [] : callers.filter((caller) => typeof caller === 'string');
  }

  /** What stands beside the component in its file belongs to it too: a type and the functions that work with it. */
  private callsIn(file: string, used: ExportedName, member: string, was: boolean): readonly Caller[] {
    const beside = used.members.includes(member) ? undefined : this.besideIn(used, member, was);
    return [...callersIn(file, used, member), ...(beside === undefined ? [] : [...callersIn(file, beside, '()'), ...callersIn(file, beside, 'constructor()')])];
  }

  /** The component itself, or another name its file exports. */
  private besideIn(used: ExportedName, name: string, was: boolean): ExportedName | undefined {
    return name === used.name ? used : (was ? this.names.before(name) : this.names.now(name)).find(({ file }) => file === used.file);
  }

  private change(one: PlannedItem): Answer {
    const member = memberOf(one.target);
    const owner = this.oneOf(one.target, this.names.meantBy(one));
    if (!isName(owner)) {
      return owner;
    }
    const shape = this.names.shapeOf(owner);
    if (member !== null && shape?.removed.includes(member) === true) {
      return ['missing', `${member} is gone.`];
    }
    if (shape !== undefined && (member === null || membersOf(shape).includes(member))) {
      return CONFIRMED;
    }
    if (member !== null && ![...owner.members, ...(owner.hidden ?? [])].includes(member) && owner.isOpen !== true) {
      return ['missing', `${owner.name} has no ${member}.`];
    }
    return this.compared.change.files.includes(owner.file)
      ? ['not_proven', `${owner.file} changed, but not what others can use of ${this.labelOf(one)}. Whether it does now what the plan says is for a review to read.`]
      : ['missing', `${owner.file} was not changed.`];
  }

  private gone(one: PlannedItem): Answer {
    const member = memberOf(one.target);
    const whole = this.goneWhole(ownerOf(one.target), one.file);
    if (member === null || whole === CONFIRMED) {
      return whole;
    }
    const owner = this.oneOf(one.target, this.names.meantBy(one));
    if (!isName(owner)) {
      return owner;
    }
    if (owner.members.includes(member)) {
      return ['missing', `It stands in ${owner.file}.`];
    }
    return this.names.shapeOf(owner)?.removed.includes(member) === true ? CONFIRMED : owner.isOpen === true ? NOT_WRITTEN_OUT : NEVER_THERE;
  }

  private goneWhole(name: string, place: string): Answer {
    const all = this.names.before(name);
    const meant = all.filter(({ file }) => place === '' || isIn(file, place));
    if (meant.length === 0) {
      return NEVER_THERE;
    }
    // One that moves stands among what comes as well, and one whose file only got another name is not gone.
    const comes = this.plan.newComponents.filter((one) => one.name === name);
    const isAnother = ({ file }: ExportedName): boolean => all.some((one) => one.file === file && !meant.includes(one));
    const stays = this.names.now(name).filter((one) => !isAnother(one) && !comes.some(({ folder }) => isIn(one.file, folder)));
    if (stays.length === 0) {
      const unread = this.names.unreadAt(place, name);
      return unread.length > 0 ? notRead(unread) : CONFIRMED;
    }
    return stays.length < meant.length ? several(name, meant) : ['missing', `It stands in ${filesOf(stays)}.`];
  }

  private decision({ id, stance, line }: PlannedDecision): Answer {
    const { decisions } = this.compared.change;
    const records = decisions.filter(({ what }) => what === 'new');
    const replaced = this.plan.decisions.filter((one) => one.stance === 'replaced');
    if (stance === 'replaced') {
      const status = decisions.find(({ file, what }) => what === 'status' && numberIn(nameOf(file)) === numberIn(id))?.after;
      return status === undefined ? ['missing', `The status of ${id} is as before.`] : hasEnded(status) ? CONFIRMED : ['missing', `The status of ${id} is ${status}.`];
    }
    // A plan cannot say what a new record will be called, and one that replaces another is new as well.
    const nth = this.plan.decisions.filter((one) => one.stance === 'new').findIndex((one) => one.line === line);
    const file = records[nth + replaced.length]?.file;
    if (file !== undefined) {
      return ['as_confirmed', file];
    }
    return nth < records.length ? ['not_proven', `${filesOf(records)} may be what replaces ${replaced.map((one) => one.id).join(', ')}.`] : ['missing'];
  }

  private isIdOnly({ target }: PlannedItem): boolean {
    return isUnknownId(target, (owner) => this.names.now(owner).length + this.names.before(owner).length > 0);
  }
}

const isName = (one: ExportedName | Answer): one is ExportedName => 'members' in one;
export const membersOf = ({ added, removed, changed }: ShapeChange): readonly string[] => [...added, ...removed, ...changed.map(({ name }) => name)];

/** The exported name that calls; null = one of several in its file, undefined = the facts only know the file. */
type Caller = string | null | undefined;

function callersIn(file: string, { memberUsers = {}, callers }: ExportedName, member: string): readonly Caller[] {
  if (callers === undefined) {
    return Object.hasOwn(memberUsers, member) && memberUsers[member]!.includes(file) ? [undefined] : [];
  }
  return Object.hasOwn(callers, member) ? [...new Set(callers[member]!.filter((one) => one.file === file).map(({ name }) => name))] : [];
}

type About = Pick<BuiltItem, 'name' | 'label' | 'place' | 'planned' | 'line'>;
const item = (kind: BuiltKind, { label, ...about }: About, [standing, seen = '']: Answer): BuiltItem => ({ kind, level: 'stop', ...about, ...(label === undefined || label === about.name ? {} : { label }), standing, seen });
