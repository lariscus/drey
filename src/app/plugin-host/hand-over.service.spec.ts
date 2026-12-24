import { TestBed } from '@angular/core/testing';
import { HandOverService } from './hand-over.service';
import { MetaBarItemsService } from './meta-bar-items.service';
import { OpenDocsStore } from '../services/open-docs.store';

/** The hand-over seam (SDK 1.113, 1.116 req-684) — a plugin's answer first, else the bar's primary action. */
describe('HandOverService', () => {
  let svc: HandOverService;
  let bar: MetaBarItemsService;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [{ provide: OpenDocsStore, useValue: { docs: () => [{ key: 'v1::ideas/nuts.md' }] } }] });
    svc = TestBed.inject(HandOverService);
    bar = TestBed.inject(MetaBarItemsService);
  });

  it('a provider answers first, even where the bar has a primary action; the bar answers for a document no provider claims; none gives null', async () => {
    expect(await svc.answer('v1', 'ideas/nuts.md')).toBeNull();
    const release = vi.fn();
    bar.set('tickets', 'v1', 'ideas/nuts.md', { labelKey: '', button: { labelKey: 'concept.build.action', primary: true, run: release } });
    const fromBar = await svc.answer('v1', 'ideas/nuts.md');
    expect(fromBar).toMatchObject({ kind: 'action', source: 'bar', labelKey: 'concept.build.action' });
    if (fromBar?.kind === 'action') {
      void fromBar.run();
    }
    expect(release).toHaveBeenCalledTimes(1);
    const build = vi.fn();
    const off = svc.register('tickets', async () => ({ kind: 'action', labelKey: 'concept.build.action', run: build }));
    const plugin = await svc.answer('v1', 'ideas/nuts.md');
    expect(plugin).toMatchObject({ kind: 'action', source: 'plugin', labelKey: 'concept.build.action' });
    if (plugin?.kind === 'action') {
      void plugin.run();
    }
    expect(build).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
    off();
    svc.register('tickets', async () => ({ kind: 'refused', sentence: 'Only notes in a workspace main folder.' }));
    expect(await svc.answer('v1', 'ideas/nuts.md')).toEqual({ kind: 'refused', sentence: 'Only notes in a workspace main folder.' });
  });

  it('a provider that answers null, or throws, leaves the answer to the next provider and then the bar', async () => {
    svc.register('a', async () => null);
    svc.register('b', async () => {
      throw new Error('boom');
    });
    const run = vi.fn();
    svc.register('c', async () => ({ kind: 'action', labelKey: 'concept.build.action', run }));
    expect(await svc.answer('v1', 'ideas/nuts.md')).toMatchObject({ source: 'plugin' });
  });

  it('takes orders only while a provider says somebody does the work', () => {
    expect(svc.takesOrders()).toBe(false);
    svc.register('notes', async () => null, { open: () => undefined });
    expect(svc.takesOrders()).toBe(false);
    let crew = false;
    const off = svc.register('tickets', async () => null, { order: async () => ({ ok: true, ref: 'T-1', started: true }), takesOrders: () => crew });
    expect(svc.takesOrders()).toBe(false);
    crew = true;
    expect(svc.takesOrders()).toBe(true);
    off();
    expect(svc.takesOrders()).toBe(false);
    svc.register('other', async () => null, { order: async () => ({ ok: true, ref: 'T-1', started: true }) });
    expect(svc.takesOrders()).toBe(true);
  });

  it('has a sentence for work done elsewhere only while a provider brings one', () => {
    svc.register('notes', async () => null, { open: () => undefined });
    expect(svc.workAnswer()).toBeNull();
    let sentence = 'Start the service.';
    const off = svc.register('orders', async () => null, { workAnswer: () => sentence });
    expect(svc.workAnswer()).toBe('Start the service.');
    sentence = 'Open the panel.';
    expect(svc.workAnswer()).toBe('Open the panel.');
    off();
    expect(svc.workAnswer()).toBeNull();
  });

  it('an action may answer its outcome through run', async () => {
    svc.register('tickets', async () => ({ kind: 'action', labelKey: 'concept.build.action', run: async () => ({ ok: true as const, ref: 'T-1', started: true }) }));
    const answer = await svc.answer('v1', 'ideas/nuts.md');
    expect(answer?.kind === 'action' ? await answer.run() : null).toEqual({ ok: true, ref: 'T-1', started: true });
  });

  it('open() goes to the first provider that can open; order() to the first that takes orders, else null', async () => {
    expect(await svc.order('build a CSV export')).toBeNull();
    expect(() => svc.open('T-1')).not.toThrow();
    const open = vi.fn();
    const order = vi.fn(async () => ({ ok: true as const, ref: 'T-2', started: false }));
    svc.register('plain', async () => null);
    const off = svc.register('tickets', async () => null, { open, order });
    svc.open('T-1');
    expect(open).toHaveBeenCalledWith('T-1');
    expect(await svc.order('build a CSV export')).toEqual({ ok: true, ref: 'T-2', started: false });
    expect(order).toHaveBeenCalledWith('build a CSV export');
    off();
    expect(await svc.order('again')).toBeNull();
  });

  it('card() comes from the first provider that draws one (SDK 1.117, req-686), else null', () => {
    expect(svc.card('T-1')).toBeNull();
    svc.register('plain', async () => null);
    const element = document.createElement('div');
    const card = vi.fn(() => ({ element, dispose: () => undefined }));
    svc.register('tickets', async () => null, { card });
    expect(svc.card('T-1', 'ideas/nuts.md')?.element).toBe(element);
    expect(card).toHaveBeenCalledWith('T-1', 'ideas/nuts.md');
  });
});
