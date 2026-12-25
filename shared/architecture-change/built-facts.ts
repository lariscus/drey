import type { ComparedTrees } from '../../packages/code-facts/src';
import type { ArchitectureFact } from '../architecture-levels';
import { isIn, membersOf, numberIn, type BuiltPlan } from './built-plan';
import { memberOf, ownerOf, type PlannedChange, type PlannedItem } from './planned-change';

/** Says of a fact of the code whether a line of the plan speaks of it. In doubt none does. */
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
    private readonly lines: BuiltPlan,
  ) {
    const { why, asks, newComponents, newMembers, changed, gone, decisions, pages } = plan;
    const items = [...newMembers, ...changed, ...gone];
    this.said = quoted([why, ...asks.map(({ sentence }) => sentence), ...newComponents.map(({ decides }) => decides), ...items.map(({ text }) => text), ...decisions.map(({ text }) => text)]);
    this.named = new Set([...this.said, ...quoted(pages.map(({ text }) => text))]);
    this.files = new Set([...newComponents.flatMap((one) => lines.placesOf(one)), ...items.flatMap((one) => this.fileOf(one))]);
    this.records = new Set(compared.change.decisions.filter(({ what }) => what === 'new').slice(0, decisions.filter(({ stance }) => stance !== 'fits').length).map(({ file }) => file));
  }

  has(fact: ArchitectureFact): boolean {
    switch (fact.fact) {
      case 'named-component':
      case 'new-component':
        return this.comes(fact);
      case 'component-gone':
        return this.plan.gone.some(({ target, file }) => target === fact.name && (file === '' || isIn(fact.file ?? '', file)));
      case 'guard-shape':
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
        return this.plan.newComponents.some((one) => this.lines.placesOf(one).some((file) => this.liesIn(file, fact)));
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
  private comes({ name, file = '' }: ArchitectureFact): boolean {
    return this.plan.newComponents.some((one) => one.name === name && this.lines.placesOf(one).includes(file)) && this.compared.change.added.some((one) => one.name === name && one.file === file);
  }

  /** One line for the whole component, or one for each member that others notice. */
  private changes({ fact, name, file = '' }: ArchitectureFact): boolean {
    const own = [...this.plan.changed, ...this.plan.newMembers, ...this.plan.gone].filter((one) => ownerOf(one.target) === name && this.fileOf(one).includes(file));
    if (own.some(({ target }) => memberOf(target) === null)) {
      return true;
    }
    const shape = this.lines.shapeOf({ name, file });
    const members = shape === undefined ? [] : fact.startsWith('broken') ? [...shape.removed, ...shape.changed.filter(({ compatible }) => !compatible).map((one) => one.name)] : membersOf(shape);
    return members.length > 0 && members.every((member) => own.some(({ target }) => memberOf(target) === member));
  }

  private connects({ uses, detail }: ArchitectureFact): boolean {
    const crossing = new Set(uses ?? [detail.replace(/ \[.*$/, '')]);
    return this.plan.edges.some((edge) => {
      const [from, to] = this.lines.endsOf(edge);
      return from.some((a) => to.some((b) => crossing.has(`${a} > ${b}`)));
    });
  }

  private decides({ name, fact, file = '' }: ArchitectureFact): boolean {
    return this.records.has(file) || this.plan.decisions.some(({ id, stance }) => numberIn(id) === numberIn(name) && (stance === 'replaced' || fact === 'decision-text'));
  }

  /** The file of the component a line is about; none when several files have the name and nothing tells which is meant. */
  private fileOf(one: PlannedItem): readonly string[] {
    const there = this.lines.meantBy(one);
    const meant = there.length > 1 ? there.filter((own) => this.lines.shapeOf(own) !== undefined) : there;
    return meant.length === 1 ? meant.map(({ file }) => file) : [];
  }

  private liesIn(file: string, { fact, name }: ArchitectureFact): boolean {
    const place = Object.hasOwn(this.compared.places, file) ? this.compared.places[file] : undefined;
    return place !== undefined && (fact === 'new-region' ? place.region : place.part) === name;
  }
}

const QUOTED = /`([^`\n]+)`|"([^"\n]+)"/g;
const quoted = (texts: readonly string[]): ReadonlySet<string> => new Set(texts.flatMap((text) => [...text.matchAll(QUOTED)].map(([, code, words]) => (code ?? words ?? '').trim())));
