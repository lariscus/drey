// i18n: catalog
/**
 * The blocks of a page with their changes. Every word comes in as text: no markup of the page is taken over, a link is
 * its words and nothing to click, a picture its description. Everything is drawn once; *Changes* and *Final* only show
 * and hide (`change-report-page.css`).
 */
import type { ChangedPage, PageBlock, Run } from '../../../shared/architecture-change';
import { withNamedSigns } from '../../../shared/architecture-change';
import { button, el, words, type ChangeReportDeps, type Child } from './change-report-dom';

export interface DrawnPage {
  readonly nodes: readonly HTMLElement[];
  /** The element of each block, by its place in the page. */
  readonly byBlock: readonly HTMLElement[];
}

export const drawBlocks = (deps: ChangeReportDeps, { blocks }: ChangedPage): DrawnPage => new BlockDrawer(deps, blocks).draw();

class BlockDrawer {
  private readonly nodes: HTMLElement[] = [];
  private readonly byBlock: HTMLElement[] = [];
  private table: HTMLTableElement | null = null;
  private columns = 1;

  constructor(
    private readonly deps: ChangeReportDeps,
    private readonly blocks: readonly PageBlock[],
  ) {}

  draw(): DrawnPage {
    while (this.byBlock.length < this.blocks.length) {
      const block = this.blocks[this.byBlock.length]!;
      if (block.asWritten) {
        this.putLines();
      } else if (block.kind === 'row') {
        this.putRow(block);
      } else {
        this.table = null;
        this.put(drawBlock(this.deps, block));
      }
    }
    return { nodes: this.nodes, byBlock: this.byBlock };
  }

  private put(node: HTMLElement): void {
    this.nodes.push(node);
    this.byBlock.push(node);
  }

  private putRow(block: PageBlock): void {
    const before = this.blocks[this.byBlock.length - 1];
    const isHeadAgain = before?.head === true && before.fate === 'gone' && block.fate === 'new';
    if (this.table === null || (block.head && !isHeadAgain)) {
      this.table = el('table', '');
      this.nodes.push(el('div', 'cr-table', this.table));
    }
    this.columns = Math.max(1, block.cells.length);
    const row = drawBlock(this.deps, block);
    this.table.append(row);
    this.byBlock.push(row);
  }

  /** Lines of the file that follow each other are one drawing. Inside a table they get a row, so that its columns stay in line. */
  private putLines(): void {
    const from = this.byBlock.length;
    const lines = followingLines(this.blocks, from);
    const node = drawAsWritten(this.deps, lines);
    const next = this.blocks[from + lines.length];
    if (this.table !== null && next?.kind === 'row' && !next.head) {
      const cell = el('td', '', node);
      cell.colSpan = this.columns;
      this.table.append(el('tr', 'cr-written-row', cell));
    } else {
      this.table = null;
      this.nodes.push(node);
    }
    lines.forEach(() => this.byBlock.push(node));
  }
}

function followingLines(blocks: readonly PageBlock[], from: number): readonly PageBlock[] {
  const end = blocks.findIndex((block, at) => at > from && !block.asWritten);
  return blocks.slice(from, end < 0 ? undefined : end);
}

function drawBlock(deps: ChangeReportDeps, block: PageBlock): HTMLElement {
  const { kind, level, head, mark, fate, cells } = block;
  const name = fate === 'same' ? '' : `is-${fate}`;
  const text = (): readonly Child[] => drawRuns(cells[0] ?? []);
  switch (kind) {
    case 'heading': {
      const node = el('div', `cr-heading ${level <= 2 ? 'is-high' : ''} ${name}`.trim(), ...text());
      node.setAttribute('role', 'heading');
      // Below the title of the card and the name of the page.
      node.setAttribute('aria-level', String(Math.min(level + 3, 9)));
      return node;
    }
    case 'row':
      return el('tr', name, ...cells.map((runs) => el(head ? 'th' : 'td', '', ...drawRuns(runs))));
    case 'item': {
      const node = el('div', `cr-item ${name}`.trim(), el('span', 'cr-item-mark', mark), el('div', '', ...text()));
      node.style.setProperty('--cr-depth', String(level - 1));
      return node;
    }
    case 'code':
      return el('pre', name, ofFate(fate, words(block.source)));
    case 'diagram':
      return drawDiagram(deps, block, name);
    default:
      return el(kind === 'quote' ? 'blockquote' : 'p', name, ...text());
  }
}

const ofFate = (fate: PageBlock['fate'], ...content: readonly Child[]): HTMLElement => el(fate === 'new' ? 'ins' : fate === 'gone' ? 'del' : 'span', '', ...content);

/** The new drawing; the one it was before opens below it. */
function drawDiagram({ t, diagram }: ChangeReportDeps, { source, was, fate }: PageBlock, name: string): HTMLElement {
  // A drawing would hide such a sign as well; written out it stands there, or the source does when it cannot be drawn.
  const asText = (from: string) => (): HTMLElement => el('pre', '', from);
  const draw = (from: string): HTMLElement => diagram?.(words(from), asText(words(from))) ?? asText(words(from))();
  if (was === null) {
    const note = fate === 'same' ? [] : [el('div', 'cr-diagram-note', ofFate(fate, t(fate === 'new' ? 'cards.change.page.diagram_new' : 'cards.change.page.diagram_gone')))];
    return el('figure', name, ...note, draw(source));
  }
  const old = el('div', 'cr-diagram-old');
  const toggle = button('cr-link', () => {
    const open = old.childElementCount === 0;
    old.replaceChildren(...(open ? [draw(was)] : []));
    toggle.textContent = t(open ? 'cards.change.page.before_hide' : 'cards.change.page.before');
    toggle.setAttribute('aria-expanded', String(open));
  }, t('cards.change.page.before'));
  toggle.dataset['control'] = 'before';
  toggle.setAttribute('aria-expanded', 'false');
  return el('figure', '', el('div', 'cr-diagram-note', el('ins', '', t('cards.change.page.diagram_changes')), ' ', toggle), draw(source), old);
}

/** Whether the lines have the same words, so that only signs such as `~~` or the number of an item differ. */
function onlySigns(blocks: readonly PageBlock[]): boolean {
  const wordsOf = (fate: PageBlock['fate']): string => blocks.filter((block) => block.fate === fate).flatMap(({ source }) => source.split('\n').map((line) => line.replace(/^[\s>]*\d+[.)]\s/, '').replace(/[^\p{L}\p{N}]+/gu, ''))).join('');
  return wordsOf('gone') !== '' && wordsOf('gone') === wordsOf('new');
}

/** Spaces at the end of a line mean something in Markdown and are not seen. */
const visible = (line: string): string => withNamedSigns(line).replace(/[ \t]+$/, (spaces) => '\u00b7'.repeat(spaces.length));

/** The lines of the file, old above new, each with its sign in front. */
function drawAsWritten({ t }: ChangeReportDeps, blocks: readonly PageBlock[]): HTMLElement {
  const lines = blocks.flatMap(({ source, fate }) =>
    source.replace(/\n$/, '').split('\n').map((line) => {
      const text = visible(line);
      return el('div', `cr-line is-${fate}`, el('span', 'cr-line-sign', fate === 'new' ? '+' : fate === 'gone' ? '\u2212' : ''), ofFate(fate, text === '' ? ' ' : text));
    }),
  );
  return el('figure', 'cr-written', el('figcaption', '', t(onlySigns(blocks) ? 'cards.change.page.only_signs' : 'cards.change.page.as_written')), el('div', 'cr-lines', ...lines));
}

const TAGS = { strong: 'strong', em: 'em', code: 'code', struck: 's' } as const;

function drawRuns(runs: readonly Run[]): readonly Child[] {
  return runs.flatMap((run, at): readonly Child[] => {
    const { look, href, fate } = run;
    const text = words(run.text);
    const next = runs[at + 1];
    const isEnd = href !== null && (next?.href !== href || next.fate !== fate);
    // Where a link comes or goes, its address is part of what changes. One without words has nothing else to show.
    const address = isEnd && (fate !== 'same' || text === '') ? [el('span', text === '' ? 'cr-address is-alone' : 'cr-address', ` (${withNamedSigns(href)})`)] : [];
    const node = look === 'plain' ? text : el(TAGS[look], '', text);
    const shown = href === null ? node : el('span', 'cr-linked', node);
    if (href !== null) {
      (shown as HTMLElement).title = withNamedSigns(href);
    }
    return fate === 'same' ? [shown, ...address] : [ofFate(fate, shown, ...address)];
  });
}
