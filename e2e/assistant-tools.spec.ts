import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { test, expect, type Page } from './fixtures/drey';
import { openAssistant } from './fixtures/assistant-head';
import { workerPort } from './fixtures/worker-port';

/**
 * The assistant's tool loop and vault tools end to end (milestones 76 to
 * 78, ADR-0071), against a scripted OpenAI-compatible endpoint that
 * answers with tool calls: a call to a tool that was not offered is
 * refused instead of run, an offered one runs and its result reaches the
 * model, the panel shows the calls while they run, a call written into
 * the reply text is read, `vault_edit` changes a note on disk. Every turn
 * is offered the vault tools (the Vault chip is gone, owner 2026-12-20; no
 * section rides the prompt by itself). The open note is changed with the
 * same tool: through its tab, unsaved text included, and what stood there
 * before can be taken back (ADR-0174).
 */

const MOCK_PORT = workerPort(27320);
const MOCK_BASE_URL = `http://127.0.0.1:${MOCK_PORT}/v1`;

const NOTE = ['# Harbour', '', 'The harbour fee is 12 euros per night.', ''].join('\n');
const ANSWER = 'The harbour fee is 12 euros per night.';
const BERTH = ['# Berth', '', 'The berth fee is 20 euros per night.', ''].join('\n');
const RELATIVITY = ['# Relativity', '', 'Einstein published four papers in 1905.', ''].join('\n');

interface WireMessage {
  role: string;
  content: unknown;
}

function reply(res: http.ServerResponse, message: Record<string, unknown>, delayMs = 0, stream = false): void {
  setTimeout(() => {
    if (!stream) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }] }));
      return;
    }
    // The providers send their tool rounds (and every onDelta call) with
    // `stream: true` and read SSE (shared/llm/stream-assembly): answer in
    // that shape -- the content or the whole tool_calls in one delta
    // frame, then the finish frame and [DONE].
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const frame = (chunk: Record<string, unknown>): void => {
      res.write(`data: ${JSON.stringify(chunk)}\n\n`);
    };
    const delta: Record<string, unknown> = {};
    const content = message['content'];
    if (typeof content === 'string' && content !== '') {
      delta['content'] = content;
    }
    const toolCalls = message['tool_calls'];
    if (Array.isArray(toolCalls)) {
      delta['tool_calls'] = toolCalls.map((call, index) => ({
        index,
        ...(call as Record<string, unknown>),
      }));
    }
    frame({ choices: [{ delta }] });
    frame({ choices: [{ delta: {}, finish_reason: 'stop' }] });
    res.write('data: [DONE]\n\n');
    res.end();
  }, delayMs);
}

const readCall = (id: string): Record<string, unknown> => ({
  id,
  type: 'function',
  function: { name: 'vault_read', arguments: JSON.stringify({ path: 'notes/harbour.md' }) },
});

function handler(req: http.IncomingMessage, res: http.ServerResponse): void {
  const url = req.url ?? '';
  if (req.method === 'GET' && url.endsWith('/models')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: [{ id: 'tool-model' }] }));
    return;
  }
  if (req.method === 'GET' && url.startsWith('/search?')) {
    const query = new URL(url, MOCK_BASE_URL).searchParams.get('q') ?? '';
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        results: [
          {
            title: `Tide tables for ${query}`,
            url: 'https://tides.example/table',
            content: 'High water at 14:20.',
          },
        ],
      }),
    );
    return;
  }
  if (req.method !== 'POST' || !url.endsWith('/chat/completions')) {
    res.writeHead(404);
    res.end();
    return;
  }
  let raw = '';
  req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
  req.on('end', () => {
    const body = JSON.parse(raw) as { messages: WireMessage[]; tools?: unknown[]; stream?: boolean };
    const respond = (message: Record<string, unknown>, delayMs = 0): void =>
      reply(res, message, delayMs, body.stream === true);
    const last = body.messages.at(-1);
    // The chat-title call and anything else without tools: a plain reply.
    if (body.tools === undefined) {
      const asked = typeof last?.content === 'string' && last.content.includes('Which tools');
      respond({ content: asked ? 'NO VAULT TOOLS' : 'Harbour fee' });
      return;
    }
    if (last?.role === 'tool' && typeof last.content === 'string' && last.content.includes('Tide tables')) {
      respond({ content: 'High water is at 14:20.' });
      return;
    }
    // The guide of the tags: the answer is its last line, the tags in use.
    if (last?.role === 'tool' && typeof last.content === 'string' && last.content.startsWith('# Tags')) {
      respond({ content: `IN USE: ${/#tide-table[^\n]*/.exec(last.content)?.[0].replaceAll('#', '') ?? 'none'}` });
      return;
    }
    if (last?.role === 'tool' && typeof last.content === 'string' && last.content.includes(' changed since ')) {
      respond({ content: `CHANGED: ${last.content.split('\n').slice(1).join(', ')}` });
      return;
    }
    if (last?.role === 'tool') {
      // Held back for a moment so the running chips are observable.
      respond({ content: ANSWER }, 1200);
      return;
    }
    // An older build ended the owner's turn with the Vault chip's context block; the script still reacts to the
    // words before one, should a turn carry it.
    const turn = typeof last?.content === 'string' ? last.content : '';
    const contextAt = turn.indexOf('VAULT CONTEXT');
    const question = contextAt < 0 ? turn : turn.slice(0, contextAt);
    const context = contextAt < 0 ? '' : turn.slice(contextAt);
    const offered = JSON.stringify(body.tools);
    if (question.includes('Einstein')) {
      // Answers from the context alone: the block names the note.
      respond({
        content:
          context.includes('physics/relativity.md — Relativity') &&
          context.includes('four papers in 1905')
            ? 'CONTEXT RECEIVED'
            : 'NO CONTEXT',
      });
      return;
    }
    if (question.includes('tags do I use')) {
      // Reads the guide only when the instructions name it.
      const system = body.messages.find(({ role }) => role === 'system')?.content;
      respond(
        typeof system === 'string' && system.includes('\n- tags: ')
          ? { content: null, tool_calls: [{ id: 'g1', type: 'function', function: { name: 'guide_read', arguments: '{"id":"tags"}' } }] }
          : { content: 'NO GUIDE' },
      );
      return;
    }
    if (question.includes('did I write')) {
      respond({ content: null, tool_calls: [{ id: 'l1', type: 'function', function: { name: 'vault_list', arguments: '{"changed_since":"2026-12-01"}' } }] });
      return;
    }
    if (question.includes('Which tools')) {
      respond({
        content: offered.includes('vault_search')
          ? 'VAULT TOOLS OFFERED'
          : offered.includes('vault_edit')
            ? 'DOCUMENT TOOLS ONLY'
            : 'NO VAULT TOOLS',
      });
      return;
    }
    if (question.includes('high water')) {
      // Searches only when the tool was offered: the Web chip decides.
      respond(
        offered.includes('web_search')
          ? {
              content: null,
              tool_calls: [
                {
                  id: 'w1',
                  type: 'function',
                  function: { name: 'web_search', arguments: JSON.stringify({ query: 'harbour tides' }) },
                },
              ],
            }
          : { content: 'NO WEB TOOLS' },
      );
      return;
    }
    if (question.includes('Raise the fee')) {
      respond({
        content: null,
        tool_calls: [
          {
            id: 'e1',
            type: 'function',
            function: {
              name: 'vault_edit',
              arguments: JSON.stringify({
                path: 'notes/harbour.md',
                edits: [{ old_text: '12 euros', new_text: '14 euros' }],
                why: 'The mooring fee went up.',
              }),
            },
          },
        ],
      });
      return;
    }
    if (question.includes('shorter')) {
      // The document's name comes from the message: a tab that was never
      // saved has no path of its own to script against.
      const name = /DOCUMENT \((.+?)\):/.exec(question)?.[1] ?? '';
      respond({
        content: null,
        tool_calls: [
          {
            id: 's1',
            type: 'function',
            function: {
              name: 'vault_edit',
              arguments: JSON.stringify({
                path: name,
                edits: [{ old_text: 'a very long sentence', new_text: 'a short one' }],
                why: 'You asked for a shorter sentence.',
              }),
            },
          },
        ],
      });
      return;
    }
    if (question.includes('berth fee')) {
      respond({
        content: null,
        tool_calls: [
          {
            id: 'b1',
            type: 'function',
            function: {
              name: 'vault_edit',
              arguments: JSON.stringify({
                path: 'berth.md',
                edits: [{ old_text: '20 euros', new_text: '25 euros' }],
                why: 'The berth fee went up.',
              }),
            },
          },
        ],
      });
      return;
    }
    if (question.includes('in text form')) {
      respond({
        content: `<tool_call>${JSON.stringify({
          name: 'vault_read',
          arguments: { path: 'notes/harbour.md' },
        })}</tool_call>`,
      });
      return;
    }
    respond({
      content: null,
      tool_calls: [
        {
          id: 'c1',
          type: 'function',
          function: { name: 'vault_wipe', arguments: '{}' },
        },
        readCall('c2'),
      ],
    });
  });
}

const server = http.createServer(handler);
// Playwright loads the spec module more than once per worker; the first
// listener wins and serves them all. Anything but EADDRINUSE is real.
server.on('error', (err) => {
  if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw err;
});
server.listen(MOCK_PORT, '127.0.0.1');

/** Every chat note the vault holds, concatenated. */
function chatNotes(vaultDir: string): string {
  const out: string[] = [];
  const walk = (dir: string): void => {
    if (!fs.existsSync(dir)) {
      return;
    }
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith('.md')) {
        out.push(fs.readFileSync(full, 'utf8'));
      }
    }
  };
  walk(path.join(vaultDir, 'chats'));
  return out.join('\n');
}

/** Opens the Assistant: every turn reaches the vaults of the workspace in front (the Vault chip is gone, owner 2026-12-20). */
async function openForVaults(page: Page): Promise<void> {
  await openAssistant(page);
}

/** Opens the note at the vault root in the editor: the assistant attaches it to the next question. */
async function openBerth(page: Page): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'berth.md' }).click();
  await expect(page.locator('app-editor .cm-content')).toContainText('20 euros');
}

async function ask(page: Page, question: string): Promise<void> {
  await openAssistant(page);
  const panel = page.locator('app-panel-frame', { has: page.locator('.assistant-panel') });
  await panel.locator('.assistant-composer .composer-input .cm-content').click();
  await page.keyboard.type(question);
  await page.keyboard.press('Enter');
}

test.describe('Assistant tool loop', () => {
  test.use({
    seedVault: {
      'notes/harbour.md': NOTE,
      'berth.md': BERTH,
      'physics/relativity.md': RELATIVITY,
      'physics/tides.md': '# Tides\n\n#tide-table\n',
    },
    appConfig: {
      llm: {
        enabled: true,
        provider: 'openai-compat',
        baseUrl: MOCK_BASE_URL,
        apiKey: null,
        model: 'tool-model',
      },
      tools: {
        // Writing without the dialog: the edit test asserts on the file.
        vault: { write: 'auto' },
        // One group stays on, so an ask with the chip off still carries
        // tools — and the test below can see that none of them is a vault tool.
        tasks: { enabled: true },
        webFetch: { enabled: false, approval: 'ask', searchForms: false },
        // A SearXNG "instance" served by the mock below: the search runs
        // for real, against this machine only.
        webSearch: {
          enabled: true,
          provider: 'searxng',
          apiKey: '',
          baseUrl: `http://127.0.0.1:${MOCK_PORT}`,
          approval: 'allow',
        },
        servers: [],
      },
    },
  });

  test('runs an offered tool, refuses one that was not offered, and shows both while running', async ({
    page,
    vaultDir,
  }) => {
    await openForVaults(page);
    await ask(page, 'What is the harbour fee?');
    const thread = page.locator('.assistant-panel .assistant-thread').first();

    // The model's answer is held back 1.2 s after the results, so the line is checked while the turn still runs.
    // req-848 (milestone 758): the steps are the turn's one line (`.tx-turn`); while it runs, its head names what she
    // does now and the rows sit folded behind it (not drawn until opened).
    const turn = thread.locator('.tx-turn').last();
    // req-417: a step names its verb and target ("Read harbour.md"), not the tool id.
    await expect(turn.locator('.tx-turn-label')).toContainText('harbour.md', { timeout: 30_000 });
    // The answer is still held back: the line was drawn while the turn ran.
    await expect(thread).not.toContainText(ANSWER);

    await expect(thread).toContainText(ANSWER, { timeout: 30_000 });
    // Opened, the settled line lists both calls; the refused one is a failed row, never a run.
    await turn.locator('summary.tx-turn-head').click();
    const rows = turn.locator('.tx-step');
    await expect(rows.filter({ hasText: 'harbour.md' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'vault_wipe' })).toHaveAttribute('data-state', 'failed');
    await expect(thread.locator('.tx-live')).toHaveCount(0);

    // The note keeps the whole exchange: the refusal and the file the tool read.
    await expect
      .poll(() => chatNotes(vaultDir), { timeout: 10_000 })
      .toContain('there is no tool \\"vault_wipe\\"');
    const note = chatNotes(vaultDir);
    expect(note).toContain('vault_read');
    expect(note).toContain('The harbour fee is 12 euros per night.');
  });

  test('reads a tool call the model wrote into its reply text', async ({ page, vaultDir }) => {
    await openForVaults(page);
    await ask(page, 'What is the harbour fee? Answer in text form.');
    const thread = page.locator('.assistant-panel .assistant-thread').first();

    await expect(thread).toContainText(ANSWER, { timeout: 30_000 });
    await expect.poll(() => chatNotes(vaultDir), { timeout: 10_000 }).toContain('vault_read');
  });

  test('a change he asked for is in the note at once, with no suggestion beside it (ADR-0174)', async ({ page, vaultDir }) => {
    await openForVaults(page);
    await ask(page, 'Raise the fee to 14 euros.');

    const file = path.join(vaultDir, 'notes', 'harbour.md');
    await expect.poll(() => fs.readFileSync(file, 'utf8'), { timeout: 30_000 }).toBe(NOTE.replace('12 euros', '14 euros'));
    expect(fs.existsSync(`${file}.review.yaml`)).toBe(false);
    // The line in the chat takes it back.
    await page.locator('.assistant-panel .changed-note', { hasText: 'harbour.md' }).locator('.changed-note-undo').click();
    await expect.poll(() => fs.readFileSync(file, 'utf8'), { timeout: 10_000 }).toBe(NOTE);
  });

  test('every turn is offered the vault tools, no chip needed', async ({ page }) => {
    await openForVaults(page);
    await ask(page, 'Which tools do you have?');
    const thread = page.locator('.assistant-panel .assistant-thread').first();

    await expect(thread).toContainText('VAULT TOOLS OFFERED', { timeout: 30_000 });
  });

  test('the guide of the tags is named in the instructions, and tells which tags are in use (ADR-0175)', async ({ page }) => {
    await openForVaults(page);
    await ask(page, 'Which tags do I use?');
    const thread = page.locator('.assistant-panel .assistant-thread').first();

    await expect(thread).toContainText('IN USE: tide-table', { timeout: 30_000 });
    await thread.locator('summary.tx-turn-head').last().click();
    await expect(thread.locator('.tx-step').last()).toContainText('Read a guide');
  });

  test('she finds the notes changed since a day, by the time of their files', async ({ page, vaultDir }) => {
    const stamp = (name: string, day: string): void => fs.utimesSync(path.join(vaultDir, name), new Date(day), new Date(day));
    ['notes/harbour.md', 'berth.md', 'physics/tides.md'].forEach((name) => stamp(name, '2026-11-02T12:00:00'));
    stamp('physics/relativity.md', '2026-12-03T12:00:00');
    await openForVaults(page);
    await ask(page, 'What did I write this month?');
    const thread = page.locator('.assistant-panel .assistant-thread').first();

    await expect(thread).toContainText('physics/relativity.md (changed 2026-12-03)', { timeout: 30_000 });
    await expect(thread).not.toContainText('harbour.md');
  });

  test('the open note is changed in its tab, which stays unsaved; Undo keeps what he typed', async ({
    page,
    vaultDir,
  }) => {
    await openBerth(page);
    const content = page.locator('app-editor .cm-content');
    await content.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('Mooring lines are extra.');

    await ask(page, 'Raise the berth fee to 25 euros.');

    await expect(content).toContainText('25 euros', { timeout: 30_000 });
    await expect(content).toContainText('Mooring lines are extra.');
    expect(fs.readFileSync(path.join(vaultDir, 'berth.md'), 'utf8')).toBe(BERTH);
    await page.locator('app-change-bar [data-change="undo"]').click();
    await expect(content).toContainText('20 euros');
    await expect(content).toContainText('Mooring lines are extra.');
    expect(fs.readFileSync(path.join(vaultDir, 'berth.md'), 'utf8')).toBe(BERTH);
  });

  test('a change to a tab that was never saved goes into the tab (no sidecar can hold a suggestion)', async ({ page, vaultDir }) => {
    await page.locator('app-editor .cm-content').click();
    await page.keyboard.press('Control+N');
    const content = page.locator('app-editor .cm-content');
    await content.click();
    await page.keyboard.type('This is a very long sentence.');

    await ask(page, 'Make it shorter.');

    await expect(content).toContainText('This is a short one.', { timeout: 30_000 });
    // Still a tab without a file: nothing of that name appeared in the vault.
    expect(fs.existsSync(path.join(vaultDir, 'untitled.md'))).toBe(false);
  });

  test('the Web chip decides whether a question may search the web', async ({ page, vaultDir }) => {
    await openAssistant(page);
    const thread = page.locator('.assistant-panel .assistant-thread').first();
    // Milestone 857 (req-944): the chip's accessible name is its words, as its title (it was a fixed *Toggle web access*).
    const web = page.locator('.assistant-panel .composer-meta button[aria-label^="Web: "]');
    // Web search is switched on in the config, so the chip exists — and is off.
    await expect(web).toBeVisible();
    await expect(web).toHaveAttribute('aria-pressed', 'false');

    await ask(page, 'When is high water?');
    await expect(thread).toContainText('NO WEB TOOLS', { timeout: 30_000 });

    await web.click();
    await expect(web).toHaveAttribute('aria-pressed', 'true');
    await ask(page, 'When is high water today?');

    await expect(thread).toContainText('High water is at 14:20.', { timeout: 30_000 });
    // The search ran against the configured provider and its result is in the note.
    await expect.poll(() => chatNotes(vaultDir), { timeout: 10_000 }).toContain('Tide tables for harbour tides');
    expect(chatNotes(vaultDir)).toContain('https://tides.example/table');
  });
});
