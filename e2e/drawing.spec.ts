import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Locator } from '@playwright/test';
import { DrawingFile } from '../shared/drawing/drawing-file';
import { openAssistant } from './fixtures/assistant-head';
import { sendFromComposer } from './fixtures/composer-send';
import { test, expect, type ElectronApplication, type Page } from './fixtures/drey';
import { ensureOut, OUT, sizeWindow } from './fixtures/fidelity-desk';
import { lastOf, ScriptedModel, type ModelRequest } from './fixtures/scripted-model';
import { tabSelector } from './fixtures/tabs';
import { workerPort } from './fixtures/worker-port';

/**
 * From text to a drawing (ADR-0184): the button at a Mermaid block makes a draw.io drawing with the shipped editor, and
 * the Assistant changes a drawing by names. The model is scripted. With `DREY_FIDELITY_SHOTS=1` it writes the pictures.
 */
const webapp = path.resolve(__dirname, '..', 'dist-electron', 'plugins', 'drawio', 'webapp', 'index.html');
const FOLDER = 'Heating';
const NOTE = 'Heat pumps.md';
const BLOCK = '```mermaid\ngraph LR\n  A[Heat loss of the house] --> B{Flow below 55 °C?}\n  B -->|yes| C[Radiators stay]\n  B -->|no| D[Larger radiators]\n  C --> E[Heat pump]\n  D --> E\n```';
const TEXT = `# Heat pumps for old houses\n\n## What decides\n\n${BLOCK}\n\nA cold week shows it.\n`;
const EMBED = '![diagram](attachments/what-decides.drawio.svg)';
const ASK = 'The radiators should be kept, not just stay. And add a buffer tank behind the heat pump.';

const PORT = workerPort(42191);
/** The id of the box with this name, out of the list the tool gave. */
const idOf = (request: ModelRequest, name: string): string => new RegExp(`- (\\S+): "${name}"`).exec(lastOf(request, 'tool'))?.[1] ?? 'not found';
const drawing = `${FOLDER}/attachments/what-decides.drawio.svg`;
const model = new ScriptedModel([
  { name: 'title', when: { noTools: true }, reply: { content: 'Heating' } },
  { name: 'read', when: { offers: 'vault_drawing', test: ({ messages }) => messages.at(-1)?.role === 'user' }, reply: { toolCalls: [{ name: 'vault_drawing', args: { path: drawing } }] } },
  {
    name: 'change',
    when: { afterTool: 'vault_drawing' },
    reply: (request) => ({
      toolCalls: [
        {
          name: 'vault_drawing_change',
          args: {
            path: drawing,
            changes: [
              { do: 'rename', id: idOf(request, 'Radiators stay'), name: 'Keep the radiators' },
              { do: 'add', name: 'Buffer tank', near: idOf(request, 'Heat pump'), as: 'tank' },
              { do: 'connect', from: idOf(request, 'Heat pump'), to: 'tank' },
            ],
          },
        },
      ],
    }),
  },
  { name: 'done', when: { afterTool: 'vault_drawing_change' }, reply: { content: 'Both are in the drawing. The boxes you moved are where you put them.' } },
]);
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

test.use({
  seedVault: { [`${FOLDER}/${NOTE}`]: TEXT, [`${FOLDER}/broken.md`]: '# Broken\n\n```mermaid\ngraph LR\n  A[ --> \n```\n' },
  launchArgs: ['--force-device-scale-factor=1'],
  appConfig: {
    plugins: { disabled: ['sample', 'tickets', 'templates', 'browser', 'ocr'] },
    spellcheck: { enabled: false },
    appearance: { theme: 'dark' },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' },
    tools: { vault: { write: 'confirm' } },
  },
});

const tab = (page: Page, name: string): Locator => page.locator(tabSelector(), { hasText: name });
const button = (page: Page): Locator => page.locator('app-editor .lp-mermaid-action');
const panel = (page: Page): Locator => page.locator('.assistant-panel').first();

async function openNote(page: Page, name = NOTE): Promise<void> {
  const files = page.locator('app-dock[side="left"] .node');
  const file = files.filter({ hasText: name.replace('.md', '') });
  if (!(await file.first().isVisible())) {
    await files.filter({ hasText: FOLDER }).first().click();
  }
  await file.first().click();
  await expect(page.locator('app-editor .lp-mermaid')).toBeVisible();
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] === '1') {
    ensureOut();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  }
}

/** The windows of the app beside the one on screen. */
const hiddenWindows = (app: ElectronApplication): Promise<number> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((one) => !one.webContents.getURL().startsWith('app://')).length);

test.describe('drawings', () => {
  test.skip(!fs.existsSync(webapp), 'draw.io web app not fetched (npm run fetch:drawio)');

  test('a Mermaid block becomes a drawing, one Undo brings it back, and the Assistant changes the drawing', async ({ page, electronApp, vaultDir }) => {
    test.setTimeout(240_000);
    const at = (file: string): string => path.join(vaultDir, FOLDER, file);
    const svg = at('attachments/what-decides.drawio.svg');
    const model0 = async (): Promise<string> => (await DrawingFile.read(svg, fs.readFileSync(svg, 'utf8'))).pages[0]!.model;
    await sizeWindow(electronApp);
    await openAssistant(page);
    await openNote(page);

    await page.locator('app-editor .lp-mermaid').hover();
    await expect(button(page)).toHaveAttribute('title', 'Edit as draw.io drawing');
    await expect(button(page)).toHaveAttribute('aria-disabled', 'false');
    await button(page).hover();
    await shot(page, 'drawing-button');
    await button(page).click();

    // The editor opens on the drawing, with every box in it.
    await expect(tab(page, 'what-decides.drawio.svg')).toBeVisible({ timeout: 60_000 });
    const canvas = page.frameLocator('iframe.drawio-frame').locator('.geDiagramContainer');
    await expect(canvas).toContainText('Heat loss of the house', { timeout: 60_000 });
    await expect(canvas).toContainText('Larger radiators');
    await shot(page, 'drawing-editor');
    expect(await hiddenWindows(electronApp)).toBe(0);
    expect(await model0()).toContain('Radiators stay');

    // One Undo in the note, after the tab was away.
    await tab(page, 'Heat pumps').click();
    await expect(page.locator('app-editor .cm-content img[alt="diagram"]')).toBeVisible();
    await page.locator('app-editor .cm-line', { hasText: 'A cold week' }).click();
    await page.keyboard.press('Control+s');
    await expect.poll(() => fs.readFileSync(at(NOTE), 'utf8')).toBe(TEXT.replace(BLOCK, EMBED));
    await page.keyboard.press('Control+z');
    await expect(page.locator('app-editor .lp-mermaid')).toBeVisible();
    await page.keyboard.press('Control+s');
    await expect.poll(() => fs.readFileSync(at(NOTE), 'utf8')).toBe(TEXT);
    await page.keyboard.press('Control+y');
    await page.keyboard.press('Control+s');
    await expect.poll(() => fs.readFileSync(at(NOTE), 'utf8')).toBe(TEXT.replace(BLOCK, EMBED));

    // The Assistant changes it while its editor is open.
    await tab(page, 'what-decides.drawio.svg').click();
    await expect(canvas).toContainText('Heat pump', { timeout: 60_000 });
    const before = fs.readFileSync(svg, 'utf8');
    // The drawing in front is what the message is about.
    await expect(panel(page).locator('.chip.note .chip-name')).toHaveText('what-decides.drawio.svg');
    await sendFromComposer(panel(page), ASK, model);
    const view = page.locator('app-diagram-change');
    await expect(view.locator('.who')).toHaveText('Assistant changed this diagram', { timeout: 60_000 });
    await expect(view.locator('.part.changed')).toHaveText(/^\s*Keep the\s*radiators\s*$/);
    await expect(view.locator('.part.added')).toHaveText('Buffer tank');
    await expect(view.locator('.arrow.added')).toHaveCount(1);
    await expect(panel(page).locator('.changed-note')).toHaveText('what-decides.drawio.svg2 changes');
    await expect(panel(page).locator('.chip.note.refused')).toHaveCount(0);
    await shot(page, 'drawing-changed');
    await view.locator('.before').click();
    await expect(view.locator('.sketch')).toContainText('Radiators stay');
    await expect(view.locator('.sketch')).not.toContainText('Buffer tank');
    await shot(page, 'drawing-before');

    // Cross: the very file from before.
    expect(await model0()).toContain('Buffer tank');
    await view.locator('[title="Restore the previous version"]').click();
    await expect(view).toHaveCount(0);
    expect(fs.readFileSync(svg, 'utf8')).toBe(before);
    await expect(panel(page).locator('.changed-note-undo')).toBeDisabled();
    await expect(canvas).toContainText('Radiators stay', { timeout: 60_000 });

    // The owner writes in the drawing and asks at once: his words are not in the file yet, and both stay.
    await canvas.getByText('Larger radiators').dblclick();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Larger ones, says Ada');
    await page.keyboard.press('Escape');

    // Tick: the change stays, and the editor shows it.
    await sendFromComposer(panel(page), `${ASK} Again.`, model);
    await expect(view.locator('.part.added')).toHaveText('Buffer tank', { timeout: 60_000 });
    expect(await model0()).toContain('Larger ones, says Ada');
    await view.locator('[title="Keep the change"]').click();
    await expect(view).toHaveCount(0);
    await expect(canvas).toContainText('Buffer tank', { timeout: 60_000 });
    await expect(canvas).toContainText('Keep the radiators');
    expect(await model0()).toContain('Buffer tank');
  });

  test('a block Mermaid cannot read keeps the button, greyed, with the reason', async ({ page, vaultDir }) => {
    await openNote(page, 'broken.md');
    await page.locator('app-editor .lp-mermaid').hover();
    await expect(button(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(button(page)).toHaveAttribute('title', 'The Mermaid text has a mistake.');
    await button(page).click({ force: true });
    expect(fs.existsSync(path.join(vaultDir, FOLDER, 'attachments'))).toBe(false);
  });

  test('a drawing is made without the network, and a picture address in the text is not asked for', async ({ page, electronApp }) => {
    const asked: string[] = [];
    await electronApp.evaluate(({ app, session }) => {
      const seen: string[] = ((globalThis as unknown as { dreySeen: string[] }).dreySeen = []);
      app.on('web-contents-created', (_event, contents) => {
        if (contents.session !== session.defaultSession) {
          contents.session.webRequest.onCompleted((details) => void seen.push(details.url));
        }
      });
    });
    const made = await page.evaluate(() => window.dreyApi.invokePlugin('drawio', 'fromMermaid', { source: 'graph LR\n  A["<img src=\'https://example.org/a.png\'/>"] --> B[<script>x</script>]' }));
    asked.push(...(await electronApp.evaluate(() => (globalThis as unknown as { dreySeen: string[] }).dreySeen)));
    expect(JSON.stringify(made)).toContain('svg');
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.filter((url) => !/^(plugin|data|blob):/.test(url))).toEqual([]);
    expect(await hiddenWindows(electronApp)).toBe(0);
  });
});
