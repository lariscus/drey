import { textsOnPage } from '../page-sentences';
import type { PlannedChange } from '../planned-change';

/** A sentence ends and another begins. */
const BETWEEN = /(?<=[\p{L}\p{N}`)"'][.!?]["')]?)\s+(?=["'(`]?\p{Lu})/u;
/** What is longer says too much at once to be shown beside a finding. */
const LONGEST = 400;
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The words as a whole, however they are written: a part is called `shown log` in one place and `Shown log` in another. */
const saying = (name: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}_$])${escaped(name).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}_$])`, 'iu');

/** The sentences of a plan, what asks the owner first. Its diagrams and tables of code hold none. */
export class PlanSentences {
  private readonly all: readonly string[];

  constructor({ asks, why, newComponents, newMembers, changed, gone, decisions, pages }: PlannedChange, planText: string) {
    const lines = [...asks.filter(({ says }) => says === 'missing').map(({ sentence }) => sentence), why, ...newComponents.map(({ decides }) => decides), ...[...newMembers, ...changed, ...gone, ...decisions].map(({ text }) => text)];
    this.all = [...lines, ...pages.flatMap(({ text }) => textsOnPage(text)), ...textsOnPage(planText)].flatMap((text) => text.split(BETWEEN)).map((text) => text.trim()).filter((text) => text !== '' && text.length <= LONGEST);
  }

  /** The first sentence that has one name of each group; null when there is none. */
  naming(...groups: readonly (readonly string[])[]): string | null {
    const wanted = groups.map((names) => names.filter((name) => name !== '').map(saying));
    return this.all.find((sentence) => wanted.every((names) => names.some((name) => name.test(sentence)))) ?? null;
  }
}
