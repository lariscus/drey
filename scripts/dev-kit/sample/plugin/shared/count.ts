import { noteHeadings } from '@drey/kernel/markdown/note-sections';

export interface NoteCount {
  readonly words: number;
  readonly headings: number;
}

export function countNote(text: string): NoteCount {
  return { words: text.split(/\s+/).filter((word) => /\w/.test(word)).length, headings: noteHeadings(text).length };
}
