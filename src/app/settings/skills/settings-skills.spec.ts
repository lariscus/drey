import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { SkillUsers, SkillView } from '../../../../shared/ipc/skills';
import { SkillListService, SkillRemover } from '../../skill-list';
import type { AgentPluginLook, AgentPluginView } from '../../../../shared/ipc/agent-plugins';
import { PluginFolders } from '../plugin-folders/plugin-folders.service';
import { SettingsSkills } from './settings-skills';

const day = new Date(new Date().getFullYear(), 11, 27).getTime();
const skill = (name: string, more: Partial<SkillView> = {}): SkillView => ({ vaultId: 'v', path: `templates/prompts/${name}/SKILL.md`, kind: 'skill', name, line: `line of ${name}`, body: '', state: 'draft', byItself: true, foreign: [], private: false, ...more });

describe('Settings, Assistant, Skills', () => {
  function draw(skills: readonly SkillView[], users: SkillUsers | null = null) {
    const list = { skills: signal(skills), read: signal(true), users: signal(users), load: async () => undefined, canCreate: () => true, create: vi.fn(), open: vi.fn(), setByItself: vi.fn() };
    const files = { deleteEntries: vi.fn(async () => true) };
    TestBed.configureTestingModule({ providers: [{ provide: SkillListService, useValue: list }, { provide: SkillRemover, useValue: files }] });
    const fixture = TestBed.createComponent(SettingsSkills);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const rows = [...root.querySelectorAll<HTMLElement>('tbody tr')];
    return { list, files, root, rows, switches: rows.map((row) => row.querySelector<HTMLInputElement>('.sc-switch')!), versions: rows.map((row) => row.querySelector('.version')!.textContent!.replace(/\s+/g, ' ').trim()) };
  }

  it('says of each what is in use, and only one in use can be switched', () => {
    const { rows, versions, switches, list } = draw([
      skill('Reports', { state: 'changed', pressedAt: day }),
      skill('Trips', { state: 'in-use', pressedAt: day, byItself: false }),
      skill('Minutes'),
      skill('Tidy', { kind: 'prompt', path: 'templates/prompts/tidy.md' }),
    ]);
    expect(versions).toEqual(['In use since Dec 27. The file has changed since.', 'In use since Dec 27', 'Draft, only with /', 'Only with /']);
    expect(switches.map(({ checked, disabled }) => [checked, disabled])).toEqual([[true, false], [false, false], [false, true], [false, true]]);
    expect(rows[2]!.querySelector<HTMLElement>('.switch')!.title).toBe('Open it and press “Use this version” first');
    switches[0]!.click();
    expect(list.setByItself).toHaveBeenCalledWith(expect.objectContaining({ name: 'Reports' }), false);
  });

  it('names the plugin a skill comes from, which switches it and takes it away', () => {
    const { rows, versions, switches } = draw([skill('Tides', { state: 'in-use', pressedAt: day, from: 'Harbour' })]);
    expect(versions).toEqual(['From the plugin Harbour']);
    expect([switches[0]!.checked, switches[0]!.disabled, rows[0]!.querySelector<HTMLElement>('.switch')!.title, rows[0]!.querySelectorAll('button').length]).toEqual([true, true, 'Switched with its plugin', 0]);
  });

  it('tells why one that is switched on does not go along', () => {
    const { versions } = draw([skill('Reports', { state: 'in-use', pressedAt: day, left: 'no-room' })]);
    expect(versions[0]).toBe('In use since Dec 27 Offered by its name alone: too many skills. Shorten a line or switch one off.');
  });

  it('names the agents that have a skill only while a plugin says who does', () => {
    const heads = (root: HTMLElement): (string | undefined)[] => [...root.querySelectorAll('th[scope="col"]')].map((one) => one.textContent?.trim());
    expect(heads(draw([skill('Reports')]).root)).toEqual(['Skill', 'Version', 'Pia']);
    TestBed.resetTestingModule();
    const { root, rows } = draw([skill('Reports'), skill('Trips')], { reports: ['Build', 'Review'] });
    expect(heads(root)).toEqual(['Skill', 'Version', 'Pia', 'Agents']);
    expect(rows.map((row) => row.querySelector('.agents')!.textContent)).toEqual(['Build, Review', '']);
  });

  describe('with skills that are no files of his own', () => {
    const GITHUB = 'github.com/acme/skills';
    const packaged = (name: string, place: string, more: Partial<SkillView> = {}): SkillView => skill(name, { vaultId: `agent-plugin:${place}`, path: `skills/${name}/SKILL.md`, state: 'in-use', from: 'acme/skills', ...more });
    const content = (texts: Record<string, string>, version: string) => ({
      name: GITHUB, title: 'acme/skills', version, servers: [], origin: { kind: 'github' as const, owner: 'acme', repo: 'skills', path: '', ref: version, commit: version },
      skills: Object.entries(texts).map(([name, body]) => ({ path: `skills/${name}/SKILL.md`, text: `---\ndescription: x\n---\n${body}` })),
    });
    const look = (texts: Record<string, string>, version: string): AgentPluginLook => ({ folder: GITHUB, content: content(texts, version), findings: [], seen: version });
    const view = (now: AgentPluginView['now']): AgentPluginView => ({ agreed: { ...content({ e2e: 'A', go: 'A' }, 'v1.4'), folder: GITHUB, agreedAt: day, enabled: true, approvals: [] }, now });
    const LARGE = packaged('large', 'drey-plugin:crew/large', { from: 'Crew', state: 'draft', byItself: false, tooLong: true });
    const SMALL = packaged('small', 'drey-plugin:crew/small', { from: 'Crew', state: 'draft', byItself: false });

    async function over(views: readonly AgentPluginView[], skills: readonly SkillView[], users: SkillUsers | null = null) {
      const api = { lookAtSkills: vi.fn(), askForSkillNews: vi.fn(async () => undefined), listAgentPlugins: async () => views };
      vi.stubGlobal('dreyApi', api);
      const drawn = draw(skills, users);
      const folders = TestBed.inject(PluginFolders);
      await vi.waitFor(() => expect(api.askForSkillNews).toHaveBeenCalledTimes(1));
      TestBed.tick();
      const versions = drawn.rows.map((row) => row.querySelector('.version')!.textContent!.replace(/\s+/g, ' ').trim());
      const buttons = drawn.rows.map((row) => [...row.querySelectorAll<HTMLElement>('button')].map(({ dataset }) => dataset['action']));
      return { ...drawn, api, folders, versions, buttons };
    }
    afterEach(() => vi.unstubAllGlobals());

    it('says at the skill that differs which version is out, and shows the changes there', async () => {
      const { versions, buttons, rows, folders } = await over([view({ kind: 'changed', look: look({ e2e: 'B', go: 'A' }, 'v1.5') })], [packaged('e2e', GITHUB), packaged('go', GITHUB)]);
      expect(versions).toEqual(['acme/skills v1.4 v1.5 is out', 'acme/skills v1.4']);
      expect(buttons).toEqual([['show-changes'], ['open']]);
      rows[0]!.querySelector<HTMLElement>('[data-action="show-changes"]')!.click();
      expect(folders.page()).toMatchObject({ kind: 'changes', look: { content: { version: 'v1.5' } } });
    });

    it('says it at every skill of the source where only a new one came, and why there is no news', async () => {
      const both = [packaged('e2e', GITHUB), packaged('go', GITHUB)];
      expect((await over([view({ kind: 'changed', look: look({ e2e: 'A', go: 'A', more: 'A' }, 'v1.5') })], both)).versions).toEqual(['acme/skills v1.4 v1.5 is out', 'acme/skills v1.4 v1.5 is out']);
      TestBed.resetTestingModule();
      expect((await over([view({ kind: 'unread', finding: { at: GITHUB, reason: 'unreachable' } })], both)).versions[0]).toBe('acme/skills v1.4 GitHub cannot be reached.');
    });

    it('shows the text of a plugin’s skill before its switch goes on, and keeps the one that is too long off', async () => {
      const { switches, versions, rows, api, folders } = await over([], [LARGE, SMALL]);
      expect(versions).toEqual(['Crew', 'Crew']);
      expect(switches.map(({ checked, disabled }) => [checked, disabled])).toEqual([[false, true], [false, false]]);
      expect(rows[0]!.querySelector<HTMLElement>('.switch')!.title).toContain('at most 20,000 characters');
      api.lookAtSkills.mockResolvedValue({ kind: 'look', look: look({ small: 'A' }, 'v1') });
      switches[1]!.click();
      expect(switches[1]!.checked).toBe(false);
      await vi.waitFor(() => expect(folders.page()).toMatchObject({ kind: 'add' }));
      expect(api.lookAtSkills).toHaveBeenCalledWith('drey-plugin:crew/small');
    });

    it('names the agents at the one of a name that they get', async () => {
      const { rows } = await over([view({ kind: 'reading' })], [skill('go'), packaged('go', GITHUB), packaged('small', GITHUB), SMALL], { go: ['Build'], small: ['Docs'] });
      expect(rows.map((row) => row.querySelector('.agents')!.textContent)).toEqual(['Build', '', '', 'Docs']);
    });
  });

  it('deletes a skill with its folder and a prompt file alone', () => {
    const { rows, files } = draw([skill('Reports'), skill('Tidy', { kind: 'prompt', path: 'templates/prompts/tidy.md' })]);
    rows.forEach((row) => row.querySelector<HTMLButtonElement>('[data-action="delete"]')!.click());
    expect(files.deleteEntries.mock.calls.map(([[target]]: any) => [target.entry.relativePath, target.entry.type])).toEqual([['templates/prompts/Reports', 'directory'], ['templates/prompts/tidy.md', 'file']]);
  });
});
