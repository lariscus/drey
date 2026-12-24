import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, expect, type Page } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';
import { setEditorMode } from './fixtures/editor-mode';

/**
 * req-361, the code palette: a code tab and a fenced block are highlighted
 * in their language, colourful, one colour per token class — the same
 * class the same colour in a code tab, in a fence in Live Preview, in the
 * reading view and in Source. req-976: the Vivid palette is the default, control
 * keywords have their own colour, Muted is the other choice, and a C# file
 * names its fields, interfaces and parameters.
 *
 * `DREY_SOURCE_SHOTS=<dir>` also writes the screenshots there.
 */

const CODE = [
  'import { readFile } from "node:fs/promises";',
  '',
  '// Reads a note and counts its words.',
  'export class WordCounter {',
  '  private readonly pattern = /\\w+/g;',
  '  total = 0;',
  '',
  '  async count(path: string, limit: number = 500): Promise<number> {',
  '    const text = await readFile(path, "utf8");',
  '    const words = text.match(this.pattern) ?? [];',
  '    this.total += Math.min(words.length, limit);',
  '    return words.length > 0 ? this.total : null!;',
  '  }',
  '}',
  '',
].join('\n');

const NOTE = ['# Word counter', '', 'The counter in TypeScript:', '', '```ts', CODE.trimEnd(), '```', '', 'And its settings:', '', '```json', '{ "limit": 500, "strict": true, "name": "words" }', '```', ''].join('\n');

const CSHARP = [
  'namespace Loans;',
  '',
  '/// <summary>Counts loans.</summary>',
  'public sealed class LoanCounter : ICounter',
  '{',
  '    private readonly int _limit = 3;',
  '',
  '    public int Count(string reader)',
  '    {',
  '        // open loans only',
  '        return Math.Min(reader.Length, _limit);',
  '    }',
  '}',
  '',
].join('\n');

/** C# names by the app's own tokenizer (req-976). */
const CSHARP_TOKENS: Record<string, string> = {
  sealed: 'keyword',
  return: 'control',
  LoanCounter: 'type',
  ICounter: 'interface',
  _limit: 'field',
  reader: 'parameter',
  Count: 'function',
  Length: 'property',
  '// open loans only': 'comment',
};

test.use({ seedVault: { 'counter.ts': CODE, 'Counter.md': NOTE, 'LoanCounter.cs': CSHARP } });

const SHOTS = process.env['DREY_SOURCE_SHOTS'] ?? '';

/** token text → class of the palette it must wear. */
const TOKENS: Record<string, string> = {
  export: 'keyword',
  class: 'keyword',
  return: 'control',
  WordCounter: 'type',
  '"utf8"': 'string',
  '500': 'number',
  // A call: the JavaScript grammar tags a method's own declaration as a property.
  match: 'function',
  min: 'function',
  total: 'property',
  text: 'variable',
  '// Reads a note and counts its words.': 'comment',
};

async function open(page: Page, name: string): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: name }).click();
  await expectActiveNote(page, name);
}

async function chooseMode(page: Page, label: 'Live Preview' | 'View' | 'Source'): Promise<void> {
  await setEditorMode(page.locator('app-editor').first(), label === 'View' ? 'view' : label === 'Source' ? 'source' : 'live');
  await expect(page.locator('.mode-menu')).toHaveCount(0);
}

/** The palette as the theme resolves it, and the colour each sample token is drawn in. */
async function read(page: Page, tokens: Record<string, string>): Promise<{ palette: Record<string, string>; drawn: Record<string, string>; distinct: number }> {
  return page.evaluate((tokens) => {
    const probe = document.createElement('span');
    document.body.append(probe);
    const palette: Record<string, string> = {};
    for (const name of new Set(Object.values(tokens))) {
      probe.style.color = `var(--code-${name})`;
      palette[name] = getComputedStyle(probe).color;
    }
    probe.remove();
    const drawn: Record<string, string> = {};
    const all = new Set<string>();
    for (const el of document.querySelectorAll<HTMLElement>('app-editor .cm-content .cm-line span')) {
      if (el.children.length > 0) {
        continue;
      }
      const text = el.textContent ?? '';
      const colour = getComputedStyle(el).color;
      all.add(colour);
      if (text in tokens && !(text in drawn)) {
        drawn[text] = colour;
      }
    }
    return { palette, drawn, distinct: all.size };
  }, tokens);
}

async function expectPalette(page: Page, where: string, tokens: Record<string, string> = TOKENS): Promise<void> {
  await expect
    .poll(async () => Object.keys((await read(page, tokens)).drawn).length, { message: `${where}: the grammar loads lazily` })
    .toBe(Object.keys(tokens).length);
  const { palette, drawn, distinct } = await read(page, tokens);
  for (const [text, name] of Object.entries(tokens)) {
    expect(drawn[text], `${where}: ${text} is a ${name}`).toBe(palette[name]);
  }
  expect(distinct, `${where}: colourful`).toBeGreaterThanOrEqual(8); // nine classes since req-500, plus the body ink
}

// One theme: the light set of these tokens is checked without a launch by shared/theme-contrast.spec.ts.
for (const theme of ['dark']) {
  test.describe(`code palette in ${theme} (req-361)`, () => {
    test.use({ appConfig: { plugins: { disabled: ['sample', 'tickets'] }, appearance: { theme } } });

    test('a code tab and a fence wear the same palette in every mode', async ({ page, electronApp }) => {
      await electronApp.evaluate(({ BrowserWindow }) => {
        for (const win of BrowserWindow.getAllWindows()) {
          win.setContentSize(1300, 900);
        }
      });
      const shoot = async (name: string): Promise<void> => {
        if (SHOTS !== '') {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.locator('app-editor .path').hover();
          await page.screenshot({ path: path.join(SHOTS, `${name}-${theme}.png`) });
        }
      };

      await open(page, 'counter.ts');
      await expectPalette(page, 'code tab');
      // A code tab is code, not a Markdown source view: comments keep their slant.
      await expect(page.locator('app-editor .cm-editor')).not.toHaveClass(/cm-source/);
      const face = await page.locator('app-editor .cm-line').first().evaluate((el) => {
        const comment = [...document.querySelectorAll<HTMLElement>('app-editor .cm-line span')].find((s) => (s.textContent ?? '').startsWith('//'));
        return { family: getComputedStyle(el).fontFamily, comment: comment ? getComputedStyle(comment).fontStyle : '' };
      });
      expect(face.family).toMatch(/Plex Mono|monospace/);
      expect(face.comment).toBe('italic');
      await shoot('code-tab');

      await open(page, 'LoanCounter.cs');
      await expectPalette(page, 'C# tab', CSHARP_TOKENS);
      await shoot('csharp-tab');

      await open(page, 'Counter.md');
      await expectPalette(page, 'fence, Live Preview');
      await shoot('fence-live');
      await chooseMode(page, 'View');
      await expectPalette(page, 'fence, reading view');
      await chooseMode(page, 'Source');
      await expectPalette(page, 'fence, Source');
      await shoot('fence-source');
    });
  });
}

test.describe('code colours Muted (req-976)', () => {
  test.use({ appConfig: { plugins: { disabled: ['sample', 'tickets'] }, appearance: { theme: 'dark', codeColours: 'muted' } } });

  test('a control keyword is a keyword like any other', async ({ page }) => {
    await open(page, 'counter.ts');
    await expect(page.locator('html')).toHaveAttribute('data-code-colours', 'muted');
    await expectPalette(page, 'code tab, Muted');
    const { palette } = await read(page, TOKENS);
    expect(palette['control']).toBe(palette['keyword']);
  });
});
