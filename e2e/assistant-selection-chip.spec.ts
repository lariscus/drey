import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { test, expect, type Page } from './fixtures/drey';
import { OUT, ensureOut, sizeWindow } from './fixtures/fidelity-desk';
import { workerPort } from './fixtures/worker-port';

/**
 * req-490 (board ui-redesign/boards/selection-chip.html): the open note's selection rides the
 * Assistant's next question as a visible chip *Selection · N lines*; × leaves it out of that
 * message; the editor's context menu has no *Ask the Assistant about this* any more. A scripted
 * OpenAI-compatible endpoint records what each request carried. With `DREY_FIDELITY_SHOTS=1` it
 * also takes board B's shot (chip and hover card).
 */

const MOCK_PORT = workerPort(27351);
const MOCK_BASE_URL = `http://127.0.0.1:${MOCK_PORT}/v1`;
const NOTE = ['# Game loop', '', 'The loop starts on launch.', 'Each frame: read input, step physics.', 'Fruits spawn every 4 s.', 'Pause when the window loses focus.', ''].join('\n');

/** Every user message the model saw, in order — in a file: the process that serves may not be the one that tests. */
const SEEN_FILE = path.join(os.tmpdir(), `drey-selection-chip-${MOCK_PORT}.json`);

function seen(): string[] {
  return fs.existsSync(SEEN_FILE) ? (JSON.parse(fs.readFileSync(SEEN_FILE, 'utf8')) as string[]) : [];
}

function respond(res: http.ServerResponse, stream: boolean, content: string): void {
  if (!stream) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
  res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`);
  res.write('data: [DONE]\n\n');
  res.end();
}

function handler(req: http.IncomingMessage, res: http.ServerResponse): void {
  if (req.method === 'GET' && (req.url ?? '').endsWith('/models')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: [{ id: 'chip-model' }] }));
    return;
  }
  let raw = '';
  req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
  req.on('end', () => {
    const body = JSON.parse(raw) as { messages: { role: string; content: unknown }[]; tools?: unknown[]; stream?: boolean };
    const last = body.messages.at(-1);
    const text = typeof last?.content === 'string' ? last.content : JSON.stringify(last?.content ?? '');
    // Only the ask turns: the chat-title call carries no question block.
    if (last?.role === 'user' && text.includes('INSTRUCTION / QUESTION')) {
      fs.writeFileSync(SEEN_FILE, JSON.stringify([...seen(), text]));
    }
    respond(res, body.stream === true, 'Noted.');
  });
}

const server = http.createServer(handler);
server.on('error', (err) => {
  if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw err;
});
server.listen(MOCK_PORT, '127.0.0.1');

test.use({
  seedVault: { 'game-loop.md': NOTE },
  appConfig: { llm: { enabled: true, provider: 'openai-compat', baseUrl: MOCK_BASE_URL, apiKey: null, model: 'chip-model' } },
});

test.beforeEach(() => fs.rmSync(SEEN_FILE, { force: true }));

async function openNote(page: Page): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'game-loop.md' }).click();
  await expect(page.locator('app-editor .cm-content')).toContainText('Fruits spawn');
  const button = page.locator('app-dock[side="right"] app-dock-strip button[data-widget="assistant"]');
  if ((await button.getAttribute('aria-pressed')) !== 'true') {
    await button.click();
  }
  await expect(page.locator('.assistant-panel .assistant-composer')).toBeVisible();
}

/** Selects from the start of the line holding `from` to the end of the line holding `to`. */
async function selectLines(page: Page, from: string, to: string): Promise<void> {
  const content = page.locator('app-editor .cm-content');
  await content.locator('.cm-line', { hasText: from }).click();
  await page.keyboard.press('Home');
  await content.locator('.cm-line', { hasText: to }).click({ modifiers: ['Shift'] });
  await page.keyboard.press('Shift+End');
}

async function ask(page: Page, question: string, answers: number): Promise<void> {
  await page.locator('.assistant-composer .composer-input .cm-content').click();
  await page.keyboard.type(question);
  await page.keyboard.press('Enter');
  await expect.poll(() => seen().length, { timeout: 20_000 }).toBe(answers);
  await expect(page.locator('.assistant-panel .assistant-composer button.send')).toBeEnabled({ timeout: 20_000 });
}

test('the selection rides as a chip; × leaves it out of one message (req-490)', async ({ page, electronApp }) => {
  test.setTimeout(90_000);
  await sizeWindow(electronApp);
  await openNote(page);
  const chip = page.locator('.assistant-composer .chip.selection');
  await expect(chip).toHaveCount(0); // no selection, no chip

  await selectLines(page, 'Each frame', 'Pause when');
  await expect(chip).toContainText('Selection · 3 lines');
  await chip.hover();
  await expect(page.locator('.selection-peek')).toContainText('Each frame: read input, step physics.');
  if (process.env['DREY_FIDELITY_SHOTS']) {
    ensureOut();
    await page.screenshot({ path: path.join(OUT, 'SelectionChip.B.png') });
  }

  // Clicking into the composer keeps the selection: the question carries it.
  await ask(page, 'Is anything missing?', 1);
  expect(seen()[0]).toContain('SELECTED SECTION');
  expect(seen()[0]).toContain('Each frame: read input, step physics.\nFruits spawn every 4 s.\nPause when the window loses focus.');

  // The text is still selected in the note: the chip is still there; × leaves it out of the next message.
  await expect(chip).toBeVisible();
  await chip.locator('.chip-x').click();
  await expect(chip).toHaveCount(0);
  await ask(page, 'Summarize the whole note.', 2);
  expect(seen()[1]).not.toContain('SELECTED SECTION');
  await expect(chip).toBeVisible(); // spent: back after the send

  // The context menu offers no Ask row.
  await page.locator('app-editor .cm-content .cm-line', { hasText: 'Fruits spawn' }).click({ button: 'right' });
  const menu = page.locator('app-editor-context-menu .ctx-menu');
  await expect(menu).toBeVisible();
  await expect(menu).not.toContainText('Ask the Assistant');
});
