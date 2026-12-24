import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import type { DecorationSet } from '@codemirror/view';
import { scanLinks } from '../../../shared/link-scan';
import { encodeLinkPath, linkPathPart } from '../../../shared/vault-link';
import { markdownDialect } from './engine';
import { linkTargetDecorations } from './link-open';
import { wikilinkDecorations } from './wikilink';

/** A rename rewrites exactly the links the editor offers to open. */

function attributes(set: DecorationSet, name: string): [number, string][] {
  const out: [number, string][] = [];
  set.between(0, Number.MAX_SAFE_INTEGER, (from, _, deco) => {
    out.push([from, (deco.spec['attributes'] as Record<string, string>)[name]]);
  });
  return out;
}

interface Seen {
  links: string[];
  wikis: string[];
}

function editor(doc: string): Seen {
  const opened = EditorState.create({ doc, extensions: [markdownDialect()] });
  ensureSyntaxTree(opened, doc.length, 5000);
  // The state holds the tree of its first lines; the next one takes the finished tree.
  const { state } = opened.update({});
  expect(syntaxTree(state).length).toBe(doc.length);
  const all = [{ from: 0, to: doc.length }];
  const links = attributes(linkTargetDecorations(state, all), 'data-href').flatMap(([, href]) => linkPathPart(href) ?? []);
  const wikis = attributes(wikilinkDecorations(state, all, () => true), 'data-wikilink');
  return { links, wikis: wikis.flatMap(([from, target]) => (target === '' ? [] : [`${from} ${target}`])) };
}

function rename(doc: string): Seen {
  const refs = scanLinks(doc);
  return {
    links: refs.filter((ref) => ref.kind === 'link').map((ref) => ref.target),
    wikis: refs.flatMap((ref) => (ref.wiki === undefined ? [] : [`${ref.wiki.index} ${ref.wiki.target}`])),
  };
}

const L = '[x](a.md) [[n]]';

const DOCS: readonly string[] = [
  `plain ${L} and [t](<b c.md> "title") [u](c.md#h 'q') [v](d_(1).md) [e]( e.md )`,
  '[web](https://x.y) <https://x.y> www.x.y me@x.y [mail](mailto:me@x.y) [top](#h)',
  '[r]\n\n[r]: a.md "t"\n[s]: <b c.md>\n[^1]: a.md',
  'para\n[r]: a.md\n',
  '- [r]: a.md\n\n> [s]: b.md\n> text',
  `\`\`\`\`\n\`\`\`\n${L}\n\`\`\`\n${L}\n\`\`\`\`\n${L}`,
  `\`\`\`js\n${L}`,
  `~~~\n\`\`\`\n${L}\n~~~\n${L}\n\n\`\`\`\n${L}\n\`\`\`\n${L}`,
  `- item\n  \`\`\`\n  ${L}\n  \`\`\`\n  ${L}\n\n      ${L}\n`,
  `> \`\`\`\n> ${L}\n${L}`,
  `Text\n\n    ${L}\n\n\t${L}\n\ntext\n    ${L}`,
  `\`\` \` ${L} \`\` ${L} \`one\n${L}\` ${L}`,
  `Use \`\`\` here ${L} and \`\`\` there ${L}`,
  `a \` b ${L}\n\nc \` d ${L}`,
  `<!-- ${L} -->\n\nx <!-- ${L} --> ${L}\n\n<!--\n\n${L}\n\n-->\n${L}`,
  `<div>\n${L}\n<!-- ${L} -->\n</div>\n\n${L}`,
  `<b>${L}</b> <span title="[x](z.md)">${L}</span>`,
  '\\[x](a.md) [x\\](a.md) \\[[n]] [x]\\(a.md) [y](a\\_b.md) \\\\[z](z.md)',
  '[a [b](b.md) c](d.md) [![p](p.png)](q.md) ![i](i.png) [[x]](b.md) [see [[y]] now](b.md)',
  '[a\nb](c.md) [d](\ne.md) [f]\n(g.md) [h](i j.md) [k]() [l](<>)',
  '| a | b |\n|---|---|\n| [x](a.md) | [[n]] |\n| `[x](a.md)` | [[m\\|al]] |',
  `$${L}$ and $5 ${L} $6\n\n$$\n${L}\n$$\n\n${L}`,
  `[red ${L}]{.red} *[x](a.md)* **[[n]]** ~~${L}~~ H~2~ [^1] ${L}`,
  `# Head ${L}\n\nHead ${L}\n===\n\n***\n${L}`,
  `---\nx: ${L}\n---\n${L}\n\n---\n${L}\n---\n`,
  `---\nx: 1\n---   \n    ${L}`,
  `<details>\n<summary>${L}</summary>\n\n${L}\n\n</details>`,
  `<pre>\n${L}\n\n${L}\n</pre>\n${L}`,
  `<?php ${L} ?>\n\n<![CDATA[ ${L} ]]>`,
  '[[]] [[|x]] [[#h]] [[a#h|b]] [[a|b]] ![[p.png]] [[a [b] c]] [[a\nb]]',
];

const PIECES = ['`', '``', '```', '~~~', '\n', '\n\n', '    ', '> ', '- ', '[x](a.md)', '[[n]]', '<!--', '-->', '<div>', '</div>'];
const MORE = ['\\', '[', ']', '(b.md)', '[r]: a.md', '$', '![', ' text ', '|', '"', '{.red}', '\n---\n'];

describe('a rename and the editor see the same links', () => {
  it.each(DOCS.map((doc, index) => [index, doc] as const))('text %i', (_, doc) => {
    expect(rename(doc)).toEqual(editor(doc));
  });

  // A paragraph is read in parts once it is long; no part may begin inside one of these.
  const INSIDE = `aa ${L} bb cc dd ee ff gg hh ii jj kk ll mm nn oo pp`;
  const CLOSED: readonly (readonly [string, string])[] = [
    ['code', `\`${INSIDE}\``],
    ['code with two backticks', `\`\` \` ${INSIDE} \`\``],
    ['a comment', `<!-- ${INSIDE} -->`],
    ['a tag', `<b title="${INSIDE}">`],
    ['a formula', `$${INSIDE}$`],
    ['a link', `[${INSIDE.replace(L, '`]`')}](<b c.md> "${INSIDE}")`],
    ['a picture', `![${INSIDE}](p.png)`],
    ['a coloured span', `[${INSIDE}]{.red}`],
  ];
  const FILL = 'Some `plain` words that fill up a long paragraph here. ';

  it.each(CLOSED)('a long paragraph with %s at any place', (_, closed) => {
    for (const join of [' ', '\n']) {
      const fill = FILL.trimEnd() + join;
      for (let at = 3900; at < 4200; at += 7) {
        const before = `${'x'.repeat(at % fill.length)} ${fill.repeat(Math.floor(at / fill.length))}`;
        const doc = `${before}${closed} ${L} ${fill.repeat(90)}${closed} ${L}`;
        expect({ join, at, ...rename(doc) }).toEqual({ join, at, ...editor(doc) });
      }
    }
  });

  it.each(CLOSED)('a long paragraph with %s longer than any part', (_, closed) => {
    const words = FILL.replaceAll('`', '').repeat(170);
    const doc = `${FILL.repeat(70)}${closed.replace('bb cc', words)} ${L} ${FILL.repeat(90)}${L}`;
    expect(rename(doc)).toEqual(editor(doc));
  });

  it('a long paragraph made of random pieces', () => {
    const pieces = [...PIECES, ...MORE, '~', '^', '\n', ' words '].filter((piece) => !/\n\n|---|~~~/.test(piece));
    let seed = 11;
    const next = (): string => {
      seed = (seed * 48271) % 2147483647;
      return pieces[seed % pieces.length];
    };
    for (let round = 0; round < 60; round++) {
      const doc = Array.from({ length: 1500 }, () => `${next()} w`).join('');
      expect({ round, ...rename(doc) }).toEqual({ round, ...editor(doc) });
    }
  });

  it('a long paragraph with many brackets open at once', () => {
    const pieces = ['![', '![', '![', '![', '[', '[', ']', ']', '](a.md)', '](p.png)', '[x](b.md)', '[[n]]', '`c`'];
    let seed = 7;
    const next = (from: readonly string[]): string => {
      seed = (seed * 48271) % 2147483647;
      return from[seed % from.length];
    };
    for (let round = 0; round < 30; round++) {
      const open = Array.from({ length: 1200 }, () => `${next(pieces)} w`).join('');
      const doc = `${open}${Array.from({ length: 1200 }, () => `${next(pieces.slice(6))} w`).join('')}`;
      expect({ round, ...rename(doc) }).toEqual({ round, ...editor(doc) });
    }
  });

  it('a long paragraph with an escaped line end in a coloured span', () => {
    const doc = `${FILL.repeat(80)}[A\\\nb]{.red title="[x](z.md)"} ${L}`;
    expect(editor(doc).links).toEqual(['a.md']);
    expect(rename(doc)).toEqual(editor(doc));
  });

  it('one paragraph with over 1,000 links, code spans and open brackets', () => {
    const parts = (count: number, link: string): string => Array.from({ length: count }, (_, i) => `[ \`c${i}\` ${link} w`).join(' ');
    const many = parts(700, '[x](a.md) [[n]]');
    // A link and a picture that open before hundreds of findings and close after them.
    const wide = parts(700, '').replaceAll('[ ', '');
    const doc = `${many} [open ${wide}](wide.md) ![open ${many}](p.png) [ ${parts(700, '')} [y](b.md) ] ${L}`;
    expect(editor(doc).links.length).toBeGreaterThan(1400);
    expect(editor(doc).links).toContain('wide.md');
    expect(rename(doc)).toEqual(editor(doc));
  });

  it.each(['^', '~', '$', '`'])('a link to a name with %s', (mark) => {
    const path = `s/a${mark}b.md`;
    for (const brackets of [false, true]) {
      const target = encodeLinkPath(path, brackets);
      const doc = `[x${mark}2](${brackets ? `<${target}>` : target})`;
      expect(editor(doc).links.map((href) => decodeURIComponent(href.replace(/[<>]/g, '')))).toEqual([path]);
      expect(rename(doc)).toEqual(editor(doc));
    }
  });

  it('a text made of random pieces', () => {
    const pieces = [...PIECES, ...MORE];
    let seed = 7;
    const next = (): string => {
      seed = (seed * 48271) % 2147483647;
      return pieces[seed % pieces.length];
    };
    for (let round = 0; round < 400; round++) {
      const doc = Array.from({ length: 25 }, next).join('');
      expect({ doc, ...rename(doc) }).toEqual({ doc, ...editor(doc) });
    }
  });
});
