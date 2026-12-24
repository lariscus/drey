import { TestBed } from '@angular/core/testing';
import { DreyApi, VaultFileEntry } from '../../../../shared/ipc-api';
import { EditorService } from '../../services/editor.service';
import { LinkTargetRegistry } from '../../services/link-target-registry.service';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { LogService } from '../../services/log.service';
import { VaultService } from '../../vault';
import { WikilinkService } from './wikilink.service';

const file = (relativePath: string): VaultFileEntry => ({
  name: relativePath.slice(relativePath.lastIndexOf('/') + 1),
  relativePath,
  type: 'file',
});

/** What a link names, what a click does with it, and what the completion writes. */
describe('WikilinkService: what a target names', () => {
  let trees: Record<string, VaultFileEntry[]>;
  let created: string[];
  let service: WikilinkService;
  let editor: EditorService;

  beforeEach(async () => {
    created = [];
    trees = {
      a: ['Plan.md', 'x/Plan.md', 'x/n.md', 'f/Release 1.2.md', 'old/Log.markdown', 'z/Log.md', 'C# notes.md', 'docs/paper.pdf', 'deep/er/Topic.md'].map(file),
      b: ['Topic.md', 'far/Else.md'].map(file),
    };
    window.dreyApi = {
      getActiveVault: () => Promise.resolve('C:/a'),
      getActiveVaultId: () => Promise.resolve('a'),
      listVaults: () =>
        Promise.resolve([
          { id: 'b', name: 'B', path: 'C:/b', exists: true, active: false },
          { id: 'a', name: 'A', path: 'C:/a', exists: true, active: true },
        ]),
      listVaultFiles: (id?: string) => Promise.resolve(trees[id ?? 'a']),
      readVaultFile: () => Promise.resolve({ content: '# T\n', modifiedMs: 1 }),
      createVaultFile: (path: string) => {
        created.push(path);
        return Promise.resolve(path);
      },
    } as unknown as DreyApi;
    TestBed.resetTestingModule();
    service = TestBed.inject(WikilinkService);
    editor = TestBed.inject(EditorService);
    await TestBed.inject(VaultService).refresh();
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.removeItem('drey.editor');
  });

  it('offers no note Git ignores and gives it no say in a name, but still opens a link to it', async () => {
    const pkg: VaultFileEntry = { name: 'node_modules', relativePath: 'node_modules', type: 'directory', ignored: true, children: [file('node_modules/Topic.md'), file('node_modules/Only.md')] };
    trees['a'] = [...trees['a']!, pkg];
    await TestBed.inject(VaultService).refresh();
    const offered = service.noteNames('a', 'x/n.md');
    expect(offered.map((candidate) => candidate.path).filter((path) => path.startsWith('node_modules'))).toEqual([]);
    expect(offered.find((candidate) => candidate.path === 'deep/er/Topic.md')?.target).toBe('Topic');
    await service.open('Topic', null, 'a', 'x/n.md');
    expect(editor.activePath()).toBe('a::deep/er/Topic.md');
    await service.open('Only', null, 'a', 'x/n.md');
    expect(editor.activePath()).toBe('a::node_modules/Only.md');
  });

  it('opens a note whose name holds a dot, and creates a missing one with .md', async () => {
    await service.open('Release 1.2', null, 'a', 'x/n.md');
    expect(editor.activePath()).toBe('a::f/Release 1.2.md');
    await service.open('Release 1.3', null, 'a', 'x/n.md');
    expect(created).toEqual(['Release 1.3.md']);
  });

  it('opens a file that is no note by its name', async () => {
    expect(service.inspect('paper.pdf', 'a', 'x/n.md')).not.toBeNull();
    await service.open('paper.pdf', null, 'a', 'x/n.md');
    expect(editor.activePath()).toBe('a::docs/paper.pdf');
    expect(created).toEqual([]);
  });

  it('says that a missing file was not found and creates none', async () => {
    await service.open('gone.pdf', null, 'a', 'x/n.md');
    await service.open('gone.docx', null, 'a', 'x/n.md');
    expect(created).toEqual([]);
    expect(editor.error()).toContain('gone.docx');
  });

  it('looks at the folder again before it creates a note', async () => {
    trees['a'] = [...trees['a'], file('new/Synced.md')];
    await service.open('Synced', null, 'a', 'x/n.md');
    expect(created).toEqual([]);
    expect(editor.activePath()).toBe('a::new/Synced.md');
  });

  it('a tab without a vault: a name in the active vault wins over a shorter path elsewhere', async () => {
    await service.open('Topic', null, null, null);
    expect(editor.activePath()).toBe('a::deep/er/Topic.md');
    await service.open('Else', null, null, null);
    expect(editor.activePath()).toBe('b::far/Else.md');
  });

  it('every completion leads back to the chosen note', () => {
    const notes = service.noteNames('a', 'x/n.md');
    const target = (path: string): string | undefined => notes.find((n) => n.path === path)?.target;
    expect(target('Plan.md')).toBe('Plan.md');
    expect(target('x/Plan.md')).toBe('x/Plan');
    expect(target('old/Log.markdown')).toBe('old/Log.markdown');
    expect(target('f/Release 1.2.md')).toBe('Release 1.2');
    for (const note of notes.filter((n) => n.insert === undefined)) {
      expect(service.locate(note.target, 'a', 'x/n.md')?.path, note.path).toBe(note.path);
    }
  });

  it('writes a Markdown link for a name that [[ ]] cannot hold', () => {
    expect(service.linkTo('C# notes.md', 'a', 'x/n.md')).toBe('[C# notes](../C%23%20notes.md)');
    expect(service.linkTo('Plan.md', 'a', 'x/n.md')).toBe('[[Plan.md]]');
  });

  it('follows a Markdown link to a name with a dot, in its real spelling', () => {
    expect(service.markdownTarget('../F/release 1.2', 'a', 'x/n.md')).toBe('f/Release 1.2.md');
    expect(service.markdownTarget('gone.md#h', 'a', 'x/n.md')).toBe('x/gone.md');
    expect(service.markdownTarget('https://example.com', 'a', 'x/n.md')).toBeNull();
  });

  describe('while something could not be read', () => {
    const shut = (relativePath: string): VaultFileEntry => ({ name: relativePath, relativePath, type: 'directory', children: [], unreadable: true });
    const answer = (yes: boolean) => vi.spyOn(TestBed.inject(ConfirmDialogService), 'confirm').mockResolvedValue(yes);

    it('asks before it makes a note that may lie in an unread folder, and names the folder', async () => {
      trees['a'] = [...trees['a']!, shut('locked')];
      const confirm = answer(false);
      await service.open('Hidden', 'A heading', 'a', 'x/n.md');
      expect(created).toEqual([]);
      expect(confirm.mock.calls[0]![0].message).toContain('A/locked');
      expect(service.missingTitle('Hidden', 'a')).not.toContain('a click creates one');
      confirm.mockResolvedValue(true);
      await service.open('Hidden', null, 'a', 'x/n.md');
      expect(created).toEqual(['Hidden.md']);
    });

    it('asks for a path only when it leads into the unread folder', async () => {
      trees['a'] = [...trees['a']!, shut('locked')];
      const confirm = answer(false);
      await service.open('x/New', null, 'a', 'x/n.md');
      expect(created).toEqual(['x/New.md']);
      expect(confirm).not.toHaveBeenCalled();
      await service.open('Locked/New', null, 'a', 'x/n.md');
      expect(confirm).toHaveBeenCalledOnce();
      expect(created).toEqual(['x/New.md']);
    });

    it('asks when the vault itself cannot be listed, not when it is another vault the link does not look in', async () => {
      const list = window.dreyApi.listVaultFiles;
      let broken = 'b';
      window.dreyApi.listVaultFiles = (id) => (id === broken ? Promise.reject(new Error('EPERM')) : list(id));
      await TestBed.inject(VaultService).refresh();
      const confirm = answer(false);
      await service.open('One', null, 'a', 'x/n.md');
      expect(created).toEqual(['One.md']);
      broken = 'a';
      await service.open('Two', null, 'a', 'x/n.md');
      expect(confirm.mock.calls.map(([request]) => request.message)).toEqual([expect.stringContaining('could not be read: A.')]);
      expect(created).toEqual(['One.md']);
    });
  });

  describe('a target a plugin claims', () => {
    const opened: string[] = [];
    beforeEach(() => {
      opened.length = 0;
    });
    const register = (): (() => void) =>
      TestBed.inject(LinkTargetRegistry).register({
        claim: (target) => (/^T-\d+$/.test(target) ? { title: `Ticket ${target}`, open: () => void opened.push(target) } : null),
      });

    it('opens through the plugin and creates nothing', async () => {
      const off = register();
      expect(service.inspect('T-0121', 'a', null)).toEqual({ title: 'Ticket T-0121', ambiguous: false });
      await service.open('T-0121', null, 'a', null);
      await service.open('T-0122', null, null, null);
      expect(opened).toEqual(['T-0121', 'T-0122']);
      expect(created).toEqual([]);

      off();
      expect(service.inspect('T-0121', 'a', null)).toBeNull();
      await service.open('T-0121', null, 'a', null);
      expect(created).toEqual(['T-0121.md']);
    });

    it('a target that is the plugin\'s but not there: drawn as missing, said by the plugin, no note made', async () => {
      TestBed.inject(LinkTargetRegistry).register({
        claim: (target) => (target === 'T-0121' ? { found: false, title: 'No board', open: () => void opened.push(target) } : null),
      });
      expect(service.inspect('T-0121', 'a', null)).toBeNull();
      expect(service.missingTitle('T-0121', 'a')).toBe('No board');
      expect(service.missingTitle('Plan 2', 'a')).toContain('a click creates one');
      await service.open('T-0121', null, 'a', null);
      expect([opened, created]).toEqual([['T-0121'], []]);
    });

    it('goes on without a plugin that throws or answers nothing, and logs it once', async () => {
      const record = vi.spyOn(TestBed.inject(LogService), 'record').mockImplementation(() => undefined);
      const registry = TestBed.inject(LinkTargetRegistry);
      registry.register({
        claim: () => {
          throw new Error('broken');
        },
      });
      registry.register({ claim: () => undefined as never });
      register();
      expect(service.inspect('T-0121', 'a', null)?.title).toBe('Ticket T-0121');
      expect(service.inspect('T-0122', 'a', null)?.title).toBe('Ticket T-0122');
      expect(record).toHaveBeenCalledTimes(1);
      await service.open('Plan 2', null, 'a', null);
      expect(created).toEqual(['Plan 2.md']);
    });

    it('says why a claimed target did not open', async () => {
      TestBed.inject(LinkTargetRegistry).register({ claim: (target) => ({ title: target, open: () => Promise.reject(new Error('no answer')) }) });
      await service.open('T-0121', null, 'a', null);
      expect(editor.error()).toBe('[[T-0121]] could not be opened: no answer');
      expect(created).toEqual([]);
    });

    it('leaves a target to the note of that name', async () => {
      register();
      trees['a'] = [...trees['a'], file('t/T-0121.md')];
      await TestBed.inject(VaultService).refresh();
      await service.open('T-0121', null, 'a', null);
      expect(opened).toEqual([]);
      expect(editor.activePath()).toBe('a::t/T-0121.md');
    });

    it('changes the revision, so links on screen are drawn again', () => {
      const before = service.revision();
      const off = register();
      const during = service.revision();
      expect(during).not.toBe(before);
      off();
      expect(service.revision()).not.toBe(during);
    });
  });
});
