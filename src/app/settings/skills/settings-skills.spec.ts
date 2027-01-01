import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { SkillUsers, SkillView } from '../../../../shared/ipc/skills';
import { SkillListService, SkillRemover } from '../../skill-list';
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

  it('deletes a skill with its folder and a prompt file alone', () => {
    const { rows, files } = draw([skill('Reports'), skill('Tidy', { kind: 'prompt', path: 'templates/prompts/tidy.md' })]);
    rows.forEach((row) => row.querySelector<HTMLButtonElement>('[data-action="delete"]')!.click());
    expect(files.deleteEntries.mock.calls.map(([[target]]: any) => [target.entry.relativePath, target.entry.type])).toEqual([['templates/prompts/Reports', 'directory'], ['templates/prompts/tidy.md', 'file']]);
  });
});
