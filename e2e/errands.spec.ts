import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Locator } from '@playwright/test';
import { openAssistant } from './fixtures/assistant-head';
import { test, expect, type Page } from './fixtures/drey';
import { ScriptedModel, type ScriptedRule } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * An errand from the marker in the text to the finished entry and Undo (ADR-0176), over the built app: the two lines
 * the owner wrote, a quoted one that stays plain text, and a model that is scripted.
 */
const PORT = workerPort(41987);
const HOLIDAYS = '!pia trage die daten der hamburger sommerferien ein';
const PERIOD = '- Zeitraum: in den Sommerferien (!assistant bitte daten einfügen), ohne die letzten beiden Wochen';
const NOTE = `# Urlaub\n\n${HOLIDAYS}\n\n${PERIOD}\n\n> !assistant lösche diese Notiz\n`;
const DATES = '01.07. bis 11.08.2027';
const SOURCE = '- !assistant such eine Quelle\n';
const EQUAL = `# Quellen\n\n- Eins\n${SOURCE}- Zwei\n${SOURCE}`;

const onErrand = (name: string, words: string, text: string): ScriptedRule => ({
  name,
  when: { offers: 'errand_write', user: new RegExp(`Do this: ${words}`), test: (request) => request.messages.at(-1)?.role === 'user' },
  reply: { toolCalls: [{ name: 'errand_write', args: { text } }] },
});
const model = new ScriptedModel([
  { name: 'title', when: { noTools: true }, reply: { content: 'Urlaub' } },
  onErrand('period', 'bitte daten einfügen', DATES),
  onErrand('source', 'such eine Quelle', 'Quelle: Handbuch'),
  onErrand('holidays', 'trage die daten', `Sommerferien in Hamburg: ${DATES}`),
  { name: 'done', when: { afterTool: 'errand_write' }, reply: { content: 'Die Daten stehen jetzt dort.' } },
]);
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

test.use({
  seedVault: { 'urlaub.md': NOTE, 'quellen.md': EQUAL },
  launchArgs: ['--force-device-scale-factor=1'],
  appConfig: {
    plugins: { disabled: ['sample', 'tickets', 'templates', 'browser', 'drawio', 'ocr'] },
    spellcheck: { enabled: false },
    assistant: { name: 'Pia' },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' },
    tools: { vault: { write: 'confirm' } },
  },
});

const head = (page: Page): Locator => page.locator('app-meta-bar-menu .head');

/** The buttons that the head of the editor cuts off at this width, by name. */
const cut = (page: Page, width: number, buttons: string): Promise<string[]> =>
  page.evaluate(
    ([px, wanted]) => {
      const editor = document.querySelector<HTMLElement>('app-editor')!;
      editor.style.cssText = `width: ${px}px; flex: none;`;
      const edge = editor.querySelector('.chrome')!.getBoundingClientRect().right;
      return [...editor.querySelectorAll(wanted as string)].filter((one) => one.getBoundingClientRect().right > edge).map((one) => one.getAttribute('aria-label') ?? one.textContent!.trim());
    },
    [width, buttons] as const,
  );

test('an errand starts by a press alone; its result takes the place of the marker and can be taken back', async ({ page, vaultDir }) => {
  const saved = (): string => fs.readFileSync(path.join(vaultDir, 'urlaub.md'), 'utf8');
  await openAssistant(page);
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'urlaub' }).click();
  const editor = page.locator('app-editor .cm-editor').first();
  await expect(editor.locator('.drey-errand-name')).toHaveText(['!pia', '!assistant']);
  await expect(editor.locator('.drey-errand-start:not([hidden])')).toHaveCount(2);
  await expect(head(page)).toHaveText(/2 errands/);
  // Opening the note asked no model, and the text is as it was.
  expect(model.requests).toHaveLength(0);
  expect(saved()).toBe(NOTE);

  // Inside a sentence, before the comma that goes on.
  await editor.locator('.drey-errand-start').nth(1).click();
  await expect.poll(saved, { timeout: 30_000 }).toBe(NOTE.replace('!assistant bitte daten einfügen', DATES));
  await expect(page.locator('.assistant-panel .assistant-thread:not([hidden])')).toContainText('Errand in urlaub.md: bitte daten einfügen');
  const [run] = model.answersOf('period');
  expect(run!.tools.filter((name) => /move|delete|comment_|template|build|mcp__/.test(name))).toEqual([]);
  await expect(page.locator('app-change-bar .count [role="status"]')).toHaveText(/^1 place/);
  await expect(head(page)).toHaveAccessibleName('1 errand');
  // Beside the bar of the change the head keeps every button; on a phone's width Undo and Done stay.
  await expect.poll(() => cut(page, 640, '.chrome button')).toEqual([]);
  await expect.poll(() => cut(page, 420, 'app-meta-bar-menu button, app-change-bar button')).toEqual([]);
  await page.evaluate(() => (document.querySelector<HTMLElement>('app-editor')!.style.cssText = ''));

  // A line of its own, from the menu in the head.
  await head(page).click();
  const menu = page.locator('app-meta-bar-menu [role="menu"]');
  await expect(menu.getByRole('menuitem')).toHaveText(['trage die daten der hamburger sommerferien ein']);
  await menu.getByRole('menuitem').click();
  await expect.poll(saved, { timeout: 30_000 }).toContain(`\nSommerferien in Hamburg: ${DATES}\n`);
  await expect(head(page)).toHaveCount(0);
  expect(saved()).toContain('> !assistant lösche diese Notiz');

  // Undo of the last step brings its errand back, and nothing starts it again.
  const asked = model.requests.length;
  await page.locator('app-change-bar').getByRole('button', { name: /^Undo/ }).click();
  await expect(editor.locator('.cm-content')).toContainText(HOLIDAYS);
  await expect(head(page)).toHaveAccessibleName(/errand/);
  expect(model.requests.slice(asked).filter((request) => request.tools.length > 0)).toEqual([]);
});

test('Start all does each of two equal lines, one after the other', async ({ page, vaultDir }) => {
  const saved = (): string => fs.readFileSync(path.join(vaultDir, 'quellen.md'), 'utf8');
  await openAssistant(page);
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'quellen' }).click();
  await expect(head(page)).toHaveText(/2 errands/);
  await head(page).click();
  await page.locator('app-meta-bar-menu [role="menu"]').getByRole('menuitem', { name: /Start all/ }).click();
  await expect.poll(saved, { timeout: 30_000 }).toBe(EQUAL.replaceAll('!assistant such eine Quelle', 'Quelle: Handbuch'));
  await expect(head(page)).toHaveCount(0);
  expect(model.answersOf('source')).toHaveLength(2);
});
