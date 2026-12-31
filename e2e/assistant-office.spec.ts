import * as fs from 'node:fs';
import * as path from 'node:path';
import { smallBook, smallWord } from '../test-support/small-office';
import { openAssistant } from './fixtures/assistant-head';
import { expect, test, vaultDirOf, type Page } from './fixtures/drey';
import { sizeWindow } from './fixtures/fidelity-desk';
import { lastOf, ScriptedModel } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * The Assistant reads Word and Excel files and makes new ones in the built app: the program that reads them is bundled
 * and starts, and what is made lies beside the note and reads back. With `DREY_BOARD_OUT=<folder>` the pictures are written.
 */

const OUT = process.env['DREY_BOARD_OUT'] ?? '';
const PORT = workerPort(27364);

const text = (words: string): string => `<w:r><w:t xml:space="preserve">${words}</w:t></w:r>`;
const lease = smallWord(
  `<w:p><w:pPr><w:outlineLvl w:val="0"/></w:pPr>${text('Lease of the boat house')}</w:p><w:p>${text('The rent is ')}<w:del w:id="1" w:author="Anna Meier"><w:r><w:delText>900</w:delText></w:r></w:del><w:ins w:id="2" w:author="Anna Meier">${text('950')}</w:ins>${text(' EUR a month.')}<w:r><w:commentReference w:id="0"/></w:r></w:p>`,
  { comments: `<w:comment w:id="0" w:author="Ben Koch" w:date="2026-12-20T09:00:00Z"><w:p>${text('Heating included?')}</w:p></w:comment>` },
);
const costs = smallBook([
  { name: 'Costs', rows: '<row r="1"><c r="A1" t="str"><v>Rent</v></c><c r="B1"><v>950</v></c></row><row r="2"><c r="A2" t="str"><v>A year</v></c><c r="B2"><f>B1*12</f><v>11400</v></c></row>' },
]);
const OFFER = ['# Offer for the pier', '', 'Work starts on **4 January**.', '', '1. Take down the old planks', '2. Lay the new ones', '', '| Part | Price |', '| --- | ---: |', '| Planks | 1200 |', '| Work | 800 |', ''].join('\n');
const SHEETS = [{ name: 'Offer', rows: [['Part', 'Price', 'Due'], ['Planks', 1200, '2027-01-04'], ['Work', 800, '2027-01-08'], ['Total', '=SUM(B2:B3)', null]], formats: ['', '#,##0.00 "EUR"'] }];

const calls = (name: string, args: Record<string, unknown>) => ({ toolCalls: [{ name, args }] });
const model = new ScriptedModel([
  { name: 'title', when: { noTools: true }, reply: { content: 'Office files' } },
  { name: 'made', when: { afterTool: 'vault_word_create' }, reply: calls('vault_excel_create', { path: 'notes/offer.xlsx', sheets: SHEETS }) },
  { name: 'both', when: { afterTool: 'vault_excel_create' }, reply: { content: 'The offer lies beside the note, as a Word document and as an Excel table with the total.' } },
  { name: 'told', when: { afterTool: 'vault_read' }, reply: (request) => (lastOf(request, 'tool').includes('[sheet "Costs"') ? { content: 'Anna wants 950 EUR a month, 11,400 EUR a year. Ben asks whether heating is included.' } : calls('vault_read', { path: 'papers/costs.xlsx' })) },
  { name: 'make', when: { user: /Make a Word/, offers: 'vault_word_create' }, reply: calls('vault_word_create', { path: 'notes/offer.docx', from: 'notes/offer.md' }) },
  { name: 'read', when: { user: /lease/, offers: 'vault_read' }, reply: calls('vault_read', { path: 'papers/lease.docx' }) },
]);

test.use({
  seedVault: { 'notes/offer.md': OFFER, 'papers/lease.docx': lease, 'papers/costs.xlsx': costs },
  appConfig: { llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' }, tools: { vault: { write: 'auto' } } },
});
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

async function shot(page: Page, name: string): Promise<void> {
  if (OUT !== '') {
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  }
}

test('an attached Word document and a workbook of the notes are read', async ({ page, electronApp }) => {
  await sizeWindow(electronApp);
  await openAssistant(page);
  const panel = page.locator('.assistant-panel').first();
  await panel.locator('.composer-meta .plus').click();
  await page.getByRole('menu', { name: 'Attach' }).getByRole('menuitem', { name: 'Notes and files' }).click();
  await page.locator('.assistant-picker .assistant-picker-row', { hasText: 'lease.docx' }).click();
  await expect(panel.locator('.composer-chips .chip .chip-name').last()).toHaveText('lease.docx');
  await panel.locator('.assistant-composer .composer-input .cm-content').click();
  await page.keyboard.type('What is still open in this lease, and what does it cost a year?');
  await shot(page, 'office-attached');
  await page.keyboard.press('Enter');

  const thread = panel.locator('.assistant-thread');
  await expect(thread).toContainText('whether heating is included', { timeout: 30_000 });
  expect(lastOf(model.answersOf('read')[0]!, 'user')).toMatch(/papers\/lease\.docx[^]*\[named only: Word document, \d+ (?:KB|bytes), about \d+ words, 1 comment, 2 tracked changes\]/);
  const [word, excel] = model.answersOf('told').map((request) => lastOf(request, 'tool'));
  expect(word).toContain('The rent is [deleted by Anna Meier: 900][inserted by Anna Meier: 950] EUR a month. [comment by Ben Koch, 2026-12-20: Heating included?]');
  expect(excel).toContain('2 | A: A year | B: 11400 (=B1*12)');
  await thread.locator('summary.tx-turn-head').last().click();
  await expect(thread.locator('.tx-step').last()).toContainText(/costs\.xlsx.*2 rows/);
  await shot(page, 'office-read');
});

test('a Word document and an Excel table are made from a note, beside it', async ({ page, electronApp }, testInfo) => {
  await sizeWindow(electronApp);
  await openAssistant(page);
  const panel = page.locator('.assistant-panel').first();
  await panel.locator('.assistant-composer .composer-input .cm-content').click();
  await page.keyboard.type('Make a Word document from my note on the offer, and put its table into Excel.');
  await page.keyboard.press('Enter');

  const thread = panel.locator('.assistant-thread');
  await expect(thread).toContainText('The offer lies beside the note', { timeout: 30_000 });
  for (const name of ['offer.docx', 'offer.xlsx']) {
    await expect(thread.locator('.changed-note', { hasText: name })).toBeVisible();
    const file = fs.readFileSync(path.join(vaultDirOf(testInfo), 'notes', name));
    expect(file.subarray(0, 2).toString()).toBe('PK');
    if (OUT !== '') {
      fs.writeFileSync(path.join(OUT, name), file);
    }
  }
  await thread.locator('summary.tx-turn-head').last().click();
  await expect(thread.locator('.tx-step', { hasText: 'Made a Word file' })).toContainText('offer.docx');
  await thread.locator('.changed-note').last().scrollIntoViewIfNeeded();
  await shot(page, 'office-made');
});
