import type { PageBlock, Run } from './changed-page';
import { readMarkdownPage, withoutEnd, type MarkdownPage, type MarkdownToken } from './markdown-page';
import { isShownInFull, signsOf } from './shown-text';

/** A block with the lines it was read from. */
export interface SourceBlock extends PageBlock {
  /** Lines that no block shows, such as a link definition or a ruler. They matter only where they change. */
  readonly isHidden: boolean;
  readonly lines: string;
  /** Whether whoever sees the block sees every word of its lines and how it is meant. */
  readonly isFull: boolean;
  /** What Markdown makes of the signs in the lines that the block does not show. */
  readonly signs: string;
}

const EMPTY = { level: 0, head: false, mark: '', fate: 'same', cells: [], source: '', was: null, asWritten: false } as const;
const LOOKS: Readonly<Record<string, 'strong' | 'em' | 'struck'>> = { strong_open: 'strong', em_open: 'em', s_open: 'struck' };
const LOOKS_END: ReadonlySet<string> = new Set(['strong_close', 'em_close', 's_close']);

/** The words of one line of text with their look. A picture stands as its description, with its address as the link. */
function runsOf(inline: MarkdownToken | undefined): readonly Run[] {
  const runs: Run[] = [];
  const looks: ('strong' | 'em' | 'struck')[] = [];
  /** Struck words say the opposite of what they say, so that look comes before every other. */
  const lookOf = (own: Run['look']): Run['look'] => (looks.includes('struck') ? 'struck' : own === 'code' ? own : (looks.at(-1) ?? 'plain'));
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
    } else if (LOOKS_END.has(type)) {
      looks.pop();
    } else if (type === 'link_open' || type === 'link_close') {
      href = type === 'link_open' ? String(token.attrGet('href') ?? '') : null;
    } else if (type === 'image') {
      add(content, 'plain', String(token.attrGet('src') ?? ''));
    } else if (type === 'softbreak' || type === 'hardbreak') {
      add(' ', lookOf('plain'));
    } else if (content !== '') {
      add(content, lookOf(type === 'code_inline' ? 'code' : 'plain'));
    }
  }
  return runs;
}

/** An empty line, also inside a quotation. */
const ONLY_QUOTED = /^[\s>]*$/;

/**
 * A page as a flat list of what one reads: headings, paragraphs, items, rows of tables, diagrams, code. Between them stand,
 * as hidden blocks, the lines none of these shows: the frontmatter, link definitions, rulers.
 */
export function blocksOf(text: string): readonly SourceBlock[] {
  return new BlockReader(readMarkdownPage(text.replace(/^\uFEFF/, ''))).read();
}

class BlockReader {
  private readonly blocks: { readonly at: number; readonly block: SourceBlock }[] = [];
  /** The lines that belong to a block. */
  private readonly covered = new Set<number>();
  private readonly lists: { readonly ordered: boolean; next: number }[] = [];
  private mark = '';
  private quoted = 0;
  private row: (readonly Run[])[] = [];
  private rowAt = 0;
  private head = false;

  private readonly tokens: readonly MarkdownToken[];

  constructor(private readonly page: MarkdownPage) {
    this.tokens = page.tokens;
  }

  read(): readonly SourceBlock[] {
    this.tokens.forEach((token, at) => {
      this.container(token);
      this.table(token, at);
      this.leaf(token, at);
    });
    this.uncovered();
    return this.blocks.sort((a, b) => a.at - b.at).map(({ block }) => block);
  }

  /** The lines no block has taken, those that follow each other as one. */
  private uncovered(): void {
    const isOpen = (at: number): boolean => !this.covered.has(at) && !ONLY_QUOTED.test(this.page.lines[at] ?? '');
    const { bodyAt, lines } = this.page;
    const { length } = lines;
    if (bodyAt > 0) {
      this.hide(0, bodyAt);
    }
    for (let from = bodyAt; from < length; from++) {
      if (isOpen(from)) {
        let to = from + 1;
        while (to < length && isOpen(to)) {
          to++;
        }
        this.hide(from, to);
        from = to;
      }
    }
  }

  private hide(from: number, to: number): void {
    const lines = this.sourceOf(from, to);
    this.blocks.push({ at: from, block: { ...EMPTY, kind: 'code', source: lines, lines, asWritten: true, isHidden: true, isFull: true, signs: '' } });
  }

  private sourceOf(from: number, to: number): string {
    return this.page.lines.slice(from, to).map((line) => `${withoutEnd(line)}\n`).join('');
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

  private table(token: MarkdownToken, at: number): void {
    const { type } = token;
    if (type === 'thead_open' || type === 'thead_close') {
      this.head = type === 'thead_open';
    } else if (type === 'tr_open') {
      this.row = [];
      this.rowAt = at;
    } else if (type === 'th_open' || type === 'td_open') {
      this.row.push(runsOf(this.tokens[at + 1]));
    } else if (type === 'tr_close') {
      this.add({ kind: 'row', head: this.head, cells: this.row }, this.tokens.slice(this.rowAt, at));
    }
  }

  private leaf({ type, tag, info, content }: MarkdownToken, at: number): void {
    if (type === 'heading_open') {
      this.add({ kind: 'heading', level: Number(tag.slice(1)), cells: [runsOf(this.tokens[at + 1])] }, this.tokens.slice(at, at + 2));
    } else if (type === 'paragraph_open') {
      const cells = [runsOf(this.tokens[at + 1])];
      this.add(this.lists.length > 0 ? { kind: 'item', level: this.lists.length, mark: this.mark, cells } : { kind: this.quoted > 0 ? 'quote' : 'paragraph', cells }, this.tokens.slice(at, at + 2));
      this.mark = '';
    } else if (type === 'fence' || type === 'code_block' || type === 'html_block') {
      const [language = ''] = info.trim().split(/\s+/);
      this.add({ kind: info.trim() === 'mermaid' ? 'diagram' : 'code', source: content, mark: language === 'mermaid' ? '' : language }, [this.tokens[at]!]);
    }
  }

  private add(said: Partial<PageBlock> & Pick<PageBlock, 'kind'>, tokens: readonly MarkdownToken[]): void {
    const block = { ...EMPTY, ...said };
    const [from, end] = (tokens[0]?.map ?? [0, 0]).map((line) => line + this.page.bodyAt) as [number, number];
    // The row below the head of a table says how its columns are aligned.
    const to = block.kind === 'row' && block.head ? end + 1 : end;
    for (let at = from; at < to; at++) {
      this.covered.add(at);
    }
    const own = this.sourceOf(from, end);
    this.blocks.push({ at: from, block: { ...block, lines: this.sourceOf(from, to), isHidden: false, isFull: isShownInFull(block, tokens, own), signs: signsOf(block, tokens, own) } });
  }
}
