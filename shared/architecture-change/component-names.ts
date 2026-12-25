import { readMarkdownPage, type MarkdownPage } from './markdown-page';

/**
 * The names the architecture gives its components: what stands in the section *Building block view* of a page, in
 * backticks or in a diagram, and what the pictures beside the pages draw. A class that no page of the owner's picture
 * knows is a helper inside a component. `files` are the `.md`, `.blocks` and `.picture.json` files of the architecture.
 */
export function namedComponents(files: readonly { readonly path: string; readonly text: string }[]): ReadonlySet<string> {
  return new Set(files.flatMap(({ path, text }) => (path.endsWith('.md') ? inPage(text) : path.endsWith('.blocks') ? inBlocks(text) : path.endsWith('.picture.json') ? inPicture(text) : [])));
}

const VIEW = /\bbuilding block view\b/i;
const NAME = /[\p{L}_$][\p{L}\p{N}_$]*/gu;
/** `Name`, `Name.member()`: the component is the first of them. */
const OWNER = /^[\p{L}_$][\p{L}\p{N}_$]*/u;
const ownerIn = (text: string): readonly string[] => OWNER.exec(text.trim()) ?? [];

function inPage(text: string): readonly string[] {
  const page = readMarkdownPage(text.replace(/^\uFEFF/, ''));
  const isInView = viewOf(page);
  let line = 0; // the cell of a table has no line of its own, its row has
  return page.tokens.flatMap(({ type, map, info, content, children }) => {
    line = map === null ? line : page.bodyAt + map[0];
    if (!isInView(line)) {
      return [];
    }
    if (type === 'fence') {
      return info.trim() === 'mermaid' ? [...content.matchAll(NAME)].map(([name]) => name) : [];
    }
    return (children ?? []).flatMap((child) => (child.type === 'code_inline' ? ownerIn(child.content) : []));
  });
}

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
