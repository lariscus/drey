import type { ComparedTrees, NewDeclaration } from '../../../packages/code-facts/src';
import { architectureFacts, membersText, type ArchitectureFact } from '../../architecture-levels';
import type { BuiltNames } from './built-names';
import { membersOf, numberIn } from './built-plan';
import { hasEnded, isId, isIn, memberOf, ownerOf, type PlannedChange, type PlannedComponent, type PlannedItem } from '../planned-change';

/** Says of a fact of the code how much of it no line of the plan speaks of. In doubt that is all of it. */
export class PlannedFacts {
  /** What the plan has in backticks or in quotation marks, its page texts included. */
  private readonly named: ReadonlySet<string>;
  /** The same without the page texts, which mention much that does not change. */
  private readonly said: ReadonlySet<string>;
  /** The files of the components that a line is about. */
  private readonly files: ReadonlySet<string>;
  /** The new decision records the plan speaks of: one for each `new`, and one that takes the place of each `replaced`. */
  private readonly records: ReadonlySet<string>;

  constructor(
    private readonly plan: PlannedChange,
    private readonly compared: ComparedTrees,
    private readonly names: BuiltNames,
  ) {
    const { why, asks, newComponents, newMembers, changed, gone, decisions, pages } = plan;
    const items = [...newMembers, ...changed, ...gone];
    this.said = quoted([why, ...asks.map(({ sentence }) => sentence), ...newComponents.map(({ decides }) => decides), ...items.map(({ text }) => text), ...decisions.map(({ text }) => text)]);
    this.named = new Set([...this.said, ...quoted(pages.map(({ text }) => text))]);
    this.files = new Set([...newComponents.flatMap((one) => this.placesOf(one)), ...items.flatMap((one) => this.fileOf(one))]);
    this.records = new Set(compared.change.decisions.filter(({ what }) => what === 'new').slice(0, decisions.filter(({ stance }) => stance !== 'fits').length).map(({ file }) => file));
  }

  /** What is left of a fact without what the plan says; null when a line speaks of all of it. */
  unplanned(fact: ArchitectureFact): ArchitectureFact | null {
    if (fact.fact === 'component-cluster') {
      return this.restOfCluster(fact);
    }
    if (this.has(fact)) {
      return null;
    }
    const open = this.openMembers(fact);
    return open.length === 0 ? fact : { ...fact, detail: membersText(fact.name, open) };
  }

  private has(fact: ArchitectureFact): boolean {
    switch (fact.fact) {
      case 'new-interface':
      case 'named-component':
      case 'new-component':
        return this.comes(fact);
      case 'component-gone':
      case 'shared-component-gone':
        return this.goes(fact);
      case 'guard-shape':
        return this.comes(fact) || this.goes(fact) || this.changes(fact) || this.isBesideNew(fact);
      case 'interface-between-parts':
      case 'broken-shared-interface':
      case 'broken-interface':
      case 'grown-interface':
        return this.comes(fact) || this.changes(fact);
      case 'part-edge':
      case 'part-edge-types':
      case 'region-edge':
      case 'helper-edge':
        return this.connects(fact);
      case 'new-part':
      case 'new-region':
        return this.plan.newComponents.some((one) => this.placesOf(one).some((file) => this.liesIn(file, fact)));
      case 'part-gone':
        return this.plan.gone.some(({ target }) => this.compared.change.gone.some(({ name, file }) => name === target && this.liesIn(file, fact)));
      default:
        return this.hasDocument(fact);
    }
  }

  private hasDocument(fact: ArchitectureFact): boolean {
    switch (fact.fact) {
      case 'new-decision':
      case 'decision-only':
      case 'decision-text':
        return this.decides(fact);
      case 'format-place':
      case 'format-key':
      case 'new-package':
      case 'new-dev-package':
        return this.named.has(fact.name);
      case 'format-gone': // a page may still name what goes, for another reason
      case 'package-gone':
        return this.said.has(fact.name);
      case 'fixed-rule':
      case 'lint-rule':
        return this.said.has(fact.region) || this.said.has(fact.name);
      default: // it names only a file: who watches, writes, starts a program, uses the network, or a guard from the inside
        return fact.file !== undefined && this.files.has(fact.file);
    }
  }

  /** Two of one name: the line speaks of the one in its folder, and of the other only when none is there. */
  private comes({ name, file = '' }: Pick<ArchitectureFact, 'name' | 'file'>): boolean {
    return this.names.isAdded({ name, file }) && this.plan.newComponents.some((one) => one.name === name && this.placesOf(one).includes(file));
  }

  /** A planned class only takes itself out of the count: the others are a large block of their own or none. */
  private restOfCluster({ part }: ArchitectureFact): ArchitectureFact | null {
    const { change, places } = this.compared;
    const added = change.added.filter((one: NewDeclaration) => !this.comes(one));
    return architectureFacts({ change: { ...change, added }, places }).find((one) => one.fact === 'component-cluster' && one.part === part) ?? null;
  }

  private goes({ name, file = '' }: ArchitectureFact): boolean {
    return this.compared.change.gone.some((one) => one.name === name && one.file === file) && this.plan.gone.some(({ target, file: place }) => target === name && (place === '' ? this.names.before(name).length === 1 : isIn(file, place)));
  }

  /** A function or an error that comes with a planned component, in the file the change made for it. */
  private isBesideNew({ name, file = '' }: ArchitectureFact): boolean {
    const isNewFile = !this.compared.change.shapes.some((one) => one.file === file) && this.names.isAdded({ name, file });
    return isNewFile && !this.names.hadFile(file) && this.plan.newComponents.some((one) => this.placesOf(one).includes(file) && this.names.isAdded({ name: one.name, file }));
  }

  private changes(fact: ArchitectureFact): boolean {
    const shape = this.names.shapeOf({ name: fact.name, file: fact.file ?? '' });
    // Without a member that is another one, what it is made of changed: that needs a line about the whole of it.
    return shape !== undefined && this.openMembers(fact).length === 0 && (membersOf(shape).length > 0 || this.linesOn(fact).some(({ target }) => memberOf(target) === null));
  }

  /**
   * The members of a changed interface that no line speaks of. A line for the whole component speaks of what grows and of
   * what still fits its users. One that is gone or does not fit them any more has to be named, if a plan can name it.
   */
  private openMembers({ fact, name, file = '' }: ArchitectureFact): readonly string[] {
    const shape = this.names.shapeOf({ name, file });
    if (shape === undefined) {
      return [];
    }
    const own = this.linesOn({ name, file }).map(({ target }) => memberOf(target));
    const broken = [...shape.removed, ...shape.changed.filter(({ compatible }) => !compatible).map((one) => one.name)];
    const members = fact.startsWith('broken') ? broken : membersOf(shape);
    return members.filter((member) => !own.includes(member) && !(own.includes(null) && (!broken.includes(member) || isId(member))));
  }

  private linesOn({ name, file = '' }: Pick<ArchitectureFact, 'name' | 'file'>): readonly PlannedItem[] {
    return [...this.plan.changed, ...this.plan.newMembers, ...this.plan.gone].filter((one) => ownerOf(one.target) === name && this.fileOf(one).includes(file));
  }

  private connects({ uses, detail }: ArchitectureFact): boolean {
    const crossing = new Set(uses ?? [detail.replace(/ \[.*$/, '')]);
    return this.plan.edges.some((edge) => {
      const { user, used } = this.names.endsOf(edge);
      return user.names.length === 1 && used.names.length === 1 && crossing.has(`${user.names[0]!.file} > ${used.names[0]!.file}`);
    });
  }

  private decides({ name, fact, file = '' }: ArchitectureFact): boolean {
    const status = this.compared.change.decisions.find((one) => one.file === file)?.after ?? '';
    return this.records.has(file) || this.plan.decisions.some(({ id, stance }) => numberIn(id) === numberIn(name) && (fact === 'decision-text' || (stance === 'replaced' && hasEnded(status))));
  }

  /** The file of the component a line is about; none when several files have the name and nothing tells which is meant. */
  private fileOf(one: Pick<PlannedItem, 'target' | 'file'>): readonly string[] {
    const { names } = this.names.meantBy(one);
    return names.length === 1 ? [names[0]!.file] : [];
  }

  /** Where a planned new component stands: in its folder or, when none is there, wherever the change put it. */
  private placesOf({ name, folder }: PlannedComponent): readonly string[] {
    return this.names.meantBy({ target: name, file: folder }).names.map(({ file }) => file);
  }

  private liesIn(file: string, { fact, part, region }: ArchitectureFact): boolean {
    const place = Object.hasOwn(this.compared.places, file) ? this.compared.places[file] : undefined;
    return place !== undefined && (fact === 'new-region' ? place.region === region : place.part === part);
  }
}

const QUOTED = /`([^`\n]+)`|"([^"\n]+)"/g;
const quoted = (texts: readonly string[]): ReadonlySet<string> => new Set(texts.flatMap((text) => [...text.matchAll(QUOTED)].map(([, code, words]) => (code ?? words ?? '').trim())));
