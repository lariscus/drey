/**
 * The chat transcript's default Markdown (req-390, from the tickets run
 * view's renderer of req-58): the small subset model replies use —
 * paragraphs, headings, nested `-`/`1.` lists, quotes, rules, tables, fenced code
 * (coloured by the editor's highlighter) and inline `code` / **bold** /
 * *italic*. Built as nodes, never `innerHTML`: model output is untrusted.
 * A host that needs more inline syntax (wikilinks) passes `inline`.
 */
import type { HighlightedSpan } from '../../../shared/plugin-api/renderer';
import { createPlaceMap, type PlaceMapHost } from '@markdown-surface/place-map/place-map';
import type { I18n } from '../../../shared/i18n';
import { MAP_FENCE } from '../../../shared/place-map';
import { parseReplyInline, splitRow } from '../../../shared/markdown/reply-inline';
import { spanColorClass, splitBracketedSpans } from '../../../shared/markdown/color-span';
import { visibleText } from '../../../shared/visible-text';
import { el } from './transcript-dom';
import { copyButton } from './transcript-note';
import { belongsTo, listNode, parseListItem, type ListItem } from './transcript-list';
import { diagramBlock, type DiagramRender } from './transcript-diagram';

/** What the renderer needs of the host. */
export interface TranscriptMarkdownDeps {
  readonly highlight: (code: string, lang: string) => Promise<readonly HighlightedSpan[] | null>;
  readonly t: I18n['t'];
  /** The host's icons (the fence's copy button, req-417); absent in a spec, the button is a word. */
  readonly icon?: (name: string, size?: number) => SVGElement;
  /** Plain-text spans through a host's own inline grammar (wikilinks, paths); default: a text node. */
  readonly inline?: (text: string) => Node[];
  /** req-582: draws a ```mermaid fence (the editor's renderer); absent: the fence stays code. */
  readonly diagram?: (source: string, near: HTMLElement) => Promise<DiagramRender>;
  /** ADR-0229: what the ```map fence of an answer asks of the app; absent: the fence stays code. */
  readonly placeMap?: (source: string) => PlaceMapHost;
}

const FENCE = /^\s*```\s*([\w+#.-]*)\s*$/;
const FENCE_END = /^\s*```\s*$/;
const HEADING = /^(#{1,6})[ \t]+(.*?)[ \t#]*$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const QUOTE = /^\s{0,3}>[ \t]?/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|?(?:\s*:?-{2,}:?\s*\|)+(?:\s*:?-{2,}:?\s*)?\|?\s*$/;

/** Common spellings the highlighter's language catalogue does not know by that name. */
const LANG_ALIAS: Readonly<Record<string, string>> = {
  ps1: 'powershell',
  pwsh: 'powershell',
  sh: 'shell',
  bash: 'shell',
  console: 'shell',
  jsonl: 'json',
  ndjson: 'json',
};

function inlineInto(deps: TranscriptMarkdownDeps, parent: HTMLElement, text: string): void {
  // req-432: `[text]{.red}` -- the span wraps its own inline content, coloured from the palette.
  for (const part of splitBracketedSpans(text)) {
    if (part.kind === 'span') {
      const span = el('span', part.color !== null ? spanColorClass(part.color) : undefined);
      plainInlineInto(deps, span, part.text);
      parent.append(span);
    } else {
      plainInlineInto(deps, parent, part.text);
    }
  }
}

function plainInlineInto(deps: TranscriptMarkdownDeps, parent: HTMLElement, text: string): void {
  for (const span of parseReplyInline(text)) {
    if (span.kind === 'text') {
      parent.append(...(deps.inline?.(span.text) ?? [document.createTextNode(span.text)]));
    } else if (span.kind === 'code') {
      parent.append(el('code', 'tx-code', span.text));
    } else if (span.kind === 'bold') {
      parent.append(el('strong', undefined, span.text));
    } else {
      parent.append(el('em', undefined, span.text));
    }
  }
}

const diffClass = (line: string): string =>
  line.startsWith('@@') ? 'tx-diff-hunk' : line.startsWith('+') ? 'tx-diff-add' : line.startsWith('-') ? 'tx-diff-del' : '';

/**
 * A fenced block: the language and a copy button over the code, coloured once the grammar has loaded. A character that
 * cannot be seen is written out, and Copy takes what stands there: nobody pastes what he was not shown.
 */
function codeBlock(deps: TranscriptMarkdownDeps, source: string, lang: string): HTMLElement {
  const code = visibleText(source);
  const block = el('div', 'tx-codeblock');
  const head = el('div', 'tx-codeblock-head');
  head.append(el('span', 'tx-codeblock-lang', lang === '' ? 'text' : lang));
  // req-417: the copy button is an icon (board Transcript); without the host's icons it stays a word.
  if (deps.icon !== undefined) {
    head.append(copyButton({ t: deps.t, icon: deps.icon }, () => code, deps.t('transcript.copy_code')));
  } else {
    const copyLabel = deps.t('transcript.copy');
    const copy = el('button', 'tx-codeblock-copy', copyLabel);
    copy.type = 'button';
    copy.title = deps.t('transcript.copy_code');
    copy.setAttribute('aria-label', deps.t('transcript.copy_code'));
    copy.addEventListener('click', () => {
      void navigator.clipboard.writeText(code).then(
        () => {
          copy.textContent = deps.t('transcript.copied');
          setTimeout(() => (copy.textContent = copyLabel), 1_200);
        },
        () => undefined,
      );
    });
    head.append(copy);
  }
  const pre = el('pre', 'tx-pre');
  const body = el('code', undefined, code);
  pre.append(body);
  block.append(head, pre);
  const kind = lang.toLowerCase();
  if (kind === 'diff' || kind === 'patch') {
    const lines = code.split('\n');
    body.replaceChildren(
      ...lines.map((line, index) => {
        const text = index < lines.length - 1 ? `${line}\n` : line;
        const cls = diffClass(line);
        return cls === '' ? document.createTextNode(text) : el('span', cls, text);
      }),
    );
  } else if (kind !== '') {
    void deps
      .highlight(code, LANG_ALIAS[kind] ?? kind)
      .then((spans) => {
        if (spans !== null) {
          body.replaceChildren(...spans.map((span) => (span.className === '' ? document.createTextNode(span.text) : el('span', span.className, span.text))));
        }
      })
      .catch(() => undefined);
  }
  return block;
}

/** A fence that is drawn, where the host can draw it. */
function drawnFence(deps: TranscriptMarkdownDeps, code: string, lang: string): HTMLElement | null {
  const kind = lang.toLowerCase();
  if (kind === 'mermaid' && deps.diagram !== undefined) {
    return diagramBlock({ t: deps.t, ...(deps.icon !== undefined ? { icon: deps.icon } : {}), render: deps.diagram }, code, () => codeBlock(deps, code, lang));
  }
  if (kind === MAP_FENCE && deps.placeMap !== undefined) {
    const block = el('div', 'tx-map');
    block.append(createPlaceMap(code, deps.placeMap(code)));
    return block;
  }
  return null;
}

function tableNode(deps: TranscriptMarkdownDeps, rows: readonly string[][]): HTMLElement {
  const wrap = el('div', 'tx-table');
  const table = el('table');
  const head = el('thead');
  const headRow = el('tr');
  for (const cell of rows[0] ?? []) {
    const th = el('th');
    inlineInto(deps, th, cell);
    headRow.append(th);
  }
  head.append(headRow);
  const body = el('tbody');
  for (const row of rows.slice(1)) {
    const tr = el('tr');
    for (const cell of row) {
      const td = el('td');
      inlineInto(deps, td, cell);
      tr.append(td);
    }
    body.append(tr);
  }
  table.append(head, body);
  wrap.append(table);
  return wrap;
}

/** Collects the lines of one run (a quote, a table) starting at `n`; returns them and the last index used. */
function takeWhile(lines: readonly string[], n: number, test: (line: string) => boolean): { taken: string[]; last: number } {
  const taken: string[] = [];
  let i = n;
  while (i < lines.length && test(lines[i]!)) {
    taken.push(lines[i]!);
    i += 1;
  }
  return { taken, last: i - 1 };
}

/** The reply as one `div` of block nodes. */
export function renderTranscriptMarkdown(deps: TranscriptMarkdownDeps, text: string): HTMLElement {
  const root = el('div', 'tx-reply');
  const lines = text.split('\n');
  let paragraph: string[] = [];
  let list: { first: ListItem; rest: ListItem[] } | null = null;
  /** D-206: a blank line inside a list — the next line that says something is an item of the same list. */
  const listGoesOn = (n: number): boolean => {
    let next = n + 1;
    while (next < lines.length && lines[next]!.trim() === '') {
      next += 1;
    }
    const line = lines[next];
    const item = line === undefined ? null : parseListItem(line);
    return list !== null && item !== null && belongsTo(list.first, item);
  };

  const flushParagraph = (): void => {
    if (paragraph.length > 0) {
      const p = el('p');
      paragraph.forEach((line, index) => {
        if (index > 0) {
          p.append(el('br'));
        }
        inlineInto(deps, p, line);
      });
      root.append(p);
      paragraph = [];
    }
  };
  const flushList = (): void => {
    if (list !== null) {
      root.append(listNode(list.first, list.rest, (parent, itemText) => inlineInto(deps, parent, itemText)));
      list = null;
    }
  };
  const block = (node: HTMLElement): void => {
    flushParagraph();
    flushList();
    root.append(node);
  };

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n]!;
    const fence = FENCE.exec(line);
    if (fence !== null) {
      // A fence inside a list item is indented; its code lines lose that indent.
      const indent = new RegExp(`^ {0,${line.length - line.trimStart().length}}`);
      const { taken, last } = takeWhile(lines, n + 1, (l) => !FENCE_END.test(l));
      n = last + 1;
      const code = taken.map((l) => l.replace(indent, '')).join('\n');
      const lang = fence[1] ?? '';
      block(drawnFence(deps, code, lang) ?? codeBlock(deps, code, lang));
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading !== null) {
      const h = el('div', `tx-h tx-h${Math.min(heading[1]!.length, 3)}`);
      inlineInto(deps, h, heading[2] ?? '');
      block(h);
      continue;
    }
    if (RULE.test(line)) {
      block(el('hr'));
      continue;
    }
    if (QUOTE.test(line)) {
      const quote = el('blockquote');
      const { taken, last } = takeWhile(lines, n, (l) => QUOTE.test(l));
      for (const q of taken) {
        const p = el('p');
        inlineInto(deps, p, q.replace(QUOTE, ''));
        quote.append(p);
      }
      n = last;
      block(quote);
      continue;
    }
    if (TABLE_ROW.test(line) && n + 1 < lines.length && TABLE_RULE.test(lines[n + 1]!)) {
      const { taken, last } = takeWhile(lines, n + 2, (l) => TABLE_ROW.test(l));
      n = last;
      block(tableNode(deps, [splitRow(line), ...taken.map(splitRow)]));
      continue;
    }
    const item = parseListItem(line);
    if (item !== null) {
      flushParagraph();
      if (list !== null && belongsTo(list.first, item)) {
        list.rest.push(item);
      } else {
        flushList();
        list = { first: item, rest: [] };
      }
      continue;
    }
    if (line.trim() === '' && listGoesOn(n)) {
      continue;
    }
    if (line.trim() === '') {
      flushParagraph();
      flushList();
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushParagraph();
  flushList();
  return root;
}
