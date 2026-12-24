import { describe, expect, it, vi } from 'vitest';
import { ComposerRegistryService, SLASH_FIRST_LIST_MS } from './composer-registry.service';
import type { SlashSection, SlashSource } from '../../../shared/plugin-api/renderer';

const here = { responderId: 'tickets.mc', conversation: { id: 'r1' } };
const source = (id: string, order: number | undefined, items: SlashSource['items']): SlashSource => ({ id, label: id, ...(order === undefined ? {} : { order }), items });

describe('ComposerRegistryService (req-881)', () => {
  it('refuses a taken id and logs it: the earlier source stays', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registry = new ComposerRegistryService();
    registry.registerSlashSource(source('p.cmd', 10, () => [{ label: 'first' }]));
    registry.registerSlashSource(source('p.cmd', 10, () => [{ label: 'second' }]))();
    expect(warn).toHaveBeenCalledWith('[drey] slash source "p.cmd" is already registered; the earlier registration stays', '');
    expect((await registry.slash('', here)).flatMap((s) => s.items.map((i) => i.label))).toEqual(['first']);
    warn.mockRestore();
  });

  it('a row handed out does nothing once its plugin unregistered it (a menu still open)', async () => {
    const registry = new ComposerRegistryService();
    const ran: string[] = [];
    const off = registry.registerSlashSource(source('p.cmd', 10, () => [{ label: 'fresh', run: () => void ran.push('row') }]));
    const [section] = await registry.slash('', here);
    off();
    section?.items[0]?.run?.();
    expect(ran).toEqual([]);
  });

  it('the / menu: sources by order then registration, the query and context handed on, empty and failed ones left out', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registry = new ComposerRegistryService();
    const seen: unknown[] = [];
    registry.registerSlashSource(source('p.prompts', 50, async (q) => [{ label: `prompt ${q}`, insert: 'body' }]));
    registry.registerSlashSource(source('p.late', undefined, () => [{ label: 'late' }]));
    registry.registerSlashSource(source('p.commands', 10, (q, c) => (seen.push([q, c]), [{ label: 'fresh', run: () => undefined }])));
    registry.registerSlashSource(source('p.empty', 20, () => []));
    registry.registerSlashSource(source('p.broken', 30, () => Promise.reject(new Error('down'))));
    const menu = await registry.slash('re', here);
    expect(menu.map((s) => [s.source, s.items.map((i) => i.label)])).toEqual([
      ['p.commands', ['fresh']],
      ['p.prompts', ['prompt re']],
      ['p.late', ['late']],
    ]);
    expect(seen).toEqual([['re', here]]);
    expect(warn).toHaveBeenCalledWith('slash source "p.broken" failed: down');
    warn.mockRestore();
  });

  it('a source that never answers holds nobody: the menu opens with the others, and a late one is added, not dropped', async () => {
    vi.useFakeTimers();
    try {
      const registry = new ComposerRegistryService();
      let answer: (items: readonly { label: string }[]) => void = () => undefined;
      registry.registerSlashSource(source('p.never', 5, () => new Promise(() => undefined)));
      registry.registerSlashSource(source('p.slow', 20, () => new Promise((resolve) => (answer = resolve))));
      registry.registerSlashSource(source('p.quick', 30, () => [{ label: 'quick' }]));
      const late: (readonly SlashSection[])[] = [];
      const first = registry.slash('', here, (sections) => late.push(sections));
      await vi.advanceTimersByTimeAsync(SLASH_FIRST_LIST_MS);
      expect((await first).map((s) => s.source)).toEqual(['p.quick']);
      answer([{ label: 'slow' }]);
      await vi.advanceTimersByTimeAsync(0);
      expect(late.map((sections) => sections.map((s) => s.source))).toEqual([['p.slow', 'p.quick']]);
    } finally {
      vi.useRealTimers();
    }
  });
});
