import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RenameLinksPreview, RenameLinksResult } from '../../../shared/ipc-api';
import type { LinkReplacement } from '../../../shared/link-scan';
import { ConfirmDialogService } from '../services/confirm-dialog.service';
import { EditorService } from '../services/editor.service';
import { SettingsService } from '../services/settings.service';
import { VaultService } from '../vault';
import { LinkUpdateDialog } from './link-update-dialog';
import { LinkUpdateService } from './link-update.service';

const PREVIEW: RenameLinksPreview = {
  files: [{ path: 'a.md', newPath: 'a.md', links: 1, before: '[[Old]]', after: '[[New]]' }],
  assets: [],
};

const REPLACEMENTS: LinkReplacement[] = [{ kind: 'wikilink', bracketed: false, target: 'Old', text: 'New' }];

const RESULT: RenameLinksResult = {
  path: 'New.md',
  written: ['a.md'],
  buffers: [{ path: 'dirty.md', replacements: REPLACEMENTS }],
  assets: [{ kind: 'move', from: 'attachments/x.png', to: 'sub/attachments/x.png' }],
  failed: [],
};

describe('LinkUpdateService', () => {
  let service: LinkUpdateService;
  const mode = signal<'ask' | 'always' | 'never'>('ask');
  const vault = {
    previewRename: vi.fn(),
    renameWithLinks: vi.fn(),
    renameEntry: vi.fn(),
  };
  const editor = {
    openDocs: signal([
      {
        kind: 'text',
        vaultId: 'v1',
        path: 'dirty.md',
        existsOnDisk: true,
        savedContent: '[[Old]]',
        bufferContent: '[[Old]] edited',
      },
      { kind: 'text', vaultId: 'v1', path: 'clean.md', existsOnDisk: true, savedContent: 'x', bufferContent: 'x' },
      { kind: 'text', vaultId: 'v2', path: 'far.md', existsOnDisk: true, savedContent: 'x', bufferContent: 'y' },
    ]),
    retargetTabs: vi.fn(),
    relinkBuffer: vi.fn((_key: string, _replacements: readonly LinkReplacement[]) => true),
    reloadFromVaultChange: vi.fn().mockResolvedValue(undefined),
  };
  const dialogs = { message: vi.fn(), confirm: vi.fn() };
  const settings = {
    config: () => ({ vault: { updateLinksOnRename: mode() } }),
    setUpdateLinksOnRename: vi.fn().mockResolvedValue(undefined),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mode.set('ask');
    vault.previewRename.mockResolvedValue(PREVIEW);
    vault.renameWithLinks.mockResolvedValue(RESULT);
    vault.renameEntry.mockResolvedValue('New.md');
    TestBed.configureTestingModule({
      providers: [
        { provide: VaultService, useValue: vault },
        { provide: EditorService, useValue: editor },
        { provide: SettingsService, useValue: settings },
        { provide: ConfirmDialogService, useValue: dialogs },
      ],
    });
    service = TestBed.inject(LinkUpdateService);
  });

  /** Answers the dialog as soon as the preview has put it up. */
  async function answerWhenAsked(choice: 'update' | 'rename' | 'cancel', dontAsk = false): Promise<void> {
    await vi.waitFor(() => expect(service.pending()).not.toBeNull());
    service.answer(choice, dontAsk);
  }

  it('never: renames without looking for links', async () => {
    mode.set('never');
    expect(await service.rename('v1', 'Old.md', 'v1', 'New.md')).toBe('New.md');
    expect(vault.previewRename).not.toHaveBeenCalled();
    expect(vault.renameEntry).toHaveBeenCalledWith('Old.md', 'New.md', 'v1', 'v1');
    expect(editor.retargetTabs).toHaveBeenCalledWith('v1::Old.md', 'v1::New.md');
  });

  it('skips the dialog when nothing would change', async () => {
    vault.previewRename.mockResolvedValue({ files: [], assets: [] });
    expect(await service.rename('v1', 'Old.md', 'v1', 'New.md')).toBe('New.md');
    expect(service.pending()).toBeNull();
    expect(vault.renameWithLinks).not.toHaveBeenCalled();
    expect(vault.renameEntry).toHaveBeenCalled();
  });

  it('ask + update: hands dirty notes over as buffers and patches them in place', async () => {
    const done = service.rename('v1', 'Old.md', 'v1', 'New.md');
    await answerWhenAsked('update');
    expect(await done).toBe('New.md');

    const request = vault.renameWithLinks.mock.calls[0][0];
    expect(request.buffers).toEqual([{ path: 'dirty.md', content: '[[Old]] edited' }]);
    expect(editor.retargetTabs).toHaveBeenCalledWith('v1::Old.md', 'v1::New.md');
    expect(editor.retargetTabs).toHaveBeenCalledWith('v1::attachments/x.png', 'v1::sub/attachments/x.png');
    expect(editor.relinkBuffer).toHaveBeenCalledWith('v1::dirty.md', REPLACEMENTS);
    expect(editor.reloadFromVaultChange).toHaveBeenCalledWith('v1', ['a.md']);
    expect(settings.setUpdateLinksOnRename).not.toHaveBeenCalled();
  });

  it('a tab edited while the dialog is open goes to the apply as a buffer (review finding 4)', async () => {
    const before = editor.openDocs();
    const done = service.rename('v1', 'Old.md', 'v1', 'New.md');
    await vi.waitFor(() => expect(service.pending()).not.toBeNull());
    editor.openDocs.set(
      before.map((d) => (d.path === 'clean.md' ? { ...d, bufferContent: '[[Old]] typed meanwhile' } : d)),
    );
    service.answer('update', false);
    await done;
    editor.openDocs.set(before);

    const request = vault.renameWithLinks.mock.calls[0][0];
    expect(request.buffers).toEqual([
      { path: 'dirty.md', content: '[[Old]] edited' },
      { path: 'clean.md', content: '[[Old]] typed meanwhile' },
    ]);
  });

  it('names an unsaved note whose tab is gone by the time its links are due', async () => {
    mode.set('always');
    editor.relinkBuffer.mockReturnValueOnce(false);
    await service.rename('v1', 'Old.md', 'v1', 'New.md');
    expect(dialogs.message).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('dirty.md') }));
  });

  it('a check that fails asks whether to rename anyway', async () => {
    vault.previewRename.mockRejectedValue(new Error('EPERM'));
    dialogs.confirm.mockResolvedValueOnce(false);
    expect(await service.rename('v1', 'Old.md', 'v1', 'New.md')).toBeNull();
    expect(vault.renameEntry).not.toHaveBeenCalled();

    dialogs.confirm.mockResolvedValueOnce(true);
    expect(await service.rename('v1', 'Old.md', 'v1', 'New.md')).toBe('New.md');
    expect(vault.renameEntry).toHaveBeenCalledTimes(1);
  });

  it('names a note that could not be read, also when no link changes', async () => {
    vault.previewRename.mockResolvedValue({ files: [], assets: [], unread: ['broken.md'] });
    expect(await service.rename('v1', 'Old.md', 'v1', 'New.md')).toBe('New.md');
    expect(dialogs.message).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('broken.md') }));
  });

  it('the question names the notes that could not be read, and they are not told again', async () => {
    vault.previewRename.mockResolvedValue({ ...PREVIEW, unread: ['broken.md'] });
    vault.renameWithLinks.mockResolvedValue({ ...RESULT, failed: [{ path: 'broken.md', reason: 'the note could not be read' }] });
    const dialog = TestBed.createComponent(LinkUpdateDialog);
    const done = service.rename('v1', 'Old.md', 'v1', 'New.md');
    await vi.waitFor(() => expect(service.pending()).not.toBeNull());
    await dialog.whenStable();
    expect((dialog.nativeElement as HTMLElement).querySelector('.preview')?.textContent).toContain('broken.md');
    service.answer('update', false);
    await done;
    expect(dialogs.message).not.toHaveBeenCalled();
  });

  it('a taken place in the other vault is asked about, or told when links are updated without a question', async () => {
    const taken = [{ from: 'x.png', to: 'x.png' }];
    vault.previewRename.mockResolvedValue({ files: [], assets: [], taken });
    vault.renameWithLinks.mockResolvedValue({ ...RESULT, buffers: [], assets: [] });
    const done = service.rename('v1', 'Old.md', 'v2', 'Old.md');
    await vi.waitFor(() => expect(service.pending()?.preview.taken).toEqual(taken));
    service.answer('cancel', false);
    expect(await done).toBeNull();

    mode.set('always');
    await service.rename('v1', 'Old.md', 'v2', 'Old.md');
    expect(dialogs.message).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('x.png') }));
  });

  it('ask + cancel: renames nothing', async () => {
    const done = service.rename('v1', 'Old.md', 'v1', 'New.md');
    await answerWhenAsked('cancel', true);
    expect(await done).toBeNull();
    expect(vault.renameEntry).not.toHaveBeenCalled();
    expect(vault.renameWithLinks).not.toHaveBeenCalled();
    expect(settings.setUpdateLinksOnRename).not.toHaveBeenCalled();
  });

  it('"rename only" with don\'t-ask-again persists never', async () => {
    const done = service.rename('v1', 'Old.md', 'v1', 'New.md');
    await answerWhenAsked('rename', true);
    expect(await done).toBe('New.md');
    expect(vault.renameWithLinks).not.toHaveBeenCalled();
    expect(settings.setUpdateLinksOnRename).toHaveBeenCalledWith('never');
  });

  it('always: updates without asking', async () => {
    mode.set('always');
    expect(await service.rename('v1', 'Old.md', 'v1', 'New.md')).toBe('New.md');
    expect(service.pending()).toBeNull();
    expect(vault.renameWithLinks).toHaveBeenCalled();
  });

  it('names each main-side step for its progress line (req-792)', async () => {
    mode.set('always');
    await service.rename('v1', 'Old.md', 'v1', 'New.md');
    const previewOp = vault.previewRename.mock.calls[0][0].opId;
    const applyOp = vault.renameWithLinks.mock.calls[0][0].opId;
    expect(previewOp).toMatch(/^rename-/);
    expect(applyOp).toMatch(/^rename-/);
    expect(applyOp).not.toBe(previewOp);
    expect(service.progress.current()).toBeNull();
  });

  it('a check cancelled in main renames nothing (req-792)', async () => {
    vault.previewRename.mockResolvedValue({ files: [], assets: [], cancelled: true });
    expect(await service.rename('v1', 'Old.md', 'v1', 'New.md')).toBeNull();
    expect(vault.renameEntry).not.toHaveBeenCalled();
    expect(vault.renameWithLinks).not.toHaveBeenCalled();
  });

  it('an apply cancelled before writing leaves the tabs as they were (req-792)', async () => {
    mode.set('always');
    vault.renameWithLinks.mockResolvedValue(null);
    expect(await service.rename('v1', 'Old.md', 'v1', 'New.md')).toBeNull();
    expect(editor.retargetTabs).not.toHaveBeenCalled();
  });
});
