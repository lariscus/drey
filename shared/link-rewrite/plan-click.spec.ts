import { planRename } from './plan';
import type { RenamePlan } from './plan';

/** The rewriter reads a link as a click follows it. */
function plan(vault: Record<string, string>, fromRel: string, toRel: string, targetFiles?: string[]): RenamePlan {
  const files = Object.keys(vault);
  const contents = new Map(files.filter((p) => p.endsWith('.md')).map((p) => [p, vault[p]]));
  return planRename({ files, fromRel, toRel, contents, targetFiles });
}

const after = (result: RenamePlan, path: string): string | undefined => result.patches.find((p) => p.path === path)?.after;

describe('planRename: names with a dot', () => {
  it('rewrites a wiki link to a renamed note whose name holds a dot', () => {
    const result = plan({ 'f/Release 1.2.md': '', 'a.md': '[[Release 1.2]] [[f/Release 1.2]]' }, 'f/Release 1.2.md', 'f/Release 1.3.md');
    expect(after(result, 'a.md')).toBe('[[Release 1.3]] [[f/Release 1.3]]');
  });

  it('writes a link that reads back for a new name a wiki link cannot hold', () => {
    const result = plan({ 'Old.md': '', 'n/a.md': '[[Old]] and [[Old#Part|that]]' }, 'Old.md', 'C# [x].md');
    expect(after(result, 'n/a.md')).toBe('[C# \\[x\\]](../C%23%20[x].md) and [that](../C%23%20[x].md#Part)');
  });
});

describe('planRename: Markdown links as a click reads them', () => {
  it.each([['^', '%5E'], ['~', '%7E'], ['$', '%24'], ['`', '%60']])('writes a name with %s so that the link stays one', (mark, code) => {
    for (const [name, embed] of [['a.md', ''], ['p.png', '!']]) {
      const moved = `s/${mark}${name}`;
      const there = plan({ [name]: '', 'n.md': `${embed}[x${mark}2](${name})` }, name, moved);
      const text = `${embed}[x${mark}2](s/${code}${name})`;
      expect(after(there, 'n.md')).toBe(text);
      expect(after(plan({ [moved]: '', 'n.md': text }, moved, name), 'n.md')).toBe(`${embed}[x${mark}2](${name})`);
    }
  });

  it('keeps a heading and a missing .md', () => {
    const result = plan({ 'a.md': '', 'n.md': '[x](a.md#H) [y](a) [z](a.md) [q](a?x#y)' }, 'a.md', 'b/new name.md');
    expect(after(result, 'n.md')).toBe('[x](b/new%20name.md#H) [y](b/new%20name) [z](b/new%20name.md) [q](b/new%20name?x#y)');
  });

  it('rewrites the links of a note that moves from the top into a folder', () => {
    const result = plan(
      { 'n.md': '[t](t.md) [u](b/u.md) [d](docs/x.docx)', 't.md': '', 'b/u.md': '', 'docs/x.docx': '', 'other.md': '[d](docs/x.docx)' },
      'n.md',
      'a/n.md',
    );
    expect(after(result, 'n.md')).toBe('[t](../t.md) [u](../b/u.md) [d](../docs/x.docx)');
  });

  it('does not take a path from the top of the vault for a link that a click does not open', () => {
    const result = plan({ 'a/n.md': '[t](t.md)', 't.md': '' }, 't.md', 's.md');
    expect(result.patches).toEqual([]);
  });

  it('finds a linked note whose name holds a dot', () => {
    const result = plan({ 'V 1.0.md': '', 'n.md': '[x](<V 1.0>)' }, 'V 1.0.md', 'V 2.0.md');
    expect(after(result, 'n.md')).toBe('[x](<V 2.0>)');
  });

  it('rewrites a reference-style definition, and leaves a footnote alone', () => {
    const result = plan({ 'a.md': '', 'n.md': '[x][r]\n\n[r]: a.md#H "t"\n[^1]: a.md' }, 'a.md', 'b.md');
    expect(after(result, 'n.md')).toBe('[x][r]\n\n[r]: b.md#H "t"\n[^1]: a.md');
  });

  it('reads both links of a picture that is itself a link, and a path with parentheses', () => {
    const result = plan({ 'a.md': '', 'p.png': '', 'n.md': '[![alt](p.png)](a.md) [q](a_(1).md)', 'a_(1).md': '' }, 'a.md', 'b.md');
    expect(after(result, 'n.md')).toBe('[![alt](p.png)](b.md) [q](a_(1).md)');
    const paren = plan({ 'a_(1).md': '', 'n.md': '[q](a_(1).md)' }, 'a_(1).md', 'b.md');
    expect(after(paren, 'n.md')).toBe('[q](b.md)');
  });

  it('writes a new name with # so that a click still opens it', () => {
    const result = plan({ 'a.docx': '', 'n.md': '[x](a.docx) [y](<a.docx>)' }, 'a.docx', 'a #1.docx');
    expect(after(result, 'n.md')).toBe('[x](a%20%231.docx) [y](<a %231.docx>)');
  });
});

describe('planRename: files a note uses', () => {
  const uses = (text: string): RenamePlan =>
    plan({ 'a/n.md': '![](f.pdf)', 'a/other.md': text, 'a/f.pdf': '' }, 'a/n.md', 'b/n.md');

  it('keeps the page of an embedded PDF, whose place is before the #', () => {
    const result = plan({ 'f.pdf': '', 'a #1.png': '', 'n.md': '![x](f.pdf#page=2) ![](<a #1.png>)' }, 'f.pdf', 'g h.pdf');
    expect(after(result, 'n.md')).toBe('![x](g%20h.pdf#page=2) ![](<a #1.png>)');
    const moved = plan({ 'a/n.md': '![x](f.pdf#page=2)', 'a/f.pdf': '' }, 'a/n.md', 'b/n.md');
    expect(moved.assets).toEqual([{ kind: 'move', from: 'a/f.pdf', to: 'b/f.pdf' }]);
    expect(moved.patches).toEqual([]);
  });

  it.each(['[x](f.pdf#page=2)', '![x](f.pdf#page=2)', '[[f.pdf]]', '![[f.pdf#page=3]]', '[x][r]\n\n[r]: f.pdf', '[x]: <f.pdf>'])('counts %s as a use', (text) => {
    expect(uses(text).assets).toEqual([]);
  });

  it('does not take a file away while a note cannot be read', () => {
    const files = ['a/n.md', 'a/other.md', 'a/f.pdf'];
    const result = planRename({ files, fromRel: 'a/n.md', toRel: 'b/n.md', contents: new Map([['a/n.md', '![](f.pdf)']]) });
    expect(result.assets).toEqual([]);
  });

  it('rewrites a wiki link to a renamed file', () => {
    const result = plan({ 'docs/old.pdf': '', 'n.md': '[[old.pdf]] [[docs/old.pdf|the paper]]' }, 'docs/old.pdf', 'docs/new.pdf');
    expect(after(result, 'n.md')).toBe('[[new.pdf]] [[docs/new.pdf|the paper]]');
  });
});

describe('planRename: into another vault', () => {
  it('names an attachment whose place is taken there', () => {
    const result = plan({ 'n.md': '![](attachments/x.png)', 'attachments/x.png': '' }, 'n.md', 'n.md', ['attachments/x.png']);
    expect(result.assets).toEqual([]);
    expect(result.taken).toEqual([{ from: 'attachments/x.png', to: 'attachments/x.png' }]);
  });

  it('names one that travels but that another file hides there', () => {
    const result = plan({ 'a/n.md': '![](/pics/x.png)', 'pics/x.png': '' }, 'a/n.md', 'a/n.md', ['a/pics/x.png']);
    expect(result.taken).toEqual([{ from: 'pics/x.png', to: 'a/pics/x.png' }]);
  });
});

describe('planRename: a new link opens what the old one opened', () => {
  it('escapes every % of a name', () => {
    const result = plan({ 'a.md': '', 'n.md': '[x](a.md) [y](<a.md>)' }, 'a.md', 'Rabatt 50% Q1.md');
    expect(after(result, 'n.md')).toBe('[x](Rabatt%2050%25%20Q1.md) [y](<Rabatt 50%25 Q1.md>)');
  });

  it('writes a Markdown link where a wiki link would open a note instead of the file', () => {
    const result = plan({ 'x/old.v1': '', 'x/plan.v2.md': '', 'n.md': '[[x/old.v1]] [[old.v1|that]]' }, 'x/old.v1', 'x/plan.v2');
    expect(after(result, 'n.md')).toBe('[plan.v2](x/plan.v2) [that](x/plan.v2)');
  });

  it('keeps a picture shown when a wiki link cannot hold its new name', () => {
    const result = plan({ 'a.png': '', 'n.md': '![[a.png]]' }, 'a.png', 'C#.png');
    expect(after(result, 'n.md')).toBe('![C#.png](C%23.png)');
  });
});
