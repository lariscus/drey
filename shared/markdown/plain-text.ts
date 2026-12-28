/** Words that are no Markdown, written into a Markdown file so that every reader shows them as they stand, and read back. */

/** What starts formatting, a link, a picture, a tag or HTML wherever it stands in a line. */
const MARKS = /[\\`*_[\]<>#|~$=&^{}@]/g;

/** One line of text as Markdown that reads the same: no address in it becomes a link, nothing at its start a list. */
export const asMarkdown = (line: string): string =>
  line
    .replace(MARKS, '\\$&')
    .replace(/:\/\//g, ':\\/\\/')
    .replace(/\bwww\./gi, (www) => `${www.slice(0, -1)}\\.`)
    .replace(/^[-+]/, '\\$&')
    .replace(/^(\d+)([.)])/, '$1\\$2');

/** The words {@link asMarkdown} was given. */
export const fromMarkdown = (markdown: string): string => markdown.replace(/\\([!-/:-@[-`{-~])/g, '$1');
