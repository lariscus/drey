import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, test, type Page } from './fixtures/drey';

/** The Architecture view (`plugins/architecture`) over a small repository: asleep, switched on, and woken by a change another plugin hands over. */

/** Stands for any plugin that has a change to show. */
const MESSENGER = {
  'plugin.json': JSON.stringify({ id: 'messenger', name: 'Messenger', version: '1.0.0', requires: { sdk: '1.226' }, description: 'Written by the spec', renderer: 'renderer/index.js' }),
  'renderer/index.js': `export default { activate(api) {
    window.showChange = (payload) => new Promise((answer) => api.commands.run('architecture.showChange', { ...payload, answer }));
  } };`,
};

const REPOSITORY = {
  'src/shop/basket.ts': "import { PriceList } from '../prices/price-list';\nexport class Basket {\n  constructor(private readonly prices: PriceList) {}\n  add(name: string): number {\n    return this.prices.priceOf(name);\n  }\n}\n",
  'src/prices/price-list.ts': 'export class PriceList {\n  priceOf(name: string): number {\n    return name.length;\n  }\n}\n',
  'src/shop/till.ts': "import { Basket } from './basket';\nexport class Till {\n  constructor(private readonly basket: Basket) {}\n  scan(name: string): number {\n    return this.basket.add(name);\n  }\n}\n",
  'src/shop/bell.ts': 'export class Bell {\n  ring(): void {}\n}\n',
  'docs/selling.md': '# Selling\n\nA `Till` scans, and a `Basket` adds up.\n',
  'docs/shop.pictures.json': JSON.stringify({ group: 'Selling', pictures: ['sell'] }),
  'docs/system.picture.json': JSON.stringify({
    name: 'The shop',
    page: 'docs/selling.md',
    parts: [
      { name: 'Counter', does: 'sells', column: 0, row: 0, folders: ['src/shop'], page: 'docs/selling.md' },
      { name: 'Price book', does: 'knows prices', column: 1, row: 0, folders: ['src/prices'], page: 'docs/selling.md' },
    ],
  }),
  'docs/sell.picture.json': JSON.stringify({
    name: 'Sell something',
    page: 'selling.md',
    sentence: 'You scan it, and the till shows its price.',
    way: [
      { does: 'It is put into the basket.', from: 'Till', in: 'scan', to: 'Basket', name: 'add' },
      { does: 'Its price is looked up.', from: 'Basket', in: 'add', to: 'PriceList', name: 'priceOf' },
      { does: 'The price is kept.', block: 'PriceList', method: 'keep' },
    ],
    lanes: [
      { title: 'Shop', folder: 'src/shop', column: 0, blocks: ['Till', 'Basket'] },
      { title: 'Prices', folder: 'src/prices', column: 1, blocks: [null, 'PriceList'] },
    ],
  }),
};

const CHANGE = `# Prices are kept for a while

### Architecture change

- verdict: changes
- why: The same price is asked for again and again.
- asks: component; missing: "A PriceMemory keeps the prices for a while."
- new: PriceMemory in src/prices; decides: how long a price is kept; not: what something costs
- edge: Basket -> PriceMemory: recall
- change: Basket.add: asks the memory first

<!-- page: docs/selling.md -->

\`\`\`\`markdown
# Selling

A \`Till\` scans, and a \`Basket\` adds up. A \`PriceMemory\` keeps the prices.
\`\`\`\`

<!-- end of pages -->
`;

/** A counter in Go and a stock in C#, and no TypeScript. */
const OTHER_LANGUAGES = {
  'counter/go.mod': 'module example.org/counter\n',
  'counter/till.go': 'package counter\n\ntype Prices interface{ PriceOf(name string) int }\n\ntype Till struct{ prices Prices }\n\nfunc (t *Till) Scan(name string) int {\n\treturn t.prices.PriceOf(name)\n}\n',
  'counter/price_list.go': 'package counter\n\ntype PriceList struct{}\n\nfunc (PriceList) PriceOf(name string) int { return len(name) }\n',
  'stock/Stock.csproj': '<Project Sdk="Microsoft.NET.Sdk" />',
  'stock/Orders.cs': 'public class Orders(Shelf shelf)\n{\n    public void Take(string name)\n    {\n        shelf.Remove(name);\n    }\n}\n',
  'stock/Shelf.cs': 'public class Shelf\n{\n    public void Remove(string name) { }\n}\n',
  'docs/shop.pictures.json': JSON.stringify({ group: 'Selling', pictures: ['sell'] }),
  'docs/sell.picture.json': JSON.stringify({
    name: 'Sell something',
    page: 'selling.md',
    sentence: 'It is scanned, and taken from the shelf.',
    way: [
      { does: 'Its price is looked up.', from: 'Till', in: 'Scan', to: 'PriceList', name: 'PriceOf' },
      { does: 'It is taken from the shelf.', from: 'Orders', in: 'Take', to: 'Shelf', name: 'Remove' },
    ],
    lanes: [
      { title: 'Counter', folder: 'counter', column: 0, blocks: ['Till', 'PriceList'] },
      { title: 'Stock', folder: 'stock', column: 1, blocks: ['Orders', 'Shelf'] },
    ],
  }),
  'docs/selling.md': '# Selling\n',
};

/** What it touches is in no picture of a function. */
const UNCOVERED = `# The bell rings twice

### Architecture change

- verdict: changes
- why: Nobody hears it.
- asks: behaviour; missing: "The bell rings twice for every sale."
- change: Bell.ring: rings twice

<!-- end of pages -->
`;

const icon = (page: Page) => page.locator('app-rail [data-rail-item="architecture:view:architecture"]');
const box = (page: Page, name: string) => page.locator('.architecture-box', { has: page.locator('strong', { hasText: new RegExp(`^${name}$`) }) });
const functionBox = (page: Page, name: string) => page.locator('.function-box', { hasText: name });
const show = (page: Page, payload: object) =>
  page.evaluate((given) => (window as unknown as { showChange(payload: object): Promise<string | null> }).showChange(given), payload);

test.use({ seedVault: REPOSITORY, userDataPlugins: { messenger: MESSENGER } });

test('sleeps until its setting is ticked, and then draws what the project does, and a component with who uses it and what it uses', async ({ page, vaultDir, userDataDir }) => {
  test.setTimeout(120_000);
  commitAll(vaultDir);
  await expect(page.locator('app-rail')).toBeVisible();
  await expect(icon(page)).toHaveCount(0);

  await switchOn(page);
  await expect(icon(page)).toHaveCount(1);
  expect(fs.existsSync(path.join(userDataDir, 'architecture', 'data')), 'nothing is read before the view is opened').toBe(false);

  await icon(page).click();
  const steps = page.locator('.function-step');
  await expect(steps).toHaveCount(3, { timeout: 60_000 });
  await expect(steps.nth(2)).toContainText('Not found in the code. There is no keep.');

  await page.locator('.function-box', { hasText: 'Basket' }).click();
  await page.getByRole('button', { name: 'Component', exact: true }).click();
  await expect(page.locator('.function-box.is-member')).toContainText('add()');
  await page.getByRole('button', { name: 'System', exact: true }).click();
  await expect(page.locator('.function-box.is-part')).toHaveCount(2);
  await expect(page.locator('.function-label')).toHaveText('1 file');
  await page.locator('.function-box', { hasText: 'Price book' }).click();
  await page.getByRole('button', { name: 'Sell something' }).last().click();
  await expect(page.locator('.function-title h2')).toHaveText('PriceList');
  await page.locator('.function-link.is-back').click();

  await steps.nth(1).getByRole('button', { name: ':5' }).click();
  await expect(page.locator('app-editor .cm-revealedLine')).toHaveText('return this.prices.priceOf(name);');

  await icon(page).click();
  await page.getByRole('button', { name: 'Show what it does' }).click();
  const search = page.getByRole('searchbox', { name: 'Find a component' });
  await search.fill('bask');
  await page.locator('.architecture-row').first().click();
  await expect(box(page, 'Basket')).toBeVisible();
  await expect(box(page, 'Till')).toBeVisible();
  await expect(page.locator('.architecture-label', { hasText: 'priceOf' })).toHaveAttribute('title', 'Basket to PriceList: priceOf');
  expect(execFileSync('git', ['status', '--porcelain', 'src'], { cwd: vaultDir, encoding: 'utf8' })).toBe('');
});

test('a change of another plugin wakes it: it stands on the picture of its function, or of its components where no function has them, and closing the change lets it sleep again', async ({ page, vaultDir }) => {
  test.setTimeout(120_000);
  commitAll(vaultDir);
  await page.waitForFunction(() => 'showChange' in window);
  expect(await show(page, { text: '# No plan\n' })).toBe('The text does not keep the form of a planned change.\nLine 1: There is no chapter "### Architecture change".');
  expect(await show(page, { text: CHANGE, root: path.dirname(vaultDir) })).toBe('The project of this change is not open.');
  await expect(icon(page)).toHaveCount(0);

  expect(await show(page, { text: CHANGE })).toBeNull();
  await expect(functionBox(page, 'Till')).toBeVisible({ timeout: 60_000 });
  await expect(functionBox(page, 'PriceMemory')).toHaveClass(/is-new/);
  await expect(functionBox(page, 'PriceMemory')).toContainText('not built yet');
  await expect(functionBox(page, 'Basket')).toHaveClass(/is-changes/);
  await expect(page.locator('.function-label', { hasText: 'recall' })).toHaveClass(/is-new/);
  await expect(page.locator('.architecture-report')).toContainText('Till uses add');
  await expect(page.locator('.cr-text')).toContainText('A PriceMemory keeps the prices.');

  expect(await show(page, { text: UNCOVERED })).toBeNull();
  await expect(box(page, 'Bell')).toHaveClass(/is-changes/);
  await expect(page.locator('.architecture-report')).toContainText('The bell rings twice');

  await page.getByRole('button', { name: 'Close the change' }).click();
  await expect(icon(page)).toHaveCount(0);
});

test.describe('with files of changes', () => {
  test.use({ seedVault: { ...REPOSITORY, 'prices.change.md': CHANGE, 'draft.change.md': CHANGE.replace('- verdict: changes\n', '') } });

  test('the file of a change is opened from its menu in Files and from its own menu, and says why when it cannot be', async ({ page, vaultDir }) => {
    test.setTimeout(120_000);
    commitAll(vaultDir);
    const row = (name: string) => page.locator('app-files-panel .node.file', { hasText: name });

    await row('draft.change').click({ button: 'right' });
    await page.getByText('Show in Architecture').click();
    await expect(page.getByText('The line "- verdict: fits" or "- verdict: changes" is missing.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(icon(page)).toHaveCount(0);

    await row('prices.change').click({ button: 'right' });
    await page.getByText('Show in Architecture').click();
    await expect(functionBox(page, 'PriceMemory')).toHaveClass(/is-new/, { timeout: 60_000 });
    await page.getByRole('button', { name: 'Close the change' }).click();
    await expect(icon(page)).toHaveCount(0);

    await row('prices.change').click();
    await page.locator('app-editor .chrome .more').click();
    await page.getByText('Show in Architecture').click();
    await expect(functionBox(page, 'PriceMemory')).toBeVisible({ timeout: 60_000 });
  });
});

test.describe('with Go and C#', () => {
  test.use({ seedVault: OTHER_LANGUAGES });

  test('draws both like TypeScript, and a click leads to the line', async ({ page, vaultDir }) => {
    test.setTimeout(120_000);
    expect(fs.existsSync(path.resolve('dist-electron', 'code-facts', 'csharp')), 'the readers are built: npm run build:code-readers, then build Drey').toBe(true);
    commitAll(vaultDir);
    await switchOn(page);
    await icon(page).click();
    const steps = page.locator('.function-step');
    await expect(steps).toHaveCount(2, { timeout: 90_000 });
    await expect(page.locator('.function-box')).toHaveCount(4);
    await expect(page.locator('.function-label', { hasText: 'PriceOf' })).toBeVisible();
    await expect(page.locator('.architecture-status')).toHaveAttribute('title', /Go, C#: what an event or a handed-over function calls is not followed\./);

    await steps.nth(0).getByRole('button', { name: ':8' }).click();
    await expect(page.locator('app-editor .cm-revealedLine')).toHaveText('return t.prices.PriceOf(name)');
    await icon(page).click();
    await steps.nth(1).getByRole('button', { name: ':5' }).click();
    await expect(page.locator('app-editor .cm-revealedLine')).toHaveText('shelf.Remove(name);');
  });
});

async function switchOn(page: Page): Promise<void> {
  await page.keyboard.press('Control+,');
  await page.locator('app-settings .category', { hasText: 'Architecture' }).click();
  await page.getByRole('switch', { name: 'Show the architecture of a project' }).click();
  await page.keyboard.press('Escape');
}

function commitAll(folder: string): void {
  const git = (...args: string[]): void => void execFileSync('git', args, { cwd: folder, stdio: 'ignore' });
  git('init', '-b', 'main');
  git('add', '-A');
  git('-c', 'user.name=E2E', '-c', 'user.email=e2e@example.invalid', 'commit', '-m', 'A shop');
}
