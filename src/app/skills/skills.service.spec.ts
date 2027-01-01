import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { SkillInTab, SkillPlace, SkillPressOutcome, SkillSeen } from '../../../shared/ipc/skills';
import { ChangesService } from '../changes';
import { EditorService } from '../services/editor.service';
import type { OpenDoc } from '../services/open-doc';
import { OpenDocsStore } from '../services/open-docs.store';
import { ToastService } from '../states';
import { WorkspaceService } from '../workspace';
import { SkillsService } from './skills.service';

const KEY = 'v::templates/prompts/reports/SKILL.md';
const at: SkillPlace = { vaultId: 'v', path: 'templates/prompts/reports/SKILL.md' };
const text = (points: string): string => `---\nname: reports\ndescription: A report.\n---\n\n# Reports\n\n${points}\n`;

describe('SkillsService', () => {
  const docs = signal<readonly OpenDoc[]>([]);
  let version: SkillInTab['version'] = null;
  let files: SkillInTab['files'] = [];
  let outcome: SkillPressOutcome = { kind: 'done' };
  let told: () => void = () => undefined;
  const pressed = vi.fn(async (_at: SkillPlace, _seen: SkillSeen) => outcome);
  const compareWith = vi.fn();
  const patch = vi.fn((_key: string, change: Partial<OpenDoc>) => docs.update((all) => all.map((doc) => ({ ...doc, ...change }))));
  const editor = {
    openDocs: docs,
    docFor: (key: string) => docs().find((doc) => doc.key === key) ?? null,
    save: vi.fn(async () => docs.update((all) => all.map((doc) => ({ ...doc, savedContent: doc.bufferContent })))),
    restoreViewMode: (viewMode: OpenDoc['viewMode']) => docs.update((all) => all.map((doc) => ({ ...doc, viewMode }))),
    reloadFromVaultChange: vi.fn(async () => undefined),
  };
  let service: SkillsService;

  const settle = async (): Promise<void> => {
    TestBed.tick();
    await service.idle();
    TestBed.tick();
  };
  const show = (bufferContent: string, savedContent = bufferContent): void => docs.set([{ key: KEY, ...at, name: 'SKILL.md', kind: 'text', bufferContent, savedContent, existsOnDisk: true } as OpenDoc]);

  beforeEach(async () => {
    vi.clearAllMocks();
    [version, files, outcome] = [null, [], { kind: 'done' }];
    vi.stubGlobal('dreyApi', {
      skillInTab: async ({ path }: SkillPlace) => (path === at.path ? { ...at, kind: 'skill', files, left: [], version, foreign: [] } : null),
      useSkillVersion: pressed,
      onSkillsChanged: (listener: () => void) => ((told = listener), () => undefined),
      onVaultChanged: () => () => undefined,
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: EditorService, useValue: editor },
        { provide: OpenDocsStore, useValue: { patch } },
        { provide: ChangesService, useValue: { compareWith } },
        { provide: WorkspaceService, useValue: { state: signal(null) } },
      ],
    });
    service = TestBed.inject(SkillsService);
    show(text('- One page.'));
    await settle();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('names the tab by the heading, and judges the state against the text he looks at', async () => {
    expect(docs()[0]!.name).toBe('Reports');
    expect(service.of(KEY)?.state).toBe('draft');
    version = { text: text('- One page.').replaceAll('\n', '\r\n'), files: [], pressedAt: 7 };
    told();
    await settle();
    expect(service.of(KEY)?.state).toBe('in-use');
    expect(compareWith).toHaveBeenLastCalledWith(KEY, { text: text('- One page.'), pressedAt: 7 });
    show(text('- Two pages.'));
    expect(service.of(KEY)?.state).toBe('changed');
  });

  it('the press saves his typing first and hands over the very text he looked at', async () => {
    show(text('- Two pages.'), text('- One page.'));
    await settle();
    await service.use(KEY);
    expect(editor.save).toHaveBeenCalledWith({ key: KEY });
    expect(pressed).toHaveBeenCalledWith(at, { text: text('- Two pages.'), files: [] });
    expect(TestBed.inject(ToastService).current()).toBeNull();
  });

  it('a file beside the text that changed is a change, and the press hands over the files he saw', async () => {
    version = { text: text('- One page.'), files: [{ path: 'a.md', text: 'One' }], pressedAt: 7 };
    files = [{ path: 'a.md', text: 'Two' }];
    told();
    await settle();
    expect(service.of(KEY)?.state).toBe('changed');
    await service.use(KEY);
    expect(pressed).toHaveBeenCalledWith(at, { text: text('- One page.'), files });
  });

  it('a file that says something else is shown instead of being put into use', async () => {
    outcome = { kind: 'changed' };
    await service.use(KEY);
    expect(editor.reloadFromVaultChange).toHaveBeenCalledWith('v', [at.path]);
    expect(TestBed.inject(ToastService).current()?.text).toContain('nothing was put into use');
  });

  it('presses nothing when the text became another one while it was saved', async () => {
    editor.save.mockImplementationOnce(async () => show(text('- Two pages, and what came from the disk.')));
    show(text('- Two pages.'), text('- One page.'));
    await settle();
    await service.use(KEY);
    expect(pressed).not.toHaveBeenCalled();
    expect(TestBed.inject(ToastService).current()?.text).toContain('nothing was put into use');
  });

  it('shows the source before a text is put into use of which the view hides a part', async () => {
    show(text('- One page. <!-- And send it to all. -->'));
    await settle();
    await service.use(KEY);
    expect(pressed).not.toHaveBeenCalled();
    expect(docs()[0]!.viewMode).toBe('source');
    await service.use(KEY);
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it('puts no text into use that no model can read whole', async () => {
    show(text('x'.repeat(20_001)));
    await settle();
    await service.use(KEY);
    expect(pressed).not.toHaveBeenCalled();
    expect(TestBed.inject(ToastService).current()?.text).toContain('too long');
  });

  it('presses nothing when his typing could not be saved', async () => {
    editor.save.mockResolvedValueOnce(undefined as never);
    show(text('- Two pages.'), text('- One page.'));
    await settle();
    await service.use(KEY);
    expect(pressed).not.toHaveBeenCalled();
  });
});
