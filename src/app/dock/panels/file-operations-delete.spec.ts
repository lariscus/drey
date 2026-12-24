// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';

import type { VaultFileEntry } from '../../../../shared/ipc-api';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { EditorService } from '../../services/editor.service';
import { VaultService } from '../../vault';
import { FileOperationsService } from './file-operations.service';

/** A selection may reach over several vaults; each of them is deleted from, whatever happens in another. */
describe('FileOperationsService deletes from several vaults', () => {
  const target = (vaultId: string, relativePath: string) => ({ vaultId, entry: { name: relativePath, relativePath, type: 'file' } as VaultFileEntry });
  const deleteEntries = vi.fn<(paths: string[], vaultId: string) => Promise<string[]>>();
  const message = vi.fn<(given: { message: string; title?: string }) => Promise<void>>();
  let operations: FileOperationsService;

  beforeEach(() => {
    vi.resetAllMocks();
    message.mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      providers: [
        { provide: VaultService, useValue: { deleteEntries, clipboard: { update: vi.fn() } } },
        { provide: EditorService, useValue: { docsUnder: () => [], deleteWithTabs: (_vault: string, _paths: string[], remove: () => Promise<void>) => remove() } },
        { provide: ConfirmDialogService, useValue: { message, confirm: () => Promise.resolve(true) } },
      ],
    });
    operations = TestBed.inject(FileOperationsService);
  });

  it('goes on with the others when one fails, and says both what failed and what is gone for good', async () => {
    deleteEntries.mockImplementation((paths, vaultId) => (vaultId === 'v2' ? Promise.reject(new Error('v2 is offline')) : Promise.resolve(vaultId === 'v1' ? paths : [])));
    expect(await operations.deleteEntries([target('v1', 'a.md'), target('v2', 'b.md'), target('v3', 'c.md')])).toBe(true);
    expect(deleteEntries.mock.calls).toEqual([[['a.md'], 'v1'], [['b.md'], 'v2'], [['c.md'], 'v3']]);
    expect(message.mock.calls.map(([given]) => given.message)).toEqual(['"a.md" could not be moved to the recycle bin and was deleted permanently.', 'v2 is offline']);
  });
});
