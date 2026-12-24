import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { test, expect, type Page } from './fixtures/drey';
import { sizeWindow } from './fixtures/fidelity-desk';
import { workerPort } from './fixtures/worker-port';

/**
 * *Review* on a concept, end to end (req-698, concept D11): a note with `kind: concept` shows the Assistant's
 * *Review* button in its bar; the owner picks two review profiles; each runs as a fresh pass — a new chat,
 * no conversation, the `REVIEW HAND-OVER` in its message, only the tools that read, suggest and open a thread — and a
 * scripted OpenAI-compatible endpoint answers each with one `vault_comment_add`. Both threads land in the
 * note's MRSF sidecar, each signed with its profile's label; the note itself is not touched. Works without
 * the tickets plugin: nothing of it is needed.
 */

const MOCK_PORT = workerPort(27371); // its own: a mock server outlives its spec in the worker
const MOCK_BASE_URL = `http://127.0.0.1:${MOCK_PORT}/v1`;
const NOTE_PATH = 'concepts/Level-Editor.md';
const NOTE = ['---', 'kind: concept', '---', '# Level editor', '', 'Levels are stored in code and loaded at start.', ''].join('\n');

/** What the scripted model saw, per pass — in a file: the process that serves may not be the one that tests. */
const SEEN_FILE = path.join(os.tmpdir(), `drey-review-profiles-${MOCK_PORT}.json`);

interface Seen {
  readonly question: string;
  readonly tools: readonly string[];
  readonly turns: number;
}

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

function readSeen(): Seen[] {
  return fs.existsSync(SEEN_FILE) ? (JSON.parse(fs.readFileSync(SEEN_FILE, 'utf-8')) as Seen[]) : [];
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
      respond(res, body, { content: 'Level editor review' });
      return;
    }
    if (last?.role === 'tool') {
      respond(res, body, { content: 'One finding.' });
      return;
    }
    const question = typeof last?.content === 'string' ? last.content : '';
    const profile = /Point of view: (.+)/.exec(question)?.[1] ?? 'unknown';
    fs.writeFileSync(
      SEEN_FILE,
      JSON.stringify([...readSeen(), { question, tools: body.tools.map((t) => t.function?.name ?? ''), turns: body.messages.filter((m) => m.role === 'user').length }]),
    );
    respond(res, body, {
      content: null,
      tool_calls: [
        {
          id: `c-${profile}`,
          type: 'function',
          function: {
            name: 'vault_comment_add',
            arguments: JSON.stringify({ path: NOTE_PATH, quote: 'stored in code', text: `${profile}: keep levels in files.` }),
          },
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
  seedVault: { [NOTE_PATH]: NOTE },
  launchArgs: ['--force-device-scale-factor=1'],
  appConfig: {
    llm: { enabled: true, provider: 'openai-compat', baseUrl: MOCK_BASE_URL, apiKey: null, model: 'tool-model' },
    tools: { vault: { write: 'auto' } },
  },
});

async function openNote(page: Page): Promise<void> {
  await page.keyboard.press('Control+P');
  await page.locator('.palette input').fill('Level-Editor');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await expect(page.locator('app-editor .cm-content')).toContainText('stored in code', { timeout: 20_000 });
}

test.beforeEach(() => fs.rmSync(SEEN_FILE, { force: true }));

test('Review on a concept runs the picked profiles as fresh passes; their comments land signed by profile', async ({ page, electronApp, vaultDir }) => {
  test.setTimeout(120_000);
  await sizeWindow(electronApp);
  await openNote(page);

  const review = page.locator('app-editor').getByRole('button', { name: 'Review', exact: true });
  await expect(review).toBeVisible({ timeout: 20_000 });
  await review.click();

  const pick = page.locator('.assistant-review-pick');
  await expect(pick).toBeVisible();
  const start = pick.locator('.assistant-review-start');
  await expect(start).toBeDisabled();
  await pick.getByRole('checkbox', { name: 'Architect review' }).click();
  await pick.getByRole('checkbox', { name: 'UX review' }).click();
  await start.click();
  await expect(pick).toHaveCount(0);

  // Both threads land in the sidecar, each signed with its profile; the note is untouched.
  const sidecar = path.join(vaultDir, `${NOTE_PATH}.review.yaml`);
  await expect.poll(() => (fs.existsSync(sidecar) ? fs.readFileSync(sidecar, 'utf-8') : ''), { timeout: 60_000 }).toContain('UX review: keep levels in files.');
  const written = fs.readFileSync(sidecar, 'utf-8');
  expect(written).toContain('author: Architect review');
  expect(written).toContain('author: UX review');
  expect(written).toContain('Architect review: keep levels in files.');
  expect(fs.readFileSync(path.join(vaultDir, NOTE_PATH), 'utf-8')).toBe(NOTE);

  // Each pass was fresh (one user turn), carried its hand-over, and got the reading, suggesting and commenting tools
  // only: since req-829 (milestone 739) a pass proposes its changes with vault_edit, which waits as a suggestion.
  const seen = readSeen();
  expect(seen.map((s) => /Point of view: (.+)/.exec(s.question)?.[1])).toEqual(['Architect review', 'UX review']);
  for (const pass of seen) {
    expect(pass.turns).toBe(1);
    expect(pass.question).toContain('REVIEW HAND-OVER:');
    expect(pass.tools).toEqual(expect.arrayContaining(['vault_read', 'vault_comment_add']));
    expect(pass.tools).toContain('vault_edit');
    expect(pass.tools).not.toContain('vault_comment_reply');
  }

  // The bar is back to the one Review button.
  await expect(review).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('app-editor').getByRole('button', { name: 'Stop review' })).toHaveCount(0);
});
