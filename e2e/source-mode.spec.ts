import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, expect, type Page } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';
import { setEditorMode } from './fixtures/editor-mode';

/**
 * req-361: Source mode of a Markdown note is plain source — every character
 * in the same monospace face, size, weight and slant, told apart by colour
 * only; nothing rendered, folded or hidden. Live Preview stays as it was.
 *
 * `DREY_SOURCE_SHOTS=<dir>` also writes one screenshot per theme there.
 */

const NOTE = [
  '---',
  'title: Release notes',
  'status: draft',
  'tags:',
  '  - release',
  '---',
  '',
  '# Release 2.4',
  '',
  '## What changed',
  '',
  'The **sync engine** is *much* faster and the ~~old cache~~ is gone.',
  'Run `drey sync --all` once, then read [the guide](https://example.org/guide "Sync guide").',
  'See [[Roadmap]] and #release/notes for the plan.',
  '',
  '- [x] Migrate the index',
  '- [ ] Write the announcement',
  '1. Back up the vault',
  '',
  '> A quoted remark about the release.',
  '',
  '---',
  '',
  '| Area | State |',
  '| ---- | ----- |',
  '| Sync | done  |',
  '',
  '```ts',
  'const retries: number = 3; // per file',
  '```',
  '',
  '<details><summary>More</summary></details>',
  '',
].join('\n');

test.use({
  seedVault: { 'Release notes.md': NOTE, 'Roadmap.md': '# Roadmap\n' },
  appConfig: { plugins: { disabled: ['sample', 'tickets'] }, spellcheck: { enabled: false } },
});

const SHOTS = process.env['DREY_SOURCE_SHOTS'] ?? '';

async function openNote(page: Page): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'Release notes.md' }).click();
  await expectActiveNote(page, 'Release notes.md');
}

async function toggleSource(page: Page, on: boolean): Promise<void> {
  await setEditorMode(page.locator('app-editor').first(), on ? 'source' : 'live');
}

/** Every text-bearing element of the editor's lines, with what formats it. */
async function typography(page: Page): Promise<{ distinct: string[]; decorated: string[]; colours: number }> {
  return page.evaluate(() => {
    const content = document.querySelector('app-editor .cm-content') as HTMLElement;
    const distinct = new Set<string>();
    const decorated: string[] = [];
    const colours = new Set<string>();
    for (const el of content.querySelectorAll<HTMLElement>('.cm-line, .cm-line *')) {
      if ((el.textContent ?? '').trim() === '') {
        continue;
      }
      const cs = getComputedStyle(el);
      distinct.add([cs.fontFamily, cs.fontSize, cs.fontWeight, cs.fontStyle, cs.letterSpacing, cs.lineHeight].join(' | '));
      colours.add(cs.color);
      if (!cs.textDecorationLine.includes('none') || cs.textShadow !== 'none' || cs.backgroundColor !== 'rgba(0, 0, 0, 0)') {
        decorated.push(`${el.className}: ${cs.textDecorationLine} ${cs.textShadow} ${cs.backgroundColor}`);
      }
    }
    return { distinct: [...distinct], decorated, colours: colours.size };
  });
}

test.describe('Source mode is plain source (req-361)', () => {
  test('one monospace face, colour only, every character shown', async ({ page }) => {
    await openNote(page);
    await toggleSource(page, true);
    await expect(page.locator('app-editor .cm-editor')).toHaveClass(/cm-source/);

    const shown = await page.locator('app-editor .cm-content .cm-line').allTextContents();
    expect(shown.join('\n')).toBe(NOTE);
    await expect(page.locator('app-editor .cm-content').locator('img, input, table, .cm-fm-pill, [contenteditable="false"]')).toHaveCount(0);

    const type = await typography(page);
    expect(type.distinct, type.distinct.join('\n')).toHaveLength(1);
    expect(type.distinct[0]).toMatch(/Plex Mono|monospace/);
    expect(type.distinct[0]).toContain('| 400 | normal |');
    expect(type.decorated).toEqual([]);
    expect(type.colours).toBeGreaterThanOrEqual(8);

    for (const cls of ['heading', 'strong', 'emphasis', 'strike', 'code', 'link', 'url', 'list', 'quote', 'rule', 'label', 'mark', 'fm-key', 'fm-fence']) {
      expect(await page.locator(`app-editor .cm-src-${cls}`).count(), cls).toBeGreaterThan(0);
    }
    await expect(page.locator('app-editor .cm-tag-pill')).toHaveText('#release/notes');
    await expect(page.locator('app-editor .cm-wikilink')).toHaveCount(1);
  });

  test('Live Preview is untouched and comes back as it was', async ({ page }) => {
    await openNote(page);
    await toggleSource(page, false);
    await expect(page.locator('app-editor .cm-fm-pill')).toBeVisible();
    // The fence's grammar loads lazily: measure once its italic comment is in.
    await expect
      .poll(async () => (await typography(page)).distinct.filter((entry) => entry.includes('Mono') && entry.includes('italic')).length)
      .toBe(1);
    const before = await typography(page);
    await toggleSource(page, true);
    await toggleSource(page, false);
    await expect(page.locator('app-editor .cm-editor')).not.toHaveClass(/cm-source/);
    await expect(page.locator('app-editor [class*="cm-src-"]')).toHaveCount(0);
    await expect(page.locator('app-editor .cm-fm-pill')).toBeVisible();
    await expect.poll(() => typography(page)).toEqual(before);
    expect(before.distinct.length).toBeGreaterThan(3);
  });

  // One theme: the light set of these tokens is checked without a launch by shared/theme-contrast.spec.ts.
  for (const theme of ['dark']) {
    test.describe(theme, () => {
      test.use({ appConfig: { plugins: { disabled: ['sample', 'tickets'] }, spellcheck: { enabled: false }, appearance: { theme } } });

      test('reads in colour', async ({ page, electronApp }) => {
        await electronApp.evaluate(({ BrowserWindow }) => {
          for (const win of BrowserWindow.getAllWindows()) {
            win.setContentSize(1300, 900);
          }
        });
        await openNote(page);
        await toggleSource(page, true);
        // Away from the text, so no line carries the caret.
        await page.locator('app-editor .path').hover();
        const contrast = await page.evaluate(() => {
          const lum = (rgb: string): number => {
            // A `color-mix()` token computes to `color(srgb r g b)`, in 0..1.
            const unit = rgb.startsWith('color(') ? 1 : 255;
            const [r, g, b] = (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => {
              const c = Number(v) / unit;
              return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          const bg = lum(getComputedStyle(document.querySelector('app-editor .cm-editor') as HTMLElement).backgroundColor);
          const worst: Record<string, number> = {};
          // A `#tag` keeps the colour the Tags settings give it; it is not measured here.
          for (const el of document.querySelectorAll<HTMLElement>('app-editor .cm-line [class*="cm-src-"]')) {
            const fg = lum(getComputedStyle(el).color);
            const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
            const key = [...el.classList].find((c) => c.startsWith('cm-src-')) ?? '';
            worst[key] = Math.min(worst[key] ?? 99, Math.round(ratio * 10) / 10);
          }
          return worst;
        });
        for (const [cls, ratio] of Object.entries(contrast)) {
          expect(ratio, `${theme} ${cls}`).toBeGreaterThanOrEqual(4.5);
        }
        if (SHOTS !== '') {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({ path: path.join(SHOTS, `source-${theme}.png`) });
        }
      });
    });
  }
});
