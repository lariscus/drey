import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { blocksOf, parseBlocks } from './arch-blocks-core.mjs';
import { drawBlocks } from './arch-blocks-draw.mjs';
import { blocksFindings, drawPictures } from './arch-blocks.mjs';
import { treeOf } from './arch-docs-tree.mjs';

const SAMPLE = `above: Owner: writes
Drey
  Plugins [entry] > plugins.md: can be switched off
  Core
    Read point [guard]
    --
    Vault layer *2
    Tools (stacked)
      Git
      Terminal
below: Vault folders | Models
`;

const rects = (svg) => [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => m.slice(1).map(Number));

describe('reading a .blocks text', () => {
  it('nests by indentation, starts a row at -- and stacks where asked', () => {
    const { above, frame, below } = parseBlocks(SAMPLE);
    const names = (box) => box.rows.map((row) => row.map((inner) => inner.name));
    expect([above.map((b) => b.name), below.map((b) => b.name)]).toEqual([['Owner'], ['Vault folders', 'Models']]);
    expect(names(frame)).toEqual([['Plugins', 'Core']]);
    const core = frame.rows[0][1];
    expect(names(core)).toEqual([['Read point'], ['Vault layer', 'Tools']]);
    expect(names(core.rows[1][1])).toEqual([['Git'], ['Terminal']]);
    expect(frame.rows[0][0]).toMatchObject({ kind: 'entry', page: 'plugins.md', does: 'can be switched off' });
    expect(core.rows[1][0].width).toBe(2);
  });

  it.each([
    ['A\nB', 'line 2: a picture opens one block'],
    ['A\n    B', 'line 2: two spaces per level'],
    ['A\n   B', 'line 2: two spaces per level'],
    ['A\n  B [colour]', 'line 2: the kind is one of'],
    ['A\n  --', 'line 2: no row stands before'],
    ['A\n  [entry]', 'line 2: cannot read'],
    ['above: A', 'line 1: the picture opens no block'],
  ])('says which line is wrong: %j', (source, message) => {
    expect(() => parseBlocks(source)).toThrow(message);
  });
});

describe('drawing', () => {
  it('keeps every block inside the picture and no two neighbours in a row over each other', () => {
    const svg = drawBlocks(parseBlocks(SAMPLE));
    const [, width, height] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg).map(Number);
    const boxes = rects(svg);
    expect(boxes).toHaveLength(blocksOf(parseBlocks(SAMPLE)).length);
    for (const [x, y, w, h] of boxes) expect(x >= 0 && y >= 0 && x + w <= width && y + h <= height).toBe(true);
    const [, , plugins, core] = boxes;
    expect(plugins[0] + plugins[2]).toBeLessThan(core[0]);
    expect(plugins[3]).toBe(core[3]);
  });

  it('escapes what it is given and refuses a name that does not fit', () => {
    expect(drawBlocks(parseBlocks('A & B\n  C: x < y'))).toMatch(/A &amp; B[\s\S]*x &lt; y/);
    const row = Array.from({ length: 8 }, (_, i) => `  A rather long name ${i}`).join('\n');
    expect(() => drawBlocks(parseBlocks(`A\n${row}`))).toThrow('line 2: "A rather long name 0" does not fit');
  });
});

describe('the pictures of the documentation', () => {
  let root;
  const file = (name) => path.join(root, 'docs/architecture', name);
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'arch-blocks-'));
    mkdirSync(file(''), { recursive: true });
    writeFileSync(file('parts.blocks'), SAMPLE);
    writeFileSync(file('plugins.md'), '# Plugins');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('reports a picture that is missing, older than its text, or opens no page', () => {
    const texts = () => blocksFindings(treeOf(root)).map((f) => `${f.line} ${f.text}`);
    expect(texts()).toEqual([expect.stringContaining('1 parts.svg is not drawn from this text')]);
    expect(drawPictures(treeOf(root))).toEqual(['docs/architecture/parts.svg']);
    expect(texts()).toEqual([]);
    writeFileSync(file('parts.svg'), readFileSync(file('parts.svg'), 'utf8').replace(/\n/g, '\r\n'));
    expect(texts()).toEqual([]);
    expect(drawPictures(treeOf(root))).toEqual([]);
    writeFileSync(file('parts.blocks'), SAMPLE.replace('plugins.md', 'gone.md'));
    expect(texts()).toEqual(['3 "Plugins" opens no page: gone.md', expect.stringContaining('1 parts.svg is not drawn')]);
  });

  it('names the line of a text it cannot read', () => {
    writeFileSync(file('parts.blocks'), 'A\nB');
    expect(blocksFindings(treeOf(root))).toEqual([{ page: 'docs/architecture/parts.blocks', line: 2, text: expect.stringContaining('opens one block') }]);
  });
});
