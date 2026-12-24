import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { DefaultPromptRow } from '../../../../shared/plugin-api/renderer';
import { DiffDialogService } from '../../diff-view';
import { WorkspaceService } from '../../workspace';
import { DefaultPromptsRegistry } from './default-prompts-registry.service';
import { SettingsDefaultPrompts } from './settings-default-prompts';

const DIFF = { title: 'Senior architect: your text and Drey’s default', path: 'E:/p/senior-architect.md', before: 'mine', after: 'yours' };

function row(key: string, kind: DefaultPromptRow['kind'], extra: Partial<DefaultPromptRow> = {}, opened: string[] = []): DefaultPromptRow {
  return { key, label: key, source: `${key} source`, kind, open: () => void opened.push(key), ...extra };
}

describe('Settings → Assistant, the Default prompts card (req-847)', () => {
  let fixture: ComponentFixture<SettingsDefaultPrompts>;
  let root: HTMLElement;
  const shown: unknown[] = [];
  const active = signal<{ id: string } | null>({ id: 'drey' });

  beforeEach(() => {
    shown.length = 0;
    TestBed.configureTestingModule({
      providers: [
        { provide: DiffDialogService, useValue: { show: (request: unknown) => (shown.push(request), Promise.resolve()) } },
        { provide: WorkspaceService, useValue: { active } },
      ],
    });
  });

  async function draw(): Promise<void> {
    fixture = TestBed.createComponent(SettingsDefaultPrompts);
    fixture.detectChanges();
    await fixture.componentInstance.load();
    fixture.detectChanges();
    root = fixture.nativeElement as HTMLElement;
  }

  it('draws nothing while no source has a row', async () => {
    TestBed.inject(DefaultPromptsRegistry).register({ id: 'empty', rows: async () => [] });
    await draw();
    expect(root.querySelector('app-set-card')).toBeNull();
  });

  it('the prompts first, then Profiles you edited; the quiet line and Show difference only on a row whose default moved on', async () => {
    const opened: string[] = [];
    const registry = TestBed.inject(DefaultPromptsRegistry);
    registry.register({ id: 'tickets.personas', rows: async () => [row('Pia', 'profile', { difference: { ...DIFF, path: 'p.md' } }, opened), row('Build', 'profile', {}, opened)] });
    registry.register({ id: 'assistant', rows: async () => [row('Writing for you', 'prompt', {}, opened), row('Senior architect', 'prompt', { difference: DIFF }, opened)] });
    await draw();
    const names = [...root.querySelectorAll('.sc-name')].map((el) => el.textContent?.trim());
    expect(names).toEqual(['Writing for you', 'Senior architect', 'Pia', 'Build']);
    expect(root.querySelector('.sc-head')?.textContent?.trim()).toBe('Default prompts');
    expect(root.querySelector('[data-default-prompts-kind="profile"]')?.textContent?.trim()).toBe('Profiles you edited');
    const changed = [...root.querySelectorAll('app-set-row')].filter((el) => el.querySelector('.dp-changed') !== null).map((el) => el.getAttribute('data-default-prompt'));
    expect(changed).toEqual(['Senior architect', 'Pia']);
    expect(root.querySelector('.dp-changed')?.textContent).toContain('Drey’s default has changed since you last replaced it.');
    (root.querySelector('[data-default-prompt="Senior architect"] [data-action="show-difference"]') as HTMLElement).click();
    expect(shown).toEqual([DIFF]);
    (root.querySelector('[data-default-prompt="Build"] [data-action="open"]') as HTMLElement).click();
    expect(opened).toEqual(['Build']);
  });

  it('a source that fails gives no row; the others stand', async () => {
    const registry = TestBed.inject(DefaultPromptsRegistry);
    registry.register({ id: 'broken', rows: () => Promise.reject(new Error('down')) });
    registry.register({ id: 'assistant', rows: async () => [row('Writing for you', 'prompt')] });
    await draw();
    expect([...root.querySelectorAll('.sc-name')].map((el) => el.textContent?.trim())).toEqual(['Writing for you']);
    expect(root.querySelector('[data-default-prompts-kind]')).toBeNull();
  });
});
