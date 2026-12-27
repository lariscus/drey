// @vitest-environment jsdom
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { linkedPictures } from '../../../../shared/drawn-pictures';
import { markdownDialect } from '../engine';
import { resolveVaultImageCandidates } from '../vault-image';
import { livePreviewBlocks } from './block-render';

/** Whatever the Assistant writes, the editor asks no server for a picture of it (ADR-0190). */
const E = 'https://evil.example/x.png?q=4812';
const details = (body: string): string => `<details><summary>s</summary>\n\n${body}\n\n</details>`;

/** The addresses of the web the live preview draws a picture from. */
function loads(note: string): readonly string[] {
  const doc = `${note}\n\nend`;
  const config = { resolveImage: (url: string) => resolveVaultImageCandidates('trips/a.md', url, 'v'), parseBudgetMs: 5000 };
  const state = EditorState.create({ doc, selection: { anchor: doc.replace(/\r\n/g, '\n').length }, extensions: [markdownDialect(), livePreviewBlocks(config as Parameters<typeof livePreviewBlocks>[0])] });
  ensureSyntaxTree(state, doc.length, 5000);
  const parent = document.createElement('div');
  const view = new EditorView({ parent, state });
  const found = [...parent.querySelectorAll('img')].flatMap((image) => [image.getAttribute('src') ?? '', image.getAttribute('srcset') ?? '']);
  view.destroy();
  return found.filter((address) => /^\s*(?:https?:|\/\/)/i.test(address));
}

const NASTY: readonly string[] = [
  `![a](${E})`, `!![a](${E})`, `!!!![a](${E})`, `\\!![a](${E})`, `\\![a](${E})`, `![a](<${E}>)`, `![a]( ${E} "t")`, `![a](\n${E})`,
  `![see ${E}](${E})`, `![see ${E}](attachments/a.png)`, `![see ${E}]`, `![[${E}]]`, `![[${E}|300]]`, `[![a](${E})](${E})`,
  `![a [b](c)](${E})`, `![a ![b](${E})](${E})`, `![a][p]\n\n[p]: ${E}`, `![a\n](${E})`,
  `| a | b |\n|---|---|\n| ![a](${E}) | !![a](${E}) |`, `| a | b |\n|---|---|\n| ![see ${E}](attachments/a.png) | x |`,
  `| a | b |\n|---|---|\n| 1 | 2 |\ntext\n| ![a](${E}) | b |\n|---|---|\n| ![a](${E}) | 2 |`, `> | a |\n> |---|\n> | ![a](${E}) |`, `- | a |\n  |---|\n  | ![a](${E}) |`,
  `<div>\n<img src="${E}">\n</div>`, `<img src=${E}>`, `<IMG\nSRC = '${E}'>`, `<img src=a.png srcset="${E} 2x">`, `<img src="&#0000104;ttps&colon;//evil.example/x.png">`, `<img src="ht\ntps://evil.example/x.png">`,
  `<div><!-- x --><img src="${E}"></div>`, `<div title="<img src='${E}'>"><img src="${E}"></div>`,
  details(`<!-- x --><img src="${E}">`), details(`> ![p]\n\n> [p]: ${E}`), details(`![a [b]][p]\n\n[p]: ${E}`), details(`![a](${E})`), details(`!![p][]\n\n[P]: <${E}> 't'`), details(`![a\\]][p]\n\n[p]:\n${E}`),
  details(`- ![p]\n\n  [p]: ${E}`), details(`| a |\n|---|\n| ![p] |\n\n[p]: ${E}`), `<div>\n\n![p]\n\n[p]: ${E}`, `<div>\n![a](${E})\n\n![a](${E})\n\n</div>`,
  `a\r\n\r\n![a](${E})\r\n`, `---\na: "\`\`\`"\n---\n\n![a](${E})`,
];

/** Pieces that change how the text around them reads, one behind the other. */
const PIECES = [`![a](${E})`, '![a](', `${E}`, ')', '!', '![', '[p]', ']', `\n\n[p]: ${E}\n\n`, '\n', '\n\n', '`', '```\n', '<details>\n\n', '</details>\n', '<!-- ', ' -->', `<img src="${E}">`, '<img src="', '">', '| a |\n|---|\n| ', ' |', '> ', '- ', '\\', '$$\n', '==', '    '];

function mixed(seed: number): string {
  let state = seed * 2_654_435_761;
  return Array.from({ length: 12 }, () => {
    state = (Math.imul(state ^ (state >>> 15), 2_246_822_519) + 0x9e3779b9) >>> 0;
    return PIECES[state % PIECES.length];
  }).join('');
}

const written = (before: string, after: string): string => {
  const result = linkedPictures(before, after);
  return 'text' in result ? result.text : before;
};

describe('a note the Assistant writes, in the live preview', () => {
  it('loads a picture of the web when nobody looks at the text', () => {
    expect([loads(`![a](${E})`), loads(details(`![a [b]][p]\n\n[p]: ${E}`)), loads(`| a |\n|---|\n| ![a](${E}) |`)].map((all) => all.length)).toEqual([1, 1, 1]);
  });

  it.each(NASTY)('loads none of %j', (text) => {
    expect(loads(written('', text))).toEqual([]);
  });

  it('loads none of many mixed texts', () => {
    const texts = Array.from({ length: 400 }, (_, seed) => mixed(seed + 1));
    expect(texts.filter((text) => loads(written('', text)).length > 0)).toEqual([]);
    expect(texts.filter((text) => loads(text).length > 0).length).toBeGreaterThan(40);
  });

  it('loads none that a first change hid and a second one lays open', () => {
    const first = written('', `\`![a](${E})\``);
    expect(first).toBe(`\`![a](${E})\``);
    expect(loads(written(first, first.replaceAll('`', '')))).toEqual([]);
  });

  it('draws an image by its own target, never by an address in its words', () => {
    expect(loads(`![see ${E}](attachments/a.png)`)).toEqual([]);
    expect(loads(`![see ${E}]`)).toEqual([]);
  });
});
