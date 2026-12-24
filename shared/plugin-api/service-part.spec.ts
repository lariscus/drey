import { expectTypeOf, it } from 'vitest';
import type { FolderAccess, FolderReader, VaultAccess } from '../vault-tools';
import type { NotesAccess, NotesFolderReader, NotesFolders } from './service-part';

it('the access a part gets is the one the read point decides by: the SDK states the type itself', () => {
  expectTypeOf<VaultAccess>().toExtend<NotesAccess>();
  expectTypeOf<NotesAccess>().toExtend<VaultAccess>();
  expectTypeOf<keyof NotesAccess>().toEqualTypeOf<keyof VaultAccess>();
});

it('the answer over folders is the read point\'s own, too', () => {
  expectTypeOf<FolderAccess>().toExtend<NotesFolders>();
  expectTypeOf<NotesFolders>().toExtend<FolderAccess>();
  expectTypeOf<keyof NotesFolders>().toEqualTypeOf<keyof FolderAccess>();
  expectTypeOf<NotesFolderReader>().toEqualTypeOf<FolderReader>();
});
