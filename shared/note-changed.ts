/** A guarded write found the note newer than the text it was made from: nothing was written, the writer reads again. */
export class NoteChangedError extends Error {
  constructor(reason = 'The note was changed by another program at the same time, so its links were not updated.') {
    super(reason);
    this.name = 'NoteChangedError';
  }
}
