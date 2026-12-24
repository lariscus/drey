import { describe, expect, it } from 'vitest';
import { MrsfSidecar } from './mrsf-sidecar';
import type { MrsfComment } from './mrsf-types';
import { missedDecisions } from './sidecar-op';
import { applySidecarOps, UnreadableSidecarError } from './sidecar-ops';

const comment = (id: string, over: Partial<MrsfComment> = {}): MrsfComment => ({ id, author: 'Pia', timestamp: '2026-12-22T10:00:00Z', text: `By ${id}`, resolved: false, line: 1, selected_text: 'Plan', ...over });
const change = (id: string, over: Partial<MrsfComment> = {}): MrsfComment => comment(id, { type: 'suggestion', x_drey_proposed: 'Draft', ...over });

const fileOf = (...comments: readonly MrsfComment[]): string => {
  const sidecar = MrsfSidecar.create('plan.md');
  comments.forEach((c) => sidecar.add(c));
  return sidecar.toString();
};
const opened = (text: string): MrsfSidecar => {
  const read = MrsfSidecar.parse(text);
  if (!read.ok) {
    throw new Error('unreadable');
  }
  return read.sidecar;
};
/** The operations `act` makes on the file as one writer read it. */
const opsOn = (text: string, act: (sidecar: MrsfSidecar) => void) => {
  const sidecar = opened(text);
  act(sidecar);
  return sidecar.takeOps();
};

describe('changes of a comment file, applied to it as it stands', () => {
  it('keeps what another writer did since: his comment, his reply, his unknown fields', () => {
    const read = fileOf(comment('a'));
    const ops = opsOn(read, (s) => {
      s.update('a', { resolved: true });
      s.add(comment('mine', { reply_to: 'a' }));
    });
    const now = fileOf(comment('a'), comment('his')).replace('text: By his', 'text: By his\n    x_other: kept');
    const { text, missed } = applySidecarOps(now, 'plan.md', ops);
    expect(missed).toEqual([]);
    expect(opened(text!).comments().map((c) => [c.id, c.resolved])).toEqual([['a', true], ['his', false], ['mine', false]]);
    expect(text).toContain('x_other: kept');
  });

  it('a decision on a comment that went, or was settled otherwise, is left out and named; the rest goes in', () => {
    const read = fileOf(change('a'), change('b'), comment('c'));
    const ops = opsOn(read, (s) => {
      s.update('a', { resolved: true, x_drey_outcome: 'rejected' });
      s.update('b', { resolved: true, x_drey_outcome: 'accepted' });
      s.update('c', { resolved: true });
    });
    const now = fileOf(change('b', { resolved: true, x_drey_outcome: 'superseded' }), comment('c'));
    const { text, missed } = applySidecarOps(now, 'plan.md', ops);
    expect(missed.map((m) => m.reason)).toEqual(['gone', 'changed']);
    expect(missedDecisions(missed)).toHaveLength(2);
    expect(opened(text!).find('b')?.x_drey_outcome).toBe('superseded');
    expect(opened(text!).find('c')?.resolved).toBe(true);
  });

  it('accepts only the change that was read: other proposed words are not accepted unseen', () => {
    const ops = opsOn(fileOf(change('a')), (s) => s.update('a', { resolved: true, x_drey_outcome: 'accepted' }));
    const now = fileOf(change('a', { x_drey_proposed: 'Final' }));
    const { text, missed } = applySidecarOps(now, 'plan.md', ops);
    expect(missed.map((m) => m.reason)).toEqual(['changed']);
    expect(text).toBe(now);
  });

  it('rejects and removes only what was read: a reworded change or comment stays, and it is told', () => {
    const read = fileOf(change('a'), comment('b'), comment('c'));
    const ops = opsOn(read, (s) => {
      s.update('a', { resolved: true, x_drey_outcome: 'rejected' });
      s.remove('b');
      s.remove('c');
    });
    const now = fileOf(change('a', { x_drey_proposed: 'Final' }), comment('b', { text: 'Now a question?' }), comment('c', { line: 7 }));
    const { text, missed } = applySidecarOps(now, 'plan.md', ops);
    expect(missed.map((m) => [m.op.kind, m.reason])).toEqual([['update', 'changed'], ['remove', 'changed']]);
    expect(missedDecisions(missed)).toHaveLength(2);
    expect(opened(text!).comments().map((c) => [c.id, c.resolved])).toEqual([['a', false], ['b', false]]);
  });

  it('keeps the line endings of the file', () => {
    const windows = fileOf(comment('a', { text: 'One\nTwo' })).replace(/\n/g, '\r\n');
    const { text } = applySidecarOps(windows, 'plan.md', [{ kind: 'add', comment: comment('b', { text: 'Three\nFour' }) }]);
    expect(text!.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(opened(text!).comments().map((c) => c.text)).toEqual(['One\nTwo', 'Three\nFour']);
    expect(applySidecarOps(fileOf(comment('a')), 'plan.md', [{ kind: 'add', comment: comment('b') }]).text).not.toContain('\r');
  });

  it('moved line fields alone do not stand in the way of a decision, and upkeep that lost gives way without a word', () => {
    const read = fileOf(change('a'));
    const settle = opsOn(read, (s) => s.update('a', { resolved: true, x_drey_outcome: 'accepted' }));
    expect(applySidecarOps(fileOf(change('a', { line: 9 })), 'plan.md', settle).missed).toEqual([]);
    const sync = opsOn(read, (s) => s.update('a', { line: 4 }));
    const { missed } = applySidecarOps(fileOf(change('a', { line: 9 })), 'plan.md', sync);
    expect(missed).toHaveLength(1);
    expect(missedDecisions(missed)).toEqual([]);
  });

  it('is the same when applied twice, and leaves the text alone when nothing changes', () => {
    const ops = opsOn(fileOf(comment('a')), (s) => {
      s.add(comment('b'));
      s.remove('a');
    });
    const once = applySidecarOps(fileOf(comment('a')), 'plan.md', ops).text;
    expect(applySidecarOps(once, 'plan.md', ops)).toEqual({ text: once, missed: [] });
  });

  it('a deleted root leaves the reply that arrived meanwhile standing', () => {
    const ops = opsOn(fileOf(comment('a')), (s) => s.remove('a'));
    const { text } = applySidecarOps(fileOf(comment('a'), comment('r', { reply_to: 'a' })), 'plan.md', ops);
    expect(opened(text!).comments().map((c) => c.id)).toEqual(['r']);
  });

  it('the last comment takes the file with it, the first one makes it, and an unreadable file is refused', () => {
    expect(applySidecarOps(fileOf(comment('a')), 'plan.md', opsOn(fileOf(comment('a')), (s) => s.remove('a'))).text).toBeNull();
    expect(opened(applySidecarOps(null, 'plan.md', [{ kind: 'add', comment: comment('a') }]).text!).documentPath).toBe('plan.md');
    expect(() => applySidecarOps('mrsf_version: "2.0"\n', 'plan.md', [{ kind: 'add', comment: comment('a') }])).toThrow(UnreadableSidecarError);
  });
});
