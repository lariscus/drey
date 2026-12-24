import { TestBed } from '@angular/core/testing';
import { RailService } from '../rail';
import { DefaultPromptsRegistry } from '../settings/default-prompts/default-prompts-registry.service';
import { FindModeRegistry } from './find-mode-registry.service';
import type { FindModeContrib } from '../../../shared/plugin-api/renderer';

/** The lists that used to throw or to put the second in the place of the first; the others have the case in their own specs. */
describe('a second registration under a taken id', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => (warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)));
  afterEach(() => {
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('is already registered; the earlier registration stays'), '');
    warn.mockRestore();
  });

  it('leaves the first find mode', () => {
    const registry = TestBed.inject(FindModeRegistry);
    const mode = (label: string): FindModeContrib => ({ id: 'tags', label, order: 1 }) as FindModeContrib;
    registry.register(mode('first'));
    registry.register(mode('second'))();
    expect(registry.list().map(({ label }) => label)).toEqual(['first']);
  });

  it('leaves the first rail item, and its handle does nothing', () => {
    const rail = TestBed.inject(RailService);
    const item = (label: string) => ({ id: 'home', icon: 'kanban', label, opens: { command: 'a' } }) as never;
    rail.register('p', item('first'));
    const second = rail.register('p', item('second'));
    second.setBadge(true);
    second.dispose();
    expect(rail.arranged().visible.map(({ spec }) => spec.label)).toEqual(['first']);
  });

  it('leaves the first source of default prompts', async () => {
    const registry = TestBed.inject(DefaultPromptsRegistry);
    const first = vi.fn(async () => []);
    const second = vi.fn(async () => []);
    registry.register({ id: 'assistant', rows: first });
    registry.register({ id: 'assistant', rows: second })();
    await registry.rows();
    expect(first).toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
  });
});
