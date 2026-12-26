import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/drey';
import { OUT, ensureOut, sizeWindow } from './fixtures/fidelity-desk';
import { openAssistant } from './fixtures/assistant-head';
import { workerPort } from './fixtures/worker-port';

/**
 * The Assistant's edits as suggestions (req-404, ADR-0113): a model's
 * `vault_propose` on the attached note writes no file but a suggestion; the
 * editor shows suggestions dashed in the text; ✓ puts one into the tab as
 * an unsaved edit Ctrl+Z takes back, ✗ settles it, *Accept all* does the
 * rest in one step; the sidecar records each outcome. With
 * `DREY_FIDELITY_SHOTS=1` it also writes a *Suggestions* screenshot.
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

/**
 * The suggestions are change cards (req-831, req-832; the Comments panel is gone). At the 1440 px window with both
 * docks open the worked column has no room for the lane: the cards stand in the text, the open one in full, the
 * others as rows — a row is clicked open before its actions are used. Robert's comment c3 is a card of its own
 * (a comment, not a change): these are the change cards, the one button counts both.
 */
const cards = (page: Page) => page.locator('app-editor app-review-card.change');

const sidecarText = (vaultDir: string): string => fs.readFileSync(path.join(vaultDir, `${NOTE_PATH}.review.yaml`), 'utf-8');

test('suggestions (req-675: always tracked changes): marked in the text, accepted into the tab (undoable, unsaved), rejected, accepted all', async ({ page, electronApp, vaultDir }) => {
  test.setTimeout(120_000);
  await sizeWindow(electronApp);
  await openNote(page);
  await expect(page.locator('app-comments-panel')).toHaveCount(0);
  await expect(cards(page)).toHaveCount(3, { timeout: 20_000 });
  await expect(page.locator('app-editor .review-btn .cnt')).toHaveText('4');
  // Simple markup since req-831: the new words plain in the text, nothing struck.
  await expect(page.locator('app-editor .cm-review-accepted').first()).toBeVisible();
  await expect(page.locator('app-editor .cm-review-delete')).toHaveCount(0);
  await expect(page.locator('app-editor .cm-review-insert', { hasText: 'Up arrow collects it too.' })).toBeVisible();

  // s1 (Gameplay loop), s2 (Controls), s3 (Sound), told apart by the reason on the card.
  const gameplay = cards(page).filter({ hasText: 'Answers your comment' });
  await gameplay.click();
  if (process.env['DREY_FIDELITY_SHOTS']) {
    ensureOut();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, 'Suggestions.png') });
  }

  // ✓ — into the tab, not onto the disk; the card leaves the list; the sidecar records the outcome.
  await gameplay.locator('button[aria-label="Accept"]').click();
  const editor = page.locator('app-editor .cm-content');
  await expect(editor).toContainText('Every acorn you tap falls; from level 2 on, a missed one is lost.');
  expect(fs.readFileSync(path.join(vaultDir, NOTE_PATH), 'utf-8')).toBe(NOTE);
  // The band's tab carries the unsaved mark (req-766; it was `app-tab-bar .tab .dirty`). The open document is drawn
  // twice in the band, its card over its tab in the strip (`.away`, req-775): the card is the one the owner sees.
  await expect(page.locator('app-band-bar .tab:not(.away) .slot.is-dirty')).toHaveCount(1);
  await expect.poll(() => sidecarText(vaultDir)).toMatch(/id: s1[\s\S]*?resolved: true[\s\S]*?x_drey_outcome: accepted/);
  await expect(gameplay).toHaveCount(0);

  // Ctrl+Z takes the acceptance's text back.
  await editor.click();
  await page.keyboard.press('Control+Z');
  await expect(editor).toContainText('Every acorn you tap falls and must be caught, or it is lost.');
  await page.keyboard.press('Control+Y');
  await expect(editor).toContainText('from level 2 on, a missed one is lost.');

  // ✗ — settled as rejected, the text unchanged.
  const sound = cards(page).filter({ hasText: 'Out of v1 scope' });
  await sound.click();
  await sound.locator('button[aria-label="Reject"]').click();
  await expect.poll(() => sidecarText(vaultDir)).toMatch(/id: s3[\s\S]*?x_drey_outcome: rejected/);
  await expect(editor).toContainText('with music that speeds up');

  // Accept all — the remaining insertion.
  await page.locator('app-editor .review-btn').click();
  await page.locator('app-editor .menu button', { hasText: 'Accept all' }).click();
  await expect(editor).toContainText('space collects the nut. Up arrow collects it too. On a phone');
  await expect.poll(() => sidecarText(vaultDir)).toMatch(/id: s2[\s\S]*?x_drey_outcome: accepted/);
  // Every suggestion settled: the cards leave the text (Show resolved brings them back).
  await expect(cards(page)).toHaveCount(0);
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
  await expect(page.locator('app-editor .cm-review-accepted', { hasText: 'five' })).toBeVisible({ timeout: 10_000 });
  // No live-edit toggle in the composer any more (ADR-0113).
  await expect(ask.locator('[aria-label="Toggle live edit"]')).toHaveCount(0);
});
