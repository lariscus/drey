import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, expect, type Page } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';

/**
 * Callouts in Live Preview (req-489): a
 * bar in the family colour on one neutral fill, a line icon, the body upright in the
 * editor's font, no `>` marks and no emoji — in the three bespoke themes and a light one.
 *
 * `DREY_CALLOUT_SHOTS=<dir>` also writes the screenshots there.
 */

const NOTE = [
  '# Callouts',
  '',
  '> [!note]',
  '> One line of body text.',
  '',
  '> [!warning]',
  '',
  '> [!danger]',
  '> First paragraph with **bold**, *italic* and `code`.',
  '>',
  '> A second paragraph after an empty line.',
  '',
  '> [!info]',
  '>',
  '',
  '> [!tip] Custom title',
  '> Body.',
  '',
  '> [!success]- Folded',
  '> Hidden body.',
  '',
  '> [!question]+ Open',
  '> Visible body.',
  '',
  '> [!quote]',
  '> Simplicity is prerequisite for reliability.',
  '',
  '> A plain quote stays a quote.',
  '',
].join('\n');

test.use({ seedVault: { 'Callouts.md': NOTE } });

const SHOTS = process.env['DREY_CALLOUT_SHOTS'] ?? '';

// One theme: the light set of these tokens is checked without a launch by shared/theme-contrast.spec.ts.
for (const theme of ['dark']) {
  test.describe(`callouts in ${theme}`, () => {
    test.use({ appConfig: { plugins: { disabled: ['sample', 'tickets'] }, appearance: { theme } } });

    test('one matte surface, line icons, upright body, no stray marks', async ({ page }) => {
      await open(page, 'Callouts.md');
      const lines = page.locator('app-editor .cm-content .cm-line.lp-callout');
      await expect(lines.first()).toBeVisible();

      const facts = await page.evaluate(() => {
        const callout = [...document.querySelectorAll<HTMLElement>('app-editor .cm-line.lp-callout')];
        const body = callout.find((l) => l.textContent?.includes('One line of body text.'));
        const span = body?.querySelector('span') ?? body;
        const quote = [...document.querySelectorAll<HTMLElement>('app-editor .cm-line.lp-quote')][0];
        return {
          icons: document.querySelectorAll('app-editor .lp-callout-title svg.lp-callout-icon').length,
          titles: document.querySelectorAll('app-editor .lp-callout-title').length,
          emoji: callout.some((l) => /\p{Extended_Pictographic}/u.test(l.textContent ?? '')),
          marks: callout.filter((l) => (l.textContent ?? '').trimStart().startsWith('>')).length,
          bodyStyle: span ? getComputedStyle(span).fontStyle : '',
          bodyFont: span ? getComputedStyle(span).fontFamily : '',
          quoteStyle: quote ? getComputedStyle(quote).fontStyle : '',
          border: body ? getComputedStyle(body).borderLeftWidth : '',
          chevrons: document.querySelectorAll('app-editor .lp-callout-chevron').length,
          folded: document.querySelectorAll('app-editor .cm-line.lp-callout-folded').length,
          // req-489: the note's lines, its title and the resolved palette tokens.
          ...(() => {
            const title = callout.find((l) => l.classList.contains('lp-callout-first') && l.classList.contains('lp-callout-note'));
            const probe = (value: string, prop: 'color' | 'backgroundColor'): string => {
              const el = document.createElement('span');
              el.style[prop] = value;
              document.querySelector('app-editor .cm-content')!.appendChild(el);
              const out = getComputedStyle(el)[prop];
              el.remove();
              return out;
            };
            return {
              bar: body ? getComputedStyle(body).boxShadow : '',
              fill: body ? getComputedStyle(body).backgroundColor : '',
              titleFill: title ? getComputedStyle(title).backgroundColor : '',
              titleInk: title ? getComputedStyle(title.querySelector('.lp-callout-title') ?? title).color : '',
              paletteFill: probe('var(--callout-fill)', 'backgroundColor'),
              paletteNote: probe('var(--callout-note)', 'color'),
            };
          })(),
        };
      });
      // req-489, board ui-redesign/boards/callouts.html variant E: the 3 px bar in the family colour, one neutral
      // fill for title and body alike, the title in the callout palette's own colour (not mixed toward grey).
      expect(facts.bar).toContain('3px 0px 0px 0px');
      expect(facts.bar).toContain(facts.paletteNote);
      expect(facts.fill).toBe(facts.paletteFill);
      expect(facts.titleFill).toBe(facts.paletteFill);
      expect(facts.titleInk).toBe(facts.paletteNote);
      expect(facts.titles).toBe(8);
      expect(facts.icons).toBe(8);
      expect(facts.emoji).toBe(false);
      expect(facts.marks).toBe(0);
      expect(facts.bodyStyle).toBe('normal');
      expect(facts.bodyFont).not.toMatch(/Newsreader|Georgia/);
      // req-474: a plain quote reads upright too (board editor-reading).
      expect(facts.quoteStyle).toBe('normal');
      expect(facts.border).toBe('0px');
      expect(facts.chevrons).toBe(2);
      expect(facts.folded).toBe(1);

      if (SHOTS !== '') {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.locator('app-editor').screenshot({ path: path.join(SHOTS, `callouts-${theme}.png`) });
      }
    });
  });
}

async function open(page: Page, name: string): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: name }).click();
  await expectActiveNote(page, name);
}
