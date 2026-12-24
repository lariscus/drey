import * as http from 'node:http';
import { test, expect, type Page } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';
import { workerPort } from './fixtures/worker-port';

/**
 * req-464 (owner request 2026-11-22): while a turn runs, the composer's Send button is Stop --
 * a click (or Esc in the composer) cancels the turn and the button is Send again. The thread's
 * working row carries no Cancel of its own any more.
 *
 * The owner's refinement: while a turn runs, text in the composer makes the button Send again;
 * sent then, the message waits for the turn and goes out when the answer is in.
 *
 * A mocked OpenAI-compatible model that starts an answer and never finishes it, so the turn
 * stays running until it is cancelled -- unless the question says `slowly`: that answer ends
 * when the test says so (`finishAnswers`), however long the machine takes for the steps before.
 */
const PORT = workerPort(27341);
const BASE_URL = `http://127.0.0.1:${PORT}/v1`;

/** The ends of the answers to a `slowly` question, held back until `finishAnswers`; null = no longer held back. */
let held: (() => void)[] | null = [];
const holdBack = (finish: () => void): void => void (held === null ? finish() : held.push(finish));
function finishAnswers(): void {
  const ends = held ?? [];
  held = null;
  ends.forEach((finish) => finish());
}

/** The last user message of a chat-completions body. */
function lastUserText(raw: string): string {
  try {
    const body = JSON.parse(raw) as { messages?: { role: string; content: unknown }[] };
    const users = (body.messages ?? []).filter((m) => m.role === 'user');
    return JSON.stringify(users[users.length - 1]?.content ?? '');
  } catch {
    return '';
  }
}

function handler(req: http.IncomingMessage, res: http.ServerResponse): void {
  const url = req.url ?? '';
  if (req.method === 'GET' && url.endsWith('/models')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: [{ id: 'mock-model' }] }));
    return;
  }
  if (req.method === 'POST' && url.endsWith('/chat/completions')) {
    let raw = '';
    req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
    req.on('end', () => {
      const finishes = /slowly/.test(lastUserText(raw));
      if (!raw.includes('"stream":true')) {
        if (finishes) {
          holdBack(() => {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ choices: [{ message: { content: 'Done.' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
          });
        }
        return; // otherwise hold it open, no answer
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Thinking it over' } }] })}\n\n`);
      if (finishes) {
        holdBack(() => {
          res.write('data: [DONE]\n\n');
          res.end();
        });
      }
    });
    return;
  }
  res.writeHead(404);
  res.end();
}

// Opened by the worker, not when the file is read: Playwright's main process reads it too, and its server would hold the
// port and take the questions of the first worker.
const server = http.createServer(handler);
test.beforeAll(() => new Promise<void>((resolve, reject) => void server.once('error', reject).listen(PORT, '127.0.0.1', resolve)));
test.afterAll(() => {
  server.closeAllConnections();
  return new Promise<void>((resolve) => void server.close(() => resolve()));
});

test.use({
  seedVault: { 'notiz.md': '# Note\n\nText.\n' },
  appConfig: {
    llm: { enabled: true, provider: 'openai-compat', baseUrl: BASE_URL, apiKey: null, model: 'mock-model' },
  },
});

async function openAssistant(page: Page): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'notiz.md' }).click();
  await expectActiveNote(page, 'notiz.md');
  const button = page.locator('app-dock[side="right"] app-dock-strip button[data-widget="assistant"]');
  if ((await button.getAttribute('aria-pressed')) !== 'true') {
    await button.click();
  }
  await expect(page.locator('.assistant-panel .assistant-composer')).toBeVisible();
}

async function ask(page: Page, question: string): Promise<void> {
  await page.locator('.assistant-panel .assistant-composer .cm-content').click();
  await page.keyboard.type(question);
  await page.keyboard.press('Enter');
}

test('Send turns into Stop while the turn runs; a click or Esc stops it', async ({ page }) => {
  await openAssistant(page);
  const send = page.locator('.assistant-panel .assistant-composer button.send');
  await expect(send).toHaveAttribute('aria-label', 'Send question');

  await ask(page, 'What does the note say?');
  await expect(send).toHaveClass(/\bstop\b/);
  await expect(send).toHaveAttribute('aria-label', 'Stop');
  await expect(send).toBeEnabled();
  // req-848 (milestone 758): while the answer writes, the reply itself carries the working mark — no working row,
  // and nothing in the thread offers a Cancel of its own.
  const writing = page.locator('.assistant-thread .tx-live', { hasText: 'Thinking it over' });
  await expect(writing).toBeVisible();
  await expect(page.locator('.assistant-thread .tx-system[data-tone="working"]')).toHaveCount(0);
  await expect(writing.locator('button')).toHaveCount(0);

  await send.click();
  await expect(send).not.toHaveClass(/\bstop\b/);
  await expect(send).toHaveAttribute('aria-label', 'Send question');

  // The cancelled question came back into the composer; clear it before the next one.
  await page.locator('.assistant-panel .assistant-composer .cm-content').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await ask(page, 'And once more?');
  await expect(send).toHaveClass(/\bstop\b/);
  await page.keyboard.press('Escape');
  await expect(send).not.toHaveClass(/\bstop\b/);
  await expect(send).toHaveAttribute('aria-label', 'Send question');
});

test('text during a turn makes it Send; sent then, it waits for the answer and goes out after', async ({ page }) => {
  held = [];
  await openAssistant(page);
  const send = page.locator('.assistant-panel .assistant-composer button.send');
  const queued = page.locator('.assistant-panel .assistant-composer .chip.queued');

  await ask(page, 'Answer this slowly, please.');
  await expect(send).toHaveClass(/\bstop\b/);
  await page.keyboard.type('A second question');
  await expect(send).not.toHaveClass(/\bstop\b/);
  await expect(send).toHaveAttribute('aria-label', 'Send question');
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await expect(send).toHaveClass(/\bstop\b/);

  await page.keyboard.type('A second question');
  await page.keyboard.press('Enter');
  await expect(queued).toBeVisible();
  await expect(queued).toContainText('A second question');
  // Empty again while the first turn runs: Stop.
  await expect(send).toHaveClass(/\bstop\b/);

  // The first answer comes in; the queued question goes out (and, never answered, runs on).
  finishAnswers();
  await expect(page.locator('.assistant-thread .tx-you', { hasText: 'A second question' })).toHaveCount(1, { timeout: 10000 });
  await expect(queued).toHaveCount(0);
  await expect(send).toHaveClass(/\bstop\b/);
  await send.click();
  await expect(send).not.toHaveClass(/\bstop\b/);
});

test('Stop goes in two steps: first the waiting message comes back, then the turn ends (req-984)', async ({ page }) => {
  await openAssistant(page);
  const send = page.locator('.assistant-panel .assistant-composer button.send');
  const queued = page.locator('.assistant-panel .assistant-composer .chip.queued');
  await ask(page, 'The first question');
  await page.keyboard.type('The waiting one');
  await page.keyboard.press('Enter');
  await expect(queued).toBeVisible();
  await send.click();
  const input = page.locator('.assistant-panel .assistant-composer .cm-content');
  await expect(input).toHaveText('The waiting one');
  await expect(queued).toHaveCount(0);
  await expect(send).toHaveClass(/\bstop\b/);
  await send.click();
  await expect(send).not.toHaveClass(/\bstop\b/);
  await expect(input).toContainText('The first question');
  await expect(input).toContainText('The waiting one');
  await expect(queued).toHaveCount(0);
});
