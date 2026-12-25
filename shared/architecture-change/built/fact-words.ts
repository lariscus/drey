import type { ComparedTrees } from '../../../packages/code-facts/src';
import type { ArchitectureFact, ArchitectureFactId, ChangeLevel } from '../../architecture-levels';
import type { CodeFacts } from '../code-facts';
import type { BuiltItem } from './built-change';
import type { PlanSentences } from './plan-sentences';

/** Their name is one part, or two of them. */
const OF_PARTS: readonly ArchitectureFactId[] = ['new-part', 'part-gone', 'new-region', 'part-edge', 'part-edge-types', 'region-edge', 'helper-edge'];
/** The plan has to name what became different of them, not only the component. */
const OF_SHAPES: readonly ArchitectureFactId[] = ['broken-shared-interface', 'broken-interface', 'grown-interface'];
const BETWEEN = ' > ';

/** Puts a fact that no line of the plan speaks of into the words of the project, and finds where the plan names it all the same. */
export class FactWords {
  constructor(
    private readonly compared: ComparedTrees,
    private readonly head: CodeFacts,
    private readonly plan: PlanSentences | null,
  ) {}

  itemOf(fact: ArchitectureFact, level: ChangeLevel): BuiltItem {
    const { name, file, region, detail } = fact;
    const label = OF_PARTS.includes(fact.fact) ? name.split(BETWEEN).map((part) => this.calledNow(part)).join(BETWEEN) : name;
    const mentioned = this.plan === null ? null : this.sentenceOn(fact, this.plan);
    return {
      kind: fact.fact, level, name, ...(label === name ? {} : { label }), place: file ?? (region === '' ? detail : region), planned: '',
      standing: 'not_planned', seen: file === detail ? '' : detail, ...(mentioned === null ? {} : { mentioned }), line: 0,
    };
  }

  /** A region is named by its part and a folder. A part of that very name comes first. */
  private calledNow(place: string): string {
    const { called = {} } = this.compared;
    const part = Object.keys(called).filter((one) => place === one || place.startsWith(`${one}/`)).sort((a, b) => b.length - a.length)[0];
    return part === undefined ? place : `${called[part]!}${place.slice(part.length)}`;
  }

  private sentenceOn(fact: ArchitectureFact, plan: PlanSentences): string | null {
    const ends = fact.name.split(BETWEEN);
    if (!OF_PARTS.includes(fact.fact)) {
      return isCodeName(fact.name) ? plan.naming([fact.name], ...(OF_SHAPES.includes(fact.fact) ? [fact.detail.split(', ')] : [])) : null;
    }
    return plan.naming(...ends.map((end, at) => [end, this.calledNow(end), ...(ends.length === 1 ? [] : this.exportedAt(fact, at))]));
  }

  /** The components at one end of a connection. One whose name several files export says nothing. */
  private exportedAt({ uses, detail }: ArchitectureFact, at: number): readonly string[] {
    const files = new Set((uses ?? [detail.replace(/ \[.*$/, '')]).map((use) => use.split(BETWEEN)[at]));
    const { names } = this.head;
    return names.filter(({ name, file }) => files.has(file) && isCodeName(name) && names.every((one) => one.name !== name || one.file === file)).map(({ name }) => name);
  }
}

/** `PickState`, `pickDaily`: no word of a language. */
const isCodeName = (name: string): boolean => /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(name) && /[\p{Ll}\p{N}]\p{Lu}|\p{Lu}{2}\p{Ll}/u.test(name);
