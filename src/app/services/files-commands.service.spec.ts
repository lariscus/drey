import { TestBed } from '@angular/core/testing';
import type { FilesContextMenuTarget } from '../../../shared/plugin-api/renderer';
import { FilesCommandsService } from './files-commands.service';

const vaultRow: FilesContextMenuTarget = {
  vaultId: 'tickets',
  vaultName: 'Tickets',
  path: '',
  type: 'directory',
};

const folderRow = (path: string): FilesContextMenuTarget => ({
  vaultId: 'tickets',
  vaultName: 'Tickets',
  path,
  type: 'directory',
});

describe('FilesCommandsService (SDK 1.32 files context rows)', () => {
  let service: FilesCommandsService;

  beforeEach(() => {
    service = TestBed.inject(FilesCommandsService);
  });

  it('yields nothing when no plugin contributed', () => {
    expect(service.itemsFor(vaultRow)).toEqual([]);
  });

  it('concatenates rows in registration order', () => {
    service.register(() => [{ label: 'A1', run: () => undefined }]);
    service.register(() => [
      { label: 'B1', run: () => undefined },
      { label: 'B2', run: () => undefined },
    ]);
    const labels = service.itemsFor(vaultRow).map((item) => item.label);
    expect(labels).toEqual(['A1', 'B1', 'B2']);
  });

  it('the callback is re-evaluated per open (rows can change between calls)', () => {
    let removed = false;
    service.register((target) =>
      target.type === 'directory' && !removed ? [{ label: 'Remove', run: () => undefined }] : [],
    );
    expect(service.itemsFor(folderRow('_worktrees/T-0044'))).toHaveLength(1);
    removed = true;
    expect(service.itemsFor(folderRow('_worktrees/T-0044'))).toEqual([]);
  });

  it('the callback receives the menu target', () => {
    const seen: FilesContextMenuTarget[] = [];
    service.register((target) => {
      seen.push(target);
      return [];
    });
    service.itemsFor(folderRow('tickets/archive'));
    expect(seen).toEqual([folderRow('tickets/archive')]);
  });

  it('a throwing contributor contributes nothing, others still do', () => {
    service.register(() => {
      throw new Error('boom');
    });
    service.register(() => [{ label: 'OK', run: () => undefined }]);
    expect(service.itemsFor(vaultRow).map((item) => item.label)).toEqual(['OK']);
  });

  it('keeps every registration, and each goes on its own', () => {
    const off = service.register(() => [{ label: 'first', run: () => undefined }]);
    service.register(() => [{ label: 'second', run: () => undefined }]);
    expect(service.itemsFor(vaultRow).map((item) => item.label)).toEqual(['first', 'second']);
    off();
    expect(service.itemsFor(vaultRow).map((item) => item.label)).toEqual(['second']);
  });
});
