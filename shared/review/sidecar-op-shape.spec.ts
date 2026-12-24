import { describe, expect, it } from 'vitest';
import { MrsfSidecar } from './mrsf-sidecar';
import { readSidecarOps } from './sidecar-op-shape';

const comment = { id: 'a', author: 'Robert', timestamp: '2026-12-22T10:00:00Z', text: 'Why?', resolved: false, line: 1 };

describe('operations that crossed the IPC', () => {
  it('takes what a comment file makes itself', () => {
    const sidecar = MrsfSidecar.create('plan.md');
    sidecar.add({ ...comment, type: 'suggestion', x_drey_proposed: 'Draft', x_drey_places: [{ x_drey_proposed: '', selected_text: 'x', line: 2 }] });
    sidecar.update('a', { resolved: true, x_drey_outcome: 'accepted', x_drey_handed: null });
    sidecar.remove('a');
    const ops: unknown = JSON.parse(JSON.stringify(sidecar.takeOps()));
    expect(readSidecarOps(ops)).toEqual(ops);
  });

  it.each([
    ['no list', { kind: 'add', comment }],
    ['an unknown operation', [{ kind: 'replace', id: 'a' }]],
    ['no operation at all', [null]],
    ['a comment without an id', [{ kind: 'add', comment: { ...comment, id: '' } }]],
    ['a comment without a text', [{ kind: 'add', comment: { ...comment, text: undefined } }]],
    ['an unknown field', [{ kind: 'add', comment: { ...comment, nested: { deep: 1 } } }]],
    ['a field of another type', [{ kind: 'update', id: 'a', patch: { resolved: 'yes' }, was: { resolved: false } }]],
    ['a new id', [{ kind: 'update', id: 'a', patch: { id: 'b' }, was: {} }]],
    ['an update that says nothing of what it saw', [{ kind: 'update', id: 'a', patch: { resolved: true } }]],
    ['a removal that says nothing of what it saw', [{ kind: 'remove', id: 'a' }]],
    ['a place without its proposal', [{ kind: 'update', id: 'a', patch: { x_drey_places: [{ line: 1 }] }, was: { x_drey_places: null } }]],
  ])('refuses %s', (_what, ops) => {
    expect(() => readSidecarOps(ops)).toThrow('not a change of comments');
  });
});
