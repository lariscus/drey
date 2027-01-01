import * as path from 'node:path';
import type { Locator } from '@playwright/test';
import { expect, test, type Page } from './fixtures/drey';
import { FakeGithub } from './fixtures/fake-github';
import { ensureOut, OUT, sizeWindow } from './fixtures/fidelity-desk';
import { workerPort } from './fixtures/worker-port';

/**
 * Skills from GitHub (ADR-0235): an address is read and shown whole, counts after one yes, and stays as it was when a
 * newer version is out, until he agreed to that. GitHub is a server of this spec. With `DREY_FIDELITY_SHOTS=1` it
 * writes the pictures.
 */
const skill = (name: string, line: string, body: string): string => `---\nname: ${name}\ndescription: ${line}\n---\n\n# ${name}\n\n${body}\n`;
const RULES = ['Find an element by its role and name, never by its place in the page.', 'Wait for what the user sees, never for a number of seconds.', 'One test follows one thing a user wants to do.'];
const e2e = (...rules: string[]): string => skill('Playwright e2e', 'Writing and repairing browser tests.', rules.map((rule) => `- ${rule}`).join('\n'));
const FILES = {
  'README.md': '# Skills\n',
  'skills/playwright-e2e/SKILL.md': e2e(...RULES),
  'skills/playwright-e2e/scripts/run.sh': 'npx playwright test --workers=1 "$@"\n',
  'skills/angular-standalone/SKILL.md': skill('Angular standalone', 'Writing Angular components without modules.', '- Each component names its own imports.\n- State lives in signals, work in services.'),
  'skills/commits/SKILL.md': skill('Commit messages', 'Writing a commit message.', 'Say why, not what.'),
};
const { 'skills/commits/SKILL.md': moved, ...KEPT } = FILES;
const NEWER = { ...KEPT, 'skills/commit-messages/SKILL.md': moved, 'skills/playwright-e2e/SKILL.md': e2e(...RULES, 'Run the changed tests before you finish.'), 'skills/playwright-e2e/scripts/run.sh': 'npx playwright test --workers=2 "$@"\n' };
const github = new FakeGithub(workerPort(42471), { 'acme/skills': { tags: { 'v1.4': 'a1b2c3d4', 'v1.5': 'e5f6a7b8' }, commits: { a1b2c3d4: FILES, e5f6a7b8: NEWER } } });
test.beforeAll(() => github.start());
test.afterAll(() => github.stop());

test.use({
  launchEnv: github.launchEnv,
  launchArgs: ['--force-device-scale-factor=1'],
  appConfig: { plugins: { disabled: ['sample', 'tickets', 'browser', 'drawio', 'ocr'] }, appearance: { theme: 'light' }, spellcheck: { enabled: false } },
});

async function skills(page: Page): Promise<Locator> {
  const entry = page.locator('app-settings .section-entry', { hasText: 'Skills' });
  if (!(await entry.isVisible())) {
    await page.locator('app-settings .category', { hasText: 'Pia' }).click();
  }
  await entry.click();
  return page.locator('app-settings-skills');
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] === '1') {
    ensureOut();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, `skills-github-${name}.png`) });
  }
}

test('a source is read before he agrees, and its old version counts until he agreed to the new one', async ({ page, electronApp }) => {
  await sizeWindow(electronApp);
  for (const side of ['left', 'right']) {
    await page.locator(`app-titlebar button[aria-label="Hide ${side} dock"]`).click();
  }
  await page.keyboard.press('Control+,');
  const list = await skills(page);
  const act = (name: string): Locator => page.locator(`app-settings [data-action="${name}"]`);
  const row = (name: string): Locator => list.locator('tbody tr', { hasText: name });
  /** What Pia would read, as the list has it. */
  const inForce = async (): Promise<string> => (await page.evaluate(() => window.dreyApi.listSkills())).map(({ body }) => body).join('\n');

  await act('add-github').click();
  await list.getByRole('textbox').fill('github.com/acme/none');
  await list.getByRole('textbox').press('Enter');
  await expect(list.getByRole('alert')).toContainText('GitHub does not have it, or it is private.');
  await list.getByRole('textbox').fill('https://github.com/acme/skills/tree/v1.4');
  await shot(page, 'address');
  await act('show-skills').click();
  await expect(page.getByText('github.com/acme/skills, v1.4')).toBeVisible();
  await expect(page.locator('app-settings pre')).toHaveCount(4);
  await expect(page.getByText('Folder: playwright-e2e')).toBeVisible();
  await expect(page.getByText('npx playwright test --workers=1')).toBeVisible();
  expect(await inForce()).not.toContain('Find an element');
  await shot(page, 'add');
  await act('agree').click();
  await expect(row('Playwright e2e')).toContainText('acme/skills v1.4');
  expect(await inForce()).toContain('Find an element');

  // The list was opened again, and that is when Drey asks for what came after v1.4.
  await expect(row('Playwright e2e')).toContainText('v1.5 is out');
  await expect(row('Angular standalone')).not.toContainText('v1.5');
  expect(await inForce()).not.toContain('Run the changed tests');
  await shot(page, 'list');
  await row('Playwright e2e').locator('[data-action="show-changes"]').click();
  await expect(page.getByText('github.com/acme/skills, v1.4 → v1.5')).toBeVisible();
  const changed = page.locator('app-settings [data-change]');
  await expect(changed).toHaveCount(3);
  await expect(changed.filter({ hasText: 'Playwright e2e' })).toContainText('scripts/run.sh');
  await expect(changed.filter({ hasText: /Folder: commits/ })).toContainText('Removed');
  await expect(changed.filter({ hasText: /Folder: commit-messages/ })).toContainText('New');
  await shot(page, 'changes');
  await act('agree').click();
  await expect(row('Playwright e2e')).toContainText('acme/skills v1.5');
  expect(await inForce()).toContain('Run the changed tests');

  await row('Angular standalone').getByRole('button', { name: /^Open/ }).click();
  await shot(page, 'open');
  await act('remove').click();
  await expect(page.locator('app-settings-skills')).toBeVisible();
  await expect(row('Playwright e2e')).toHaveCount(0);
  expect(await inForce()).not.toContain('Find an element');
});
