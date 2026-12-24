// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';

import type { DreyApi } from '../../../../shared/ipc-api';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { EditorService } from '../../services/editor.service';
import { VaultService } from '../../vault';
import { FileOperationsService } from './file-operations.service';

/** Duplicate and Paste copy the file on disk; a tab with unsaved edits gives the copy its text. */
describe('FileOperationsService copies of notes with unsaved edits', () => {
  const doc = { kind: 'text', path: 'dir/a.md', savedContent: 'disk', bufferContent: 'typed', eol: '\r\n' };
  const saveNote = vi.fn().mockResolvedValue({ content: 'typed', modifiedMs: 2 });
  const docsUnder = vi.fn();
  const vault = {
    duplicateEntry: vi.fn(),
    copyEntry: vi.fn(),
    clipboard: () => [{ vaultId: 'v1', path: 'dir', name: 'dir', type: 'directory' }],
  };
  let operations: FileOperationsService;

  beforeEach(() => {
    vi.clearAllMocks();
    (window as unknown as { dreyApi: Partial<DreyApi> }).dreyApi = { saveNote };
    TestBed.configureTestingModule({
      providers: [
        { provide: VaultService, useValue: vault },
        { provide: EditorService, useValue: { docsUnder } },
        { provide: ConfirmDialogService, useValue: { message: vi.fn() } },
      ],
    });
    operations = TestBed.inject(FileOperationsService);
  });

  it('Duplicate writes the open tab text into the copy', async () => {
    vault.duplicateEntry.mockResolvedValue('dir/a copy.md');
    docsUnder.mockReturnValue([doc]);
    await operations.duplicate('v1', 'dir/a.md');
    expect(saveNote).toHaveBeenCalledWith({
      path: 'dir/a copy.md',
      vaultId: 'v1',
      body: 'typed',
      eol: '\r\n',
      runOnSaveActions: false,
    });
  });

  it('Paste of a folder does the same for the notes under it, in the target vault', async () => {
    vault.copyEntry.mockResolvedValue('to/dir');
    docsUnder.mockReturnValue([doc, { ...doc, path: 'dir/clean.md', bufferContent: 'disk' }]);
    await operations.paste('v2', 'to');
    expect(saveNote).toHaveBeenCalledTimes(1);
    expect(saveNote.mock.calls[0]?.[0]).toMatchObject({ path: 'to/dir/a.md', vaultId: 'v2', body: 'typed' });
  });
});
