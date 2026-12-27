import { TestBed } from '@angular/core/testing';
import type { DreyApi, VaultFileEntry, VaultStatus } from '../../../shared/ipc-api';
import { CalendarService } from '../calendar';
import { VaultService } from '../vault';
import { EditorService } from './editor.service';
import { EntryTemplateService } from './entry-template.service';

/** The daily notes once a notes folder stands beside the project (ADR-0149): new ones there, the old ones where they are. */
describe('daily notes beside a project', () => {
  const file = (relativePath: string): VaultFileEntry => ({ name: relativePath.split('/').pop()!, relativePath, type: 'file' });
  const NOTES_DAY = 'journal/2026/12/2026-12-24.md';
  const PROJECT_DAY = 'daily/2026/12/2026-12-10.md';
  const trees: Record<string, VaultFileEntry[]> = { notes: [file(NOTES_DAY), file('journal/2026/12/2026-12-23.md')], main: [file(PROJECT_DAY), file('daily/2026/12/2026-12-24.md')] };
  const written = vi.fn();
  /** Chooses the notes folder while Drey runs. */
  let choose: () => Promise<void>;

  const listed = (notes: boolean): VaultStatus[] => [
    { id: 'main', name: 'main', path: 'E:/main', exists: true, active: true },
    ...(notes ? [{ id: 'notes', name: 'notes', path: 'E:/notes', exists: true, active: false, notes: true as const, dailyDir: 'journal', templatesDir: 'patterns' }] : []),
  ];
  const saveNote = vi.fn((note: { body: string }) => Promise.resolve({ content: note.body, modifiedMs: 2 }));

  async function start(notes: boolean, known = true): Promise<EditorService> {
    let vaults = listed(notes);
    choose = async () => {
      vaults = listed(true);
      await TestBed.inject(VaultService).refresh();
    };
    window.dreyApi = {
      getActiveVault: () => Promise.resolve('E:/main'),
      getActiveVaultId: () => Promise.resolve('main'),
      listVaults: () => Promise.resolve(vaults),
      listVaultFiles: (id: string) => Promise.resolve(trees[id] ?? []),
      readVaultFileIfPresent: (path: string, id: string) => Promise.resolve(trees[id]!.some((entry) => entry.relativePath === path) ? { content: `${id} ${path}`, modifiedMs: 1 } : null),
      readVaultFile: (path: string, id: string) => Promise.resolve({ content: `${id} ${path}`, modifiedMs: 1 }),
      buildDailyNoteContent: () => Promise.resolve('# draft\n'),
      writeVaultFile: written,
      saveNote,
    } as unknown as DreyApi;
    if (known) {
      await TestBed.inject(VaultService).refresh();
    }
    return TestBed.inject(EditorService);
  }
  const dots = (): string[] => {
    const calendar = TestBed.inject(CalendarService);
    calendar.setMonth(2026, 11);
    return calendar.weeks().flat().filter((day) => day.hasNote).map((day) => day.iso);
  };

  beforeEach(() => {
    written.mockReset();
    saveNote.mockClear();
  });
  afterEach(() => delete (window as { dreyApi?: unknown }).dreyApi);

  it('opens the note of the notes folder first, then the one the project has', async () => {
    const editor = await start(true);
    await editor.openDailyNote('2026-12-24');
    expect(editor.activePath()).toBe(`notes::${NOTES_DAY}`);
    await editor.openDailyNote('2026-12-10');
    expect(editor.activePath()).toBe(`main::${PROJECT_DAY}`);
    expect(editor.activeIsDraft()).toBe(false);
  });

  it('drafts a day without a note in the notes folder, and writes nothing', async () => {
    const editor = await start(true);
    await editor.openDailyNote('2026-12-11');
    expect(editor.activePath()).toBe('notes::journal/2026/12/2026-12-11.md');
    expect(editor.activeIsDraft()).toBe(true);
    expect(written).not.toHaveBeenCalled();
  });

  it('drafts it there too when the folders are not known yet', async () => {
    const editor = await start(true, false);
    await editor.openDailyNote('2026-12-11');
    expect(editor.activePath()).toBe('notes::journal/2026/12/2026-12-11.md');
  });

  it('writes a draft from before the notes folder was chosen into the notes folder', async () => {
    const editor = await start(false);
    await editor.openDailyNote('2026-12-11');
    editor.updateBuffer(editor.activePath()!, 'typed');
    await choose();
    await editor.save();
    expect(saveNote).toHaveBeenCalledWith(expect.objectContaining({ vaultId: 'notes', path: 'journal/2026/12/2026-12-11.md', body: 'typed' }));
    expect(editor.openDocs().map((doc) => doc.key)).toEqual(['notes::journal/2026/12/2026-12-11.md']);
  });

  it('opens a day in the notes folder though its untouched draft stands in the project', async () => {
    const editor = await start(false);
    await editor.openDailyNote('2026-12-11');
    await choose();
    await editor.openDailyNote('2026-12-11');
    expect(editor.openDocs().map((doc) => doc.key)).toEqual(['notes::journal/2026/12/2026-12-11.md']);
  });

  it('saves a note the project has where it is', async () => {
    const editor = await start(true);
    await editor.openDailyNote('2026-12-10');
    editor.updateBuffer(editor.activePath()!, 'typed');
    await editor.save();
    expect(saveNote).toHaveBeenCalledWith(expect.objectContaining({ vaultId: 'main', path: PROJECT_DAY }));
  });

  it('opens the entry block of the notes folder, made from the one in effect', async () => {
    const editor = await start(true);
    trees['main']!.push(file('templates/entry.md'));
    try {
      const entry = TestBed.inject(EntryTemplateService);
      TestBed.tick();
      await vi.waitFor(() => expect(entry.pattern()).toBe('main templates/entry.md'));
      expect(entry.path()).toBe('patterns/entry.md');
      written.mockImplementation((path: string, _text: string, id: string) => void trees[id]!.push(file(path)));
      await entry.open();
      expect(written).toHaveBeenCalledWith('patterns/entry.md', 'main templates/entry.md\n', 'notes', { announce: true });
      expect(editor.activePath()).toBe('notes::patterns/entry.md');
      expect(entry.pattern()).toBe('notes patterns/entry.md');
    } finally {
      trees['main']!.pop();
      trees['notes']!.pop();
    }
  });

  it('puts the caret of a new day under its time heading, and leaves the one of a day that is there', async () => {
    const editor = await start(true);
    const head = '---\ntitle: x\n---\n\n# 2026-12-11\n\n## 05:39\n';
    for (const [text, place] of [[head, head.length], [`${head}\n## Tasks\n`, head.length], ['# Day\n\nPlan\n', 12]] as const) {
      window.dreyApi!.buildDailyNoteContent = () => Promise.resolve(text);
      await editor.openDailyNote('2026-12-11');
      expect(editor.caretFor(editor.activePath()!)?.head).toBe(place);
      await editor.closeTab(editor.activePath()!, { silent: true });
    }
    await editor.openDailyNote('2026-12-24');
    expect(editor.caretFor(editor.activePath()!)).toBeUndefined();
  });

  it('marks the days of both in the calendar', async () => {
    await start(true);
    expect(dots()).toEqual(['2026-12-10', '2026-12-23', '2026-12-24']);
  });

  it('stays in the project while no notes folder is chosen', async () => {
    const editor = await start(false);
    await editor.openDailyNote('2026-12-11');
    expect(editor.activePath()).toBe('main::daily/2026/12/2026-12-11.md');
    expect(dots()).toEqual(['2026-12-10', '2026-12-24']);
  });
});
