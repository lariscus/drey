import { TestBed } from '@angular/core/testing';
import { SERVICE_STOPPED } from '../../../shared/service-settings';
import { ServiceClient } from './service/service-client';
import { SettingsCategoryRegistry } from './settings-registry.service';

/** Stands in for `PluginSettingsHost`, which the registrar hands in. */
class FakePageHost {}

const mount = () => () => undefined;

describe('SettingsCategoryRegistry order (req-33, req-491)', () => {
  it('lists the look, the model and Pia, the other Core pages alphabetically, then Panels and plugins, then About; Drey Service once a plugin gives it work', async () => {
    let status = SERVICE_STOPPED;
    TestBed.configureTestingModule({ providers: [{ provide: ServiceClient, useValue: { status: () => Promise.resolve(status) } }] });
    const registry = TestBed.inject(SettingsCategoryRegistry);
    await registry.lookForService();
    expect(registry.categoryFor('service')).toBeUndefined();
    expect(registry.searchSources().map((source) => source.id)).not.toContain('service');
    status = { ...SERVICE_STOPPED, hasParts: true };
    await registry.lookForService();
    expect(registry.categories().map((c) => [c.label, c.group])).toEqual([
      ['Appearance', 'core'],
      ['AI model', 'core'],
      ['Pia', 'core'],
      ['Daily notes', 'core'],
      ['Drey Service', 'core'],
      ['Keyboard shortcuts', 'core'],
      ['MCP server', 'core'],
      ['Spelling', 'core'],
      ['Workspace', 'core'],
      ['Panels and plugins', 'plugins'],
      ['About', 'end'],
    ]);
  });

  it('sorts plugin pages by label into the Plugins group, after Panels and plugins', () => {
    const registry = TestBed.inject(SettingsCategoryRegistry);
    registry.registerPluginPage({ id: 'zeta', label: 'Zeta plugin', hint: '', mount }, FakePageHost);
    registry.registerPluginPage({ id: 'alpha', label: 'Alpha plugin', hint: '', mount }, FakePageHost);
    const tail = registry.categories().slice(-4).map((c) => [c.label, c.group]);
    expect(tail).toEqual([
      ['Panels and plugins', 'plugins'],
      ['Alpha plugin', 'plugins'],
      ['Zeta plugin', 'plugins'],
      ['About', 'end'],
    ]);
  });
});

describe('SettingsCategoryRegistry small plugins (SDK 1.87 placement)', () => {
  it("draws a 'plugins' page as a section of Panels and plugins, not as a page", () => {
    const registry = TestBed.inject(SettingsCategoryRegistry);
    registry.registerPluginPage(
      {
        id: 'git',
        label: 'Git',
        hint: 'Git executable',
        placement: 'plugins',
        entries: [{ key: 'gitPath', label: 'Git executable' }],
        mount,
      },
      FakePageHost,
    );
    expect(registry.categoryFor('git')).toBeUndefined();
    expect(registry.pluginCards().map((c) => c.contrib.id)).toEqual(['git']);
    const widgets = registry.categoryFor('widgets');
    expect(widgets?.sections?.map((s) => s.id)).toContain('git');
    expect(widgets?.entries).toContainEqual(expect.objectContaining({ key: 'gitPath', section: 'git' }));
    expect(registry.resolve('git')).toEqual({ category: 'widgets', section: 'git' });
    expect(registry.inputsFor('git')).toBeUndefined();
  });

  it('drops the section again when the plugin goes', () => {
    const registry = TestBed.inject(SettingsCategoryRegistry);
    const off = registry.registerPluginPage({ id: 'tasks', label: 'Tasks', hint: '', placement: 'plugins', mount }, FakePageHost);
    off();
    expect(registry.pluginCards()).toEqual([]);
    expect(registry.resolve('tasks')).toBeUndefined();
  });
});

describe('SettingsCategoryRegistry merged pages (req-491)', () => {
  it('opens the old ids where the settings live now', () => {
    const registry = TestBed.inject(SettingsCategoryRegistry);
    expect(registry.resolve('llm')).toEqual({ category: 'llm', section: null });
    expect(registry.resolve('tools')).toEqual({ category: 'assistant', section: 'tools' });
    expect(registry.resolve('assistant-memory')).toEqual({ category: 'assistant', section: 'memory' });
    expect(registry.resolve('updates')).toEqual({ category: 'about', section: 'updates' });
    expect(registry.resolve('vault')).toEqual({ category: 'vault', section: null });
    expect(registry.resolve('nope')).toBeUndefined();
  });

  it('refuses a plugin page that takes a moved id', () => {
    const registry = TestBed.inject(SettingsCategoryRegistry);
    registry.registerPluginPage({ id: 'llm', label: 'X', hint: '', mount }, FakePageHost);
    expect(registry.contribFor('llm')).toBeUndefined();
  });
});

describe('SettingsCategoryRegistry workspace cards (SDK 1.100, req-600)', () => {
  it("adds a plugin card to Settings → Workspace as a section before a workspace's Links, its rows searchable", () => {
    const registry = TestBed.inject(SettingsCategoryRegistry);
    const off = registry.registerWorkspaceCard({ id: 'crew-workspace', label: 'Crew', entries: [{ key: 'workspace.docs', label: 'Documents folder' }], mount });
    const page = registry.categoryFor('vault');
    const ids = page?.sections?.map((s) => s.id) ?? [];
    // req-602: on a workspace's page the plugin cards come before its Links and Workspace file.
    expect(ids.indexOf('crew-workspace')).toBe(ids.indexOf('workspace-links') - 1);
    expect(ids.indexOf('workspace-links')).toBe(ids.indexOf('definition') - 1);
    const source = registry.searchSources().find((s) => s.id === 'vault');
    expect(source?.entries?.find((e) => e.key === 'workspace.docs')?.section).toBe('crew-workspace');
    expect(registry.workspaceCards().map((c) => c.id)).toEqual(['crew-workspace']);
    off();
    expect(registry.categoryFor('vault')?.sections?.some((s) => s.id === 'crew-workspace')).toBe(false);
  });

  it('refuses a second card with the same id', () => {
    const registry = TestBed.inject(SettingsCategoryRegistry);
    registry.registerWorkspaceCard({ id: 'x', label: 'X', mount });
    registry.registerWorkspaceCard({ id: 'x', label: 'Y', mount })();
    expect(registry.workspaceCards().map((card) => card.label)).toEqual(['X']);
  });
});
