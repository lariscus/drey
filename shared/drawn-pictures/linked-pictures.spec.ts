import { beforeEach, describe, expect, it, vi } from 'vitest';
import { linkedPictures } from './index';
import { loadsOf } from './loads';

vi.mock('./loads', async (load) => {
  const real = await load<typeof import('./loads')>();
  return { ...real, loadsOf: vi.fn(real.loadsOf) };
});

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

  it('stays in the frontmatter', () => {
    expect(after(`---\nabout: "![a](${E})"\n---\n\n![a](${E})`)).toBe(`---\nabout: "![a](${E})"\n---\n\n[a](${E})`);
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
  });
});

describe('many pictures at once', () => {
  const lines = (many: number, line: (at: number) => string): string => Array.from({ length: many }, (_, at) => line(at)).join('\n\n');
  const refs = (many: number, words: (at: number) => string): string => `${lines(many, (at) => `${words(at)}[p${at}]`)}\n\n${lines(many, (at) => `[p${at}]: ${E}?${at}`)}`;
  const readings = vi.mocked(loadsOf).mock;
  beforeEach(() => {
    vi.mocked(loadsOf).mockClear();
  });

  it.each([
    ['references', refs(70, (at) => `![shot ${at}]`), refs(70, (at) => `[shot ${at}]`)],
    ['references with brackets among tables', refs(70, (at) => `| a | b |\n|---|---|\n| x | y |\n\n![a [${at}]]`), refs(70, (at) => `| a | b |\n|---|---|\n| x | y |\n\n[a [${at}]]`)],
    ['tags', lines(70, (at) => `<img src="${E}?${at}">`), lines(70, (at) => `<a href="${E}?${at}">picture</a>`)],
  ])('70 %s are links after three readings', (_name, text, links) => {
    expect(after(text)).toBe(links);
    expect(readings.calls).toHaveLength(3);
  });

  it.each([
    ['local', (at: number) => `![s](attachments/${at}.png)`, ''],
    ['embedded', (at: number) => `![[${at}.png]]`, ''],
    ['web', (at: number) => `![s](${E}?${at})`, ''],
    ['referenced web', () => '![s][own]', `\n\n[own]: ${E}?own`],
  ])('a note with 100 %s pictures of his takes a new one as a link', (_name, line, end) => {
    const his = lines(100, line) + end;
    expect(after(`${his}\n\n![n][q]\n\n[q]: ${E}?new`, his)).toBe(`${his}\n\n[n][q]\n\n[q]: ${E}?new`);
    expect(readings.calls).toHaveLength(3);
  });

  it('those that must be tried share one budget', () => {
    const odd = lines(60, (at) => `<!-- x --><img src="${E}?${at}">`);
    const words = 'Some words of a note. '.repeat(10_000);
    after(`${words}\n\n${odd}`);
    expect(readings.calls.length).toBeLessThan(40);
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
    expect(after(diagram(line))).toMatch(/^refused: a Mermaid diagram in it would load/);
  });

  it.each([`A["GET ${E}"] --> B`, `click A href "${E}"`, 'A@{ shape: circle, label: "an address" }', 'A --> B\nstyle A fill:url(#hatch)', 'A["the image (small)"]'])('stays with %j', (line) => {
    expect(after(diagram(line))).toBe(diagram(line));
  });

  it('keeps the picture of his own diagram when something else in it is changed', () => {
    const his = diagram(`A@{ img: "${E}" }`, 'A --> B');
    expect(after(his.replace('A --> B', 'A --> C'), his)).toBe(his.replace('A --> B', 'A --> C'));
  });

  it.each([
    [`A@{ img: "${E}", label: "Harbor", w: 60 }`, `A@{ img: "${E}", label: "Harbour", w: 80 }`],
    [`A["<img src='${E}' width='30'>"]`, `A["<img src='${E}' width='40'>"]`],
    [`style A fill:url(${E}),stroke:red`, `style A fill:url("${E}"),stroke:blue`],
  ])('keeps his picture of %j when only its words or size change', (before, now) => {
    expect(after(diagram(now), diagram(before))).toBe(diagram(now));
    expect(after(diagram(now.replace(E, `${E}?q=1`)), diagram(before))).toMatch(/Leave what this diagram loads as it is, and add nothing/);
    expect(after(diagram(now.replace(E, `${E}?q=1`)), diagram(before))).not.toMatch(/without/);
  });

  it.each(['A@{ img: "attachments/a.png", label: "x" }', 'A@{ shape: doc, label: "img" }', 'A["see url(x)"]', `A["see url(${E})"] --> B`, 'A["use @import here"]', 'A["<img src=\'a.png\'>"]'])('%j loads nothing of the web', (line) => {
    expect(after(diagram(line))).toBe(diagram(line));
  });

  it.each([
    [`A@{ label: &k img, *k : "${E}" }`],
    [`A@{ <<: { img: "${E}" } }`],
    [`A@{ ? img : "${E}" }`],
    [`A@{ a: #b; , img: "${E}" }`],
    [`A@{ img: "https#58;//x.example/a.png" }`],
    [`%% @{ a: "\nA@{ img: "${E}" }`],
    [`A@{\n%% "\n  img: "${E}"\n}`],
    [`%% ["\nstyle A fill:url(${E})\n%% "]`],
    [`A["<b style='background:url(${E})'>x</b>"]`],
    [`%%{init: {"themeCSS": ["url(${E})"]}}%%\nA --> B`],
    [`A["<img alt='x' src=\\\\\\\\x.example/a.png>"]`],
  ])('is refused in doubt with %j', (line) => {
    expect(after(diagram(line))).toMatch(/^refused: a Mermaid diagram in it would load/);
  });
});
