import { describe, expect, it } from 'vitest';
import type { ServicePartView } from '../../shared/plugin-api/service-view';
import { PartLooks } from './part-looks';
import type { StatusRow } from './snapshot-map';

const row = (name: string, state: StatusRow['state'] = 'running', detail: string | null = null): StatusRow => ({ name, state, detail });
const view: ServicePartView = {
  rows: {
    sync: { label: 'Sync', detail: '3 folders', actions: ['restart'], log: true, settings: null },
    index: { label: 'Index', detail: 'idle', actions: [], settings: null },
  },
  blocks: [{ title: 'Folders', rows: [{ label: 'Work', text: 'fresh' }] }],
  menu: [{ id: 'pause', label: 'Pause', enabled: true }],
  gone: { rows: { sync: { label: 'Sync', detail: 'stopped', actions: ['restart'], settings: null } }, menu: [{ id: 'pause', label: 'Pause', enabled: false }] },
  sessions: { counted: '{count} at night' },
};

describe('PartLooks', () => {
  it("draws the components in their part's order with its words, and only those that are there", () => {
    const shown = new PartLooks().shown([row('index'), row('sync', 'failed')], { notes: view });
    expect(shown.components).toEqual([
      { id: 'sync', label: 'Sync', detail: '3 folders', actions: ['restart'], log: true, state: 'failed' },
      { id: 'index', label: 'Index', detail: 'idle', actions: [], log: false, state: 'running' },
    ]);
    expect(shown).toMatchObject({ blocks: view.blocks, menu: [{ part: 'notes', entry: { id: 'pause' } }], sessions: { notes: { counted: '{count} at night', note: null } } });
    expect(new PartLooks().shown([row('index')], { notes: view }).components.map(({ id }) => id)).toEqual(['index']);
  });

  it('an older part without a view: its components by name, with the state the service knows and the buttons of it', () => {
    const { components, blocks, menu } = new PartLooks().shown([row('clock', 'sleeping', 'until eight'), row('copy', 'failed'), row('scan', 'starting')], {});
    expect(components.map(({ label, detail, actions }) => [label, detail, actions])).toEqual([
      ['clock', 'until eight', ['start']],
      ['copy', 'failed', ['restart', 'stop']],
      ['scan', 'starting', ['start']],
    ]);
    expect([blocks, menu]).toEqual([[], []]);
  });

  it('each part has its own words for its sessions', () => {
    const { sessions } = new PartLooks().shown([], { notes: view, mail: { rows: {}, sessions: { note: 'Kept.' } }, clock: { rows: {} } });
    expect(sessions).toEqual({ notes: { counted: '{count} at night', note: null }, mail: { counted: null, note: 'Kept.' } });
  });

  it('while the service does not say what they show, what they showed last stands', () => {
    const looks = new PartLooks();
    looks.shown([row('sync')], { notes: view });
    expect(looks.shown([row('sync', 'failed')], null).components).toMatchObject([{ label: 'Sync', detail: '3 folders', state: 'failed' }]);
  });

  it('once the service is gone each part stands there as it wants to; a service without it takes it away', () => {
    const looks = new PartLooks();
    expect(looks.shown(null, null).components).toEqual([]);
    looks.shown([row('sync')], { notes: view });
    looks.shown([row('sync')], null);
    const gone = looks.shown(null, null);
    expect(gone.components).toMatchObject([{ id: 'sync', detail: 'stopped', state: 'stopped' }]);
    expect(gone.menu).toMatchObject([{ entry: { enabled: false } }]);
    looks.shown([], {});
    expect(looks.shown(null, null).components).toEqual([]);
  });
});
