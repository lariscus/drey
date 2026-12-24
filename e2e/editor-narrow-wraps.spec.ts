import { test, expect, type ElectronApplication, type Page } from './fixtures/drey';
import { setEditorMode } from './fixtures/editor-mode';
import { tabSelector } from './fixtures/tabs';

/**
 * D-112: narrowing the editor area never brings a horizontal scrollbar. The
 * area gets narrower and its text wraps -- in a narrow window, with a dock
 * dragged against it, and in the columns of the band (the split editor is gone, req-766 to req-768).
 */

const LONG =
  'A paragraph long enough to need several lines once the editor is narrow, so that wrapping can be told from scrolling at a glance, with a link https://example.com/a/rather/long/path/that/cannot/break/at/a/space/anywhere/in/it and more words after it.';

test.use({
  seedVault: {
    'Wrapping.md': [
      '---',
      'title: A frontmatter title that is long enough to wrap in a narrow editor column as well',
      '---',
      '',
      '# A heading that is itself long enough to wrap in a narrow editor column',
      '',
      LONG,
      '',
      '- [ ] A task line that is long enough to wrap as well when the column is narrow enough for it',
      '- A list item with `inline code that is fairly long too` and **bold words** behind it',
      '',
      '> A quote that runs on for a while so that it has to wrap in a narrow column like the rest.',
      '',
      '```ts',
      'export function aRatherLongFunctionName(firstParameter: string, secondParameter: number, thirdParameter: boolean): string { return firstParameter; }',
      '```',
      '',
      '| Column one | Column two with a longer head | Column three |',
      '| --- | --- | --- |',
      '| A cell with a sentence in it that is long enough to matter | Another cell with quite some text in it as well | A third cell that is not short either |',
      '',
      '$$',
      'a^2 + b^2 = c^2 + d^2 + e^2 + f^2 + g^2 + h^2 + i^2 + j^2 + k^2 + l^2 + m^2 + n^2 + o^2 + p^2',
      '$$',
      '',
      LONG,
      '',
    ].join('\n'),
    'script.ts': `export function aRatherLongFunctionName(firstParameter: string, secondParameter: number, thirdParameter: boolean): string {\n  return firstParameter + String(secondParameter) + String(thirdParameter);\n}\n`,
  },
  launchArgs: ['--force-device-scale-factor=1'],
  // The second document is to stand beside the first, not take its place (req-766).
  appConfig: { editor: { openDocuments: 'new-tab' } },
});

async function sizeWindow(app: ElectronApplication, page: Page, width: number, height: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.webContents.getURL().startsWith('app://')) {
        win.unmaximize();
        win.setContentSize(size.width, size.height);
      }
    }
  }, { width, height });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
}

/**
 * Every element of the editor area (and the page itself) whose content is
 * wider than its box while its box scrolls sideways: a horizontal scrollbar.
 */
function sidewaysScrollers(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const name = (el: Element): string =>
      `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}.${[...el.classList].join('.')} ${el.scrollWidth}>${el.clientWidth}`;
    const root = document.querySelector('main.main-pane');
    const all = [document.documentElement, document.body, ...(root ? [root, ...root.querySelectorAll('*')] : [])];
    for (const el of all) {
      if (el.scrollWidth <= el.clientWidth + 1 || el.clientWidth === 0) {
        continue;
      }
      const flow = getComputedStyle(el).overflowX;
      const scrolls = flow === 'auto' || flow === 'scroll' || el === document.documentElement;
      // A display formula cannot break: its block is built to scroll inside itself (`.lp-math-block`, overflow-x auto)
      // and counts only when the block itself is wider than its pane (D-123).
      const ownScroll = el.classList.contains('lp-math-block') && el.getBoundingClientRect().right <= (el.closest('.cm-content')?.getBoundingClientRect().right ?? Infinity) + 1;
      if (scrolls && !ownScroll) {
        // Name what holds the content wide: the descendant whose right edge reaches furthest.
        const box = el.getBoundingClientRect();
        let widest: Element | null = null;
        let reach = box.left + el.clientWidth;
        // A descendant inside a box that clips (KaTeX's hidden MathML copy, a scrolling code block) adds no overflow here.
        const clipped = (node: Element): boolean => {
          for (let up = node.parentElement; up !== null && up !== el; up = up.parentElement) {
            if (getComputedStyle(up).overflowX !== 'visible') {
              return true;
            }
          }
          return false;
        };
        for (const child of el.querySelectorAll('*')) {
          if (clipped(child)) {
            continue;
          }
          const right = child.getBoundingClientRect().right;
          if (right > reach + 1) {
            reach = right;
            widest = child;
          }
        }
        found.push(widest === null ? name(el) : `${name(el)} by ${widest.tagName.toLowerCase()}.${[...widest.classList].join('.')} w=${Math.round(widest.getBoundingClientRect().width)}`);
      }
    }
    return found;
  });
}

async function openFile(page: Page, name: string): Promise<void> {
  await page.locator('app-files-panel .node.file', { hasText: name }).click();
  await expect(page.locator(tabSelector(), { hasText: name }).first()).toBeVisible();
  await expect(page.locator('main.main-pane .cm-content').first()).toBeVisible();
}

async function dragEdge(page: Page, side: 'left' | 'right', x: number): Promise<void> {
  // A dock folds on a step that narrows the window and stays folded when the window grows again (req-742):
  // its title-bar toggle opens it over the rule.
  const edge = page.locator(`.divider[aria-label="Resize ${side} dock"]`);
  if ((await edge.count()) === 0) {
    await page.locator(`app-titlebar .dock-toggle[data-dock-toggle="${side}"]`).click();
    await expect(edge).toBeVisible();
  }
  const box = await page.locator(`.divider[aria-label="Resize ${side} dock"]`).boundingBox();
  if (!box) {
    throw new Error(`no ${side} dock edge`);
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
}

type Mode = 'live' | 'source' | 'view';

/** Puts the shown Markdown note into `mode` through the meta bar's mode button (req-373). */
async function setMode(page: Page, mode: Mode): Promise<void> {
  await setEditorMode(page.locator('main.main-pane app-editor').first(), mode);
}

/**
 * No sideways scrollbar once the layout settled. A resize or a dock drag has no "laid out" event, and the
 * reading view re-measures its widgets a few frames later than Live Preview, so a fixed 200 ms wait caught
 * the width from before the drag (609 px of content in a 351 px pane). The check polls within the expect
 * timeout: a lasting scrollbar still fails, a frame of the old layout does not.
 */
async function expectNoSidewaysScroll(page: Page, shot: string): Promise<void> {
  await expect.poll(() => sidewaysScrollers(page), { message: shot }).toEqual([]);
  await page.screenshot({ path: test.info().outputPath(`${shot}.png`) });
}

test.describe('a narrow editor wraps, it does not scroll sideways (D-112)', () => {
  for (const mode of ['live', 'source', 'view'] as const) {
    test(`a Markdown note in ${mode}: a narrow window and a dock dragged against the editor`, async ({ page, electronApp }) => {
      await sizeWindow(electronApp, page, 1280, 800);
      await openFile(page, 'Wrapping.md');
      await setMode(page, mode);
      for (const width of [1000, 800, 640, 480]) {
        await sizeWindow(electronApp, page, width, 700);
        await expectNoSidewaysScroll(page, `${mode}-window-${width}`);
      }
      await sizeWindow(electronApp, page, 1280, 800);
      await dragEdge(page, 'left', 1270);
      await expectNoSidewaysScroll(page, `${mode}-dock-against-editor`);
    });
  }

  test('a code tab at the editor minimum', async ({ page, electronApp }) => {
    await sizeWindow(electronApp, page, 1280, 800);
    await openFile(page, 'script.ts');
    await dragEdge(page, 'left', 1270);
    await expectNoSidewaysScroll(page, 'code-tab-narrow');
  });

  test('the columns of the band in a narrow editor area', async ({ page, electronApp }) => {
    // Two readable columns of the band need a wide window (req-766).
    await sizeWindow(electronApp, page, 2300, 900);
    await openFile(page, 'Wrapping.md');
    await openFile(page, 'script.ts');
    await expect(page.locator('app-pane-pager .column')).toHaveCount(2);
    await expectNoSidewaysScroll(page, 'columns-2300');
    await dragEdge(page, 'left', 1270);
    await expectNoSidewaysScroll(page, 'columns-at-editor-minimum');
    await sizeWindow(electronApp, page, 640, 700);
    await expectNoSidewaysScroll(page, 'columns-window-640');
  });
});
