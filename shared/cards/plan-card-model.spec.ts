import { describe, expect, it } from 'vitest';
import { i18n } from '../i18n';
import { chipOf, hasReasoning, nowOf, orderedParts, planCountsOf, planHeadOf, planStageOf, type PlanCardPart, type PlanCardView } from './plan-card-model';

/** req-896: the one plan card's rules. */
const part = (key: string, title: string, over: Partial<PlanCardPart> = {}): PlanCardPart => ({ key, title, state: 'proposed', profile: 'Build', cls: 'light', ...over });

const proposed: PlanCardView = {
  id: 'T-30',
  parts: [part('0', 'Scaffold: repository, solution and raster model'), part('1', 'Placement engine', { cls: 'standard' }), part('2', 'Layout store and editor')],
};

const running: PlanCardView = {
  id: 'T-30',
  parts: [
    part('0', 'Scaffold: repository, solution and raster model', { state: 'running', live: true, now: 'Running · step 2 of 3' }),
    part('1', 'Placement engine', { state: 'needs-you', now: 'Waits for your answer: several windows' }),
    part('2', 'Layout store and editor', { state: 'waiting', after: ['Placement engine'] }),
  ],
};

const done: PlanCardView = { id: 'T-30', parts: proposed.parts.map((p) => ({ ...p, state: 'done' as const })) };

const headOf = (view: PlanCardView): string => {
  const head = planHeadOf(view);
  return i18n.t(head.key, head.params);
};

describe('the plan card model (req-896)', () => {
  it('has three stages: proposed while any part is, done once every part is merged or dropped, else running', () => {
    expect(planStageOf(proposed)).toBe('proposed');
    expect(planStageOf(running)).toBe('running');
    expect(planStageOf(done)).toBe('done');
    expect(planStageOf({ id: 'T-1', parts: [part('0', 'A', { state: 'done' }), part('1', 'B', { state: 'dropped' })] })).toBe('done');
    expect(planStageOf({ id: 'T-1', parts: [] })).toBe('running');
  });

  it('heads each stage with the board\'s words', () => {
    expect(headOf(proposed)).toBe('3 parts proposed');
    expect(headOf(running)).toBe('3 parts · 1 running · 1 needs you');
    expect(headOf(done)).toBe('3 parts · all merged');
    expect(headOf({ id: 'T-1', parts: [part('0', 'A')] })).toBe('1 part proposed');
    const partial: PlanCardView = { id: 'T-30', parts: [{ ...running.parts[0]! }, proposed.parts[1]!, proposed.parts[2]!] };
    expect(planCountsOf(partial)).toEqual({ n: 3, proposed: 2, accepted: 1, running: 1, needs: 0, done: 0 });
    expect(headOf(partial)).toBe('1 of 3 accepted · 1 running · 2 proposed');
  });

  it('orders the accepted parts above the proposed ones, each in the plan\'s order', () => {
    const view: PlanCardView = { id: 'T-1', parts: [part('0', 'A'), part('1', 'B', { state: 'running' }), part('2', 'C'), part('3', 'D', { state: 'done' })] };
    expect(orderedParts(view).map((p) => p.key)).toEqual(['1', '3', '0', '2']);
  });

  it('the chip names the profile and the class; nothing named is no chip', () => {
    expect(chipOf(proposed.parts[1]!)).toBe('Build · standard');
    expect(chipOf({ key: '0', title: 'A', state: 'proposed', cls: 'light' })).toBe('light');
    expect(chipOf({ key: '0', title: 'A', state: 'proposed', profile: ' ' })).toBe('');
  });

  it('a part has reasoning when its plan says why, names facts or waits for something', () => {
    expect(hasReasoning(part('0', 'A'))).toBe(false);
    expect(hasReasoning(part('0', 'A', { reason: 'It wraps the Win32 calls.' }))).toBe(true);
    expect(hasReasoning(part('0', 'A', { facts: [{ label: 'Changes', value: 'src/a.ts', mono: true }] }))).toBe(true);
    expect(hasReasoning(part('0', 'A', { after: ['B'] }))).toBe(true);
  });

  it('what happens now: the host\'s words, else what a waiting part waits for, else nothing', () => {
    expect(nowOf(running.parts[0]!)).toEqual({ text: 'Running · step 2 of 3' });
    expect(nowOf(running.parts[2]!)).toEqual({ waitsFor: 'Placement engine' });
    expect(nowOf(part('0', 'A', { after: ['B'] }))).toBeNull();
    expect(nowOf(part('0', 'A', { state: 'waiting' }))).toBeNull();
  });
});
