import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { WorkspaceSourceView, WorkspaceView } from '../../../../shared/ipc-api';
import { PIA_ACCESS_INITIAL, applyPiaChange, type PiaAccess, type PiaChange } from '../../../../packages/workspace/src/pia-access';
import { WorkspaceAccess } from './workspace-access';
import { piaRuleKeyFor, piaSourceKey } from '../../workspace';

function source(kind: WorkspaceSourceView['kind'], name: string, folder: string, extra: Partial<WorkspaceSourceView> = {}): WorkspaceSourceView {
  return { name, kind, path: `E:/${folder}`, written: '', exists: true, located: true, vaultId: `v-${name}`, ...extra };
}

const MAIN = source('main', 'Drey', 'Notes/Drey', { written: '.', located: false });
const REPO = source('repository', 'drey', 'projects/Drey', { git: true });
const GONE = source('repository', 'lariscus', 'projects/lariscus', { git: true, exists: false, url: 'https://x/l.git' });

function view(pia?: PiaAccess, sources: WorkspaceSourceView[] = [MAIN, REPO, GONE]): WorkspaceView {
  return {
    id: 'drey',
    name: 'Drey',
    color: '',
    icon: '',
    mainFolder: 'E:/Notes/Drey',
    definitionIn: 'main',
    definitionFile: 'E:/Notes/Drey/.drey/workspace.md',
    ticketStore: 'E:/Notes/Drey/.drey/tickets',
    active: true,
    exists: true,
    purpose: '',
    sources,
    noteFolders: {},
    problems: [],
    ...(pia === undefined ? {} : { pia }),
  };
}

describe('the key of a source and of a picked folder (req-814; a source’s root since req-820)', () => {
  it('names the main folder `main` and every other source by its name', () => {
    expect(piaSourceKey(MAIN)).toBe('main');
    expect(piaSourceKey(REPO)).toBe('drey');
  });

  it('places a picked folder inside the source it lies in, with its case and forward slashes', () => {
    expect(piaRuleKeyFor('E:\\Notes\\Drey\\Journal\\Finance', [MAIN, REPO])).toBe('main/Journal/Finance');
    expect(piaRuleKeyFor('e:/notes/drey/journal', [MAIN, REPO])).toBe('main/journal');
    expect(piaRuleKeyFor('E:/projects/Drey/src/private/', [MAIN, REPO])).toBe('drey/src/private');
  });

  it('req-820: names a source’s own root as the source — the lists have no row per source, so the root goes on a list as the source', () => {
    expect(piaRuleKeyFor('E:\\Notes\\Drey', [MAIN, REPO])).toBe('main');
    expect(piaRuleKeyFor('e:/notes/drey/', [MAIN, REPO])).toBe('main');
    expect(piaRuleKeyFor('E:/projects/Drey', [MAIN, REPO])).toBe('drey');
  });

  it('req-820: a folder inside two sources — one lies inside the other — is named by the nearer one, whatever their order', () => {
    const inner = source('repository', 'x', 'Notes/Drey/Repositories/x', { git: true });
    expect(piaRuleKeyFor('E:/Notes/Drey/Repositories/x/src', [MAIN, inner])).toBe('x/src');
    expect(piaRuleKeyFor('E:/Notes/Drey/Repositories/x/src', [inner, MAIN])).toBe('x/src');
    expect(piaRuleKeyFor('E:/Notes/Drey/Repositories/x', [MAIN, inner])).toBe('x');
    expect(piaRuleKeyFor('E:/Notes/Drey/Repositories', [MAIN, inner])).toBe('main/Repositories');
  });

  it('places nothing: a folder outside the workspace, or inside a source that is not on this device', () => {
    expect(piaRuleKeyFor('E:/elsewhere', [MAIN, REPO])).toBeNull();
    expect(piaRuleKeyFor('E:/Notes/DreyOther/x', [MAIN, REPO])).toBeNull();
    expect(piaRuleKeyFor('E:/projects/lariscus/x', [MAIN, REPO, GONE])).toBeNull();
    expect(piaRuleKeyFor('E:/projects/lariscus', [MAIN, REPO, GONE])).toBeNull();
  });
});

describe('the card *Pia’s access* over lists that cannot be read (req-814)', () => {
  it('says so and takes no change', async () => {
    await TestBed.configureTestingModule({ imports: [WorkspaceAccess] }).compileComponents();
    const fixture = TestBed.createComponent(WorkspaceAccess);
    const right: PiaAccess = { default: 'open', folders: { 'main/journal': 'local' } };
    fixture.componentRef.setInput('workspace', { ...view(right), problems: ['"pia.folders: x" names no folder inside a source; the rule is left out.'] });
    fixture.componentRef.setInput('right', right);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[data-error="pia-unreadable"]')).not.toBeNull();
    const buttons = [...element.querySelectorAll<HTMLButtonElement>('button[data-action]')];
    expect(buttons.length).toBeGreaterThan(3);
    expect(buttons.every((button) => button.disabled)).toBe(true);
  });
});

describe('the card *Pia’s access* in its second shape (req-814, req-820): two lists, every rule on one of them, and every change reported', () => {
  let fixture: ComponentFixture<WorkspaceAccess>;
  const emitted: PiaChange[] = [];
  const added: string[] = [];
  const card = (): HTMLElement => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-settings-section="pia-access"]')!;
  const rows = (list: string): string[] =>
    [...card().querySelectorAll<HTMLElement>(`[data-pia-entry][data-pia-list="${list}"]`)].map((row) => `${row.dataset['piaEntry']}:${row.querySelector('.sc-name')?.textContent}:${row.querySelector('.sc-desc')?.textContent ?? ''}`);
  const names = (): string[] => [...card().querySelectorAll<HTMLElement>('.sc-name')].map((name) => name.textContent ?? '');
  /** The explanation under the row named `label`: a list's heading, or the quiet row for the rest. */
  const descriptionOf = (label: string): string | null | undefined => [...card().querySelectorAll<HTMLElement>('.sc-name')].find((name) => name.textContent === label)?.nextElementSibling?.textContent;
  const click = (selector: string): void => {
    const button = card().querySelector<HTMLButtonElement>(selector);
    if (button === null) {
      throw new Error(`no button for ${selector}`);
    }
    button.click();
  };
  /** The card with `right` to show — the workspace's when left out. */
  const show = (workspace: WorkspaceView, right?: PiaAccess, notice: string | null = null): void => {
    fixture.componentRef.setInput('workspace', workspace);
    fixture.componentRef.setInput('right', right ?? workspace.pia ?? PIA_ACCESS_INITIAL);
    fixture.componentRef.setInput('notice', notice);
    fixture.detectChanges();
  };

  beforeEach(async () => {
    emitted.length = 0;
    added.length = 0;
    await TestBed.configureTestingModule({ imports: [WorkspaceAccess] }).compileComponents();
    fixture = TestBed.createComponent(WorkspaceAccess);
    fixture.componentInstance.changed.subscribe((pia) => emitted.push(pia));
    fixture.componentInstance.addFolder.subscribe((state) => added.push(state));
  });

  it('shows one sentence and the three lists, each with *Add folder…* — and no entry, no select, no row for the rest while the right is the initial one', () => {
    show(view());
    expect(card().querySelector('.sc-head')?.textContent?.trim()).toBe('Assistant access');
    expect(card().querySelector('[data-pia-lead]')?.textContent).toBe('Choose which folders the model may read and which it never reads.');
    expect(names()).toEqual(['Allow', '', 'Private', '', 'Deny', '']);
    expect(descriptionOf('Allow')).toBe('The model may read these.');
    expect(descriptionOf('Private')).toBe('Only models you trust with private folders read here.');
    expect(descriptionOf('Deny')).toBe('The model never reads these.');
    expect(card().querySelector('[data-action="add-folder"][data-list="local"]')?.textContent).toContain('Add folder');
    expect(card().querySelector('[data-action="add-folder"][data-list="allow"]')?.textContent).toContain('Add folder');
    expect(card().querySelector('[data-action="add-folder"][data-list="deny"]')?.textContent).toContain('Add folder');
    // *Add folder…* stands in a row of its own, under the list's rows — as *Add folder* does in the card above.
    expect(card().querySelector('[data-action="add-folder"][data-list="deny"]')!.closest('app-set-row')!.querySelector('.sc-name')?.textContent).toBe('');
    expect(card().querySelectorAll('[data-pia-entry]')).toHaveLength(0);
    expect(card().querySelector('select')).toBeNull();
    expect(card().querySelector('[data-action="default-reset"]')).toBeNull();
    expect(card().querySelector('[data-error="pia-folder"]')).toBeNull();
  });

  it("a workspace whose file says nothing, and an older main process, both show empty lists: every folder is on no list", () => {
    show(view(PIA_ACCESS_INITIAL));
    expect(card().querySelectorAll('[data-pia-entry]')).toHaveLength(0);
    show(view(undefined));
    expect(card().querySelectorAll('[data-pia-entry]')).toHaveLength(0);
  });

  it('lists by state what is allowed, local only and denied — a source by its name and line, a folder by its name and source; a folder stored as `ask` is on no list', () => {
    const right: PiaAccess = { default: 'ask', sources: { main: 'open', drey: 'none', lariscus: 'none' }, folders: { 'main/journal': 'open', 'drey/private': 'none', 'main/notes': 'ask', 'main/finance': 'local' } };
    show(view(right));
    expect(rows('allow')).toEqual(['main:Drey:Main folder · E:/Notes/Drey', 'main/journal:journal:In Drey']);
    expect(rows('deny')).toEqual(['drey:drey:Git repository · E:/projects/Drey', 'lariscus:lariscus:Git repository · Not on this device', 'drey/private:private:In drey']);
    expect(rows('local')).toEqual(['main/finance:finance:In Drey']);
    expect(card().querySelector('[data-pia-entry="main/notes"]')).toBeNull();
    expect(card().querySelector('[data-pia-entry="main/journal"] [data-action="remove"]')?.textContent).toBe('Remove');
  });

  it('finds a source’s rule as the gate finds it: written in another case in the file, the source still stands on its list, and *Remove* takes the rule as it is written', () => {
    const right: PiaAccess = { default: 'ask', sources: { MAIN: 'open', Drey: 'none' } };
    show(view(right));
    expect(rows('allow')).toEqual(['MAIN:Drey:Main folder · E:/Notes/Drey']);
    expect(rows('deny')).toEqual(['Drey:drey:Git repository · E:/projects/Drey']);
    click('[data-pia-entry="Drey"] [data-action="remove"]');
    expect(emitted).toEqual([{ op: 'remove', list: 'sources', key: 'Drey' }]);
  });

  it('does not hide a rule on a source the workspace no longer has: it stands on its list as what it is, and *Remove* takes it', () => {
    const right: PiaAccess = { default: 'ask', sources: { old: 'none', main: 'open' }, folders: { 'old/docs': 'open' } };
    show(view(right));
    expect(rows('deny')).toEqual(['old:old:Not a folder of this workspace']);
    expect(rows('allow')).toEqual(['main:Drey:Main folder · E:/Notes/Drey', 'old/docs:docs:In old']);
    click('[data-pia-entry="old"] [data-action="remove"]');
    expect(emitted).toEqual([{ op: 'remove', list: 'sources', key: 'old' }]);
  });

  it('shows the right it is given', () => {
    show(view({ default: 'ask', sources: { main: 'open' } }), { default: 'ask', sources: { drey: 'open' } });
    expect(rows('allow')).toEqual(['drey:drey:Git repository · E:/projects/Drey']);
  });

  it('*Remove* reports one rule change: the folder’s rule, or the source’s', () => {
    const right: PiaAccess = { default: 'ask', sources: { main: 'open', drey: 'none' }, folders: { 'main/journal': 'none' } };
    show(view(right));
    click('[data-pia-entry="main/journal"] [data-action="remove"]');
    expect(emitted).toEqual([{ op: 'remove', list: 'folders', key: 'main/journal' }]);
    click('[data-pia-entry="main"] [data-action="remove"]');
    expect(emitted[1]).toEqual({ op: 'remove', list: 'sources', key: 'main' });
  });

  it('*Add folder…* reports the state of its list and writes nothing itself', () => {
    show(view());
    click('[data-action="add-folder"][data-list="allow"]');
    click('[data-action="add-folder"][data-list="deny"]');
    expect(added).toEqual(['open', 'none']);
    click('[data-action="add-folder"][data-list="local"]');
    expect(added).toEqual(['open', 'none', 'local']);
    expect(emitted).toEqual([]);
  });

  it('while the file’s default is not *ask*: a quiet row says what the rest is, and a rule stored `ask` stands on no list', () => {
    const right: PiaAccess = { default: 'none', sources: { main: 'open' }, folders: { 'main/journal': 'ask', 'main/finance': 'none' } };
    show(view(right));
    expect(card().querySelector('[data-pia-lead]')?.textContent).toBe('Choose which folders the model may read and which it never reads.');
    const rest = card().querySelector<HTMLElement>('[data-action="default-reset"]')!.closest('app-set-row')!;
    expect(rest.querySelector('.sc-name')?.textContent).toBe('All other folders');
    expect(rest.querySelector('.sc-desc')?.textContent).toBe('Current access: Deny');
    expect(rest.querySelector('[data-action="default-reset"]')?.textContent).toBe('Reset');
    expect(names()).toEqual(['All other folders', 'Allow', 'Drey', '', 'Private', '', 'Deny', 'finance', '']);
    expect(rows('allow')).toEqual(['main:Drey:Main folder · E:/Notes/Drey']);
    expect(rows('deny')).toEqual(['main/finance:finance:In Drey']);
    expect(card().querySelector('[data-pia-entry="main/journal"]')).toBeNull();
    expect(emitted).toEqual([]);
  });

  it('the way back reports the right with the default *ask* and every rule as it was; then the lists are three again', () => {
    const right: PiaAccess = { default: 'none', sources: { main: 'open' }, folders: { 'main/journal': 'ask', 'main/finance': 'none' } };
    show(view(right));
    click('[data-action="default-reset"]');
    expect(emitted).toEqual([{ op: 'default', state: 'ask' }]);
    show(view(applyPiaChange(right, emitted[0])));
    expect(names()).toEqual(['Allow', 'Drey', '', 'Private', '', 'Deny', 'finance', '']);
    expect(card().querySelector('[data-action="default-reset"]')).toBeNull();
    expect(card().querySelector('[data-pia-entry="main/journal"]')).toBeNull();
  });

  it('a default that is not *ask* without a rule on request: the quiet row, and no list for it', () => {
    show(view({ default: 'open', sources: { drey: 'none' } }));
    expect(names()).toEqual(['All other folders', 'Allow', '', 'Private', '', 'Deny', 'drey', '']);
    expect(card().querySelector('[data-action="default-reset"]')!.closest('app-set-row')!.querySelector('.sc-desc')?.textContent).toBe('Current access: Allow');
    expect(rows('deny')).toEqual(['drey:drey:Git repository · E:/projects/Drey']);
  });

  it('names a marked folder that is not there: its rule still counts, and it can be removed', () => {
    show({ ...view({ default: 'ask', folders: { 'main/Acme': 'local', 'main/Beta': 'local' } }), piaMissing: ['main/Acme'] });
    expect(rows('local')).toEqual(['main/Acme:Acme:Folder not found in Drey. If you renamed it, add it again under its new name.', 'main/Beta:Beta:In Drey']);
    expect(card().querySelector('[data-pia-entry="main/Acme"] [data-action="remove"]')).not.toBeNull();
  });

  it('shows why a folder was not placed', () => {
    show(view(), undefined, 'This folder is not inside a folder of this workspace.');
    expect(card().querySelector('[role="alert"][data-error="pia-folder"]')?.textContent).toContain('This folder is not inside a folder of this workspace.');
  });
});
