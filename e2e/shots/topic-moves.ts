/** What the pictures of a topic's page share. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { NOTES_DIR, expect, openNote } from './stage';

export function writeNotes(notes: Readonly<Record<string, string>>): void {
  for (const [file, content] of Object.entries(notes)) {
    fs.mkdirSync(path.dirname(path.join(NOTES_DIR, file)), { recursive: true });
    fs.writeFileSync(path.join(NOTES_DIR, file), content);
  }
}

export async function openTopic(page: Page, topic: string, note: string): Promise<void> {
  await openNote(page, note);
  await page.locator(`app-editor .cm-tag-pill[data-tag="${topic}"]`).first().click({ modifiers: ['Control'] });
  await expect(page.locator('app-topic-page .topic-entry-head').first()).toBeVisible();
}
