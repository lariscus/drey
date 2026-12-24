import { describe, expect, it } from 'vitest';
import type { SectionState } from '../../../shared/plugin-api/renderer';
import { docKey } from '../services/open-doc';
import { PerDocPluginStore } from './per-doc-plugin-store';

const state = (title: string, id: string, occurrence = 0): SectionState => ({ title, occurrence, id, labelKey: `x.${id}`, tone: 'ok' });

describe('PerDocPluginStore (SDK 1.68)', () => {
  it('replaces an owner\'s value for a document as a whole, and null removes it', () => {
    const store = new PerDocPluginStore<readonly SectionState[]>();
    store.set('a', 'v1', 'n.md', [state('Goal', 'applied')]);
    store.set('a', 'v1', 'n.md', [state('Goal', 'changed')]);
    expect(store.entriesFor('v1', 'n.md').map((e) => e.value[0]!.id)).toEqual(['changed']);
    store.set('a', 'v1', 'n.md', null);
    expect(store.entriesFor('v1', 'n.md')).toEqual([]);
  });

  it('keeps documents of two vaults apart', () => {
    const store = new PerDocPluginStore<string>();
    store.set('a', 'v1', 'n.md', 'one');
    store.set('a', 'v2', 'n.md', 'two');
    expect(store.entriesFor('v2', 'n.md').map((e) => e.value)).toEqual(['two']);
  });

  it('lists owners in the order of their first set', () => {
    const store = new PerDocPluginStore<string>();
    store.set('b', 'v1', 'n.md', 'b1');
    store.set('a', 'v1', 'n.md', 'a1');
    store.set('b', 'v1', 'n.md', 'b2');
    expect(store.entriesFor('v1', 'n.md').map((e) => `${e.owner}:${e.value}`)).toEqual(['b:b2', 'a:a1']);
  });

  it('drops the values of a closed document and of a deactivated owner', () => {
    const store = new PerDocPluginStore<string>();
    store.set('a', 'v1', 'open.md', 'x');
    store.set('a', 'v1', 'closed.md', 'y');
    store.set('b', 'v1', 'open.md', 'z');
    store.retainOnly((key) => key === docKey('v1', 'open.md'));
    expect(store.entriesFor('v1', 'closed.md')).toEqual([]);
    expect(store.entriesFor('v1', 'open.md')).toHaveLength(2);
    store.clear('a');
    expect(store.entriesFor('v1', 'open.md').map((e) => e.owner)).toEqual(['b']);
  });

  it('tells its listeners after each change', () => {
    const store = new PerDocPluginStore<string>();
    let calls = 0;
    const off = store.onChange(() => calls++);
    store.set('a', 'v1', 'n.md', 'x');
    store.clear('a');
    off();
    store.set('a', 'v1', 'n.md', 'y');
    expect(calls).toBe(2);
  });
});
