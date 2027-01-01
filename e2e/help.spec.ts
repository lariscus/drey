import { test, expect } from './fixtures/drey';
import { openMenu } from './fixtures/menu';
import { tabSelector } from './fixtures/tabs';

/**
 * The in-app help documents (ADR-0070): the Help menu opens the bundled
 * user manual and the generated keyboard shortcuts list as read-only,
 * pinned editor tabs, and "About Drey" deep-links Settings to its About
 * category.
 */

test.describe('Help menu (ADR-0070)', () => {
  test('User manual opens as a read-only pinned tab and renders its screenshots', async ({
    page,
  }) => {
    await openMenu(page, 'Help');
    await page.locator('app-titlebar .mb-sub .row', { hasText: 'User manual' }).click();

    const tab = page.locator(tabSelector(), { hasText: 'User manual' });
    await expect(tab).toBeVisible();
    await expect(tab.locator('.pin')).toBeVisible();

    // Read-only: the surface is non-editable in 'view' mode.
    const content = page.locator('app-editor .cm-content');
    await expect(content).toBeVisible();
    await expect(content).toHaveAttribute('contenteditable', 'false');

    // CodeMirror renders image widgets per viewport -- walk the document
    // until one of the manual's screenshots has mounted, then require it
    // to actually load from the app origin (the help asset base, not
    // drey-asset://).
    const scroller = page.locator('app-editor .cm-scroller');
    const shot = content.locator('img[src^="manual/img/"]').first();
    for (let step = 0; step < 24 && !(await shot.isVisible()); step++) {
      await scroller.evaluate((el, i) => {
        el.scrollTop = (i + 1) * el.clientHeight * 0.8;
      }, step);
      await page.waitForTimeout(120);
    }
    await expect(shot).toBeVisible();
    expect(await shot.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  });

  test('F1 opens the manual without the menu', async ({ page }) => {
    await page.keyboard.press('F1');
    await expect(page.locator(tabSelector(), { hasText: 'User manual' })).toBeVisible();
  });

  test('Keyboard shortcuts lists the live command registry', async ({ page }) => {
    await openMenu(page, 'Help');
    await page.locator('app-titlebar .mb-sub .row', { hasText: 'Keyboard shortcuts' }).click();

    const content = page.locator('app-editor .cm-content');
    // The '# ' heading marker is concealed in the rendered view mode.
    await expect(content).toContainText('Keyboard shortcuts');
    // A base command with its chord, straight from the registry.
    await expect(content).toContainText('Go to file');
    await expect(content).toContainText('Ctrl P');
    // CodeMirror renders per viewport (see the manual test above): on the
    // CI runner's 1024x768 screen the registry table alone fills the fold,
    // so the fixed editing rows never mount -- walk the document until
    // they do before asserting them.
    const scroller = page.locator('app-editor .cm-scroller');
    for (let step = 0; step < 24 && !(await content.innerText()).includes('Find in note'); step++) {
      await scroller.evaluate((el, i) => {
        el.scrollTop = (i + 1) * el.clientHeight * 0.8;
      }, step);
      await page.waitForTimeout(120);
    }
    // The fixed editing rows ride along.
    await expect(content).toContainText('Find in note');
    await expect(content).toHaveAttribute('contenteditable', 'false');
  });

  test('About Drey opens Settings on the About category', async ({ page }) => {
    await openMenu(page, 'Help');
    await page.locator('app-titlebar .mb-sub .row', { hasText: 'About Drey' }).click();

    // The overlay's children are position:fixed -- wait on the panel, not
    // the zero-sized host element.
    await expect(page.locator('app-settings .panel')).toBeVisible();
    await expect(page.locator('app-settings .category.active')).toHaveText(/About/);
  });
});

test.describe('A plugin that brings a manual and licences (SDK 1.295)', () => {
  const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="teal"/></svg>';
  const LICENCES = `Holds code of:\n\n${'='.repeat(80)}\nleft-pad 1.3.0\nLicence: MIT\n\nPermission is hereby granted`;
  const manifest = { id: 'note-tools', name: 'Note tools', version: '1.2.0', requires: { sdk: '1.0' }, manual: 'manual/manual.md', licenses: ['THIRD-PARTY-LICENSES.txt'] };
  test.use({
    userDataPlugins: {
      'note-tools': { 'plugin.json': JSON.stringify(manifest), 'manual/manual.md': '# Note tools\n\n![A picture](img/picture%20one.svg)\n', 'manual/img/picture one.svg': PICTURE, 'THIRD-PARTY-LICENSES.txt': LICENCES },
    },
  });

  test('has its row in Help and its licences in About', async ({ page }) => {
    await openMenu(page, 'Help');
    await page.locator('app-titlebar .mb-sub .row', { hasText: 'Note tools manual' }).click();
    await expect(page.locator(tabSelector(), { hasText: 'Note tools manual' })).toBeVisible();
    const picture = page.locator('app-editor .cm-content img[src="plugin://note-tools/manual/img/picture%20one.svg"]');
    await expect.poll(() => picture.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(40);

    await openMenu(page, 'Help');
    await page.locator('app-titlebar .mb-sub .row', { hasText: 'About Drey' }).click();
    const licences = page.locator('[data-plugin-licenses="note-tools"]');
    await expect(licences).toContainText('Note tools 1.2.0');
    await licences.locator('summary', { hasText: 'left-pad 1.3.0' }).click();
    await expect(licences.locator('pre')).toHaveText('Permission is hereby granted');
  });
});
