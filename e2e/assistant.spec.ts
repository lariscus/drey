import { test, expect, type Page } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';

/**
 * The Assistant plugin (ADR-0044): the dock panel mounts with the
 * built-in id. No local model is needed: with the LLM switch off the panel
 * degrades to its quiet empty state. (The Actions engine and its tests went
 * with req-481.)
 */

const NOTE = ['---', 'title: Notiz', '---', '', 'Erster Absatz.', ''].join('\n');

async function openNote(page: Page): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'notiz.md' }).click();
  await expectActiveNote(page, 'notiz.md');
}

/** Since req-425 the Notes layout keeps the Assistant as an icon in the right dock: open it from the strip. */
async function openAssistant(page: Page): Promise<void> {
  const button = page.locator('app-dock[side="right"] app-dock-strip button[data-widget="assistant"]');
  if ((await button.getAttribute('aria-pressed')) !== 'true') {
    await button.click();
  }
  await expect(page.locator('.assistant-panel .assistant-composer')).toBeVisible();
}

test.describe('Assistant plugin', () => {
  test.use({ seedVault: { 'notiz.md': NOTE } });

  test('the assistant panel mounts in the right dock and tracks the active note', async ({
    page,
  }) => {
    await openNote(page);

    const panel = page.locator('app-panel-frame', { has: page.locator('.assistant-panel') });
    // req-697: the head names who answers and no work; the open note is the composer's chip.
    await expect(panel.locator('.head .title-slot .assistant-head-speaker')).toHaveText('Assistant');
    await expect(panel.locator('.composer-chips .chip.note .chip-name')).toHaveText('notiz.md');
    // The head's chat label names the conversation (chat-first since
    // ADR-0048; the frame-header status() went away in milestone 57 -- it
    // recomputed only on shell change detection and went stale after a
    // switch) -- for a fresh vault with no chats yet: "New chat".
    // LLM features are off in the e2e profile: the panel says so quietly.
    // req-390: the thread is the base transcript; a notice is a `.tx-system` line with its tone.
    await expect(panel.locator('.assistant-thread .tx-system[data-tone="info"] .tx-system-text')).toHaveText(
      'Language models are off. Turn them on in Settings.', // req-901 (milestone 801)
    );
  });
});

test.describe('Assistant plugin — composer chips and pickers', () => {
  test.use({
    seedVault: {
      'notiz.md': NOTE,
      'andere.md': '# Andere\n',
      'templates/prompts/summary.md': '# Short summary\n> Three sentences\n\nSummarize the note in three sentences.\n',
    },
  });

  test('the note chip and the file picker feed the composer; no prompt button', async ({
    page,
  }) => {
    await openNote(page);
    await openAssistant(page);
    const panel = page.locator('.assistant-panel');
    const picker = page.locator('.assistant-picker');
    const noteChip = panel.locator('.composer-chips .chip.note');

    // The open note is context by default; its chip can be removed.
    await expect(noteChip.locator('.chip-name')).toHaveText('notiz.md');
    await noteChip.locator('.chip-x').click();
    await expect(noteChip).toHaveCount(0);

    // The file picker lists the vault's notes; another file lands as a chip.
    // req-875: the plus opens the attach menu; *Notes and files* is the vault's picker.
    await panel.locator('.composer-meta .plus').click();
    await page.getByRole('menu', { name: 'Attach' }).getByRole('menuitem', { name: 'Notes and files' }).click();
    await picker.locator('.assistant-picker-row', { hasText: 'andere.md' }).click();
    await expect(picker).toHaveCount(0);
    await expect(panel.locator('.composer-chips .chip .chip-name')).toHaveText('andere.md');

    // Picking the open note itself brings its own chip back.
    await panel.locator('.composer-meta .plus').click();
    await page.getByRole('menu', { name: 'Attach' }).getByRole('menuitem', { name: 'Notes and files' }).click();
    await picker.locator('.assistant-picker-row.this-note').click();
    await expect(noteChip.locator('.chip-name')).toHaveText('notiz.md');

    // Prompts come from the composer's / menu (req-537); there is no prompt button.
    await expect(panel.locator('.composer-meta .prompt-btn')).toHaveCount(0);
  });

  test('/ at the start of the composer lists the prompts and fills the composer (req-537)', async ({ page }) => {
    await openNote(page);
    await openAssistant(page);
    const panel = page.locator('.assistant-panel');
    const input = panel.locator('.composer-input .cm-content');
    const menu = panel.locator('.composer-input .cm-tooltip-autocomplete');

    await input.click();
    await page.keyboard.type('/summ');
    await expect(menu.locator('ul > li')).toHaveCount(1);
    await expect(menu.locator('ul > li')).toContainText('Short summary');
    await expect(menu.locator('ul > li')).toContainText('Three sentences');

    // Escape closes the menu and keeps what was typed.
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(input).toHaveText('/summ');

    // Enter fills the composer with the prompt's body; nothing is sent, the note stays attached.
    await page.keyboard.press('Backspace');
    await expect(menu.locator('ul > li')).toHaveCount(1);
    await page.waitForTimeout(250);
    await page.keyboard.press('Enter');
    await expect(menu).toHaveCount(0);
    await expect(input).toHaveText('Summarize the note in three sentences.');
    await expect(panel.locator('.composer-chips .chip.note .chip-name')).toHaveText('notiz.md');
    await expect(panel.locator('.assistant-thread .tx-you')).toHaveCount(0);

    // The editor's / menu has no prompt row.
    await page.locator('app-editor .cm-content').click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type('\n/prom');
    await expect(page.locator('app-editor .cm-tooltip-autocomplete li', { hasText: 'Prompt…' })).toHaveCount(0);
  });

  test('the chat and model pickers open and apply their choice; there is no Vault chip (owner, 2026-12-20)', async ({ page }) => {
    await openNote(page);
    await openAssistant(page);
    const panel = page.locator('.assistant-panel');
    const picker = page.locator('.assistant-picker');

    // The chat list is part of the panel now (no modal): empty first, then closed again.
    await page.locator('.chat-switch').click();
    await expect(panel.locator('.assistant-chatlist')).toBeVisible();
    await expect(panel.locator('.assistant-chatlist .state-line')).toHaveText('No chats yet.');
    await page.locator('.chat-switch').click();
    await expect(panel.locator('.assistant-chatlist')).toBeHidden();

    await expect(panel.locator('.composer-meta .vault')).toHaveCount(0);

    const modelButton = panel.locator('.composer-meta .model-btn');
    await modelButton.click();
    const hand = picker.locator('.assistant-picker-hand input');
    await hand.fill('e2e-model');
    await hand.press('Enter');
    await expect(picker).toHaveCount(0);
    await expect(modelButton).toHaveText('e2e-model');
  });
});

test.describe('Assistant plugin — replay', () => {
  const CHAT = [
    '---',
    'kind: chat',
    'note: v-main::notiz.md',
    'title: Replay chat',
    'updated: 2026-11-18T10:05:00',
    '---',
    '',
    '## User',
    '',
    'First question',
    '',
    '## Assistant',
    '',
    'First answer.',
    '',
    '## User',
    '',
    'Compare the two notes',
    '',
    '[[other.md]]',
    '',
    '## Assistant',
    '',
    'Second answer.',
    '',
  ].join('\n');
  test.use({
    seedVault: { 'notiz.md': NOTE, 'other.md': '# Other\n', 'chats/2026/11/replay.md': CHAT },
  });

  test('replay takes the question back into the composer at once (req-374)', async ({ page }) => {
    await openNote(page);
    await openAssistant(page);
    // The right dock shares its height with Search and Tasks: hide them so the thread has room (else Jump to latest covers the question).
    for (const id of ['find', 'tasks']) {
      const icon = page.locator(`app-dock[side="right"] app-dock-strip button[data-widget="${id}"]`);
      if ((await icon.getAttribute('aria-pressed')) === 'true') {
        await icon.click();
      }
    }
    const panel = page.locator('.assistant-panel');
    await page.locator('.chat-switch').click();
    await panel.locator('.assistant-chatlist-row', { hasText: 'Replay chat' }).click();
    // req-390: the base transcript draws a question as `.tx-you` and an answer as `.tx-answer`.
    const cards = panel.locator('.assistant-thread .tx-you, .assistant-thread .tx-answer');
    await expect(cards).toHaveCount(4);

    const question = cards.nth(2);
    await question.hover();
    await question.getByRole('button', { name: 'Replay from here' }).click();

    // No confirmation: the question and its answer are gone, the first exchange stays.
    await expect(cards).toHaveCount(2);
    await expect(panel.locator('.assistant-thread .tx-card')).toHaveCount(0);
    const input = panel.locator('.composer-input .cm-content');
    await expect(input).toHaveText('Compare the two notes');
    await expect(input).toBeFocused();
    await expect(panel.locator('.composer-chips .chip .chip-name', { hasText: 'other.md' })).toHaveCount(1);
    // The cursor sits at the end: typing goes on after the text.
    await page.keyboard.type('!');
    await expect(input).toHaveText('Compare the two notes!');
  });
});

test.describe('Assistant plugin (disabled)', () => {
  test.use({
    seedVault: { 'notiz.md': NOTE },
    appConfig: { plugins: { disabled: ['sample', 'assistant'] } },
  });

  test('without the plugin the panel is still there and says no conversation is', async ({ page }) => {
    await openNote(page);
    // req-945 B2: the panel is the base's; the Assistant only brings its chat. No tickets vault here, so nobody answers.
    await expect(page.locator('.assistant-panel .conversation-host-none')).toHaveCount(1);
    await expect(page.locator('.assistant-panel .assistant-door')).toHaveCount(0);
    // Milestone 270 (req-297): Outline and Backlinks live in the right dock too.
    await expect(page.getByRole('button', { name: /^(Show|Hide) Outline$/ })).toHaveCount(1);
  });
});
