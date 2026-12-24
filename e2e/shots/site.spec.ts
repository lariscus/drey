/** The website's pictures: the whole window, 1800 px wide, into the folder `DREY_SITE_SHOTS` names. */
import type { Page } from '@playwright/test';
import { dailyPath } from './example/dates';
import { ask } from './chat';
import { LLM, PORT, REQUEST, exampleModel } from './model';
import { SITE_DIR, expect, makeWorkspaces, openNote, panel, parkMouse, restart, scaled, shoot, sourceControl, test } from './stage';

/**
 * Each pair of scale factor and window width gives 1800 px. Two columns need a document area of 1537 px, hence the
 * wide window of the overview.
 */
const COLUMNS = { factor: 0.9375, frame: { width: 1920, height: 1240 } };
const WIDE = { factor: 1.25, frame: { width: 1440, height: 900 } };
const CLOSE = { factor: 1.5, frame: { width: 1200, height: 900 } };

const model = exampleModel();

test.beforeAll(async () => {
  await model.start(PORT);
});
test.afterAll(async () => {
  await model.stop();
});

test.use({ appConfig: { spellcheck: { enabled: false }, llm: LLM } });

const whole = (page: Page, name: string): Promise<void> => shoot(page, name, undefined, SITE_DIR);
const editorWith = (page: Page, text: string) => page.locator('app-editor').filter({ visible: true }).filter({ hasText: text }).first();

const center = (page: Page) => page.locator('app-editor .cm-line', { hasText: 'In spring we want' }).filter({ visible: true }).first();

test.describe('site: two columns', () => {
  test.use(scaled(COLUMNS.factor));

  test('overview', async ({ page }) => {
    await makeWorkspaces(page, COLUMNS.frame);
    // Today's daily note left, the plan beside it, the right dock away.
    const today = dailyPath(0).split('/').pop()?.replace(/\.md$/, '') ?? '';
    await openNote(page, today);
    await page.keyboard.press('Control+Alt+B');
    await page.keyboard.press('Control+P');
    await page.keyboard.type('Spring launch');
    await expect(page.locator('app-palette .item').first()).toContainText('Spring launch');
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('app-editor').filter({ visible: true })).toHaveCount(2);
    // The caret in the text: a heading with the caret in it shows its marks.
    await center(page).click();
    await parkMouse(page);
    await whole(page, 'overview');
  });
});

test.describe('site: close up', () => {
  test.use(scaled(CLOSE.factor));

  test('the editor', async ({ page }) => {
    // One tall window for the plan from its heading to its code.
    await makeWorkspaces(page, { ...CLOSE.frame, height: 1300 });
    await openNote(page, 'Spring launch');
    const plan = editorWith(page, 'Start budget');
    await expect(plan.locator('.cm-content img:not(.cm-widgetBuffer)').first()).toBeVisible();
    await center(page).click();
    await parkMouse(page);
    await whole(page, 'editor');
  });

  test('what a model may read', async ({ page }) => {
    await makeWorkspaces(page, CLOSE.frame);
    const id = (await page.evaluate(() => window.dreyApi.getWorkspaces())).activeId ?? '';
    await page.evaluate(async (workspace) => {
      const set = (key: string, state: 'open' | 'local' | 'none') => window.dreyApi.updateWorkspace(workspace, { piaChange: { op: 'set', list: key === 'main' ? 'sources' : 'folders', key, state } });
      await set('main', 'open');
      await set('main/Customers', 'local');
      await set('main/Private', 'none');
    }, id);
    await restart(page, CLOSE.frame);
    await page.keyboard.press('Control+B');
    await page.keyboard.press('Control+Alt+B');
    await page.keyboard.press('Control+,');
    const settings = page.locator('app-settings');
    await settings.locator('.category', { hasText: 'Workspace' }).first().click();
    await settings.locator('button[data-workspace]', { hasText: 'Nutty Express' }).first().click();
    const card = settings.locator('[data-settings-section="pia-access"]');
    await expect(card.locator('[data-pia-entry]')).toHaveCount(3);
    await card.evaluate((element) => element.scrollIntoView({ block: 'start' }));
    await parkMouse(page);
    await whole(page, 'tools');
  });
});

test.describe('site: the docks', () => {
  test.use(scaled(WIDE.factor));

  test('a proposed change', async ({ page }) => {
    await makeWorkspaces(page, WIDE.frame);
    await openNote(page, 'Spring launch');
    await panel(page, 'assistant');
    await panel(page, 'find', false);
    await panel(page, 'outline', false);
    await page.keyboard.press('Control+B');
    await ask(page, REQUEST, 'on the card');
    const card = editorWith(page, 'Start budget').locator('app-review-card.change').first();
    await expect(card).toBeVisible();
    await card.click();
    await parkMouse(page);
    await page.waitForTimeout(500);
    await whole(page, 'assistant');
  });

  test('git', async ({ page }) => {
    await makeWorkspaces(page, WIDE.frame);
    await openNote(page, 'Route plan');
    await sourceControl(page);
    await page.keyboard.press('Control+Alt+B');
    await parkMouse(page);
    await whole(page, 'git');
    await page.locator('.git-change', { hasText: 'Route plan' }).click();
    await expect(page.locator('app-diff-dialog .dialog')).toContainText('loading spot');
    await parkMouse(page);
    await whole(page, 'git-diff');
  });

  test('search and tasks', async ({ page }) => {
    await makeWorkspaces(page, WIDE.frame);
    await openNote(page, 'Spring launch');
    await panel(page, 'find');
    await panel(page, 'outline', false);
    const search = page.locator('.find .find-field .tag-field-input').first();
    await search.fill('launch');
    await search.press('Enter');
    await expect(page.locator('.find .find-hit').first()).toBeVisible();
    await parkMouse(page);
    await whole(page, 'find');
    await search.fill('');
    await search.press('Enter');
    await page.locator('.find-tab', { hasText: 'Tasks' }).click();
    await expect(page.locator('.find-tasks .find-task').nth(3)).toBeVisible();
    await whole(page, 'find-tasks');
  });
});
