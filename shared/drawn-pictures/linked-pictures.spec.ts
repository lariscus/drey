import { describe, expect, it } from 'vitest';
import { linkedPictures } from './index';

const after = (text: string, before = ''): string => {
  const result = linkedPictures(before, text);
  return 'text' in result ? result.text : `refused: ${result.refused}`;
};
const E = 'https://x.example/a.png';

describe('a picture of the web in a text of the Assistant', () => {
  it.each([
    ['![a](https://x.example/a.png)', '[a](https://x.example/a.png)'],
    ['wow!![a](https://x.example/a.png)', 'wow[a](https://x.example/a.png)'],
    ['\\!![a](https://x.example/a.png)', '\\![a](https://x.example/a.png)'],
    ['![a](//x.example/a.png "t")', '[a](//x.example/a.png "t")'],
    ['![a](<HTTP://x.example/a b.png>)', '[a](<HTTP://x.example/a b.png>)'],
    ['[![a](https://x.example/a.png)](https://x.example)', '[[a](https://x.example/a.png)](https://x.example)'],
    ['![a][p]\n\n[p]: https://x.example/a.png', '[a][p]\n\n[p]: https://x.example/a.png'],
    ['![p]\n\n[p]: https://x.example/a.png', '[p]\n\n[p]: https://x.example/a.png'],
    ['![a [b]][p]\n\n> [p]: https://x.example/a.png', '[a [b]][p]\n\n> [p]: https://x.example/a.png'],
    ['text <img alt="a" src="https://x.example/a.png"> on', 'text <a href="https://x.example/a.png">picture</a> on'],
    ['<p>\n<!-- x --><img src=//x.example/a.png>\n</p>', '<p>\n<!-- x --><a href="https://x.example/a.png">picture</a>\n</p>'],
    ['![a](&#104;ttps://x.example/a.png)', '[a](&#104;ttps://x.example/a.png)'],
    ['<img alt="a>b" src="&#x68;ttps&colon;//x.example/a.png">', '<a href="https://x.example/a.png">picture</a>'],
    ['<img src="https://x.example/a.png">\n<https://x.y>![a](https://x.example/a.png)', '<a href="https://x.example/a.png">picture</a>\n<https://x.y>[a](https://x.example/a.png)'],
    ['a\r\n\r\n![a](https://x.example/a.png)\r\n', 'a\r\n\r\n[a](https://x.example/a.png)\r\n'],
  ])('%j is a link', (text, link) => {
    expect(after(text)).toBe(link);
  });

  it.each(['![a](attachments/a.png)', `![see ${E}](attachments/a.png)`, `\`![a](${E})\``, `\`\`\`\n![a](${E})\n\`\`\``, `\`\`\`md\n![p]\n\`\`\`\n\n[p]: ${E}`, `[a](${E})`, `![[a.png]] ${E}`, `<b>${E}</b>`])('%j stays', (text) => {
    expect(after(text)).toBe(text);
  });

  it('stays where the note loads it already, whatever is changed around it', () => {
    const his = `![Harbor](${E})`;
    expect(after(`${his} new`, his)).toBe(`${his} new`);
    expect(after(`![Harbour](${E})`, his)).toBe(`![Harbour](${E})`);
    expect(after(`![Harbour](${E}?q=4812)`, his)).toBe(`[Harbour](${E}?q=4812)`);
  });

  it('is new where the note only named it, in code or as a link', () => {
    expect(after(`![a](${E})`, `\`![a](${E})\``)).toBe(`[a](${E})`);
    expect(after(`![a](${E})`, `[a](${E})`)).toBe(`[a](${E})`);
  });

  it('is new in a record that says no longer that the conversation read text from others', () => {
    const record = `---\nreadForeign: ["web"]\n---\n\n![a](${E})\n`;
    expect(after(`![a](${E})\n`, record)).toBe(`[a](${E})\n`);
  });

  it('is refused where no link can be made of it, and where a text is built to take for ever', () => {
    expect(after('<img src="https://x.example/a.png" '.repeat(20_000) + '>')).toMatch(/^refused|^<a /);
    expect(after(Array.from({ length: 80 }, (_, at) => `![a${at} [b]][p]`).join('\n') + `\n\n[p]: ${E}`)).toMatch(/^refused: it holds a picture of the web/);
  });
});

describe('a Mermaid diagram of the Assistant', () => {
  const diagram = (...lines: string[]): string => `\`\`\`mermaid\nflowchart LR\n${lines.join('\n')}\n\`\`\`\n`;

  it.each([
    [`A@{ img: "${E}" }`],
    [`A@{ label: "}", "\\x69mg": "${E}" }`],
    [`A@{\n  label: "x"\n  img: >-\n    ${E}\n}`],
    [`A["<img src='${E}'>"]`],
    [`A["#lt;img src='${E}'>"]`],
    [`A --> B\nstyle A fill:url(${E})`],
    [`A --> B\nclassDef x fill:u\\72l(${E})`],
    [`%%{init: {"themeCSS": "@im\\u0070ort '${E}'"}}%%\nA --> B`],
  ])('is refused with %j', (line) => {
    expect(after(diagram(line))).toMatch(/^refused: a Mermaid diagram in it loads/);
  });

  it.each([`A["GET ${E}"] --> B`, `click A href "${E}"`, 'A@{ shape: circle, label: "an address" }', 'A --> B\nstyle A fill:url(#hatch)', 'A["the image (small)"]'])('stays with %j', (line) => {
    expect(after(diagram(line))).toBe(diagram(line));
  });

  it('keeps the picture of his own diagram when something else in it is changed', () => {
    const his = diagram(`A@{ img: "${E}" }`, 'A --> B');
    expect(after(his.replace('A --> B', 'A --> C'), his)).toBe(his.replace('A --> B', 'A --> C'));
  });
});
