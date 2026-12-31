import * as fs from 'node:fs';
import * as path from 'node:path';
import { openAssistant } from './fixtures/assistant-head';
import { BlenderStandIn } from './fixtures/blender-stand-in';
import { showDockPanel } from './fixtures/dock-panel';
import { expect, reloadApp, test, type Page } from './fixtures/drey';
import { arrangeDocks, sizeWindow } from './fixtures/fidelity-desk';
import { ScriptedModel, type ModelRequest } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * Pia works in Blender from the one chat (ADR-0228), in the built app over a stand-in for Blender: her code is shown
 * before it runs, the model gets the picture of the scene, and three variants stand side by side on a question card.
 * With `DREY_BOARD_OUT=<folder>` the pictures are written.
 */
const OUT = process.env['DREY_BOARD_OUT'] ?? '';
const PORT = workerPort(28115);
const BLENDER = workerPort(28215);
const BASE = `http://127.0.0.1:${PORT}/v1`;
const MODEL = 'qwen3-8b:cloud';

const sofa = (length: string, colour: string): string => ['sofa = bpy.data.objects["Sofa"]', `sofa.dimensions.x = ${length}`, 'sofa.location = (1.90, 0.45, 0.0)', `sofa.color = "${colour}"`, 'print(sofa.name, round(sofa.dimensions.x, 2), "m")'].join('\n');
const VARIANTS = [
  { label: 'Moss green, 2.18 m', reason: 'It fills the wall and picks up the plants.', code: sofa('2.18', '#6d7f5c') },
  { label: 'Rust, 1.95 m', reason: 'It is the warmest beside the oak floor.', code: sofa('1.95', '#b5653d') },
  { label: 'Slate blue, 2.18 m', reason: 'It stays calm under the window.', code: sofa('2.18', '#5b7089') },
];

/** The answers the tools gave since his last message. */
const results = ({ messages }: ModelRequest): string[] => messages.slice(messages.map(({ role }) => role).lastIndexOf('user') + 1).flatMap(({ role, content }) => (role === 'tool' ? [String(content)] : []));
const pictures = ({ messages }: ModelRequest): number => JSON.stringify(messages).split('data:image/jpeg;base64,').length - 1;
const step = (at: number) => (request: ModelRequest): boolean => results(request).length === at;

const model = new ScriptedModel([
  { name: 'title', when: { noTools: true }, reply: { content: 'Sofa for the living room' } },
  { name: 'seen', when: { test: (request) => pictures(request) > 0 && /up to 2\.20 m/.test(JSON.stringify(request.messages)) && !/three colours/.test(JSON.stringify(request.messages)) }, reply: { content: 'The sofa stands under the window now, **2.18 m** long. There are 40 cm left to the lamp.' } },
  { name: 'change', when: { user: /up to 2\.20 m/, test: step(2) }, reply: { toolCalls: [{ name: 'blender_execute', args: { code: VARIANTS[0]!.code } }] } },
  { name: 'look', when: { user: /up to 2\.20 m/, test: step(3) }, reply: { toolCalls: [{ name: 'blender_look', args: {} }] } },
  { name: 'scene', when: { user: /up to 2\.20 m/, test: step(1) }, reply: { toolCalls: [{ name: 'blender_scene_info', args: {} }] } },
  { name: 'guide', when: { user: /up to 2\.20 m/, test: step(0) }, reply: { toolCalls: [{ name: 'guide_read', args: { id: 'blender' } }] } },
  { name: 'asked', when: { toolResult: /The question is on a card/ }, reply: { content: 'Three sofas fit on this wall. Which one shall I keep?' } },
  {
    name: 'ask',
    when: { test: (request) => /three colours/.test(JSON.stringify(request.messages)) && JSON.stringify(request.messages).split('Rendered to ').length === 4 },
    reply: ({ messages }) => {
      const files = [...JSON.stringify(messages).matchAll(/Rendered to (proof\/[\w-]+\.png)/g)].map(([, file]) => file!);
      return {
        toolCalls: [{ name: 'question', args: {
          question: 'Which sofa shall stay in the living room?',
          about: 'All three fit on the wall under the window and leave the way to the balcony free. The one you pick stays in the model, and its measures go on the shopping list.',
          if_nothing: 'The green one stays in the model.',
          options: VARIANTS.map(({ label, reason }, at) => ({ label, reason, picture: files[at]! })),
          recommended: 0,
        } }],
      };
    },
  },
  { name: 'variants', when: { user: /three colours/ }, reply: { toolCalls: VARIANTS.flatMap(({ code }) => [{ name: 'blender_execute', args: { code } }, { name: 'blender_render_proof', args: {} }]) } },
]);

test.use({
  seedVault: {
    'flat/living-room.md': '# Living room\n\nThe wall under the window is 2.60 m wide.\n',
    '.drey/blender.md': `---\nscene: Living room\npersist: live\nhost: 127.0.0.1\nport: ${BLENDER}\n---\nThe way to the balcony door stays free.\n`,
  },
  appConfig: {
    plugins: { disabled: ['sample'], enabled: ['blender-bridge'] },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: BASE, apiKey: null, model: MODEL, mayReadPrivate: false },
  },
});

let blender: BlenderStandIn;
test.beforeEach(async ({ userDataDir, vaultDir }) => {
  fs.writeFileSync(path.join(userDataDir, 'model-sight.json'), JSON.stringify({ [`openai-compat|${BASE}|${MODEL}`]: { sees: true, at: Date.now() } }));
  blender = new BlenderStandIn(() => path.join(vaultDir, 'flat', 'flat.blend'));
  ['flat', 'proof'].forEach((folder) => fs.mkdirSync(path.join(vaultDir, folder), { recursive: true }));
  fs.writeFileSync(path.join(vaultDir, 'flat', 'flat.blend'), 'BLENDER');
  await blender.start(BLENDER);
  await model.start(PORT);
});
test.afterEach(async () => {
  await model.stop();
  await blender.stop();
});

async function shot(page: Page, name: string): Promise<void> {
  if (OUT !== '') {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  }
}

async function ask(page: Page, words: string): Promise<void> {
  await page.locator('.assistant-panel .assistant-composer .composer-input .cm-content').first().click();
  await page.keyboard.type(words);
  await page.keyboard.press('Enter');
}

test('Pia changes the scene after his yes, sees it, and lets him choose between three pictures', async ({ page, electronApp }) => {
  test.setTimeout(180_000);
  await sizeWindow(electronApp);
  await arrangeDocks(page, { left: ['Files'], shown: ['assistant', 'blender'], collapsed: [], flexes: {} });
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('drey.dock') ?? '{}') as { active: string; views: Record<string, Record<string, unknown>> };
    saved.views[saved.active]!['rightW'] = 620;
    localStorage.setItem('drey.dock', JSON.stringify(saved));
  });
  await reloadApp(page);
  // The bubble of the panel opens the one chat, with the scene as the thing in view.
  await showDockPanel(page, 'blender', 'Blender');
  await page.getByRole('button', { name: 'Chat about this scene' }).click();
  await openAssistant(page);
  await expect(page.locator('.assistant-panel .composer-chips .chip.lead')).toContainText('flat.blend');
  await ask(page, 'Put a sofa up to 2.20 m under the window.');

  const dialog = page.locator('.bb-approval');
  await expect(dialog).toContainText('sofa.dimensions.x = 2.18', { timeout: 30_000 });
  expect(blender.ran).toEqual([]);
  await shot(page, 'chat-asks-before-code-runs');
  await dialog.getByRole('button', { name: 'Allow once' }).click();
  const thread = page.locator('.assistant-panel .assistant-thread').first();
  await expect(thread).toContainText('2.18 m long', { timeout: 30_000 });
  expect(blender.ran).toHaveLength(1);
  expect(pictures(model.answersOf('seen')[0]!)).toBe(1);
  expect(JSON.stringify(model.answersOf('change')[0]!.messages)).toContain('The way to the balcony door stays free.');
  await thread.locator('summary.tx-turn-head').last().click();
  await expect.poll(() => thread.locator('.tx-shown-picture').first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(960);
  await shot(page, 'chat-changed-the-scene');

  await ask(page, 'Show me three colours to choose from.');
  await dialog.getByRole('button', { name: 'Always allow' }).click({ timeout: 30_000 });
  const card = thread.locator('.dc');
  await expect(card.locator('.dc-picture img')).toHaveCount(3, { timeout: 60_000 });
  for (const img of await card.locator('.dc-picture img').all()) {
    await expect.poll(() => img.evaluate((one: HTMLImageElement) => one.naturalWidth)).toBe(960);
  }
  expect(blender.ran).toHaveLength(4);
  await card.locator('.dc-options').scrollIntoViewIfNeeded();
  await shot(page, 'three-variants-on-a-card');
  await card.getByRole('button', { name: 'Show Rust, 1.95 m larger' }).click();
  await expect(page.locator('app-image-lightbox img')).toBeVisible();
  await shot(page, 'one-variant-large');
  await page.keyboard.press('Escape');
  await expect(card.locator('.dc-option[aria-checked="true"]')).toHaveCount(0);
  await card.locator('.dc-option', { hasText: 'Rust' }).click();
  await expect(page.locator('.question-send-bar button')).toBeEnabled();
});
