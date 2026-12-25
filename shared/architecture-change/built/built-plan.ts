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
      item(kind, { name: one.target, place: one.file === '' ? filesOf(this.names.meantBy(one).names) : one.file, planned: one.text, line: one.line }, this.isIdOnly(one) ? AN_ID : answer(one));
    return [
      ...newComponents.map((one) => item('new', { name: one.name, place: one.folder, planned: one.decides, line: one.line }, this.component(one))),
      ...newMembers.map(about('new', (one) => this.newMember(one))),
      ...edges.map((one) => item('edge', { name: `${one.from} -> ${one.to}`, place: filesOf(this.endOf(one.from).names), planned: one.member, line: one.line }, this.edge(one))),
      ...changed.map(about('change', (one) => this.change(one))),
      ...gone.map(about('gone', (one) => this.gone(one))),
      ...decisions.filter(({ stance }) => stance !== 'fits').map((one) => item('decision', { name: one.id, place: '', planned: one.text, line: one.line }, this.decision(one))),
    ].sort((a, b) => a.line - b.line);
  }

  private endOf(name: string): Meant {
    return this.names.meantBy({ target: name, file: '' });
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

  private edge({ from, to, member }: PlannedEdge): Answer {
    const [user, used] = [this.oneOf(from, this.endOf(from)), this.oneOf(to, this.endOf(to))];
    if (!isName(user)) {
      return user;
    }
    if (!isName(used)) {
      return used;
    }
    if (uses(user, used, member)) {
      const isOld = this.names.asBefore(user).some((a) => this.names.asBefore(used).some((b) => uses(a, b, member)));
      return isOld ? WAS_THERE : CONFIRMED;
    }
    if (member !== '' && !used.members.includes(member) && used.isOpen !== true) {
      return ['missing', `${to} has no ${member}.`];
    }
    // One that is handed over while the program runs, or only called through an interface, leaves no use in the code.
    return ['not_proven', uses(user, used, '') ? `${from} uses ${to}, but no call of ${member} was found.` : `No use of ${to} was found in ${user.file}.`];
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
      ? ['not_proven', `${owner.file} changed, but not what ${one.target} offers to others.`]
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

function uses(user: ExportedName, { users, memberUsers = {} }: ExportedName, member: string): boolean {
  const files = member === '' ? users : Object.hasOwn(memberUsers, member) ? memberUsers[member]! : [];
  return files.includes(user.file);
}

type About = Pick<BuiltItem, 'name' | 'place' | 'planned' | 'line'>;
const item = (kind: BuiltKind, about: About, [standing, seen = '']: Answer): BuiltItem => ({ kind, level: 'stop', ...about, standing, seen });
