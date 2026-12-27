import * as path from 'node:path';
import { smallPdf } from '../test-support/small-pdf';
import { openAssistant } from './fixtures/assistant-head';
import { expect, test, type Page } from './fixtures/drey';
import { sizeWindow } from './fixtures/fidelity-desk';
import { lastOf, ScriptedModel } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * The Assistant reads PDFs in the built app: the program that reads them is bundled and starts, an attached PDF rides as
 * one line, the step names the pages, and a scan is told as one. With `DREY_BOARD_OUT=<folder>` the pictures are written.
 */

const OUT = process.env['DREY_BOARD_OUT'] ?? '';
const PORT = workerPort(27356);
const paper = smallPdf(
  Array.from({ length: 24 }, (_, page) => [`Chapter ${page + 1}`, `Tides at the pier, part ${page + 1}: hoch und größer.`, ...Array.from({ length: 40 }, (_line, at) => `Measured value ${at + 1} of table ${page + 1}, in metres above the chart datum.`)]),
  { title: 'Tides at the pier' },
).toString('latin1');
const scan = smallPdf([{ draws: '100 100 300 400 re S' }, { draws: '100 100 300 400 re S' }]).toString('latin1');

const model = new ScriptedModel([
  { name: 'title', when: { noTools: true }, reply: { content: 'Tides' } },
  { name: 'told', when: { afterTool: 'vault_read' }, reply: (request) => ({ content: lastOf(request, 'tool').includes('has no text Drey can read') ? 'The scan holds only pictures of its pages, so I cannot read it.' : 'The paper measures the tides at the pier, a table for each chapter.' }) },
  { name: 'scan', when: { user: /scan/, offers: 'vault_read' }, reply: { toolCalls: [{ name: 'vault_read', args: { path: 'papers/scan.pdf' } }] } },
  { name: 'read', when: { user: /tides/, offers: 'vault_read' }, reply: { toolCalls: [{ name: 'vault_read', args: { path: 'papers/tides.pdf' } }] } },
]);

test.use({
  seedVault: { 'notes/pier.md': '# Pier\n', 'papers/tides.pdf': paper, 'papers/scan.pdf': scan },
  appConfig: { llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' } },
});
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

async function shot(page: Page, name: string): Promise<void> {
  if (OUT !== '') {
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  }
}

test('an attached PDF is read by its pages, and a scan is told as one', async ({ page, electronApp }) => {
  await sizeWindow(electronApp);
  await openAssistant(page);
  const panel = page.locator('.assistant-panel').first();
  await panel.locator('.composer-meta .plus').click();
  await page.getByRole('menu', { name: 'Attach' }).getByRole('menuitem', { name: 'Notes and files' }).click();
  await page.locator('.assistant-picker .assistant-picker-row', { hasText: 'tides.pdf' }).click();
  await expect(panel.locator('.composer-chips .chip .chip-name').last()).toHaveText('tides.pdf');
  const input = panel.locator('.assistant-composer .composer-input .cm-content');
  await input.click();
  await page.keyboard.type('What does it say about the tides?');
  await shot(page, 'pdf-attached');
  await page.keyboard.press('Enter');

  const thread = panel.locator('.assistant-thread');
  await expect(thread).toContainText('a table for each chapter', { timeout: 30_000 });
  const [asked] = model.answersOf('read');
  expect(lastOf(asked!, 'user')).toMatch(/papers\/tides\.pdf[^]*\[named only: PDF, \d+ KB, 24 pages, title "Tides at the pier"\]/);
  const result = lastOf(model.answersOf('told')[0]!, 'tool');
  expect(result).toContain('[page 1]\nChapter 1\nTides at the pier, part 1: hoch und größer.');
  expect(result).toMatch(/pages 1 to \d+ of 24\. Continue with start_page=\d+\.\]$/);
  await thread.locator('summary.tx-turn-head').last().click();
  await expect(thread.locator('.tx-step').last()).toContainText(/tides\.pdf.*pages 1 to \d+/);
  await shot(page, 'pdf-read');

  await input.click();
  await page.keyboard.type('And the scan?');
  await page.keyboard.press('Enter');
  await expect(thread).toContainText('only pictures of its pages', { timeout: 30_000 });
  expect(lastOf(model.answersOf('told')[1]!, 'tool')).toContain('papers/scan.pdf (2 pages) has no text Drey can read');
  await thread.locator('summary.tx-turn-head').last().click();
  await expect(thread.locator('.tx-step').last()).toHaveAttribute('data-state', 'failed');
  await shot(page, 'pdf-scan');
});
