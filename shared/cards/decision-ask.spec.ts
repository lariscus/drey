import { describe, expect, it } from 'vitest';
import { askFaultsOf, completeAsk, repairText, type AskFaultCode, type DecisionDraft } from './decision-ask';

const COMPLETE: DecisionDraft = {
  title: 'What does the map show while the snow service is down?',
  about: 'Winter mode asks a free weather service how deep the snow is. It was down twice last week, and the map still has to draw every nut.',
  ifNothing: 'Winter mode stays unfinished.',
  question: 'What should the map show as long as it cannot read a snow depth?',
  options: [
    { label: 'The last known depth', reason: 'right far more often than nothing', effort: 'small' },
    { label: 'Every nut as reachable', reason: 'simplest to build' },
  ],
  recommended: 0,
  stakes: { level: 'medium', why: 'two tickets build on it' },
  until: { date: '2026-12-28' },
  show: ['src/snow-source.ts:41'],
};

const codes = (draft: DecisionDraft, facts = {}): AskFaultCode[] => askFaultsOf(draft, facts).map((fault) => fault.code);

describe('the check of a question', () => {
  it('lets a complete one through', () => {
    expect(codes(COMPLETE)).toEqual([]);
    expect(completeAsk(COMPLETE)).toEqual(COMPLETE);
  });

  it('names every fault of an empty one at once', () => {
    expect(codes({})).toEqual(['title_missing', 'about_missing', 'if_nothing_missing', 'question_missing', 'options_few']);
    expect(completeAsk({})).toBeNull();
  });

  it.each<[string, DecisionDraft, AskFaultCode[]]>([
    ['a long title', { title: `${'x'.repeat(80)}?` }, ['title_long']],
    ['a title that asks nothing', { title: 'The snow service' }, ['title_no_question']],
    ['a file in the title', { title: 'What does src/snow-source.ts show?' }, ['title_path']],
    ['a word that only looks like a file', { title: 'Do we use Node.js and/or Deno?' }, []],
    ['a thin about', { about: 'Snow.' }, ['about_short']],
    ['a question without its mark', { question: 'Pick one' }, ['question_no_mark']],
    ['equal options', { options: [{ label: 'Yes', reason: 'it is right' }, { label: 'yes ', reason: 'it is quick' }] }, ['options_same']],
    ['five options', { options: ['a', 'b', 'c', 'd', 'e'].map((label) => ({ label, reason: 'one of five' })) }, ['options_many']],
    ['an unknown effort', { options: [{ label: 'Yes', reason: 'it is right', effort: 'huge' }, { label: 'No', reason: 'it is quick' }] }, ['effort_unknown']],
    ['a recommendation of no option', { recommended: 2 }, ['recommendation_missing']],
    ['unknown stakes', { stakes: { level: 'huge' } }, ['stakes_unknown']],
    ['a day that does not exist', { until: { date: '2026-02-30' } }, ['until_unknown']],
  ])('finds %s', (_name, change, expected) => {
    expect(codes({ ...COMPLETE, ...change })).toEqual(expected);
  });

  it('says which option has no reason', () => {
    const faults = askFaultsOf({ ...COMPLETE, options: [{ label: 'Measured', reason: 'what others will see' }, { label: 'Told' }] });
    expect(faults).toEqual([{ code: 'reason_missing', what: 'Told' }]);
    expect(repairText(faults[0]!)).toBe('An option has no reason. (Told)');
  });

  it('takes ids and unreadable paths from the caller', () => {
    expect(codes({ ...COMPLETE, title: 'Does T-0231 wait?' })).toEqual([]);
    expect(askFaultsOf({ ...COMPLETE, title: 'Does T-0231 wait?' }, { ids: /\bT-\d+\b/ })).toEqual([{ code: 'title_id', what: 'T-0231' }]);
    expect(codes(COMPLETE, { unreadable: ['src/snow-source.ts:41'] })).toEqual(['show_unreadable']);
  });
});
