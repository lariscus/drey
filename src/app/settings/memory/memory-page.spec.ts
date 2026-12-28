import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { MemoryPageLine, MemoryPagePart, MemoryPageReply, MemoryWaiting } from '../../../../shared/ipc/memory';
import { MemoryPage } from './memory-page';
import { MemorySettings } from './memory-settings.service';
import { SettingsMemory } from './settings-memory';

@Component({ imports: [MemoryPage, SettingsMemory], template: `@if (memory.page()) { <app-memory-page /> } @else { <app-settings-memory /> }` })
class Screen {
  protected readonly memory = inject(MemorySettings);
}

const line = (over: Partial<MemoryPageLine>): MemoryPageLine => ({ id: 'a', about: 'owner', title: 'ich arbeite freitags nie', text: 'ich arbeite freitags nie', date: '2026-12-28', by: 'owner', private: false, ...over });
const about = { about: 'owner', name: '', folder: 'D:/.drey/pia' } as const;
const project = { about: 'project', name: 'Cookbook', folder: 'D:/cookbook/.drey/memory' } as const;

describe('Settings, Assistant, Memory', () => {
  afterEach(() => void delete (window as { dreyApi?: unknown }).dreyApi);

  async function draw(parts: readonly MemoryPagePart[], reply: MemoryPageReply = { ok: true }, waiting: readonly MemoryWaiting[] = []) {
    const api = { waitingMemory: vi.fn(async () => waiting), settleMemory: vi.fn(async () => reply), listMemory: vi.fn(async () => parts), changeMemory: vi.fn(async () => reply), deleteMemory: vi.fn(async () => reply), restoreMemory: vi.fn(async () => reply) };
    (window as { dreyApi?: unknown }).dreyApi = api;
    const fixture = TestBed.createComponent(Screen);
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const press = async (selector: string) => {
      root.querySelector<HTMLElement>(selector)!.click();
      await settle();
    };
    const type = async (selector: string, words: string) => {
      const field = root.querySelector<HTMLTextAreaElement>(selector)!;
      field.value = words;
      field.dispatchEvent(new Event('input'));
      await settle();
    };
    fixture.detectChanges();
    await settle();
    return { api, root, press, type, text: () => root.innerHTML.replace(/<[^>]*>|\s+/g, ' ').replace(/ +/g, ' ') };
  }

  it('asks about what waits for his word before the parts', async () => {
    const { api, press, text } = await draw([{ ...about, lines: [], removed: [] }], { ok: true }, [
      { kind: 'proposed', id: 'l-1', private: false, title: 'Tests before the interface.', text: '', from: 'Chat with Pia', date: '2026-12-27' },
      { kind: 'correction', id: 'b', private: false, title: 'Release by script', text: 'It does it.', replaces: 'Release by hand', date: '2026-12-28' },
    ]);
    for (const part of ['Save to memory?', 'Tests before the interface.', 'Chat with Pia', 'It does it.', 'Replaces “Release by hand”']) {
      expect(text()).toContain(part);
    }
    await press('[data-waiting="b"] [data-action="keep"]');
    expect(api.settleMemory).toHaveBeenLastCalledWith({ kind: 'correction', id: 'b', private: false }, true);
    await press('[data-waiting="l-1"] [data-action="drop"]');
    expect(api.settleMemory).toHaveBeenLastCalledWith({ kind: 'proposed', id: 'l-1', private: false }, false);
    expect(api.waitingMemory).toHaveBeenCalledTimes(3);
  });

  it('counts both parts, and opens them on one page', async () => {
    const { press, text } = await draw([
      { ...about, lines: [line({})], removed: [] },
      { ...project, lines: [line({ id: 'b', about: 'project', title: 'Messwerte als CSV', text: 'Je Tag eine Datei.', by: 'agents' }), line({ id: 'c', about: 'project', title: 'Anna fehlt im Mai', text: 'Anna fehlt im Mai', by: 'pia', private: true })], removed: [] },
    ]);
    expect(text()).toContain('About you 1 line');
    expect(text()).toContain('About Cookbook 2 lines');
    await press('[data-action="open-memory-project"]');
    for (const part of ['ich arbeite freitags nie', 'Messwerte als CSV', 'Je Tag eine Datei.', 'Written by an agent', 'Not in your words · Private']) {
      expect(text()).toContain(part);
    }
    await press('[data-action="back"]');
    expect(text()).toContain('About you 1 line');
  });

  it('changes, deletes and brings back exactly the line he means', async () => {
    const { api, press, type } = await draw([{ ...about, lines: [line({ private: true })], removed: [line({ id: 'old', left: '2026-12-27' })] }]);
    await press('[data-action="open-memory-owner"]');
    await press('[data-action="change"]');
    await type('textarea', 'ich arbeite montags nie');
    await press('[data-action="save"]');
    expect(api.changeMemory).toHaveBeenCalledWith({ id: 'a', about: 'owner', private: true }, { text: 'ich arbeite montags nie' });
    await press('[data-action="delete"]');
    expect(api.deleteMemory).toHaveBeenCalledWith({ id: 'a', about: 'owner', private: true });
    await press('[data-action="show-deleted"]');
    await press('[data-action="bring-back"]');
    expect(api.restoreMemory).toHaveBeenCalledWith({ id: 'old', about: 'owner', private: false });
  });

  it('keeps what he typed when it cannot be saved, and says why', async () => {
    const { root, press, type, text } = await draw([{ ...about, lines: [line({})], removed: [], problem: 'not UTF-8' }], { ok: false, why: 'long' });
    await press('[data-action="open-memory-owner"]');
    expect(text()).toContain('Part of this cannot be read: not UTF-8');
    await press('[data-action="change"]');
    await type('textarea', 'x'.repeat(400));
    await press('[data-action="save"]');
    expect(text()).toContain('This is too long to be kept.');
    expect(root.querySelector('textarea')!.value).toBe('x'.repeat(400));
  });
});
