/** The document of the sample plugin that takes comments: a planned change of an architecture, and how it is done. */
import type { DocumentThread } from '../../../shared/plugin-api';

export const PLAN_ID = 'saving';
export const PLAN_TITLE = 'Saves wait';

/** The part drawn by the report, and the part drawn by a Markdown view. */
export const REPORT_PART = 'change';
export const STEPS_PART = 'steps';
export const STEPS_HEADING = 'Steps';

export const PAGE_PATH = 'docs/saving.md';
export const PAGE_NOW = '# Saving\n\nOne class writes.\n\nA save is tried once.\n';

export const CHANGE = [
  '# Saves wait',
  '',
  '### Architecture change',
  '',
  '- verdict: changes',
  '- why: A save gives up when the disk is busy, and the words are lost.',
  '- asks: behaviour; false: "A save is tried once." in docs/saving.md',
  '- new: SaveQueue in src/save; decides: when a save is tried again; not: what is written',
  '- change: Saver.save: hands a refused save to the queue',
  '- gone: Saver.retryNow',
  '',
  '<!-- page: docs/saving.md -->',
  '',
  '````markdown',
  PAGE_NOW.replace('A save is tried once.', 'A save that fails is tried again until the disk takes it.'),
  '````',
  '',
  '<!-- end of pages -->',
  '',
].join('\n');

export const STEPS = [
  'The queue comes first, the switch last.',
  '',
  '1. Build `SaveQueue` with its own spec.',
  '2. Let `Saver.save` hand a refused save over.',
  '3. Take `Saver.retryNow` out.',
  '',
  'Nothing is saved twice: the queue holds one entry for each file.',
  '',
].join('\n');

/** What the renderer asks of the main side, which keeps the comments. */
export interface PlanCalls {
  'plan.change': null;
  'plan.threads': { readonly texts: readonly { part: string; heading: string; text: string }[] };
  'plan.add': { readonly part: string; readonly heading: string; readonly quote: string; readonly occurrence?: number; readonly text: string };
  'plan.reply': { readonly thread: string; readonly text: string };
  'plan.resolve': { readonly thread: string; readonly resolved: boolean };
  'plan.remove': { readonly thread: string };
  'plan.send': null;
}

export type PlanThreads = readonly DocumentThread[];
