import { describe, expect, it } from 'vitest';
import { changeOf, MAX_STEPS, openRange, SAME_STEP_MS, shownChange, undoPlace, undoWhole, withWrite, type ChangeStep, type StepWrite } from './steps';

let ids = 0;
const add = (steps: readonly ChangeStep[], write: Partial<StepWrite> & { before: string; after: string }): readonly ChangeStep[] =>
  withWrite(steps, { request: 'r1', origin: 'assistant', at: 1000, ...write }, () => `s${++ids}`);

const whole = (steps: readonly ChangeStep[]) => ({ first: steps[0]!.id, last: steps[steps.length - 1]!.id });

describe('withWrite', () => {
  it('makes one step of all writes of a request', () => {
    const steps = add(add([], { before: 'a\nb\n', after: 'A\nb\n' }), { before: 'A\nb\n', after: 'A\nB\n' });
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ before: 'a\nb\n', after: 'A\nB\n' });
  });

  it('counts what he typed between two writes as his, not as the change', () => {
    const steps = add(add([], { before: 'a\nb\nc\n', after: 'A\nb\nc\n' }), { before: 'A\nb\nmine\n', after: 'A\nB\nmine\n' });
    expect(steps).toHaveLength(1);
    expect(undoWhole('A\nB\nmine\n', steps[0]!)).toEqual({ kind: 'write', text: 'a\nb\nmine\n' });
  });

  it('begins a new step where he wrote over the first write, so his words are in the text before', () => {
    const steps = add(add([], { before: 'a\n', after: 'A\n' }), { before: 'A mine\n', after: 'AA\n' });
    expect(steps).toHaveLength(2);
    expect(steps[1]!.before).toBe('A mine\n');
  });

  it('is a step of its own for another request, and after a long time', () => {
    const one = add([], { before: 'a\n', after: 'b\n' });
    expect(add(one, { request: 'r2', before: 'b\n', after: 'c\n' })).toHaveLength(2);
    expect(add(one, { at: 1000 + SAME_STEP_MS, before: 'b\n', after: 'c\n' })).toHaveLength(2);
  });

  it('makes one step of the two oldest where there are too many, so the first text stays', () => {
    let steps: readonly ChangeStep[] = [];
    for (let i = 0; i < MAX_STEPS + 5; i++) {
      steps = add(steps, { request: `q${i}`, at: 1000 + i, before: `${i}\n`, after: `${i + 1}\n` });
    }
    expect(steps).toHaveLength(MAX_STEPS);
    expect(steps[0]).toMatchObject({ before: '0\n', after: '6\n', at: 1000, lastAt: 1005 });
    expect(new Set(steps.map((step) => step.id)).size).toBe(MAX_STEPS);
    const last = `${MAX_STEPS + 5}\n`;
    expect(undoWhole(last, changeOf(steps, whole(steps))!)).toEqual({ kind: 'write', text: '0\n' });
  });
});

describe('several steps', () => {
  const steps = add(add([], { before: 'a\nb\nc\n', after: 'A\nb\nc\n' }), { request: 'r2', before: 'A\nb\nC mine\n', after: 'A\nB\nC mine\n' });
  const now = 'A\nB\nC mine\n';

  it('takes back the last one alone, and all of them without what he typed in between', () => {
    expect(undoWhole(now, changeOf(steps, { first: steps[1]!.id, last: steps[1]!.id })!)).toEqual({ kind: 'write', text: 'A\nb\nC mine\n' });
    expect(undoWhole(now, changeOf(steps, whole(steps))!)).toEqual({ kind: 'write', text: 'a\nb\nC mine\n' });
  });

  it('takes back an earlier one alone, as the line in the chat does', () => {
    expect(undoWhole(now, changeOf(steps, { first: steps[0]!.id, last: steps[0]!.id })!)).toEqual({ kind: 'write', text: 'a\nB\nC mine\n' });
  });

  it('shows the newest step that is still in the text', () => {
    expect(openRange(steps, now)?.last.id).toBe(steps[1]!.id);
    expect(openRange(steps, 'A\nb\nC mine\n')?.last.id).toBe(steps[0]!.id);
    expect(openRange(steps, 'a\nb\nC mine\n')).toBeNull();
  });

  it('has no change for a step that is gone', () => {
    expect(changeOf(steps, { first: 'x', last: steps[1]!.id })).toBeNull();
  });
});

describe('one place', () => {
  const change = { before: 'one\n\ntwo\n\nthree\n', after: 'ONE\n\ntwo\n\nTHREE\n' };

  it('marks no typing of his and takes back one place alone', () => {
    const now = 'ONE\n\ntwo mine\n\nTHREE\n';
    const { places } = shownChange(change, now);
    expect(places.map((place) => now.slice(place.from, place.to))).toEqual(['ONE', 'THREE']);
    expect(undoPlace(now, change, places[0]!.id)).toEqual({ kind: 'write', text: 'one\n\ntwo mine\n\nTHREE\n' });
  });

  it('asks with both texts where he wrote in the same place, and does what he answers', () => {
    const now = 'ONE mine\n\ntwo\n\nTHREE\n';
    const { places } = shownChange(change, now);
    expect(undoPlace(now, change, places[0]!.id)).toEqual({ kind: 'ask', clashes: [{ from: 0, to: 8, now: 'ONE mine', before: 'one' }] });
    expect(undoPlace(now, change, places[0]!.id, ['now'])).toEqual({ kind: 'write', text: now });
    expect(undoPlace(now, change, places[0]!.id, ['before'])).toEqual({ kind: 'write', text: 'one\n\ntwo\n\nTHREE\n' });
    expect(undoPlace(now, change, places[1]!.id)).toMatchObject({ kind: 'write' });
  });

  it('says so when the place is gone', () => {
    expect(undoPlace('one\n\ntwo\n\nTHREE\n', change, 'nowhere')).toEqual({ kind: 'gone' });
  });

  it('asks once for every clash of a whole undo, and writes nothing before all are answered', () => {
    const now = 'ONE mine\n\ntwo\n\nTHREE mine\n';
    expect(undoWhole(now, change)).toMatchObject({ kind: 'ask', clashes: [{ before: 'one\n' }, { before: 'three\n' }] });
    expect(undoWhole(now, change, ['before'])).toMatchObject({ kind: 'ask' });
    expect(undoWhole(now, change, ['before', 'now'])).toEqual({ kind: 'write', text: 'one\n\ntwo\n\nTHREE mine\n' });
  });
});
