import { noteHeadings } from '@drey/kernel/markdown/note-sections';

export interface WebLink {
  readonly url: string;
  /** The title of the heading the address stands under; null above the first one. */
  readonly under: string | null;
}

/** Every web address of a note, each once, in the order of the text. */
export function webLinks(text: string): WebLink[] {
  const headings = noteHeadings(text);
  const links = new Map<string, WebLink>();
  text.split(/\r?\n/).forEach((line, index) => {
    for (const [found] of line.matchAll(/https?:\/\/[^\s<>()[\]"'`]+/g)) {
      const url = found.replace(/[.,;:!?*_]+$/, '');
      const above = headings.filter((heading) => heading.line <= index + 1).pop();
      if (!links.has(url)) links.set(url, { url, under: above?.title ?? null });
    }
  });
  return [...links.values()];
}
