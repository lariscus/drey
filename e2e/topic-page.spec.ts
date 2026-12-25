import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, test } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';
import { tabSelector } from './fixtures/tabs';

/** The page of a topic: a click on a tag opens it, a tick lands in its note, and what is written on it in today's note. */

const OFFERS = ['---', 'updated: 2026-01-05T10:00:00', '---', '# Offers', '', '## Wood #garden', '', 'Larch, see [[Shed]].', '', '- [ ] Order the planks', '', '## Paint #house', '', 'White.', ''].join('\n');

test.use({
  appConfig: { daily: { openOnStartup: false } },
  seedVault: { 'Offers.md': OFFERS, 'Shed.md': '# Shed\n\nThree by two metres. #garden/shed\n' },
});

function todayIn(vaultDir: string): string {
  const now = new Date();
  const [y, m, d] = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0'));
  return path.join(vaultDir, 'daily', y!, m!, `${y}-${m}-${d}.md`);
}

const read = (file: string): string => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');

test('a topic is opened by its tag, a task ticked, and written on into today’s note', async ({ page, vaultDir }) => {
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'Offers.md' }).click();
  await expectActiveNote(page, 'Offers.md');
  const tag = page.locator('app-editor .cm-tag-pill[data-tag="garden"]').first();
  await tag.click();
  await expect(page.locator('app-topic-page')).toHaveCount(0);
  await tag.click({ modifiers: ['Control'] });

  const topic = page.locator('app-topic-page');
  await expect(topic.locator('h1')).toHaveText('#garden');
  await expect(topic.locator('h1')).toBeFocused();
  await expect(topic.locator('.topic-entry-head')).toHaveCount(2);
  await expect(topic.locator('.topic-entry-head').last()).toContainText('Offers, Wood');
  await expect(topic).not.toContainText('White.');

  await topic.getByRole('checkbox', { name: 'Order the planks' }).click();
  await expect.poll(() => read(path.join(vaultDir, 'Offers.md'))).toContain('- [x] Order the planks');
  await expect(topic.getByRole('checkbox', { name: 'Order the planks' })).toBeChecked();

  await topic.locator('.topic-field .cm-content').click();
  await page.keyboard.type('The planks come on Friday');
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => read(todayIn(vaultDir))).toMatch(/\n## \d\d:\d\d[^\n]*\n[^]*The planks come on Friday/);
  expect(read(todayIn(vaultDir))).toContain('#garden');
  await expect(topic.locator('.topic-entry-head').first()).toContainText('Today');
  await expect(topic.locator('app-topic-entry').first()).toContainText('The planks come on Friday');
  await expect(topic.locator('.topic-field .cm-content')).toHaveText('');

  // Words that are in no note yet outlive the tab.
  await topic.locator('.topic-field .cm-content').click();
  await page.keyboard.type('Half a thought');
  const tab = page.locator(tabSelector(), { hasText: '#garden' });
  await tab.locator('.close').click();
  await expect(topic).toHaveCount(0);
  await tag.click({ modifiers: ['Control'] });
  await expect(topic.locator('.topic-field .cm-content')).toHaveText('Half a thought');

  await topic.locator('.cm-wikilink').first().click();
  await expectActiveNote(page, 'Shed.md');
  await expect(tab).toHaveCount(1);
});
