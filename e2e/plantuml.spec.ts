import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { test, expect, type Page } from './fixtures/drey';

/**
 * PlantUML in Drey (req-654c): a ```plantuml fence in Live Preview and a `.puml` file are drawn by the
 * installed `plantuml.jar` under the installed Java; without them the source shows with one quiet line.
 *
 * The fallback test always runs (the jar path points at nothing). The render test needs Java on the
 * PATH and `PLANTUML_JAR` naming the jar; it is skipped otherwise.
 */

const NOTE = ['# Flow', '', '```plantuml', 'Alice -> Bob: hello', '```', '', 'After the diagram.', ''].join('\n');
const PUML = ['@startuml', 'Alice -> Bob: hello', '@enduml', ''].join('\n');

const jar = process.env['PLANTUML_JAR'] ?? '';
const hasJava = spawnSync('java', ['-version'], { stdio: 'ignore', windowsHide: true }).status === 0;
const canRender = hasJava && jar !== '' && fs.existsSync(jar);

async function open(page: Page, name: string): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: name }).click();
  await expect(page.locator('app-editor')).toBeVisible();
}

test.use({ seedVault: { 'Flow.md': NOTE, 'sequence.puml': PUML } });

test.describe('without a renderer', () => {
  test.use({
    appConfig: {
      plugins: { disabled: ['sample', 'tickets'] },
      editor: { plantuml: { jarPath: 'C:/nowhere/plantuml.jar', javaPath: '' } },
    },
  });

  test('a fence and a .puml file show their source with the quiet line', async ({ page }) => {
    await open(page, 'Flow.md');
    const fence = page.locator('app-editor .lp-plantuml');
    await expect(fence.locator('.lp-plantuml-source')).toHaveText('Alice -> Bob: hello');
    await expect(fence.locator('.lp-plantuml-note')).toHaveText('PlantUML needs Java and plantuml.jar');

    await open(page, 'sequence.puml');
    await expect(page.locator('app-plantuml-view .puml-source')).toContainText('Alice -> Bob: hello');
    await expect(page.locator('app-plantuml-view .puml-note')).toHaveText('PlantUML needs Java and plantuml.jar');
    // Source mode edits the text as before.
    await page.locator('app-editor-mode-switch .mode-switch').click();
    await expect(page.locator('.mode-menu button')).toHaveText(['View', 'Source']);
    await page.locator('.mode-menu button[data-mode="source"]').click();
    await expect(page.locator('app-plantuml-view')).toHaveCount(0);
    await expect(page.locator('app-editor .cm-content')).toContainText('Alice -> Bob: hello');
  });
});

test.describe('with Java and plantuml.jar', () => {
  test.skip(!canRender, 'needs java on the PATH and PLANTUML_JAR naming plantuml.jar');
  test.use({
    appConfig: {
      plugins: { disabled: ['sample', 'tickets'] },
      editor: { plantuml: { jarPath: jar, javaPath: '' } },
    },
  });

  test('the fence and the .puml file are drawn as images of the SVG', async ({ page }) => {
    await open(page, 'Flow.md');
    const img = page.locator('app-editor .lp-plantuml img.lp-plantuml-img');
    await expect(img).toBeVisible({ timeout: 60_000 });
    expect(await img.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);

    await open(page, 'sequence.puml');
    await expect(page.locator('app-plantuml-view img.puml-img')).toBeVisible({ timeout: 60_000 });
  });
});
