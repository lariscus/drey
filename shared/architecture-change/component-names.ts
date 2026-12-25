import { readMarkdownPage, type MarkdownPage, type MarkdownToken } from './markdown-page';

/**
 * The names the architecture gives its components: what stands in the section *Building block view* of a page, in
 * backticks or in a diagram, and what the pictures beside the pages draw. A class that no page of the owner's picture
 * knows is a helper inside a component. A picture also has boxes with a common word, such as *Errors*: one word alone is
 * a name only where a page writes it as code. `files` are the `.md`, `.blocks` and `.picture.json` files of the architecture.
 */
export function namedComponents(files: readonly { readonly path: string; readonly text: string }[]): ReadonlySet<string> {
  const written = new Set(files.flatMap(({ path, text }) => (path.endsWith('.md') ? codeIn(text) : [])));
  const drawn = files.flatMap(({ path, text }) => (path.endsWith('.md') ? inDiagrams(text) : path.endsWith('.blocks') ? inBlocks(text) : path.endsWith('.picture.json') ? inPicture(text) : []));
  return new Set([...[...written].filter(isTypeName), ...drawn.filter((name) => isTypeName(name) && (isCompound(name) || written.has(name)))]);
}

const VIEW = /\bbuilding block view\b/i;
const NAME = /[\p{L}_$][\p{L}\p{N}_$]*/gu;
/** `Name`, `Name.member()`: the component is the first of them. */
const OWNER = /^[\p{L}_$][\p{L}\p{N}_$]*/u;
const isTypeName = (name: string): boolean => /^\p{Lu}/u.test(name);
/** `SaveQueue`, `PDFReader`: no word of a language. */
const isCompound = (name: string): boolean => /\p{Ll}\p{Lu}|\p{Lu}{2}\p{Ll}/u.test(name);
const ownerIn = (text: string): readonly string[] => OWNER.exec(text.trim()) ?? [];

/** What stands in the view, token by token. */
function inView(text: string): readonly MarkdownToken[] {
  const page = readMarkdownPage(text.replace(/^\uFEFF/, ''));
  const isInView = viewOf(page);
  let line = 0; // the cell of a table has no line of its own, its row has
  return page.tokens.filter(({ map }) => {
    line = map === null ? line : page.bodyAt + map[0];
    return isInView(line);
  });
}

const codeIn = (text: string): readonly string[] => inView(text).flatMap(({ children }) => (children ?? []).flatMap((child) => (child.type === 'code_inline' ? ownerIn(child.content) : [])));
/** The boxes of a diagram with their ids, not the words on them or on an arrow. */
const inDiagrams = (text: string): readonly string[] =>
  inView(text).flatMap(({ type, info, content }) => (type === 'fence' && info.trim() === 'mermaid' ? [...content.replace(/"[^"]*"|\|[^|\n]*\||:.*$/gm, ' ').matchAll(NAME)].map(([name]) => name) : []));

/** Whether a line lies in the view. A page whose title says it is one as a whole. */
function viewOf({ headings }: MarkdownPage): (line: number) => boolean {
  const views = headings.filter(({ text }) => VIEW.test(text));
  return (line) => views.some(({ at, sectionEnd }) => line >= at && line < sectionEnd);
}

/** `Name, Name [mark] *2: what it does`; the lines `above:` and `below:` name what lies outside. */
const inBlocks = (text: string): readonly string[] =>
  text.split(/\r?\n/).filter((line) => /^\s/.test(line)).flatMap((line) => (line.split(':')[0] ?? '').split(',').flatMap(ownerIn));

function inPicture(text: string): readonly string[] {
  try {
    const { lanes } = JSON.parse(text) as { readonly lanes?: unknown };
    const blocks = (Array.isArray(lanes) ? lanes : []).flatMap((lane: { readonly blocks?: unknown } | null) => (Array.isArray(lane?.blocks) ? (lane.blocks as readonly unknown[]) : []));
    return blocks.flatMap((block) => (typeof block === 'string' ? ownerIn(block) : []));
  } catch {
    return []; // whoever draws the picture says what is wrong with it
  }
}
