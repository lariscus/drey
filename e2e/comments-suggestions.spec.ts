import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/drey';
import { OUT, ensureOut, sizeWindow } from './fixtures/fidelity-desk';
import { openAssistant } from './fixtures/assistant-head';
import { workerPort } from './fixtures/worker-port';

/**
 * The Assistant's proposals beside a note (ADR-0113): a `vault_propose` writes no note but its comment file; the text
 * shows each proposal, Accept writes it with the text before kept, Reject settles it, *Accept all* does the rest, and
 * the comment file records each outcome. With `DREY_FIDELITY_SHOTS=1` it also writes a *Suggestions* screenshot.
 */

const MOCK_PORT = workerPort(27332);
/** The blank line that ends one server-sent event. */
const SSE_END = String.fromCharCode(10, 10);
const NOTE_PATH = 'projekte/Nutty-Express.md';
const NOTE = [
  '# Nutty-Express',
  '',
  'A delivery in the forest: a squirrel scurries on a branch and stores nuts in holes waiting in the treetops. The first version ships with three levels and one power-up.',
  '',
  '## Gameplay loop',
  '',
  'Each level clears one tree. Every acorn you tap falls and must be caught, or it is lost. Caught acorn fills the winter store, which carries over between levels.',
  '',
  '## Controls',
  '',
  'Mouse or arrow keys move the basket; space collects the nut. On a phone you tap the basket.',
  '',
  '## Sound',
  '',
  'Soft forest ambience and a click per hit, with music that speeds up as the tree empties.',
  '',
].join('\n');

function sidecar(): string {
  const lines = NOTE.split('\n');
  const at = (text: string): string => {
    const i = lines.findIndex((l) => l.includes(text));
    const c = lines[i].indexOf(text);
    return `    line: ${i + 1}\n    start_column: ${c}\n    end_column: ${c + text.length}\n    selected_text: "${text}"`;
  };
  const now = new Date().toISOString();
  return [
    'mrsf_version: "1.0"',
    `document: ${NOTE_PATH}`,
    'comments:',
    '  - id: s1',
    '    author: Assistant',
    `    timestamp: '${now}'`,
    '    text: "Answers your comment: level 1 forgives missed acorn."',
    '    type: suggestion',
    '    resolved: false',
    at(' and must be caught, or it'),
    '    x_drey_proposed: "; from level 2 on, a missed one"',
    '  - id: s2',
    '    author: Assistant',
    `    timestamp: '${now}'`,
    '    text: Space stays Pause.',
    '    type: suggestion',
    '    resolved: false',
    at('space collects the nut. '),
    '    x_drey_proposed: "Up arrow collects it too. "',
    '    x_drey_insert: after',
    '  - id: s3',
    '    author: Assistant',
    `    timestamp: '${now}'`,
    '    text: Out of v1 scope per the open questions.',
    '    type: suggestion',
    '    resolved: false',
    at(', with music that speeds up as the tree empties'),
    '    x_drey_proposed: ""',
    '  - id: c3',
    '    author: Robert',
    `    timestamp: '${new Date(Date.now() - 3_600_000).toISOString()}'`,
    '    text: Space is Pause already. Click or arrow up?',
    '    resolved: false',
    at('space collects the nut'),
    '',
  ].join('\n');
}

function handler(req: http.IncomingMessage, res: http.ServerResponse): void {
  if (req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: [{ id: 'tool-model' }] }));
    return;
  }
  let raw = '';
  req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
  req.on('end', () => {
    const body = JSON.parse(raw) as { messages: { role: string }[]; tools?: unknown[]; stream?: boolean };
    const last = body.messages.at(-1);
    const message =
      body.tools === undefined || last?.role === 'tool'
        ? { content: 'Suggested three levels.' }
        : {
            content: null,
            tool_calls: [
              {
                id: 'e1',
                type: 'function',
                function: {
                  name: 'vault_propose',
                  arguments: JSON.stringify({ path: NOTE_PATH, edits: [{ old_text: 'three levels', new_text: 'five levels' }], why: 'Five gives a curve.' }),
                },
              },
            ],
          };
    if (body.stream !== true) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }] }));
      return;
    }
    // The providers stream their tool rounds (SSE): content or the whole tool_calls in one delta.
    const delta: Record<string, unknown> = {};
    if (typeof message.content === 'string') {
      delta['content'] = message.content;
    }
    if ('tool_calls' in message) {
      delta['tool_calls'] = (message.tool_calls as Record<string, unknown>[]).map((call, index) => ({ index, ...call }));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const frame = (chunk: unknown): string => `data: ${JSON.stringify(chunk)}${SSE_END}`;
    res.write(frame({ choices: [{ delta }] }));
    res.write(frame({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
    res.end(`data: [DONE]${SSE_END}`);
  });
}

const server = http.createServer(handler);
server.on('error', (err) => {
  if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw err;
});
server.listen(MOCK_PORT, '127.0.0.1');

test.use({
  seedVault: { [NOTE_PATH]: NOTE, [`${NOTE_PATH}.review.yaml`]: sidecar() },
  launchArgs: ['--force-device-scale-factor=1'],
  appConfig: {
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${MOCK_PORT}/v1`, apiKey: null, model: 'tool-model' },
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

/** What waits stands in the text, each with its reason and its buttons; Robert's comment c3 is a card beside it. */
const footOf = (page: Page, reason: string) => page.locator('app-editor .cm-proposal-foot', { hasText: reason });
const press = (page: Page, reason: string, act: 'accept' | 'reject') => footOf(page, reason).locator(`[data-act="${act}"]`).click();

const sidecarText = (vaultDir: string): string => fs.readFileSync(path.join(vaultDir, `${NOTE_PATH}.review.yaml`), 'utf-8');

test('proposals of an older comment file: drawn in the text, accepted into the note, taken back, rejected, accepted all', async ({ page, electronApp, vaultDir }) => {
  test.setTimeout(120_000);
  await sizeWindow(electronApp);
  await openNote(page);
  const editor = page.locator('app-editor .cm-content');
  const onDisk = (): string => fs.readFileSync(path.join(vaultDir, NOTE_PATH), 'utf-8');
  const count = page.locator('app-proposal-bar .count');
  await expect(count).toHaveText('3 proposals', { timeout: 20_000 });
  await expect(page.locator('app-editor .review-btn .cnt')).toHaveText('4');
  await expect(page.locator('app-editor app-review-card')).toHaveCount(1);
  await expect(editor.locator('del').first()).toHaveText(' and must be caught, or it');
  await expect(editor.locator('ins').first()).toHaveText('; from level 2 on, a missed one');
  if (process.env['DREY_FIDELITY_SHOTS']) {
    ensureOut();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, 'Suggestions.png') });
  }

  await press(page, 'Answers your comment', 'accept');
  await expect(editor).toContainText('Every acorn you tap falls; from level 2 on, a missed one is lost.');
  await expect.poll(onDisk).toContain('from level 2 on, a missed one is lost.');
  await expect.poll(() => sidecarText(vaultDir)).toMatch(/id: s1[\s\S]*?resolved: true[\s\S]*?x_drey_outcome: accepted/);
  await expect(count).toHaveText('2 proposals');

  // The text before is kept: Undo in the note's head takes it back.
  await page.locator('app-change-bar [data-change="undo"]').click();
  await expect(editor).toContainText('Every acorn you tap falls and must be caught, or it is lost.');
  await expect.poll(onDisk).toBe(NOTE);

  await press(page, 'Out of v1 scope', 'reject');
  await expect.poll(() => sidecarText(vaultDir)).toMatch(/id: s3[\s\S]*?x_drey_outcome: rejected/);
  await expect(editor).toContainText('with music that speeds up');

  await page.locator('app-editor .review-btn').click();
  await page.locator('app-editor .menu button', { hasText: 'Accept all' }).click();
  await expect(editor).toContainText('space collects the nut. Up arrow collects it too. On a phone');
  await expect.poll(() => sidecarText(vaultDir)).toMatch(/id: s2[\s\S]*?x_drey_outcome: accepted/);
  await expect(page.locator('app-proposal-bar .count')).toHaveCount(0);
});

test("a model's edit of the attached note becomes a suggestion, not a write", async ({ page, vaultDir }) => {
  test.setTimeout(120_000);
  await openNote(page);
  const ask = page.locator('app-panel-frame', { has: page.locator('.assistant-panel') });
  await openAssistant(page);
  await ask.locator('.assistant-composer .composer-input .cm-content').click();
  await page.keyboard.type('Make it five levels.');
  await page.keyboard.press('Enter');
  await expect.poll(() => (fs.existsSync(path.join(vaultDir, `${NOTE_PATH}.review.yaml`)) ? sidecarText(vaultDir) : ''), { timeout: 30_000 }).toMatch(
    /selected_text: three[\s\S]*?x_drey_proposed: five/,
  );
  expect(fs.readFileSync(path.join(vaultDir, NOTE_PATH), 'utf-8')).toBe(NOTE);
  await expect(page.locator('app-editor .cm-content ins', { hasText: 'five' })).toBeVisible({ timeout: 10_000 });
  // No live-edit toggle in the composer any more (ADR-0113).
  await expect(ask.locator('[aria-label="Toggle live edit"]')).toHaveCount(0);
});
