import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Locator, type Page, reloadApp } from './fixtures/drey';
import { showDockPanel } from './fixtures/dock-panel';
import { arrangeDocks } from './fixtures/fidelity-desk';
import { ScriptedModel, lastOf, type ModelRequest, type ScriptedRule } from './fixtures/scripted-model';
import { viewSwitcher } from './fixtures/view-switcher';
import { workerPort } from './fixtures/worker-port';

/**
 * req-810 in the built app: the Assistant asks with the card of every question to the owner (ADR-0148). The seeded chat (signed Pia, as older files are) holds an answer that asked
 * three questions on cards without a form — the cards stand under it, he ticks and writes, the one Send hands his message to
 * the composer's way, and the scripted model that answers is told which questions he answered. Then he asks
 * on, the model asks two questions through the `question` tool, and their cards stand under its answer.
 *
 * With `DREY_BOARD_OUT=<folder>` the shots are written, Dark and Light.
 */
// QUESTION_CARD_PORT: parallel sessions running this spec need their own port (the scripted model listens here).
const PORT = workerPort(Number(process.env['QUESTION_CARD_PORT'] ?? 4791));
const OUT = process.env['DREY_BOARD_OUT'] ?? '';

const pad = (n: number): string => String(n).padStart(2, '0');
const now = new Date();
const DAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

const LEAD =
  'My position on build vs install: **don\u2019t build a window manager** \u2014 the tiling tools cover the assigning half. Three things are open before I can propose the frame:';
const PLATFORM = 'Platform \u2014 macOS, Linux, or both?';
const KEEPER = 'Who is the keeper?';
const VISIT = 'When does a visit end?';
const OPENED = [
  { q: PLATFORM, options: ['macOS', 'Linux', 'Both'], recommended: 2 },
  { q: KEEPER, options: ['The family as a whole', 'Individual squirrels'] },
  { q: VISIT, options: ['A timer', 'A manual command'] },
];

const CHAT = [
  '---',
  'kind: chat',
  'provider: openai-compat',
  'model: scripted-model',
  'title: "Chestnut"',
  `created: "${DAY}T11:02:00"`,
  `updated: "${DAY}T11:02:31"`,
  '---',
  '',
  `## User \u2014 ${DAY}T11:02:00`,
  '',
  'What is open before we go on?',
  '',
  `## Pia \u2014 ${DAY}T11:02:31`,
  `<!-- drey: ${JSON.stringify({ durationMs: 27000, model: 'scripted-model', questions: OPENED })} -->`,
  '',
  LEAD,
  '',
].join('\n');

const form = (about: string, if_nothing: string) => ({ about, if_nothing });
const PLATFORM_ASK = {
  question: PLATFORM,
  ...form('The frame puts windows in their places, and each system has a way of its own to move one. The first system decides how the rest is built.', 'I plan the frame for both and build macOS first.'),
  options: [
    { label: 'macOS', reason: 'You write on it every day.' },
    { label: 'Linux', reason: 'Its window managers let a program place windows.' },
    { label: 'Both', reason: 'The part that remembers the places is the same on both.' },
  ],
  recommended: 2,
};
const HOLLOW_ASK = {
  question: 'Who assigns the hollow?',
  ...form('Each project gets a place of its own on the screen, a hollow. Somebody has to say which project lives where before the first window moves.', ''),
  options: [
    { label: 'A rule I write', reason: 'It holds for every new project as well.' },
    { label: 'Drag and drop', reason: 'You see at once where a project goes.' },
  ],
  recommended: 1,
};

/** The text of a message's content, whatever shape the provider's wire uses. */
const textOf = (content: unknown): string =>
  typeof content === 'string' ? content : Array.isArray(content) ? content.map((part) => (typeof part === 'object' && part !== null && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : '')).join('\n') : '';

/** How many results of `question` a request carries. */
const askedSoFar = (request: ModelRequest): number =>
  request.messages.filter((message) => message.role === 'tool' && /card under your answer|has gaps/.test(textOf(message.content))).length;

const rules = (): ScriptedRule[] => [
  // His answers from the cards: the block rides this call's message.
  {
    name: 'continue',
    when: { offers: 'question', user: /QUESTIONS YOU ASKED LAST TIME/, test: (r) => r.messages.at(-1)?.role === 'user' },
    times: 1,
    reply: { content: 'Agreed: **macOS and Linux**, Windows later. That rules out anything that hooks one desktop alone.' },
  },
  { name: 'title', when: { noTools: true }, reply: { content: 'Chestnut' } },
  // He asks on: she asks two questions through the tool, then says so.
  {
    name: 'ask',
    when: { offers: 'question', user: /what else is open/i, test: (r) => r.messages.at(-1)?.role === 'user' },
    times: 1,
    reply: {
      toolCalls: [
        { name: 'question', args: PLATFORM_ASK },
        { name: 'question', args: HOLLOW_ASK },
      ],
    },
  },
  {
    name: 'said',
    when: { afterTool: 'question', test: (r) => askedSoFar(r) >= 2 },
    times: 1,
    reply: { content: 'Two things are open before I can propose the frame.' },
  },
];

const model = new ScriptedModel([]);

test.beforeAll(async () => {
  await model.start(PORT);
});
test.afterAll(async () => {
  await model.stop();
});
test.beforeEach(() => {
  model.requests.length = 0;
  model.answered.length = 0;
  model.script(rules());
});

test.use({
  seedVault: {
    'concepts/chestnut.md': '---\nkind: concept\n---\n# Chestnut\n\nManage your winter store of nuts like a gardener.\n',
    [`chats/2026/12/${DAY}-chestnut.md`]: CHAT,
  },
  launchArgs: ['--force-device-scale-factor=2'],
  appConfig: {
    plugins: { disabled: ['sample', 'templates', 'browser', 'drawio', 'ocr'] },
    spellcheck: { enabled: false },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' },
  },
});

const panelOf = (page: Page): Locator => page.locator('app-panel-frame', { has: page.locator('.assistant-panel') });

/** The Assistant alone in the right dock, wide enough to read: the panel opens on today's newest chat, the seeded one. */
async function piaAlone(page: Page): Promise<Locator> {
  await page.setViewportSize({ width: 1500, height: 900 });
  await viewSwitcher(page).pick('Notes');
  await arrangeDocks(page, { left: ['Files'], shown: ['assistant'], collapsed: [], flexes: {} });
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('drey.dock') ?? '{}') as { active: string; views: Record<string, Record<string, unknown>> };
    saved.views[saved.active]!['rightW'] = 620;
    localStorage.setItem('drey.dock', JSON.stringify(saved));
  });
  await reloadApp(page);
  await showDockPanel(page, 'assistant', 'Pia');
  const panel = panelOf(page);
  await expect(panel.locator('.assistant-thread .dc').first()).toBeVisible({ timeout: 30_000 });
  return panel;
}

async function shots(page: Page, panel: Locator, name: string): Promise<void> {
  if (OUT === '') {
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  for (const theme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.waitForTimeout(600);
    await panel.screenshot({ path: path.join(OUT, `${name}-${theme}.png`) });
  }
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
}

const optionOf = (card: Locator, label: string): Locator => card.locator('.dc-option', { hasText: label }).first();

test('req-810: the cards of three questions, his answers sent as one message, and the model asking through the tool', async ({ page }) => {
  test.setTimeout(300_000);
  const panel = await piaAlone(page);
  const cards = panel.locator('.assistant-thread .dc');
  const answered = panel.locator('.assistant-thread .qc');
  const bar = panel.locator('.question-send-bar');

  // A · Three questions, three cards, nothing answered: the Send rests and says so.
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0).locator('.dc-title')).toHaveText(PLATFORM);
  // Her recommendation is the first row, nothing ticked in advance.
  await expect(cards.nth(0).locator('.dc-label')).toHaveText([/^Both/, 'macOS', 'Linux']);
  await expect(cards.locator('.dc-option[aria-checked="true"]')).toHaveCount(0);
  await expect(cards.nth(0).locator('.dc-rec')).toHaveCount(1);
  await expect(cards.nth(1).locator('.dc-rec')).toHaveCount(0);
  await expect(cards.locator('.dc-gaps')).toHaveCount(0);
  await expect(cards.nth(2).locator('.dc-title')).toHaveText(VISIT);
  await expect(cards.locator('textarea')).toHaveCount(3);
  await expect(bar.locator('button')).toHaveText('Send answers');
  await expect(bar.locator('button')).toBeDisabled();
  await expect(bar.locator('.question-send-count')).toHaveText('No answers yet');
  // The cards stand under her answer, above nothing of his: the transcript ends with the Send.
  await expect(panel.locator('.assistant-thread .tx-reply').last()).toContainText('Three things are open');
  await shots(page, panel, 'chat-question-cards');

  // B · A pick and a line of his own: the Send is ready and names what it sends; Enter in the field sends.
  await optionOf(cards.nth(0), 'Linux').click();
  await optionOf(cards.nth(0), 'macOS').click();
  await expect(cards.nth(0).locator('.dc-option[aria-checked="true"]')).toHaveText([/^macOS/]);
  const own = cards.nth(0).locator('textarea');
  await own.click();
  await own.pressSequentially('Windows too, later');
  await expect(bar.locator('button')).toHaveText('Send answer');
  await expect(bar.locator('button')).toBeEnabled();
  await expect(bar.locator('.question-send-count')).toHaveText('1 of 3 answered');
  await expect(cards.nth(0).locator('textarea')).toHaveValue('Windows too, later');
  await shots(page, panel, 'chat-question-answered');
  await own.press('Enter');

  // His one message: the question as a quote, the answer under it. The cards close with it.
  await expect(panel.locator('.assistant-thread .tx-you').last()).toContainText('macOS', { timeout: 30_000 });
  await expect(panel.locator('.assistant-thread .tx-you').last()).toContainText(PLATFORM);
  await expect(panel.locator('.assistant-thread .tx-you').last()).toContainText('Windows too, later');
  await expect(panel.locator('.assistant-thread .tx-reply').last()).toContainText('Agreed: macOS and Linux', { timeout: 60_000 });
  await expect(cards).toHaveCount(0);
  await expect(answered).toHaveCount(1);
  await expect(answered).toHaveClass(/is-answered/);
  await expect(answered.locator('.qc-answer-line')).toHaveText(['macOS', 'Windows too, later']);
  // The two he left: the question alone, quiet.
  await expect(panel.locator('.assistant-thread .question-left')).toHaveText([KEEPER, VISIT]);
  await expect(bar).toHaveCount(0);
  // The model was told which of its questions he answered, and which he did not.
  const continued = model.answersOf('continue');
  expect(continued, 'one call carried his answers').toHaveLength(1);
  const message = lastOf(continued[0]!, 'user');
  expect(message).toContain(`Answered: ${PLATFORM}`);
  expect(message).toContain(`Not answered: ${KEEPER} / ${VISIT}`);
  expect(message).toContain('> Platform \u2014 macOS, Linux, or both?\nmacOS\nWindows too, later');
  await shots(page, panel, 'chat-question-closed');

  // C · He asks on; she asks two questions through the tool, and their cards stand under her answer.
  await panel.locator('.assistant-composer .composer-input .cm-content').click();
  await page.keyboard.type('What else is open?');
  await page.keyboard.press('Enter');
  await expect(panel.locator('.assistant-thread .tx-reply').last()).toContainText('Two things are open before I can propose the frame.', { timeout: 90_000 });
  await expect(cards).toHaveCount(2, { timeout: 30_000 });
  await expect(cards.nth(0).locator('.dc-title')).toHaveText(PLATFORM);
  await expect(cards.nth(0)).toContainText(PLATFORM_ASK.about);
  await expect(cards.nth(0).locator('.dc-why')).toHaveText(['The part that remembers the places is the same on both.', 'You write on it every day.', 'Its window managers let a program place windows.']);
  await expect(cards.nth(0).locator('.dc-gaps')).toHaveCount(0);
  // She ended the turn without completing the second: he gets it with the gap named.
  await expect(cards.nth(1).locator('.dc-title')).toHaveText('Who assigns the hollow?');
  await expect(cards.nth(1).locator('.dc-gaps')).toContainText('Missing: what happens if you do nothing.');
  await expect(panel.locator('.assistant-thread .question-send-bar')).toHaveCount(1);
  await expect(panel.locator('.assistant-thread .question-send-bar button')).toBeDisabled();
  const asked = model.answersOf('ask');
  expect(asked, 'one call asked through the tool').toHaveLength(1);
  expect(asked[0]!.tools).toContain('question');
  const said = model.answersOf('said');
  expect(said).toHaveLength(1);
  expect(askedSoFar(said[0]!)).toBe(2);
  await shots(page, panel, 'chat-question-asked');
});
