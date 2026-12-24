import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { test, expect, type Page } from './fixtures/drey';
import { OUT, ensureOut, sizeWindow } from './fixtures/fidelity-desk';
import { workerPort } from './fixtures/worker-port';

/**
 * A reply in a comment thread is answered once he sends it, end to end (req-849; at once under req-699; *Hand to Pia*,
 * req-654 / req-675, until then): the owner replies in the thread's card (in the text at the 1440 px window, with both docks open); the base hands the
 * note and that thread to the Assistant; a scripted OpenAI-compatible endpoint answers the question
 * with a `vault_comment_reply` call; the reply lands in the note's MRSF
 * sidecar signed "Assistant", the open card reads it again, and the note
 * itself is not touched. With `DREY_FIDELITY_SHOTS=1` it also takes the
 * board *Comment states* 3 crop.
 */

const MOCK_PORT = workerPort(27331);
const MOCK_BASE_URL = `http://127.0.0.1:${MOCK_PORT}/v1`;
const NOTE_PATH = 'projekte/Nutty-Express.md';
const NOTE = [
  '# Nutty-Express',
  '',
  '## Controls',
  '',
  'Mouse or arrow keys move the basket; space collects the nut. On a phone you tap the basket.',
  '',
].join('\n');
const SIDECAR = [
  'mrsf_version: "1.0"',
  `document: ${NOTE_PATH}`,
  'comments:',
  '  - id: c3',
  '    author: Robert',
  `    timestamp: '${new Date(Date.now() - 3_600_000).toISOString()}'`,
  '    text: Space is Pause already. Click or arrow up?',
  '    resolved: false',
  '    line: 5',
  '    start_column: 37',
  '    end_column: 59',
  '    selected_text: space collects the nut',
  '',
].join('\n');
const REPLY = 'Space stays Pause; I suggest adding arrow up.';
const OWNER_REPLY = 'Arrow up, then.';

/** What the scripted model saw in the reply's question — in a file: the process that serves may not be the one that tests. */
const SEEN_FILE = path.join(os.tmpdir(), `drey-comments-revise-${MOCK_PORT}.json`);

function respond(res: http.ServerResponse, body: { stream?: boolean }, message: Record<string, unknown>): void {
  if (body.stream !== true) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }] }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const delta: Record<string, unknown> = {};
  if (typeof message['content'] === 'string') {
    delta['content'] = message['content'];
  }
  if (Array.isArray(message['tool_calls'])) {
    delta['tool_calls'] = (message['tool_calls'] as Record<string, unknown>[]).map((call, index) => ({ index, ...call }));
  }
  res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`);
  res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`);
  res.write('data: [DONE]\n\n');
  res.end();
}

function handler(req: http.IncomingMessage, res: http.ServerResponse): void {
  const url = req.url ?? '';
  if (req.method === 'GET' && url.endsWith('/models')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: [{ id: 'tool-model' }] }));
    return;
  }
  let raw = '';
  req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
  req.on('end', () => {
    const body = JSON.parse(raw) as { messages: { role: string; content: unknown }[]; tools?: { function?: { name: string } }[]; stream?: boolean };
    const last = body.messages.at(-1);
    if (body.tools === undefined) {
      respond(res, body, { content: 'Revise the draft' });
      return;
    }
    if (last?.role === 'tool') {
      respond(res, body, { content: 'Answered the thread.' });
      return;
    }
    const question = typeof last?.content === 'string' ? last.content : '';
    fs.writeFileSync(SEEN_FILE, JSON.stringify({ question, tools: body.tools.map((t) => t.function?.name ?? '') }));
    respond(res, body, {
      content: null,
      tool_calls: [
        {
          id: 'r1',
          type: 'function',
          function: { name: 'vault_comment_reply', arguments: JSON.stringify({ path: NOTE_PATH, thread: 'c3', text: REPLY }) },
        },
      ],
    });
  });
}

const server = http.createServer(handler);
server.on('error', (err) => {
  if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw err;
});
server.listen(MOCK_PORT, '127.0.0.1');

test.use({
  seedVault: { [NOTE_PATH]: NOTE, [`${NOTE_PATH}.review.yaml`]: SIDECAR },
  launchArgs: ['--force-device-scale-factor=1'],
  appConfig: {
    llm: { enabled: true, provider: 'openai-compat', baseUrl: MOCK_BASE_URL, apiKey: null, model: 'tool-model' },
    tools: { vault: { write: 'auto' } },
  },
});

async function openNote(page: Page): Promise<void> {
  await page.keyboard.press('Control+P');
  await page.locator('.palette input').fill('Nutty-Express');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await expect(page.locator('app-editor .cm-content')).toContainText('space collects the nut', { timeout: 20_000 });
}

test.beforeEach(() => fs.rmSync(SEEN_FILE, { force: true }));

test('a reply in a thread goes to the Assistant once sent; its answer lands in the thread', async ({ page, electronApp, vaultDir }) => {
  test.setTimeout(120_000);
  await sizeWindow(electronApp);
  await openNote(page);
  // req-832: no Comments panel; at 1440 px with both docks the card stands in the text under its passage.
  await expect(page.locator('app-comments-panel')).toHaveCount(0);
  const card = page.locator('app-editor app-review-card', { hasText: 'Space is Pause already' });
  await expect(card).toBeVisible({ timeout: 20_000 });

  // req-849: the reply only writes; the note bar's send button sends it.
  await card.click();
  await card.locator('button[aria-label="Reply"]').click();
  const field = card.locator('textarea.field');
  await field.fill(OWNER_REPLY);
  await field.press('Enter');
  await page.locator('app-editor app-review-menu .send-btn').click();

  // The reply is in the sidecar, signed by the built-in assistant, and the note is untouched.
  const sidecar = path.join(vaultDir, `${NOTE_PATH}.review.yaml`);
  await expect.poll(() => fs.readFileSync(sidecar, 'utf-8'), { timeout: 30_000 }).toContain(REPLY);
  const written = fs.readFileSync(sidecar, 'utf-8');
  expect(written).toMatch(/author: Assistant[\s\S]*reply_to: c3/);
  expect(fs.readFileSync(path.join(vaultDir, NOTE_PATH), 'utf-8')).toBe(NOTE);

  // The call carried the thread with his reply last; the thread tools rode the call, the tool to open a new
  // thread did not (req-675: the owner's action sets the tools).
  const seen = JSON.parse(fs.readFileSync(SEEN_FILE, 'utf-8')) as { question: string; tools: string[] };
  expect(seen.question).toContain('COMMENT REPLY:');
  expect(seen.question).toContain('The owner left comments on this note and sends them to you now.');
  expect(seen.question).toContain(OWNER_REPLY);
  expect(seen.question).not.toContain('OPEN COMMENTS:');
  expect(seen.tools).not.toContain('vault_comment_add');
  expect(seen.question).toContain('[thread c3] line 5: "space collects the nut"');
  expect(seen.question).toContain('Robert: Space is Pause already. Click or arrow up?');
  expect(seen.tools).toEqual(expect.arrayContaining(['vault_comments', 'vault_comment_reply', 'vault_comment_resolve']));

  // The open card read the sidecar again: the reply is a bubble in it.
  await expect(card).toContainText(REPLY, { timeout: 20_000 });
  // A reply's author stands in its own head (`.rp .rh`); `.who` is the head of the thread's root.
  await expect(card.locator('.rp .rh b', { hasText: 'Assistant' })).toBeVisible();

  if (process.env['DREY_FIDELITY_SHOTS']) {
    ensureOut();
    await card.screenshot({ path: path.join(OUT, 'CommentStates.3.png') });
  }
});
