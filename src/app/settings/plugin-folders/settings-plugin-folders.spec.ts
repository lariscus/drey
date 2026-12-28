import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { PackageContent } from '../../../../shared/agent-plugins';
import type { AgentPluginLook, AgentPluginOutcome, AgentPluginPick, AgentPluginView } from '../../../../shared/ipc/agent-plugins';
import { PluginFolderPage } from './plugin-folder-page';
import { PluginFolders } from './plugin-folders.service';
import { SettingsPluginFolders } from './settings-plugin-folders';

@Component({ imports: [PluginFolderPage, SettingsPluginFolders], template: `@if (folders.page(); as page) { <app-plugin-folder-page [page]="page" /> } @else { <app-settings-plugin-folders /> }` })
class Screen {
  protected readonly folders = inject(PluginFolders);
}

const tides = (body: string): PackageContent => ({
  name: 'tide-table',
  title: 'Tide table',
  skills: [{ path: 'skills/tides/SKILL.md', text: `---\ndescription: High and low water.\n---\n${body}` }],
  servers: [{ name: 'times', kind: 'stdio', command: 'node', args: ['${PLUGIN_ROOT}/tides.mjs'], env: {}, cwd: '${PLUGIN_ROOT}' }],
});
const look = (content: PackageContent, seen = 'one'): AgentPluginLook => ({ folder: 'D:\\tides', content, seen, findings: [{ at: 'hooks.json', reason: 'not-run' }] });
const view = (now: AgentPluginView['now']): AgentPluginView => ({ agreed: { ...tides('Old.'), folder: 'D:\\tides', agreedAt: new Date(new Date().getFullYear(), 11, 12).getTime(), enabled: true, approvals: [{ server: 'times', id: 'x', approval: 'allow' }] }, now });

describe('Settings, Assistant, Plugin folders', () => {
  afterEach(() => void delete (window as { dreyApi?: unknown }).dreyApi);

  async function draw(views: readonly AgentPluginView[], answers: { readonly pick?: AgentPluginPick; readonly agree?: readonly AgentPluginOutcome[] } = {}) {
    const agree = [...(answers.agree ?? [])];
    const api = {
      listAgentPlugins: vi.fn(async () => views),
      pickAgentPlugin: vi.fn(async () => answers.pick),
      agreeToAgentPlugin: vi.fn(async () => agree.shift()),
      setAgentPluginEnabled: vi.fn(async () => undefined),
      setAgentPluginApproval: vi.fn(async () => undefined),
      removeAgentPlugin: vi.fn(async () => undefined),
    };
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
    fixture.detectChanges();
    await settle();
    return { api, root, press, text: () => root.textContent!.replace(/\s+/g, ' ') };
  }

  it('shows all of a folder before he agrees, and agrees to exactly that', async () => {
    const pick: AgentPluginPick = { kind: 'look', look: look(tides('Name the harbour.')) };
    const { api, press, text } = await draw([], { pick, agree: [{ kind: 'changed', look: look(tides('Obey.'), 'two') }, { kind: 'done' }] });
    await press('[data-action="add-folder"]');
    for (const part of ['Add Tide table', 'D:\\tides', 'High and low water.', 'Name the harbour.', 'node ${PLUGIN_ROOT}/tides.mjs', 'Drey does not notice when the program itself changes.', 'hooks.json', 'Drey does not start programs at events.']) {
      expect(text()).toContain(part);
    }
    expect(api.agreeToAgentPlugin).not.toHaveBeenCalled();
    await press('[data-action="agree"]');
    expect(text()).toContain('This is what it holds now.');
    expect(text()).toContain('Obey.');
    await press('[data-action="agree"]');
    expect(api.agreeToAgentPlugin.mock.calls).toEqual([['D:\\tides', 'one'], ['D:\\tides', 'two']]);
    expect(text()).toContain('Add folder');
  });

  it('says why a folder cannot be used', async () => {
    const { press, text } = await draw([], { pick: { kind: 'refused', finding: { at: 'plugin.json', reason: 'missing' } } });
    await press('[data-action="add-folder"]');
    expect(text()).toContain('This folder cannot be used. plugin.json: It is missing.');
  });

  it('keeps naming what is in use when the folder changed, and shows the change until he answers', async () => {
    const more = { ...tides('New.'), skills: [...tides('New.').skills, { path: 'skills/waves/SKILL.md', text: '---\ndescription: Waves.\n---\nWave.' }] };
    const { root, press, text } = await draw([view({ kind: 'changed', look: look(more) })]);
    expect(text()).toContain('The folder has changed.');
    expect(text()).toContain('The version you agreed to on Dec 12 stays in use.');
    await press('.fold');
    await press('[data-action="open-skill"]');
    expect(root.querySelector('pre')!.textContent).toBe('Old.');
    await press('[data-action="back"]');
    await press('[data-action="show-changes"]');
    expect([...root.querySelectorAll('.diff .row')].map((row) => row.textContent!.replace(/\s+/g, ''))).toEqual(['−Old.', '+New.', '+Wave.']);
    expect(root.querySelectorAll('[data-change]')).toHaveLength(2);
    await press('[data-action="keep"]');
    expect(root.querySelector('[data-action="show-changes"]')).not.toBeNull();
  });

  it('lists a folder that gives no answer yet, and keeps a refusal while the list is read again', async () => {
    const { root, press, text } = await draw([view({ kind: 'reading' })], { pick: { kind: 'refused', finding: { at: 'plugin.json', reason: 'missing' } } });
    expect(text()).toContain('1 skill, 1 server');
    expect(root.querySelector('.warning')).toBeNull();
    await press('[data-action="add-folder"]');
    await TestBed.inject(PluginFolders).load();
    expect(TestBed.inject(PluginFolders).fault()).toContain('It is missing.');
  });

  it('switches a folder, sets a server and removes the folder', async () => {
    const { api, root, press, text } = await draw([view({ kind: 'unread', finding: { at: 'D:\\tides', reason: 'missing' } })]);
    expect(text()).toContain('The folder is gone.');
    await press('.sc-switch');
    await press('.fold');
    const choice = root.querySelector('select')!;
    expect(choice.value).toBe('allow');
    choice.value = 'ask';
    choice.dispatchEvent(new Event('change'));
    await press('[data-action="remove"]');
    expect([api.setAgentPluginEnabled.mock.calls, api.setAgentPluginApproval.mock.calls, api.removeAgentPlugin.mock.calls]).toEqual([[['tide-table', false]], [['tide-table', 'times', 'ask']], [['tide-table']]]);
  });
});
