import type { PageBlock, Run } from './changed-page';
import { readMarkdownPage, type MarkdownToken } from './markdown-page';

const EMPTY = { level: 0, head: false, mark: '', fate: 'same', cells: [], source: '', was: null } as const;
const LOOKS: Readonly<Record<string, 'strong' | 'em'>> = { strong_open: 'strong', em_open: 'em' };

/** The words of one line of text with their look. A picture stands as its description, with its address as the link. */
function runsOf(inline: MarkdownToken | undefined): readonly Run[] {
  const runs: Run[] = [];
  const looks: ('strong' | 'em')[] = [];
  let href: string | null = null;
  const add = (text: string, look: Run['look'], to = href): void => {
    if (text !== '' || to !== null) {
      runs.push({ text, look, href: to, fate: 'same' });
    }
  };
  for (const token of inline?.children ?? []) {
    const { type, content } = token;
    const opened = LOOKS[type];
    if (opened !== undefined) {
      looks.push(opened);
    } else if (type === 'strong_close' || type === 'em_close') {
      looks.pop();
    } else if (type === 'link_open' || type === 'link_close') {
      href = type === 'link_open' ? String(token.attrGet('href') ?? '') : null;
    } else if (type === 'image') {
      add(content, 'plain', String(token.attrGet('src') ?? ''));
    } else if (type === 'softbreak' || type === 'hardbreak') {
      add(' ', looks.at(-1) ?? 'plain');
    } else if (content !== '') {
      add(content, type === 'code_inline' ? 'code' : (looks.at(-1) ?? 'plain'));
    }
  }
  return runs;
}

/** A page without its frontmatter as a flat list of what one reads: headings, paragraphs, items, rows of tables, diagrams, code. */
export function blocksOf(text: string): readonly PageBlock[] {
  return new BlockReader(readMarkdownPage(text.replace(/^\uFEFF/, '')).tokens).read();
}

class BlockReader {
  private readonly blocks: PageBlock[] = [];
  private readonly lists: { readonly ordered: boolean; next: number }[] = [];
  private mark = '';
  private quoted = 0;
  private row: (readonly Run[])[] = [];
  private head = false;

  constructor(private readonly tokens: readonly MarkdownToken[]) {}

  read(): readonly PageBlock[] {
    this.tokens.forEach((token, at) => {
      this.container(token);
      this.table(token, at);
      this.leaf(token, at);
    });
    return this.blocks;
  }

  private container({ type, nesting, attrs }: MarkdownToken): void {
    if (type === 'bullet_list_open' || type === 'ordered_list_open') {
      const start = attrs?.find(([name]) => name === 'start')?.[1];
      this.lists.push({ ordered: type === 'ordered_list_open', next: Number(start ?? 1) });
    } else if (type === 'bullet_list_close' || type === 'ordered_list_close') {
      this.lists.pop();
    } else if (type === 'list_item_open') {
      const list = this.lists.at(-1);
      this.mark = list?.ordered === true ? `${list.next++}.` : '•';
    } else if (type === 'blockquote_open' || type === 'blockquote_close') {
      this.quoted += nesting;
    }
  }

  private table({ type }: MarkdownToken, at: number): void {
    if (type === 'thead_open' || type === 'thead_close') {
      this.head = type === 'thead_open';
    } else if (type === 'tr_open') {
      this.row = [];
    } else if (type === 'th_open' || type === 'td_open') {
      this.row.push(runsOf(this.tokens[at + 1]));
    } else if (type === 'tr_close') {
      this.add({ kind: 'row', head: this.head, cells: this.row });
    }
  }

  private leaf({ type, tag, info, content }: MarkdownToken, at: number): void {
    if (type === 'heading_open') {
      this.add({ kind: 'heading', level: Number(tag.slice(1)), cells: [runsOf(this.tokens[at + 1])] });
    } else if (type === 'paragraph_open') {
      const cells = [runsOf(this.tokens[at + 1])];
      this.add(this.lists.length > 0 ? { kind: 'item', level: this.lists.length, mark: this.mark, cells } : { kind: this.quoted > 0 ? 'quote' : 'paragraph', cells });
      this.mark = '';
    } else if (type === 'fence' || type === 'code_block' || type === 'html_block') {
      this.add({ kind: info.trim() === 'mermaid' ? 'diagram' : 'code', source: content });
    }
  }

  private add(block: Partial<PageBlock> & Pick<PageBlock, 'kind'>): void {
    this.blocks.push({ ...EMPTY, ...block });
  }
}
